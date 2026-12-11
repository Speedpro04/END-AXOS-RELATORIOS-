"""Pacotes, exportação do acervo e conferência de integridade (Fases 3 a 5 da Portaria 62)."""
import hashlib
import io
import json
import subprocess
import sys
import zipfile
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import CurrentUser, get_current_user
from app.main import app
from app.routers import acervo

T = "tenant-1"
OUTRA = "tenant-2"


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


class Consulta:
    def __init__(self, banco, tabela):
        self.linhas = list(banco.get(tabela, []))
        self.inicio, self.fim = 0, None

    def select(self, *_):
        return self

    def eq(self, coluna, valor):
        self.linhas = [l for l in self.linhas if l.get(coluna) == valor]
        return self

    def in_(self, coluna, valores):
        self.linhas = [l for l in self.linhas if l.get(coluna) in valores]
        return self

    def order(self, coluna, desc=False):
        self.linhas.sort(key=lambda l: str(l.get(coluna) or ""), reverse=desc)
        return self

    def range(self, inicio, fim):
        self.inicio, self.fim = inicio, fim
        return self

    def execute(self):
        fim = None if self.fim is None else self.fim + 1
        return type("R", (), {"data": self.linhas[self.inicio:fim]})()


class Arquivos:
    def __init__(self, arquivos, bucket):
        self.arquivos, self.bucket = arquivos, bucket

    def download(self, caminho):
        chave = f"{self.bucket}/{caminho}"
        if chave not in self.arquivos:
            raise RuntimeError("não existe")
        return self.arquivos[chave]


class Fake:
    def __init__(self, banco, arquivos):
        self.banco, self.arquivos, self.chamadas = banco, arquivos, []
        self.storage = type("S", (), {"from_": lambda _s, b: Arquivos(self.arquivos, b)})()

    def table(self, nome):
        return Consulta(self.banco, nome)

    def rpc(self, nome, params):
        self.chamadas.append((nome, params))
        if nome == "selo_do_laudo":
            dados = [{"seq": s["seq"], "confere": True} for s in self.banco["report_seals"] if s["report_id"] == params["p_report"]]
        else:
            dados = [{"ok": not params["p_problemas_arquivos"], "files_checked": params["p_arquivos"], "problems": params["p_problemas_arquivos"]}]
        return type("R", (), {"execute": lambda _s: type("X", (), {"data": dados})()})()


PDF0, PDF1, FOTO, CAL, PROC, EVID = b"%PDF rev0", b"%PDF rev1", b"foto", b"calibracao", b"procedimento", b"evidencia"


