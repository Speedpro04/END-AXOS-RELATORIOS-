"""
Pacotes e acervo (Portaria Inmetro 62/2026, Fases 4 e 5).

- Pacote de auditoria de um laudo: toda a cadeia num ZIP com índice (PDFs de todas as revisões,
  fotos, certificado do inspetor, calibração dos aparelhos, procedimento, OS, obra, validação do
  contratante, selo da corrente e trilha de auditoria).
- Pacote do fornecedor: inspetores com certificados e aparelhos com calibrações, para o contratante.
- Exportação do acervo: todos os dados e arquivos da empresa, com um programa que confere a corrente.
- Conferência de integridade na hora: baixa cada PDF oficial, confere o SHA-256 e grava o resultado.

Acesso conferido com o login do usuário; a leitura usa a chave de serviço, sempre filtrada pela
empresa do usuário. LGPD: o pacote do fornecedor leva só nome, certificados e validades.
"""
from __future__ import annotations

import io
import json
import logging
import os
import re
import tempfile
import zipfile
from datetime import date, datetime, timezone
from html import escape
from pathlib import Path
from typing import Annotated, Any, Callable, Iterable

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from redis.exceptions import RedisError
from supabase import ClientOptions, create_client

from app.core.config import settings
from app.core.redis import get_redis
from app.core.security import CurrentUserDep
from app.pdf.databook import ErroDataBook, montar_data_book
from app.pdf.laudo_pdf import CAMPOS, renderizar_pdf, sha256_hex
from app.routers.sync import get_user_token

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/acervo", tags=["Pacotes e acervo"])

SITUACAO = {
    "draft": "Rascunho", "submitted": "Em revisão", "returned": "Devolvido", "approved": "Aprovado",
    "issued": "Emitido (vigente)", "superseded": "Substituído", "cancelled": "Cancelado",
}
APARELHO = {"em_uso": "Em uso", "em_calibracao": "Em calibração", "nao_confiavel": "Não confiável", "fora_de_uso": "Fora de uso"}

# Tabelas que vão na exportação do acervo (todas filtradas pela empresa)
TABELAS_ACERVO = [
    "profiles", "clients", "sites", "site_finalization_events", "work_orders", "obra_escopo_linha",
    "obra_escopo_revisao", "laudo_escopo_vinculo", "reports", "report_comments", "report_attachments",
    "report_instruments", "report_pdfs", "report_seals", "report_client_validations", "qualifications",
    "vision_exams", "instruments", "instrument_calibrations", "instrument_impact_analyses",
    "instrument_impact_decisions", "procedures", "report_templates", "integrity_checks", "audit_log",
]


def _supabase_admin() -> Any:
    return create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)


def _supabase_usuario(token: str) -> Any:
    return create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY,
                         options=ClientOptions(headers={"Authorization": f"Bearer {token}"}))


# ─────────────────────────────────────────────────────────
# Auxiliares
# ─────────────────────────────────────────────────────────

def _e(valor: Any) -> str:
    return escape("" if valor is None else str(valor))


def _data(iso: Any) -> str:
    if not iso:
        return ""
    partes = str(iso)[:10].split("-")
    return "/".join(reversed(partes)) if len(partes) == 3 else str(iso)


def _nome_arquivo(texto: Any) -> str:
    limpo = re.sub(r"[^A-Za-z0-9._-]+", "-", str(texto or "")).strip("-")
    return limpo[:80] or "arquivo"


def _com_tag(base: str, tag: Any) -> str:
    """Nome de arquivo com a TAG do equipamento no fim: na pasta de downloads se acha o laudo pela peça."""
    return f"{base}-{_nome_arquivo(tag)}" if tag else base


def _extensao(caminho: str) -> str:
    return Path(caminho).suffix.lower() or ".bin"


def _todas(consulta: Callable[[], Any], lote: int = 1000) -> list[dict[str, Any]]:
    """Lê todas as linhas em lotes (o servidor devolve no máximo 1000 por vez)."""
    linhas: list[dict[str, Any]] = []
    inicio = 0
    while True:
        parte = consulta().range(inicio, inicio + lote - 1).execute().data or []
        linhas.extend(parte)
        if len(parte) < lote:
            return linhas
        inicio += lote


def _baixar(sb: Any, bucket: str, caminho: str | None) -> bytes | None:
    if not caminho:
        return None
    try:
        return sb.storage.from_(bucket).download(caminho)
    except Exception as erro:  # arquivo ausente não impede o pacote; fica registrado no índice
        logger.warning("Arquivo %s/%s indisponível: %s", bucket, caminho, type(erro).__name__)
        return None


def _nomes(sb: Any, tenant_id: str, ids: Iterable[str | None]) -> dict[str, str]:
    lista = sorted({i for i in ids if i})
    if not lista:
        return {}
    linhas = sb.table("profiles").select("id, full_name").eq("tenant_id", tenant_id).in_("id", lista).execute().data or []
    return {p["id"]: p.get("full_name") or "" for p in linhas}


