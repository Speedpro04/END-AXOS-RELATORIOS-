"""Data book da obra: capa, índice, PDFs oficiais juntos e guardados no encerramento (migração 0020)."""
import hashlib
import io
import zipfile

import pytest
from fastapi import HTTPException
from pypdf import PdfReader, PdfWriter

from app.pdf import databook
from app.pdf.databook import ErroDataBook, montar_data_book
from app.routers import acervo
from tests.test_acervo import Consulta

T = "tenant-1"


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def pdf(paginas: int) -> bytes:
    w = PdfWriter()
    for _ in range(paginas):
        w.add_blank_page(width=595, height=842)
    saida = io.BytesIO()
    w.write(saida)
    return saida.getvalue()


class Arquivos:
    def __init__(self, arquivos, bucket):
        self.arquivos, self.bucket = arquivos, bucket

    def download(self, caminho):
        chave = f"{self.bucket}/{caminho}"
        if chave not in self.arquivos:
            raise RuntimeError("não existe")
        return self.arquivos[chave]

    def upload(self, caminho, dados, _opcoes=None):
        self.arquivos[f"{self.bucket}/{caminho}"] = dados


class Tabela(Consulta):
    def __init__(self, banco, nome):
        super().__init__(banco, nome)
        self.banco, self.nome = banco, nome

    def insert(self, linha):
        self.banco.setdefault(self.nome, []).append(linha)
        return self


class Fake:
    def __init__(self, banco, arquivos):
        self.banco, self.arquivos = banco, arquivos
        self.storage = type("S", (), {"from_": lambda _s, b: Arquivos(self.arquivos, b)})()

    def table(self, nome):
        return Tabela(self.banco, nome)


PDF_A, PDF_B = pdf(2), pdf(3)
HTMLS: list[str] = []


def frente(html: str) -> bytes:
    """Capa e índice: 2 páginas, como o WeasyPrint faria com poucos laudos."""
    HTMLS.append(html)
    return pdf(2)


@pytest.fixture
def sb():
    HTMLS.clear()
    base = {"tenant_id": T, "template_id": "tpl-ut", "technical_data": {"veredito": "A"}, "administrative_data": {}}
    banco = {
        "tenants": [{"id": T, "legal_name": "Empresa Teste", "trade_name": "Teste", "cnpj": "11.222.333/0001-81", "logo_path": None}],
        "sites": [{"id": "s-1", "tenant_id": T, "client_id": "c-1", "name": "Plataforma B52", "address": "Rua A",
                   "city": "Macaé", "uf": "RJ", "contract_ref": "CT-1", "situation": "active", "concluded_at": None}],
        "clients": [{"id": "c-1", "tenant_id": T, "legal_name": "Crozariol Oil", "cnpj": "11.222.333/0001-81"}],
        "work_orders": [{"id": "os-1", "tenant_id": T, "site_id": "s-1"}, {"id": "os-x", "tenant_id": T, "site_id": "outra"}],
        "reports": [
            {**base, "id": "r1", "work_order_id": "os-1", "revision": 0, "status": "issued", "report_number": "END-UT-2026-002",
             "equipment_tag": "V-2", "inspection_date": "2026-12-03"},
            {**base, "id": "r2", "work_order_id": "os-1", "revision": 1, "status": "issued", "report_number": "END-UT-2026-001",
             "equipment_tag": "V-1", "inspection_date": "2026-12-01", "technical_data": {"veredito": "R"}},
            {**base, "id": "r3", "work_order_id": "os-1", "revision": 0, "status": "cancelled", "report_number": "END-UT-2026-003",
             "inspection_date": "2026-12-04", "cancelled_at": "2026-12-05T10:00:00+00:00"},
            {**base, "id": "r4", "work_order_id": "os-1", "revision": 0, "status": "superseded", "report_number": "END-UT-2026-001"},
            {**base, "id": "r5", "work_order_id": "os-1", "revision": 0, "status": "draft", "report_number": None},
            {**base, "id": "r6", "work_order_id": "os-x", "revision": 0, "status": "issued", "report_number": "OUTRA-OBRA"},
        ],
        "report_templates": [{"id": "tpl-ut", "method": "UT"}],
        "report_pdfs": [
            {"tenant_id": T, "report_id": "r1", "storage_path": "T/r1.pdf", "sha256": sha(PDF_B)},
            {"tenant_id": T, "report_id": "r2", "storage_path": "T/r2.pdf", "sha256": sha(PDF_A)},
        ],
        "profiles": [{"id": "sup-1", "tenant_id": T, "full_name": "Supervisor Um"}],
        "site_databooks": [],
    }
    arquivos = {"report-pdfs/T/r1.pdf": PDF_B, "report-pdfs/T/r2.pdf": PDF_A}
    return Fake(banco, arquivos)