@pytest.fixture
def sb():
    laudo = {"tenant_id": T, "document_id": "doc-1", "template_id": "tpl-ut", "inspector_id": "ins-1",
             "work_order_id": "os-1", "qualification_id": "q-1", "procedure_id": "p-1", "equipment_tag": "V-101",
             "inspection_date": "2026-12-01", "report_number": "END-UT-2026-001",
             "header_snapshot": {"legal_name": "Empresa Teste"},
             "client_snapshot": {"instruments": [{"name": "Epoch", "patrimonio": "PAT 1", "serial_number": "SN1",
                                                  "laboratorio": "Lab", "calibration_certificate": "CAL-1",
                                                  "calibration_valid_until": "2027-06-01"}]}}
    banco = {
        "tenants": [{"id": T, "legal_name": "Empresa Teste", "trade_name": "Teste", "cnpj": "11.222.333/0001-44", "logo_path": None}],
        "reports": [
            {**laudo, "id": "r0", "revision": 0, "status": "superseded", "issued_at": "2026-12-02T10:00:00+00:00"},
            {**laudo, "id": "r1", "revision": 1, "status": "issued", "issued_at": "2026-12-05T10:00:00+00:00",
             "revision_type": "erro_formal", "revision_reason": "Corrigir a TAG"},
            {**laudo, "id": "x1", "tenant_id": OUTRA, "document_id": "doc-1", "revision": 2, "status": "issued"},
        ],
        "report_pdfs": [
            {"tenant_id": T, "report_id": "r0", "storage_path": "T/r0.pdf", "sha256": sha(PDF0)},
            {"tenant_id": T, "report_id": "r1", "storage_path": "T/r1.pdf", "sha256": sha(PDF1)},
        ],
        "report_seals": [{"tenant_id": T, "report_id": "r0", "seq": 1}, {"tenant_id": T, "report_id": "r1", "seq": 2}],
        "report_attachments": [
            {"id": "a1", "tenant_id": T, "report_id": "r1", "kind": "photo", "storage_path": "T/r1/f1.jpg", "sha256": sha(FOTO), "caption": "Solda 1"},
            {"id": "a2", "tenant_id": T, "report_id": "r1", "kind": "photo", "storage_path": "T/r1/f2.jpg", "sha256": "0" * 64, "caption": "Trocada"},
        ],
        "report_client_validations": [{"id": "v1", "tenant_id": T, "report_id": "r1", "plh_name": "Eng. Cliente",
                                       "validated_on": "2026-12-06", "evidence_path": "T/validacoes/e.pdf",
                                       "evidence_sha256": sha(EVID), "created_by": "sup-1"}],
        "report_templates": [{"id": "tpl-ut", "method": "UT"}],
        "work_orders": [{"id": "os-1", "tenant_id": T, "code": "OS-9", "site_id": "s-1", "client_id": "c-1"}],
        "sites": [{"id": "s-1", "tenant_id": T, "name": "Usina", "contract_ref": "CT-1"}],
        "clients": [{"id": "c-1", "tenant_id": T, "legal_name": "Cliente SA", "cnpj": "99.888.777/0001-66"}],
        "qualifications": [
            {"id": "q-0", "tenant_id": T, "user_id": "ins-1", "method": "UT", "level": 1, "cert_number": "VELHO", "issuer": "SNQC", "valid_until": "2025-01-01"},
            {"id": "q-1", "tenant_id": T, "user_id": "ins-1", "method": "UT", "level": 2, "cert_number": "UT-123", "issuer": "SNQC", "valid_until": "2099-01-01"},
        ],
        "procedures": [{"id": "p-1", "tenant_id": T, "code": "PR-UT", "title": "Ultrassom", "revision": "3", "file_path": "T/procedimentos/p.pdf"}],
        "instruments": [
            {"id": "i-1", "tenant_id": T, "name": "Epoch", "patrimonio": "PAT 1", "methods": ["UT"], "situacao": "em_uso"},
            {"id": "i-2", "tenant_id": T, "name": "Velho", "patrimonio": "PAT 2", "methods": ["UT"], "situacao": "fora_de_uso"},
        ],
        "instrument_calibrations": [
            {"tenant_id": T, "instrument_id": "i-1", "laboratorio": "Lab", "certificate_number": "CAL-1",
             "calibrated_on": "2026-06-01", "valid_until": "2027-06-01", "file_path": "T/calibracoes/c.pdf"},
        ],
        "profiles": [
            {"id": "ins-1", "tenant_id": T, "full_name": "Ana Inspetora", "role": "inspector", "can_inspect": True, "active": True},
            {"id": "ins-2", "tenant_id": T, "full_name": "Saiu", "role": "inspector", "can_inspect": True, "active": False},
            {"id": "sup-1", "tenant_id": T, "full_name": "Rui Supervisor", "role": "supervisor", "can_inspect": False, "active": True},
        ],
        "vision_exams": [{"tenant_id": T, "user_id": "ins-1", "valid_until": "2027-03-01"}],
        "audit_log": [{"tenant_id": T, "at": "2026-12-05T10:00:00+00:00", "actor_id": "sup-1", "action": "update", "entity": "reports", "entity_id": "r1"}],
    }
    arquivos = {
        "report-pdfs/T/r0.pdf": PDF0, "report-pdfs/T/r1.pdf": PDF1,
        "report-files/T/r1/f1.jpg": FOTO, "report-files/T/r1/f2.jpg": b"foto trocada",
        "documentos-empresa/T/calibracoes/c.pdf": CAL, "documentos-empresa/T/procedimentos/p.pdf": PROC,
        "documentos-empresa/T/validacoes/e.pdf": EVID,
    }
    return Fake(banco, arquivos)