def _tabela(cabecalho: list[str], linhas: list[list[Any]]) -> str:
    if not linhas:
        return '<p class="vazio">Nada registrado.</p>'
    topo = "".join(f"<th>{_e(c)}</th>" for c in cabecalho)
    corpo = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in linha) + "</tr>" for linha in linhas)
    return f"<table><thead><tr>{topo}</tr></thead><tbody>{corpo}</tbody></table>"


def _link(caminho: str | None, texto: str) -> str:
    return f'<a href="{_e(caminho)}">{_e(texto)}</a>' if caminho else '<span class="vazio">arquivo indisponível</span>'


ESTILO = """
body{font-family:Arial,Helvetica,sans-serif;color:#1f2937;margin:24px;font-size:13px;line-height:1.45}
h1{font-size:20px;margin:0 0 4px} h2{font-size:15px;margin:22px 0 6px;border-bottom:2px solid #1e3a5f;padding-bottom:3px;color:#1e3a5f}
table{border-collapse:collapse;width:100%;margin:4px 0} th,td{border:1px solid #d1d5db;padding:5px 7px;text-align:left;vertical-align:top}
th{background:#f3f4f6;font-weight:600} .vazio{color:#6b7280;font-style:italic} .aviso{color:#6b7280;font-size:11px;margin-top:24px}
.ok{color:#166534;font-weight:600} .ruim{color:#b91c1c;font-weight:600} code{font-size:11px;word-break:break-all}
"""


def _pagina(titulo: str, subtitulo: str, corpo: str) -> str:
    return (f'<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>{_e(titulo)}</title>'
            f"<style>{ESTILO}</style></head><body><h1>{_e(titulo)}</h1><p>{subtitulo}</p>{corpo}"
            '<p class="aviso">Gerado pelo Axos Relatórios. O Axos guarda e comprova os registros; quem responde '
            "tecnicamente pelo laudo é a empresa emissora e o engenheiro responsável do contratante.</p></body></html>")


def _metodo(laudo: dict[str, Any], templates: dict[str, str]) -> str:
    codigo = templates.get(laudo.get("template_id") or "") or ((laudo.get("administrative_data") or {}).get("laudo") or {}).get("method")
    return CAMPOS["metodos"].get(codigo or "", {}).get("full", codigo or "")


# ─────────────────────────────────────────────────────────
# Pacote de auditoria de um laudo
# ─────────────────────────────────────────────────────────