def test_previa_junta_capa_indice_e_laudos_emitidos(sb):
    db = montar_data_book(sb, T, "s-1", "pt", previa=True, gerado_por="Supervisor Um", renderizar=frente)
    z = zipfile.ZipFile(io.BytesIO(db["zip"]))
    nomes = sorted(z.namelist())
    assert nomes == ["data-book-Plataforma-B52-previa.pdf", "laudos/END-UT-2026-001-rev1-V-1.pdf", "laudos/END-UT-2026-002-rev0-V-2.pdf"]
    # Os originais saem intactos: o SHA-256 confere com o registrado na emissão
    assert sha(z.read("laudos/END-UT-2026-001-rev1-V-1.pdf")) == sha(PDF_A)
    # PDF único: 2 da frente + 2 do laudo de 01/12 + 3 do de 03/12
    assert len(PdfReader(io.BytesIO(z.read("data-book-Plataforma-B52-previa.pdf"))).pages) == 7
    assert db["laudos"] == 2 and db["sha256"] == sha(db["zip"])
    html = HTMLS[-1]
    assert "PRÉVIA" in html and "Crozariol Oil" in html and "Macaé / RJ" in html
    # Ordem pela data do ensaio e página onde começa cada laudo
    assert html.index("END-UT-2026-001") < html.index("END-UT-2026-002")
    assert "<td class='num'>3</td>" in html and "<td class='num'>5</td>" in html
    assert "Reprovado" in html and "Aprovado" in html
    # Cancelado só na lista própria; substituído, rascunho e outra obra ficam de fora
    assert "Laudos cancelados" in html and "END-UT-2026-003" in html
    assert "OUTRA-OBRA" not in html


def test_capa_no_idioma_escolhido(sb):
    montar_data_book(sb, T, "s-1", "en", previa=True, gerado_por="Supervisor Um", renderizar=frente)
    html = HTMLS[-1]
    assert "Project data book" in html and "PREVIEW" in html and 'lang="en"' in html
    assert "Ultrasonic" in html  # nome do método pelo dicionário de termos
    assert "2026-12-01" in html  # data em ano-mês-dia no inglês


def test_pdf_trocado_ou_ausente(sb):
    sb.arquivos["report-pdfs/T/r1.pdf"] = b"%PDF adulterado"
    with pytest.raises(ErroDataBook, match="não confere"):
        montar_data_book(sb, T, "s-1", "pt", previa=True, gerado_por="", renderizar=frente)
    sb.banco["report_pdfs"] = [p for p in sb.banco["report_pdfs"] if p["report_id"] != "r1"]
    # Prévia segue sem o laudo e avisa no índice; o oficial não sai sem todos os PDFs
    db = montar_data_book(sb, T, "s-1", "pt", previa=True, gerado_por="", renderizar=frente)
    assert db["laudos"] == 1 and "ainda não gerado" in HTMLS[-1]
    with pytest.raises(ErroDataBook, match="ainda não tem PDF oficial"):
        montar_data_book(sb, T, "s-1", "pt", previa=False, gerado_por="", renderizar=frente)


def test_oficial_so_com_obra_concluida_e_uma_vez_por_encerramento(sb, monkeypatch):
    monkeypatch.setattr(databook, "renderizar_pdf", frente)
    monkeypatch.setattr(acervo, "montar_data_book",
                        lambda *a, **k: montar_data_book(*a, **{**k, "renderizar": frente}))
    with pytest.raises(HTTPException) as erro:
        acervo.gerar_data_book_oficial(sb, T, "s-1", "sup-1", "pt")
    assert erro.value.status_code == 409

    sb.banco["sites"][0].update(situation="concluded", concluded_at="2026-12-10T20:00:00+00:00")
    r = acervo.gerar_data_book_oficial(sb, T, "s-1", "sup-1", "pt")
    assert r["status"] == "gerado" and r["version"] == 1
    linha = sb.banco["site_databooks"][0]
    assert linha["storage_path"] == f"{T}/s-1/v1.zip" and linha["reports_count"] == 2 and linha["generated_by"] == "sup-1"
    assert sha(sb.arquivos[f"databooks/{T}/s-1/v1.zip"]) == linha["sha256"]
    assert "Supervisor Um" in HTMLS[-1] and "PRÉVIA" not in HTMLS[-1]

    # Repetir no mesmo encerramento devolve o guardado
    assert acervo.gerar_data_book_oficial(sb, T, "s-1", "sup-1", "pt")["status"] == "ja_existe"
    assert len(sb.banco["site_databooks"]) == 1
    # Reativada e concluída de novo: versão 2, a 1 continua guardada
    sb.banco["sites"][0]["concluded_at"] = "2026-12-20T20:00:00+00:00"
    assert acervo.gerar_data_book_oficial(sb, T, "s-1", "sup-1", "pt")["version"] == 2

    nome, conteudo = acervo.baixar_data_book(sb, T, "s-1", 1)
    assert nome == "data-book-Plataforma-B52-v1.zip" and sha(conteudo) == linha["sha256"]
    sb.arquivos[f"databooks/{T}/s-1/v1.zip"] = b"trocado"
    with pytest.raises(HTTPException) as erro:
        acervo.baixar_data_book(sb, T, "s-1", 1)
    assert erro.value.status_code == 409


def test_obra_de_outra_empresa(sb):
    with pytest.raises(ErroDataBook, match="Obra não encontrada"):
        montar_data_book(sb, "tenant-2", "s-1", "pt", previa=True, gerado_por="", renderizar=frente)