def _zip(conteudo: bytes) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BytesIO(conteudo))


def test_pacote_do_laudo_traz_toda_a_cadeia(sb):
    nome, conteudo = acervo.montar_pacote_laudo(sb, T, "r1")
    z = _zip(conteudo)
    nomes = z.namelist()
    assert nome == "pacote-auditoria-END-UT-2026-001-V-101.zip"
    assert z.read("laudo/END-UT-2026-001-rev0-V-101.pdf") == PDF0 and z.read("laudo/END-UT-2026-001-rev1-V-101.pdf") == PDF1
    assert z.read("aparelhos/PAT-1-calibracao-CAL-1.pdf") == CAL
    assert z.read("procedimento/PR-UT-rev3.pdf") == PROC
    assert z.read("validacao-contratante/2026-12-06-Eng.-Cliente.pdf") == EVID
    assert "anexos/001-Solda-1.jpg" in nomes
    # foto que não confere com o SHA-256 registrado não entra
    assert not any("Trocada" in n for n in nomes)
    indice = z.read("indice.html").decode()
    for texto in ("Corrigir a TAG", "UT-123", "Usina", "Cliente SA", "OS-9", "Eng. Cliente", "Rui Supervisor", "nº 2", "confere"):
        assert texto in indice
    # laudo de outra empresa com o mesmo documento não aparece
    assert "x1" not in z.read("dados.json").decode()


def test_pacote_de_laudo_de_outra_empresa_nao_existe(sb):
    with pytest.raises(acervo.HTTPException) as erro:
        acervo.montar_pacote_laudo(sb, OUTRA, "r1")
    assert erro.value.status_code == 404


def test_pacote_do_fornecedor(sb):
    html_gerado = {}

    def renderizar(html):
        html_gerado["html"] = html
        return b"%PDF fornecedor"

    nome, conteudo = acervo.montar_pacote_fornecedor(sb, T, renderizar)
    z = _zip(conteudo)
    assert z.read("pacote-do-fornecedor.pdf") == b"%PDF fornecedor"
    assert z.read("calibracoes/PAT-1-CAL-1.pdf") == CAL
    html = html_gerado["html"]
    assert "Ana Inspetora" in html and "UT-123" in html and "01/03/2027" in html
    assert "VELHO" not in html       # só o certificado mais novo de cada método
    assert "Saiu" not in html        # pessoa inativa não entra
    assert "Rui Supervisor" not in html  # quem não inspeciona não entra
    assert "Velho" not in html       # aparelho fora de uso não entra


def test_conferencia_acusa_pdf_trocado(sb):
    sb.arquivos["report-pdfs/T/r0.pdf"] = b"%PDF adulterado"
    del sb.arquivos["report-pdfs/T/r1.pdf"]
    resultado = acervo.conferir_integridade(sb, T, "adm-1")
    nome, params = sb.chamadas[-1]
    assert nome == "registrar_conferencia_integridade" and params["p_arquivos"] == 2 and params["p_usuario"] == "adm-1"
    assert {"report_id": "r0", "problema": "arquivo_pdf_alterado"} in params["p_problemas_arquivos"]
    assert {"report_id": "r1", "problema": "arquivo_pdf_ausente"} in params["p_problemas_arquivos"]
    assert resultado["ok"] is False


def test_exportacao_do_acervo(sb, tmp_path):
    destino = tmp_path / "acervo.zip"
    total = acervo.exportar_acervo(sb, T, destino)
    z = zipfile.ZipFile(destino)
    nomes = z.namelist()
    assert {"LEIA-ME.txt", "conferir_corrente.py", "dados/reports.json", "pdfs/r0.pdf", "anexos/r1/f1.jpg",
            "documentos/calibracoes/c.pdf", "documentos/validacoes/e.pdf"} <= set(nomes)
    assert all(l["tenant_id"] == T for l in json.loads(z.read("dados/reports.json")))
    assert total == 7  # 2 PDFs, 2 anexos e 3 documentos