def montar_pacote_laudo(sb: Any, tenant_id: str, report_id: str) -> tuple[str, bytes]:
    """Devolve (nome do arquivo, ZIP). `sb` usa a chave de serviço; o acesso já foi conferido."""
    base = sb.table("reports").select("document_id").eq("id", report_id).eq("tenant_id", tenant_id).execute().data
    if not base:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Laudo não encontrado")
    revisoes = (sb.table("reports").select("*").eq("tenant_id", tenant_id)
                .eq("document_id", base[0]["document_id"]).order("revision").execute().data or [])
    ids = [r["id"] for r in revisoes]
    atual = next((r for r in revisoes if r["id"] == report_id), revisoes[-1])
    def por_laudo(tabela: str, colunas: str = "*") -> list[dict[str, Any]]:
        return sb.table(tabela).select(colunas).eq("tenant_id", tenant_id).in_("report_id", ids).execute().data or []

    pdfs = {p["report_id"]: p for p in por_laudo("report_pdfs")}
    selos = {s["report_id"]: s for s in por_laudo("report_seals")}
    anexos = por_laudo("report_attachments")
    validacoes = por_laudo("report_client_validations")
    templates = {t["id"]: t["method"] for t in (sb.table("report_templates").select("id, method")
                 .in_("id", sorted({r["template_id"] for r in revisoes if r.get("template_id")}) or [""]).execute().data or [])}
    selo_confere: dict[str, bool] = {}
    for rid in selos:
        linha = sb.rpc("selo_do_laudo", {"p_report": rid}).execute().data or []
        selo_confere[rid] = bool(linha and linha[0].get("confere"))

    os_ = (sb.table("work_orders").select("code, site_id, client_id, method").eq("tenant_id", tenant_id)
           .eq("id", atual.get("work_order_id") or "").execute().data or [{}])[0]
    obra = (sb.table("sites").select("name, city, uf, contract_ref, situation").eq("tenant_id", tenant_id)
            .eq("id", os_.get("site_id") or "").execute().data or [{}])[0] if os_.get("site_id") else {}
    cliente = (sb.table("clients").select("legal_name, cnpj").eq("tenant_id", tenant_id)
               .eq("id", os_.get("client_id") or "").execute().data or [{}])[0] if os_.get("client_id") else {}
    cert = (sb.table("qualifications").select("method, level, cert_number, issuer, valid_until").eq("tenant_id", tenant_id)
            .eq("id", atual.get("qualification_id") or "").execute().data or [{}])[0] if atual.get("qualification_id") else {}
    proc = (sb.table("procedures").select("code, title, revision, file_path").eq("tenant_id", tenant_id)
            .eq("id", atual.get("procedure_id") or "").execute().data or [{}])[0] if atual.get("procedure_id") else {}
    aparelhos = (atual.get("client_snapshot") or {}).get("instruments") or []
    numeros_cal = sorted({a.get("calibration_certificate") for a in aparelhos if a.get("calibration_certificate")})
    calibracoes = {c["certificate_number"]: c for c in (sb.table("instrument_calibrations").select("certificate_number, file_path")
                   .eq("tenant_id", tenant_id).in_("certificate_number", numeros_cal or [""]).execute().data or [])}
    trilha = (sb.table("audit_log").select("at, actor_id, action, entity, entity_id").eq("tenant_id", tenant_id)
              .in_("entity_id", ids + [a["id"] for a in anexos] + [v["id"] for v in validacoes]).order("at").execute().data or [])
    nomes = _nomes(sb, tenant_id, [atual.get("inspector_id")] + [r.get("approved_by") for r in revisoes]
                   + [r.get("issued_by") for r in revisoes] + [v.get("created_by") for v in validacoes]
                   + [t.get("actor_id") for t in trilha])

    numero = atual.get("report_number") or "laudo"
    zip_mem = io.BytesIO()
    with zipfile.ZipFile(zip_mem, "w", zipfile.ZIP_DEFLATED) as z:
        def guardar(pasta: str, nome: str, dados: bytes | None) -> str | None:
            if dados is None:
                return None
            caminho = f"{pasta}/{nome}"
            z.writestr(caminho, dados)
            return caminho

        linhas_rev = []
        for r in revisoes:
            pdf = pdfs.get(r["id"])
            arq = guardar("laudo", _com_tag(f"{_nome_arquivo(numero)}-rev{r['revision']}", r.get("equipment_tag")) + ".pdf",
                          _baixar(sb, "report-pdfs", pdf["storage_path"]) if pdf else None)
            if pdf and arq and sha256_hex(z.read(arq)) != pdf["sha256"]:
                arq = None  # arquivo diferente do registrado não entra no pacote
            selo = selos.get(r["id"])
            linhas_rev.append([
                _e(r["revision"]), _e(SITUACAO.get(r["status"], r["status"])), _e(_data(r.get("issued_at"))),
                _e(r.get("revision_type") or ""), _e(r.get("revision_reason") or ""),
                _e(r.get("cancel_reason") or "") + (f" ({_e(_data(r.get('cancelled_at')))})" if r.get("cancelled_at") else ""),
                _link(arq, "PDF oficial") if pdf else '<span class="vazio">sem PDF</span>',
                (f"nº {selo['seq']} " + ('<span class="ok">confere</span>' if selo_confere.get(r["id"]) else '<span class="ruim">NÃO confere</span>'))
                if selo else '<span class="vazio">sem selo</span>',
            ])

        linhas_anexos = []
        for i, a in enumerate(sorted(anexos, key=lambda a: (a.get("created_at") or "", a["id"])), start=1):
            dados = _baixar(sb, "report-files", a["storage_path"])
            if dados is not None and sha256_hex(dados) != a["sha256"]:
                dados = None
            arq = guardar("anexos", f"{i:03d}-{_nome_arquivo(a.get('caption') or a['kind'])}{_extensao(a['storage_path'])}", dados)
            linhas_anexos.append([_e(i), _e(a.get("caption") or a["kind"]), _e(_data(a.get("taken_at"))), _link(arq, "abrir")])

        linhas_aparelhos = []
        for a in aparelhos:
            cal = calibracoes.get(a.get("calibration_certificate") or "")
            arq = guardar("aparelhos", f"{_nome_arquivo(a.get('patrimonio') or a.get('name'))}-calibracao-"
                          f"{_nome_arquivo(a.get('calibration_certificate'))}{_extensao(cal['file_path'])}",
                          _baixar(sb, "documentos-empresa", cal["file_path"])) if cal and cal.get("file_path") else None
            linhas_aparelhos.append([_e(a.get("name")), _e(a.get("patrimonio")), _e(a.get("serial_number")),
                                     _e(a.get("laboratorio")), _e(a.get("calibration_certificate")),
                                     _e(_data(a.get("calibration_valid_until"))), _link(arq, "certificado")])

        arq_proc = guardar("procedimento", f"{_nome_arquivo(proc.get('code'))}-rev{_nome_arquivo(proc.get('revision'))}"
                           f"{_extensao(proc['file_path'])}", _baixar(sb, "documentos-empresa", proc["file_path"])) \
            if proc.get("file_path") else None

        linhas_val = []
        for v in validacoes:
            dados = _baixar(sb, "documentos-empresa", v["evidence_path"])
            if dados is not None and sha256_hex(dados) != v["evidence_sha256"]:
                dados = None
            arq = guardar("validacao-contratante", f"{v['validated_on']}-{_nome_arquivo(v['plh_name'])}{_extensao(v['evidence_path'])}", dados)
            rev = next((r["revision"] for r in revisoes if r["id"] == v["report_id"]), "")
            linhas_val.append([_e(rev), _e(v["plh_name"]), _e(_data(v["validated_on"])),
                               _e(nomes.get(v.get("created_by") or "", "")), _link(arq, "evidência")])

        linhas_trilha = [[_e(str(t.get("at") or "")[:19].replace("T", " ")), _e(nomes.get(t.get("actor_id") or "", "Sistema")),
                          _e(t.get("action")), _e(t.get("entity"))] for t in trilha]

        cab = atual.get("header_snapshot") or {}
        corpo = (
            "<h2>Laudo</h2>" + _tabela(["Número", "Método", "Equipamento", "Data do ensaio", "Inspetor", "Emissora"], [[
                _e(numero), _e(_metodo(atual, templates)), _e(atual.get("equipment_tag")), _e(_data(atual.get("inspection_date"))),
                _e(nomes.get(atual.get("inspector_id") or "", "")), _e(cab.get("legal_name") or cab.get("trade_name"))]])
            + "<h2>Revisões, PDFs oficiais e selos da corrente</h2>"
            + _tabela(["Revisão", "Situação", "Emitido em", "Tipo", "Motivo", "Cancelamento", "Arquivo", "Selo"], linhas_rev)
            + "<h2>Contrato, obra e contratante</h2>" + _tabela(["OS", "Obra", "Contrato", "Contratante", "CNPJ"], [[
                _e(os_.get("code")), _e(obra.get("name")), _e(obra.get("contract_ref")), _e(cliente.get("legal_name")), _e(cliente.get("cnpj"))]])
            + "<h2>Certificado do inspetor usado no ensaio</h2>" + _tabela(["Método", "Nível", "Certificado", "Organismo", "Válido até"], [[
                _e(cert.get("method")), _e(cert.get("level")), _e(cert.get("cert_number")), _e(cert.get("issuer")), _e(_data(cert.get("valid_until")))]] if cert else [])
            + "<h2>Aparelhos e calibração usada</h2>"
            + _tabela(["Aparelho", "Patrimônio", "Série", "Laboratório", "Certificado", "Válido até", "Arquivo"], linhas_aparelhos)
            + "<h2>Procedimento</h2>" + _tabela(["Código", "Título", "Revisão", "Arquivo"], [[
                _e(proc.get("code")), _e(proc.get("title")), _e(proc.get("revision")), _link(arq_proc, "procedimento")]] if proc else [])
            + "<h2>Fotos e anexos de campo</h2>" + _tabela(["Nº", "Descrição", "Data", "Arquivo"], linhas_anexos)
            + "<h2>Validação do contratante (engenheiro responsável, PLH)</h2>"
            + _tabela(["Revisão", "Engenheiro", "Validado em", "Registrado por", "Evidência"], linhas_val)
            + "<h2>Trilha de auditoria</h2>" + _tabela(["Quando (UTC)", "Quem", "Ação", "Registro"], linhas_trilha)
        )
        z.writestr("indice.html", _pagina(f"Pacote de auditoria: {numero}",
                                          f"Revisão consultada: {_e(atual.get('revision'))}. Abra os arquivos pelos links abaixo.", corpo))
        z.writestr("dados.json", json.dumps({"revisoes": revisoes, "selos": list(selos.values()), "anexos": anexos,
                                             "validacoes_cliente": validacoes, "trilha": trilha}, ensure_ascii=False, indent=2, default=str))
    return _com_tag(f"pacote-auditoria-{_nome_arquivo(numero)}", atual.get("equipment_tag")) + ".zip", zip_mem.getvalue()


# ─────────────────────────────────────────────────────────
# Pacote do fornecedor
# ─────────────────────────────────────────────────────────

def montar_pacote_fornecedor(sb: Any, tenant_id: str, renderizar: Callable[[str], bytes] = renderizar_pdf) -> tuple[str, bytes]:
    empresa = (sb.table("tenants").select("legal_name, trade_name, cnpj").eq("id", tenant_id).execute().data or [{}])[0]
    pessoas = [p for p in (sb.table("profiles").select("id, full_name, role, can_inspect, active").eq("tenant_id", tenant_id).execute().data or [])
               if p.get("active") and (p.get("role") == "inspector" or p.get("can_inspect"))]
    certs = sb.table("qualifications").select("user_id, method, level, cert_number, issuer, valid_until, created_at").eq("tenant_id", tenant_id).execute().data or []
    exames = sb.table("vision_exams").select("user_id, valid_until").eq("tenant_id", tenant_id).execute().data or []
    aparelhos = [a for a in (sb.table("instruments").select("id, name, patrimonio, serial_number, manufacturer, model, methods, situacao")
                 .eq("tenant_id", tenant_id).execute().data or []) if a.get("situacao") != "fora_de_uso"]
    cals = sb.table("instrument_calibrations").select("instrument_id, laboratorio, certificate_number, calibrated_on, valid_until, file_path, created_at").eq("tenant_id", tenant_id).execute().data or []
    hoje = date.today().isoformat()

    def situacao(validade: str | None) -> str:
        if not validade:
            return '<span class="ruim">sem registro</span>'
        return '<span class="ok">válido</span>' if str(validade) >= hoje else '<span class="ruim">vencido</span>'

    linhas_pessoas = []
    for p in sorted(pessoas, key=lambda p: p.get("full_name") or ""):
        recentes: dict[str, dict[str, Any]] = {}
        for c in sorted((c for c in certs if c["user_id"] == p["id"]), key=lambda c: (c.get("valid_until") or "", c.get("created_at") or "")):
            recentes[c["method"]] = c  # só o certificado mais novo de cada método
        exame = max((e.get("valid_until") or "" for e in exames if e["user_id"] == p["id"]), default="")
        if not recentes:
            linhas_pessoas.append([_e(p.get("full_name")), "—", "—", "—", "—", "—", situacao(None), _e(_data(exame)) or "—"])
        for c in recentes.values():
            linhas_pessoas.append([_e(p.get("full_name")), _e(c["method"]), _e(c.get("level")), _e(c.get("cert_number")),
                                   _e(c.get("issuer")), _e(_data(c.get("valid_until"))), situacao(c.get("valid_until")),
                                   _e(_data(exame)) or "—"])

    zip_mem = io.BytesIO()
    with zipfile.ZipFile(zip_mem, "w", zipfile.ZIP_DEFLATED) as z:
        linhas_aparelhos = []
        for a in sorted(aparelhos, key=lambda a: a.get("name") or ""):
            ultima = max((c for c in cals if c["instrument_id"] == a["id"]), key=lambda c: (c.get("calibrated_on") or "", c.get("created_at") or ""), default=None)
            arquivo = ""
            if ultima and ultima.get("file_path"):
                dados = _baixar(sb, "documentos-empresa", ultima["file_path"])
                if dados is not None:
                    arquivo = f"calibracoes/{_nome_arquivo(a.get('patrimonio') or a.get('name'))}-{_nome_arquivo(ultima.get('certificate_number'))}{_extensao(ultima['file_path'])}"
                    z.writestr(arquivo, dados)
            linhas_aparelhos.append([
                _e(a.get("name")), _e(a.get("patrimonio")), _e(a.get("serial_number")), _e(", ".join(a.get("methods") or [])),
                _e(APARELHO.get(a.get("situacao") or "", a.get("situacao"))), _e(ultima.get("laboratorio") if ultima else ""),
                _e(ultima.get("certificate_number") if ultima else ""), _e(_data(ultima.get("valid_until")) if ultima else ""),
                situacao(ultima.get("valid_until") if ultima else None), _e(arquivo.split("/")[-1]) if arquivo else "—",
            ])
        nome_empresa = empresa.get("legal_name") or empresa.get("trade_name") or ""
        html = _pagina(
            f"Pacote do fornecedor: {nome_empresa}",
            f"CNPJ {_e(empresa.get('cnpj'))}. Situação em {_e(_data(hoje))}.",
            "<h2>Inspetores e certificados (ISO 9712)</h2>"
            + _tabela(["Inspetor", "Método", "Nível", "Certificado", "Organismo", "Válido até", "Situação", "Exame de vista até"], linhas_pessoas)
            + "<h2>Aparelhos e calibração mais recente</h2>"
            + _tabela(["Aparelho", "Patrimônio", "Série", "Métodos", "Situação do aparelho", "Laboratório", "Certificado",
                       "Válido até", "Calibração", "Arquivo na pasta calibracoes"], linhas_aparelhos),
        )
        z.writestr("pacote-do-fornecedor.pdf", renderizar(html))
    return f"pacote-do-fornecedor-{_nome_arquivo(empresa.get('trade_name') or nome_empresa)}.zip", zip_mem.getvalue()