def test_programa_de_conferencia_refaz_o_selo_do_banco(tmp_path):
    """Mesmo código que o banco calculou (private.hash_do_selo) para este exemplo."""
    escopo: dict = {"__file__": "conferir_corrente.py"}
    exec(acervo.PROGRAMA_CONFERENCIA, escopo)
    selo = {"prev_hash": "0" * 64, "seq": 1, "report_id": "11111111-2222-3333-4444-555555555555", "revision": 0,
            "content_sha256": "a" * 64, "pdf_sha256": "b" * 64, "sealed_at": "2026-12-09T14:03:01.12+00:00"}
    assert escopo["hash_do_selo"](selo) == "9d177f509f876c379f2a47841e84e93b0677198cd5d5d62f9aa130609162f757"


def test_programa_de_conferencia_acusa_pdf_alterado(tmp_path):
    escopo: dict = {"__file__": "conferir_corrente.py"}
    exec(acervo.PROGRAMA_CONFERENCIA, escopo)
    (tmp_path / "dados").mkdir()
    (tmp_path / "pdfs").mkdir()
    selos, pdfs, anterior = [], [], "0" * 64
    for n, conteudo in enumerate([b"um", b"dois"], start=1):
        s = {"prev_hash": anterior, "seq": n, "report_id": f"r{n}", "revision": 0, "content_sha256": "c" * 64,
             "pdf_sha256": sha(conteudo), "sealed_at": f"2026-12-0{n}T10:00:00+00:00"}
        s["seal_hash"] = anterior = escopo["hash_do_selo"](s)
        selos.append(s)
        pdfs.append({"report_id": f"r{n}", "sha256": sha(conteudo)})
        (tmp_path / "pdfs" / f"r{n}.pdf").write_bytes(conteudo)
    (tmp_path / "pdfs" / "r2.pdf").write_bytes(b"alterado")
    (tmp_path / "dados" / "report_seals.json").write_text(json.dumps(selos), "utf-8")
    (tmp_path / "dados" / "report_pdfs.json").write_text(json.dumps(pdfs), "utf-8")
    (tmp_path / "conferir_corrente.py").write_text(acervo.PROGRAMA_CONFERENCIA, "utf-8")
    saida = subprocess.run([sys.executable, str(tmp_path / "conferir_corrente.py")], capture_output=True, text=True, check=True).stdout
    assert "Selo 1: confere" in saida
    assert "Selo 2: NAO CONFERE (PDF alterado)" in saida


# ── Rotas: quem pode o quê ──

def _usuario(papel):
    return CurrentUser(user_id="u-1", tenant_id=T, role=papel, can_inspect=papel == "inspector")


@pytest.fixture
def cliente(sb):
    with patch("app.main.ping_redis", new_callable=AsyncMock, return_value=True), \
         patch("app.main.close_redis", new_callable=AsyncMock), \
         patch.object(acervo, "_supabase_admin", lambda: sb), \
         patch.object(acervo, "_uma_por_vez", new=AsyncMock(return_value=None)), \
         patch.object(acervo, "renderizar_pdf", lambda html: b"%PDF"):
        yield
    app.dependency_overrides.clear()


async def _pedir(papel, metodo, caminho):
    app.dependency_overrides[get_current_user] = lambda: _usuario(papel)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        return await c.request(metodo, caminho, headers={"Authorization": "Bearer x"})


@pytest.mark.asyncio
async def test_inspetor_nao_gera_pacote_do_fornecedor(cliente):
    assert (await _pedir("inspector", "GET", "/api/acervo/fornecedor")).status_code == 403


@pytest.mark.asyncio
async def test_supervisor_nao_exporta_nem_confere(cliente):
    assert (await _pedir("supervisor", "GET", "/api/acervo/exportar")).status_code == 403
    assert (await _pedir("supervisor", "POST", "/api/acervo/conferir")).status_code == 403


@pytest.mark.asyncio
async def test_administrador_exporta_o_acervo(cliente):
    r = await _pedir("admin", "GET", "/api/acervo/exportar")
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    assert "LEIA-ME.txt" in _zip(r.content).namelist()


@pytest.mark.asyncio
async def test_administrador_confere_na_hora(cliente):
    r = await _pedir("admin", "POST", "/api/acervo/conferir")
    assert r.status_code == 200 and r.json()["ok"] is True and r.json()["files_checked"] == 2