# ─────────────────────────────────────────────────────────
# Exportação completa do acervo
# ─────────────────────────────────────────────────────────

PROGRAMA_CONFERENCIA = '''"""Confere a corrente de selos do acervo exportado do Axos Relatórios.

Uso (Python 3.11 ou mais novo):  python conferir_corrente.py
Roda na pasta do acervo. Não precisa de internet.
"""
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

PASTA = Path(__file__).resolve().parent


def hash_do_selo(s):
    em = datetime.fromisoformat(s["sealed_at"].replace("Z", "+00:00")).astimezone(timezone.utc)
    texto = "|".join([s["prev_hash"], str(s["seq"]), s["report_id"], str(s["revision"]),
                      s["content_sha256"], s["pdf_sha256"], em.strftime("%Y-%m-%dT%H:%M:%S.%fZ")])
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()


def main():
    selos = sorted(json.loads((PASTA / "dados" / "report_seals.json").read_text("utf-8")), key=lambda s: s["seq"])
    pdfs = {p["report_id"]: p for p in json.loads((PASTA / "dados" / "report_pdfs.json").read_text("utf-8"))}
    anterior, problemas = "0" * 64, 0
    for numero, s in enumerate(selos, start=1):
        erros = []
        if s["seq"] != numero:
            erros.append("falta o selo anterior")
        if s["prev_hash"] != anterior:
            erros.append("corrente quebrada")
        if hash_do_selo(s) != s["seal_hash"]:
            erros.append("selo alterado")
        arquivo = PASTA / "pdfs" / (s["report_id"] + ".pdf")
        if not arquivo.exists():
            erros.append("PDF ausente")
        elif hashlib.sha256(arquivo.read_bytes()).hexdigest() != s["pdf_sha256"]:
            erros.append("PDF alterado")
        if pdfs.get(s["report_id"], {}).get("sha256") != s["pdf_sha256"]:
            erros.append("registro do PDF diferente do selo")
        print(f"Selo {s['seq']}: " + ("confere" if not erros else "NAO CONFERE (" + ", ".join(erros) + ")"))
        problemas += bool(erros)
        anterior = s["seal_hash"]
    print()
    print(f"{len(selos)} selos conferidos, {problemas} com problema.")


if __name__ == "__main__":
    main()
'''

LEIA_ME = """ACERVO EXPORTADO DO AXOS RELATÓRIOS
Empresa: {empresa}
Exportado em: {quando} (UTC)

O que tem nesta pasta:
- dados/: cada tabela da empresa em JSON (laudos, revisões, obras, contratantes, equipe, certificados,
  aparelhos, calibrações, procedimentos, selos, validações do contratante, conferências e trilha de auditoria).
- pdfs/: o PDF oficial de cada laudo emitido. O nome do arquivo é o código do laudo (campo id).
- anexos/: fotos e anexos de campo, separados pelo código do laudo.
- documentos/: certificados de calibração, procedimentos e evidências de validação do contratante.
- conferir_corrente.py: programa que confere, sem internet, a corrente de selos e o SHA-256 de cada PDF.

Arquivos que não puderam ser baixados ficam listados em arquivos_ausentes.txt.
"""


def exportar_acervo(sb: Any, tenant_id: str, destino: Path) -> int:
    """Grava o ZIP do acervo em `destino` e devolve quantos arquivos foram incluídos."""
    empresa = (sb.table("tenants").select("*").eq("id", tenant_id).execute().data or [{}])[0]
    dados = {t: _todas(lambda t=t: sb.table(t).select("*").eq("tenant_id", tenant_id)) for t in TABELAS_ACERVO}
    ausentes: list[str] = []
    total = 0
    with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("dados/tenants.json", json.dumps([empresa], ensure_ascii=False, indent=1, default=str))
        for tabela, linhas in dados.items():
            z.writestr(f"dados/{tabela}.json", json.dumps(linhas, ensure_ascii=False, indent=1, default=str))

        def incluir(bucket: str, caminho: str | None, nome: str) -> None:
            nonlocal total
            conteudo = _baixar(sb, bucket, caminho)
            if conteudo is None:
                ausentes.append(f"{bucket}/{caminho}")
                return
            z.writestr(nome, conteudo)
            total += 1

        for p in dados["report_pdfs"]:
            incluir("report-pdfs", p["storage_path"], f"pdfs/{p['report_id']}.pdf")
        for a in dados["report_attachments"]:
            incluir("report-files", a["storage_path"], f"anexos/{a['report_id']}/{Path(a['storage_path']).name}")
        documentos = ([c.get("file_path") for c in dados["instrument_calibrations"]]
                      + [p.get("file_path") for p in dados["procedures"]]
                      + [v.get("evidence_path") for v in dados["report_client_validations"]])
        for caminho in sorted({c for c in documentos if c}):
            incluir("documentos-empresa", caminho, f"documentos/{caminho.split('/', 1)[-1]}")
        if empresa.get("logo_path"):
            incluir("tenant-assets", empresa["logo_path"], f"documentos/logo{_extensao(empresa['logo_path'])}")

        z.writestr("conferir_corrente.py", PROGRAMA_CONFERENCIA)
        z.writestr("LEIA-ME.txt", LEIA_ME.format(empresa=empresa.get("legal_name") or "",
                                                 quando=datetime.now(timezone.utc).strftime("%d/%m/%Y %H:%M")))
        if ausentes:
            z.writestr("arquivos_ausentes.txt", "\n".join(ausentes))
    return total


# ─────────────────────────────────────────────────────────
# Conferência de integridade na hora
# ─────────────────────────────────────────────────────────

def conferir_integridade(sb: Any, tenant_id: str, user_id: str) -> dict[str, Any]:
    pdfs = _todas(lambda: sb.table("report_pdfs").select("report_id, storage_path, sha256").eq("tenant_id", tenant_id))
    problemas = []
    for p in pdfs:
        conteudo = _baixar(sb, "report-pdfs", p["storage_path"])
        if conteudo is None:
            problemas.append({"report_id": p["report_id"], "problema": "arquivo_pdf_ausente"})
        elif sha256_hex(conteudo) != p["sha256"]:
            problemas.append({"report_id": p["report_id"], "problema": "arquivo_pdf_alterado"})
    resultado = sb.rpc("registrar_conferencia_integridade", {
        "p_tenant": tenant_id, "p_usuario": user_id, "p_arquivos": len(pdfs), "p_problemas_arquivos": problemas,
    }).execute().data
    return resultado[0] if isinstance(resultado, list) else resultado


# ─────────────────────────────────────────────────────────
# Rotas
# ─────────────────────────────────────────────────────────

def _so_revisor(current_user: Any) -> None:
    if not current_user.is_reviewer:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Só o supervisor e o administrador geram pacotes.")


def _so_admin(current_user: Any) -> None:
    if not current_user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Só o administrador faz esta operação.")


async def _uma_por_vez(chave: str, segundos: int) -> None:
    """Evita repetir operação pesada em seguida (se o Redis falhar, segue)."""
    try:
        redis = await get_redis()
        if not await redis.set(f"axos:{chave}", "1", ex=segundos, nx=True):
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Já foi feito há pouco. Aguarde alguns minutos e tente de novo.")
    except (RedisError, OSError) as erro:
        logger.warning("Controle de repetição indisponível: %s", type(erro).__name__)


def _zip(nome: str, conteudo: bytes) -> Response:
    return Response(content=conteudo, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{nome}"', "Cache-Control": "no-store"})


@router.get("/laudo/{report_id}/pacote", summary="Pacote de auditoria de um laudo (toda a cadeia num ZIP)")
async def pacote_do_laudo(report_id: str, current_user: CurrentUserDep, token: Annotated[str, Depends(get_user_token)]) -> Response:
    _so_revisor(current_user)
    visivel = await run_in_threadpool(lambda: _supabase_usuario(token).table("reports").select("id")
                                      .eq("id", report_id).eq("tenant_id", current_user.tenant_id).execute().data)
    if not visivel:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Laudo não encontrado")
    nome, conteudo = await run_in_threadpool(montar_pacote_laudo, _supabase_admin(), current_user.tenant_id, report_id)
    return _zip(nome, conteudo)


@router.get("/fornecedor", summary="Pacote do fornecedor: inspetores, certificados, aparelhos e calibrações")
async def pacote_do_fornecedor(current_user: CurrentUserDep) -> Response:
    _so_revisor(current_user)
    nome, conteudo = await run_in_threadpool(montar_pacote_fornecedor, _supabase_admin(), current_user.tenant_id)
    return _zip(nome, conteudo)


@router.get("/exportar", summary="Exporta todo o acervo da empresa (dados e arquivos) num ZIP")
async def exportar(current_user: CurrentUserDep, tarefas: BackgroundTasks) -> FileResponse:
    _so_admin(current_user)
    await _uma_por_vez(f"acervo:{current_user.tenant_id}", 600)
    descritor, caminho = tempfile.mkstemp(prefix="acervo-", suffix=".zip")
    os.close(descritor)
    arquivo = Path(caminho)
    try:
        await run_in_threadpool(exportar_acervo, _supabase_admin(), current_user.tenant_id, arquivo)
    except Exception:
        arquivo.unlink(missing_ok=True)
        raise
    tarefas.add_task(arquivo.unlink, missing_ok=True)
    return FileResponse(arquivo, media_type="application/zip", filename=f"acervo-axos-{date.today().isoformat()}.zip",
                        headers={"Cache-Control": "no-store"})


@router.post("/conferir", summary="Confere agora os códigos, a corrente de selos e os arquivos dos PDFs")
async def conferir(current_user: CurrentUserDep) -> dict[str, Any]:
    _so_admin(current_user)
    await _uma_por_vez(f"conferencia:{current_user.tenant_id}", 120)
    return await run_in_threadpool(conferir_integridade, _supabase_admin(), current_user.tenant_id, current_user.user_id)


# ─────────────────────────────────────────────────────────
# Data book da obra (migração 0020)
# ─────────────────────────────────────────────────────────

def gerar_data_book_oficial(sb: Any, tenant_id: str, site_id: str, user_id: str, idioma: str) -> dict[str, Any]:
    """Gera e guarda o data book do encerramento atual da obra. Repetir devolve o já guardado."""
    obra = (sb.table("sites").select("situation, concluded_at").eq("id", site_id).eq("tenant_id", tenant_id)
            .execute().data or [None])[0]
    if not obra:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Obra não encontrada")
    if obra.get("situation") != "concluded" or not obra.get("concluded_at"):
        raise HTTPException(status.HTTP_409_CONFLICT, "O data book oficial só é gerado com a obra concluída.")
    versoes = (sb.table("site_databooks").select("version, concluded_at, sha256, language, reports_count, generated_at")
               .eq("tenant_id", tenant_id).eq("site_id", site_id).order("version").execute().data or [])
    concluida = datetime.fromisoformat(str(obra["concluded_at"]).replace("Z", "+00:00"))
    for v in versoes:
        if datetime.fromisoformat(str(v["concluded_at"]).replace("Z", "+00:00")) == concluida:
            return {"status": "ja_existe", **v}

    versao = (versoes[-1]["version"] if versoes else 0) + 1
    try:
        db = montar_data_book(sb, tenant_id, site_id, idioma, previa=False,
                              gerado_por=_nomes(sb, tenant_id, [user_id]).get(user_id, ""), versao=versao)
    except ErroDataBook as erro:
        raise HTTPException(status.HTTP_409_CONFLICT, str(erro)) from erro
    caminho = f"{tenant_id}/{site_id}/v{versao}.zip"
    sb.storage.from_("databooks").upload(caminho, db["zip"], {"content-type": "application/zip", "upsert": "false"})
    linha = {"tenant_id": tenant_id, "site_id": site_id, "version": versao, "concluded_at": obra["concluded_at"],
             "language": idioma, "storage_path": caminho, "sha256": db["sha256"], "reports_count": db["laudos"],
             "generated_by": user_id}
    sb.table("site_databooks").insert(linha).execute()
    return {"status": "gerado", "version": versao, "sha256": db["sha256"], "reports_count": db["laudos"], "language": idioma}


def baixar_data_book(sb: Any, tenant_id: str, site_id: str, versao: int) -> tuple[str, bytes]:
    reg = (sb.table("site_databooks").select("storage_path, sha256").eq("tenant_id", tenant_id).eq("site_id", site_id)
           .eq("version", versao).execute().data or [None])[0]
    if not reg:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Data book não encontrado")
    arquivo = _baixar(sb, "databooks", reg["storage_path"])
    if arquivo is None or sha256_hex(arquivo) != reg["sha256"]:
        raise HTTPException(status.HTTP_409_CONFLICT, "O arquivo do data book não confere com o SHA-256 registrado.")
    obra = (sb.table("sites").select("name").eq("id", site_id).eq("tenant_id", tenant_id).execute().data or [{}])[0]
    return f"{_nome_arquivo('data-book-' + str(obra.get('name') or ''))}-v{versao}.zip", arquivo


async def _obra_visivel(token: str, tenant_id: str, site_id: str) -> None:
    visivel = await run_in_threadpool(lambda: _supabase_usuario(token).table("sites").select("id")
                                      .eq("id", site_id).eq("tenant_id", tenant_id).execute().data)
    if not visivel:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Obra não encontrada")


def _idioma(idioma: str) -> str:
    return idioma if idioma in ("pt", "en", "es") else "pt"


@router.get("/obra/{site_id}/databook/previa", summary="Prévia do data book da obra (não é guardada)")
async def previa_data_book(site_id: str, current_user: CurrentUserDep, token: Annotated[str, Depends(get_user_token)],
                           idioma: str = "pt") -> Response:
    _so_revisor(current_user)
    await _obra_visivel(token, current_user.tenant_id, site_id)
    await _uma_por_vez(f"databook:{current_user.tenant_id}:{site_id}", 30)
    sb = _supabase_admin()
    try:
        db = await run_in_threadpool(lambda: montar_data_book(
            sb, current_user.tenant_id, site_id, _idioma(idioma), previa=True,
            gerado_por=_nomes(sb, current_user.tenant_id, [current_user.user_id]).get(current_user.user_id, "")))
    except ErroDataBook as erro:
        raise HTTPException(status.HTTP_409_CONFLICT, str(erro)) from erro
    return _zip(db["nome"], db["zip"])


@router.post("/obra/{site_id}/databook", summary="Gera e guarda o data book oficial da obra concluída")
async def oficial_data_book(site_id: str, current_user: CurrentUserDep, token: Annotated[str, Depends(get_user_token)],
                            idioma: str = "pt") -> dict[str, Any]:
    _so_revisor(current_user)
    await _obra_visivel(token, current_user.tenant_id, site_id)
    await _uma_por_vez(f"databook-oficial:{current_user.tenant_id}:{site_id}", 30)
    return await run_in_threadpool(gerar_data_book_oficial, _supabase_admin(), current_user.tenant_id, site_id,
                                   current_user.user_id, _idioma(idioma))


@router.get("/obra/{site_id}/databook/{versao}", summary="Baixa uma versão guardada do data book da obra")
async def baixar_data_book_rota(site_id: str, versao: int, current_user: CurrentUserDep,
                                token: Annotated[str, Depends(get_user_token)]) -> Response:
    _so_revisor(current_user)
    await _obra_visivel(token, current_user.tenant_id, site_id)
    nome, conteudo = await run_in_threadpool(baixar_data_book, _supabase_admin(), current_user.tenant_id, site_id, versao)
    return _zip(nome, conteudo)
