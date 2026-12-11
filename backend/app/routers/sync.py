"""
╔════════════════════════════════════════════════════════════════╗
║       ROTA /api/sync/reports – Axos Relatórios                ║
╠════════════════════════════════════════════════════════════════╣
║  Sincronização síncrona de clientes, obras, OS e laudos.      ║
║  Cada item roda em sua própria transação (um erro não         ║
║  bloqueia os outros).                                         ║
║                                                                 ║
║  POST /api/sync/reports  → sincroniza lote (até 20 itens)     ║
║  GET  /api/sync/status/{job_id} → consulta status de job      ║
║  GET  /api/sync/dlq            → lista erros da DLQ           ║
╚════════════════════════════════════════════════════════════════╝
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Annotated, Any

from arq import ArqRedis, create_pool
from arq.jobs import Job
from fastapi import APIRouter, Body, Depends, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from supabase import ClientOptions, create_client

from app.core.config import settings
from app.core.security import CurrentUserDep
from app.queues.enqueue import get_arq_redis_settings
from app.pdf.laudo_pdf import ErroPdf, gerar_pdf_oficial, sha256_hex

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/sync", tags=["Sincronização de Campo"])

bearer = HTTPBearer(auto_error=True)

METODOS_END = {
    "VT", "PT", "MT", "UT", "RT", "ET", "LT", "LT_VACUO",
    "PAUT", "TOFD", "CRDR", "ECA", "EA", "IRT", "ACFM", "TFM",
}


# ─────────────────────────────────────────────────────────
# Dependency: token bruto do usuário (para repassar ao Supabase)
# ─────────────────────────────────────────────────────────

async def get_user_token(
    creds: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
) -> str:
    return creds.credentials


# ─────────────────────────────────────────────────────────
# Dependency: pool ARQ (reutilizável, para jobs de PDF/email)
# ─────────────────────────────────────────────────────────

_arq_pool: ArqRedis | None = None


async def get_arq() -> ArqRedis:
    """Pool ARQ único por processo (fechado no encerramento da API)."""
    global _arq_pool
    if _arq_pool is None:
        _arq_pool = await create_pool(get_arq_redis_settings())
    return _arq_pool


async def close_arq() -> None:
    global _arq_pool
    if _arq_pool is not None:
        await _arq_pool.aclose()
        _arq_pool = None


ArqDep = Annotated[Any, Depends(get_arq)]


# ─────────────────────────────────────────────────────────
# Schemas de entrada (contrato da Tarefa F)
# ─────────────────────────────────────────────────────────

class SyncItemBase(BaseModel):
    client_id: str = Field(..., description="UUID gerado pelo cliente (identidade offline)")
    client_revision: int = Field(..., description="Revisão crescente do cliente (idempotência)")


class SyncClientItem(SyncItemBase):
    legal_name: str
    cnpj: str | None = None
    address: str | None = None
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    active: bool = True


class SyncSiteItem(SyncItemBase):
    contratante_id: str  # UUID do contratante (client_id é a identidade da própria obra)
    name: str
    address: str | None = None
    city: str | None = None
    uf: str | None = None
    contract_ref: str | None = None
    situation: str = "active"  # ignorado: a situação só muda pela Finalização de Obra (migração 0018)


class SyncWorkOrderItem(SyncItemBase):
    contratante_id: str  # UUID do contratante (client_id é a identidade da própria OS)
    code: str
    site_id: str | None = None
    scheduled_for: str | None = None
    assigned_to: str | None = None
    method: str | None = None
    notes: str | None = None


class SyncReportItem(SyncItemBase):
    method: str
    work_order_id: str
    equipment_tag: str
    inspection_date: str
    technical_data: dict[str, Any] = Field(default_factory=dict)
    administrative_data: dict[str, Any] = Field(default_factory=dict)
    submit: bool = False
    vinculo: dict[str, Any] | None = None  # linha_id e quantidades de escopo (opcional)
    qualification_id: str | None = None  # certificado ISO 9712 do inspetor usado no laudo
    # Portaria 62 (opcionais: versões antigas do app não mandam e nada muda)
    procedure_id: str | None = None          # procedimento do ensaio, do mesmo método
    instrument_ids: list[str] | None = None  # aparelhos usados no ensaio
    # Hora do aparelho (opcionais: versões antigas do app não mandam)
    device_saved_at: str | None = None  # quando o laudo foi salvo no aparelho (ISO 8601)
    device_clock: str | None = None     # relógio do aparelho no momento do envio (ISO 8601)


class SyncEscopoLinhaItem(SyncItemBase):
    site_id: str
    method: str
    unidade: str
    quantidade_prevista: float
    referencia_tag: str | None = None
    ativo: bool = True


class SyncEscopoRevisaoItem(SyncItemBase):
    linha_id: str
    quantidade_anterior: float | None = None
    quantidade_nova: float
    motivo: str


class SyncItemResponse(BaseModel):
    client_id: str
    ok: bool
    server_id: str | None = None
    server_revision: int | None = None
    error_code: str | None = None
    message: str | None = None
    workflow_status: str | None = None
    report_number: str | None = None


class SyncBatchRequest(BaseModel):
    items: list[dict[str, Any]] = Field(..., max_length=20, description="Lote de até 20 itens")


class SyncBatchResponse(BaseModel):
    items: list[SyncItemResponse]


# ─────────────────────────────────────────────────────────
# Cliente Supabase com o JWT do usuário (RLS enxerga o usuário real)
# ─────────────────────────────────────────────────────────

def _supabase_user_client(token: str) -> Any:
    """Cria um cliente Supabase autenticado com o JWT do usuário."""
    return create_client(
        settings.SUPABASE_URL,
        settings.SUPABASE_ANON_KEY,
        options=ClientOptions(headers={"Authorization": f"Bearer {token}"}),
    )


def _falha_interna(client_id: str, exc: Exception) -> SyncItemResponse:
    """Detalhe do erro só no log; o aparelho recebe mensagem genérica e tenta de novo."""
    logger.error("Erro ao gravar item %s: %s", client_id, exc)
    return SyncItemResponse(
        client_id=client_id, ok=False, error_code="UNKNOWN",
        message="Não foi possível gravar agora. Nova tentativa será feita.",
    )


# ─────────────────────────────────────────────────────────
# Rota principal: sincronização síncrona de lote
# ─────────────────────────────────────────────────────────

@router.post(
    "/reports",
    response_model=SyncBatchResponse,
    status_code=status.HTTP_200_OK,
    summary="Sincroniza lote de clientes, obras, OS e laudos",
    description=(
        "Processa até 20 itens por requisição, cada um em sua própria transação. "
        "Os itens devem vir ordenados: clients, sites, work_orders, reports. "
        "Gravação síncrona com o JWT do usuário (sem service role)."
    ),
)
async def sync_reports(
    body: SyncBatchRequest,
    current_user: CurrentUserDep,
    token: Annotated[str, Depends(get_user_token)],
) -> SyncBatchResponse:
    sb = _supabase_user_client(token)
    tenant_id = current_user.tenant_id  # isolamento por tenant do usuário logado
    user_id = current_user.user_id
    role = current_user.role

    results: list[SyncItemResponse] = []

    for item in body.items:
        item_type = _detect_item_type(item)
        try:
            res = await _process_item(
                sb=sb,
                item_type=item_type,
                item=item,
                tenant_id=tenant_id,
                user_id=user_id,
                role=role,
            )
            results.append(res)
        except HTTPException as exc:
            results.append(SyncItemResponse(
                client_id=item.get("client_id", "unknown"),
                ok=False,
                error_code=exc.detail if isinstance(exc.detail, str) else "UNKNOWN",
                message=str(exc.detail),
            ))
        except Exception as exc:
            logger.exception("Erro ao processar item %s", item.get("client_id"))
            results.append(SyncItemResponse(
                client_id=item.get("client_id", "unknown"),
                ok=False,
                error_code="UNKNOWN",
                message="Não foi possível gravar agora. Nova tentativa será feita.",
            ))

    return SyncBatchResponse(items=results)


def _detect_item_type(item: dict[str, Any]) -> str:
    """Detecta o tipo do item pelos campos presentes."""
    if item.get("deleted"):
        return "report_delete"
    if "method" in item and "work_order_id" in item and "equipment_tag" in item:
        return "report"
    if "code" in item and ("site_id" in item or "site" in item):
        return "work_order"
    if "name" in item and "contratante_id" in item:
        return "site"
    if "quantidade_prevista" in item:
        return "escopo_linha"
    if "quantidade_nova" in item:
        return "escopo_revisao"
    if "legal_name" in item or "cnpj" in item:
        return "client"
    return "unknown"


# ─────────────────────────────────────────────────────────
# Processadores por tipo de item
# ─────────────────────────────────────────────────────────

async def _process_item(
    sb: Any,
    item_type: str,
    item: dict[str, Any],
    tenant_id: str,
    user_id: str,
    role: str,
) -> SyncItemResponse:
    client_id = item.get("client_id", "unknown")
    client_revision = item.get("client_revision", 0)

    if item_type == "client":
        return await _process_client(sb, item, tenant_id, user_id, role, client_id, client_revision)
    if item_type == "site":
        return await _process_site(sb, item, tenant_id, user_id, role, client_id, client_revision)
    if item_type == "work_order":
        return await _process_work_order(sb, item, tenant_id, user_id, role, client_id, client_revision)
    if item_type == "report":
        return await _process_report(sb, item, tenant_id, user_id, role, client_id, client_revision)
    if item_type == "report_delete":
        return _process_report_delete(sb, tenant_id, client_id, client_revision)
    if item_type == "escopo_linha":
        return await _process_escopo_linha(sb, item, tenant_id, role, client_id, client_revision)
    if item_type == "escopo_revisao":
        return await _process_escopo_revisao(sb, item, tenant_id, role, client_id, client_revision)
    return SyncItemResponse(
        client_id=client_id,
        ok=False,
        error_code="VALIDATION_ERROR",
        message="Tipo de item não reconhecido",
    )


async def _process_client(
    sb: Any,
    item: SyncClientItem,
    tenant_id: str,
    user_id: str,
    role: str,
    client_id: str,
    client_revision: int,
) -> SyncItemResponse:
    # Apenas revisor/admin ou inspetor (se allow_field_creation estiver ligado)
    if role not in ("admin", "supervisor"):
        if role == "inspector":
            tenant_res = sb.table("tenants").select("allow_field_creation").eq("id", tenant_id).execute()
            if tenant_res.data and not tenant_res.data[0].get("allow_field_creation", True):
                return SyncItemResponse(
                    client_id=client_id, ok=False, error_code="FORBIDDEN",
                    message="Criação em campo desabilitada para este tenant",
                )
        else:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="FORBIDDEN",
                message="Apenas admin/supervisor podem criar contratantes",
            )

    # CNPJ válido quando informado (vale para cadastro e correção)
    cnpj = item.get("cnpj")
    if cnpj and not _valid_cnpj(cnpj):
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="VALIDATION_ERROR",
            message="CNPJ inválido",
        )

    existing = sb.table("clients").select("id").eq("id", client_id).execute()

    try:
        if existing.data and len(existing.data) > 0:
            # Contratante já existe: grava a correção. O gatilho de auditoria guarda o antes e o depois.
            # Laudos emitidos não mudam: o cabeçalho deles foi congelado na emissão.
            res = sb.table("clients").update({
                "legal_name": item["legal_name"],
                "cnpj": cnpj,
                "address": item.get("address"),
                "contact_name": item.get("contact_name"),
                "contact_email": item.get("contact_email"),
                "contact_phone": item.get("contact_phone"),
            }).eq("id", client_id).execute()
            if not res.data:
                return SyncItemResponse(
                    client_id=client_id, ok=False, error_code="FORBIDDEN",
                    message="Sem permissão para corrigir este contratante",
                )
            return SyncItemResponse(
                client_id=client_id, ok=True, server_id=client_id,
                server_revision=client_revision,
            )

        res = sb.table("clients").insert({
            "id": client_id,
            "tenant_id": tenant_id,
            "legal_name": item["legal_name"],
            "cnpj": cnpj,
            "address": item.get("address"),
            "contact_name": item.get("contact_name"),
            "contact_email": item.get("contact_email"),
            "contact_phone": item.get("contact_phone"),
            "active": item.get("active", True),
            "created_by": user_id,
            "created_in_field": role == "inspector",
            "needs_review": role == "inspector",
        }).execute()

        if not res.data:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="UNKNOWN",
                message="Falha ao inserir contratante",
            )

        return SyncItemResponse(
            client_id=client_id, ok=True, server_id=res.data[0]["id"],
            server_revision=client_revision,
        )
    except Exception as exc:
        msg = str(exc)
        if "DUPLICATE_NUMBER" in msg or "unique" in msg.lower():
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="DUPLICATE_NUMBER",
                message="CNPJ já cadastrado neste tenant",
            )
        return _falha_interna(client_id, exc)


async def _process_site(
    sb: Any,
    item: SyncSiteItem,
    tenant_id: str,
    user_id: str,
    role: str,
    client_id: str,
    client_revision: int,
) -> SyncItemResponse:
    # Verifica se o contratante existe neste tenant
    client_check = sb.table("clients").select("id").eq("id", item["contratante_id"]).eq("tenant_id", tenant_id).execute()
    if not client_check.data or len(client_check.data) == 0:
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="CLIENT_NOT_FOUND",
            message="Contratante não encontrado neste tenant",
        )

    existing = sb.table("sites").select("id").eq("id", client_id).execute()

    try:
        if existing.data and len(existing.data) > 0:
            # Obra já existe: grava a última versão dos dados. Reenvio não muda nada.
            # A situação (ativa, concluída) só muda pela Finalização de Obra em duas etapas.
            res = sb.table("sites").update({
                "name": item["name"],
                "address": item.get("address"),
                "city": item.get("city"),
                "uf": item.get("uf"),
                "contract_ref": item.get("contract_ref"),
            }).eq("id", client_id).execute()
            if not res.data:
                return SyncItemResponse(
                    client_id=client_id, ok=False, error_code="FORBIDDEN",
                    message="Sem permissão para corrigir esta obra",
                )
            return SyncItemResponse(
                client_id=client_id, ok=True, server_id=client_id,
                server_revision=client_revision,
            )

        res = sb.table("sites").insert({
            "id": client_id,
            "tenant_id": tenant_id,
            "client_id": item["contratante_id"],
            "name": item["name"],
            "address": item.get("address"),
            "city": item.get("city"),
            "uf": item.get("uf"),
            "contract_ref": item.get("contract_ref"),
            "created_by": user_id,
            "created_in_field": role == "inspector",
            "needs_review": role == "inspector",
        }).execute()

        if not res.data:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="UNKNOWN",
                message="Falha ao inserir obra",
            )

        return SyncItemResponse(
            client_id=client_id, ok=True, server_id=res.data[0]["id"],
            server_revision=client_revision,
        )
    except Exception as exc:
        return _falha_interna(client_id, exc)


async def _process_work_order(
    sb: Any,
    item: SyncWorkOrderItem,
    tenant_id: str,
    user_id: str,
    role: str,
    client_id: str,
    client_revision: int,
) -> SyncItemResponse:
    # Verifica se o contratante existe
    client_check = sb.table("clients").select("id").eq("id", item["contratante_id"]).eq("tenant_id", tenant_id).execute()
    if not client_check.data or len(client_check.data) == 0:
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="CLIENT_NOT_FOUND",
            message="Contratante não encontrado neste tenant",
        )

    # Verifica se a obra existe (se informada)
    if item.get("site_id"):
        site_check = sb.table("sites").select("id").eq("id", item["site_id"]).eq("tenant_id", tenant_id).execute()
        if not site_check.data or len(site_check.data) == 0:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="SITE_NOT_FOUND",
                message="Obra não encontrada neste tenant",
            )

    existing = sb.table("work_orders").select("id").eq("id", client_id).execute()
    if existing.data and len(existing.data) > 0:
        return SyncItemResponse(
            client_id=client_id, ok=True, server_id=existing.data[0]["id"],
            server_revision=client_revision,
        )

    try:
        res = sb.table("work_orders").insert({
            "id": client_id,
            "tenant_id": tenant_id,
            "client_id": item["contratante_id"],
            "code": item["code"],
            "site_id": item.get("site_id"),
            "scheduled_for": item.get("scheduled_for"),
            "assigned_to": item.get("assigned_to"),
            "method": item.get("method"),
            "notes": item.get("notes"),
            "created_by": user_id,
            "created_in_field": role == "inspector",
            "needs_review": role == "inspector",
        }).execute()

        if not res.data:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="UNKNOWN",
                message="Falha ao inserir OS",
            )

        return SyncItemResponse(
            client_id=client_id, ok=True, server_id=res.data[0]["id"],
            server_revision=client_revision,
        )
    except Exception as exc:
        msg = str(exc)
        if "unique" in msg.lower() or "duplicate" in msg.lower():
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="DUPLICATE_NUMBER",
                message="Número de OS duplicado neste tenant",
            )
        return _falha_interna(client_id, exc)


async def _process_escopo_linha(
    sb: Any,
    item: dict[str, Any],
    tenant_id: str,
    role: str,
    client_id: str,
    client_revision: int,
) -> SyncItemResponse:
    if role not in ("admin", "supervisor"):
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="FORBIDDEN",
            message="Apenas gerente ou administrador configuram o escopo",
        )
    if item.get("method") not in METODOS_END:
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="VALIDATION_ERROR",
            message="Método END inválido",
        )
    site_check = sb.table("sites").select("id").eq("id", item["site_id"]).eq("tenant_id", tenant_id).execute()
    if not site_check.data:
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="SITE_NOT_FOUND",
            message="Obra não encontrada neste tenant",
        )

    valores = {
        "method": item["method"],
        "unidade": item["unidade"],
        "quantidade_prevista": item["quantidade_prevista"],
        "referencia_tag": item.get("referencia_tag"),
        "ativo": item.get("ativo", True),
    }
    try:
        existing = sb.table("obra_escopo_linha").select("id").eq("id", client_id).execute()
        if existing.data:
            sb.table("obra_escopo_linha").update(valores).eq("id", client_id).execute()
        else:
            sb.table("obra_escopo_linha").insert({
                "id": client_id, "tenant_id": tenant_id, "site_id": item["site_id"], **valores,
            }).execute()
    except Exception as exc:
        return _falha_interna(client_id, exc)
    return SyncItemResponse(client_id=client_id, ok=True, server_id=client_id, server_revision=client_revision)


async def _process_escopo_revisao(
    sb: Any,
    item: dict[str, Any],
    tenant_id: str,
    role: str,
    client_id: str,
    client_revision: int,
) -> SyncItemResponse:
    if role not in ("admin", "supervisor"):
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="FORBIDDEN",
            message="Apenas gerente ou administrador registram aditivos",
        )
    try:
        existing = sb.table("obra_escopo_revisao").select("id").eq("id", client_id).execute()
        if not existing.data:  # histórico só recebe inserção: reenvio não duplica
            sb.table("obra_escopo_revisao").insert({
                "id": client_id,
                "tenant_id": tenant_id,
                "linha_id": item["linha_id"],
                "quantidade_anterior": item.get("quantidade_anterior"),
                "quantidade_nova": item["quantidade_nova"],
                "motivo": item["motivo"],
            }).execute()
    except Exception as exc:
        return _falha_interna(client_id, exc)
    return SyncItemResponse(client_id=client_id, ok=True, server_id=client_id, server_revision=client_revision)


def _process_report_delete(sb: Any, tenant_id: str, client_id: str, client_revision: int) -> SyncItemResponse:
    """Apaga o rascunho no servidor. O gatilho do banco recusa qualquer outro estado."""
    try:
        sb.table("reports").delete().eq("id", client_id).eq("tenant_id", tenant_id).execute()
    except Exception as exc:
        if "ONLY_DRAFT_CAN_BE_DELETED" in str(exc):
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="LOCKED",
                message="Só rascunhos podem ser apagados",
            )
        return _falha_interna(client_id, exc)
    return SyncItemResponse(client_id=client_id, ok=True, server_id=client_id, server_revision=client_revision)


def _gravar_vinculo(sb: Any, tenant_id: str, laudo_id: str, vinculo: dict[str, Any]) -> None:
    """Grava a medição do laudo na linha de escopo (tabela separada de reports)."""
    valores = {
        "quantidade_inspecionada": vinculo["quantidade_inspecionada"],
        "quantidade_aprovada": vinculo["quantidade_aprovada"],
        "quantidade_reprovada": vinculo["quantidade_reprovada"],
    }
    linha_id = vinculo["linha_id"]
    existing = (
        sb.table("laudo_escopo_vinculo").select("id")
        .eq("laudo_id", laudo_id).eq("linha_id", linha_id).execute()
    )
    if existing.data:
        sb.table("laudo_escopo_vinculo").update(valores).eq("id", existing.data[0]["id"]).execute()
    else:
        sb.table("laudo_escopo_vinculo").insert({
            "tenant_id": tenant_id, "laudo_id": laudo_id, "linha_id": linha_id, **valores,
        }).execute()


def _ler_data_hora(valor: Any) -> datetime | None:
    """ISO 8601 vindo do aparelho; None se ausente ou inválido (não bloqueia a sincronização)."""
    if not isinstance(valor, str) or not valor:
        return None
    try:
        lida = datetime.fromisoformat(valor.replace("Z", "+00:00"))
    except ValueError:
        return None
    return lida if lida.tzinfo else lida.replace(tzinfo=timezone.utc)


def _hora_do_aparelho(item: dict[str, Any]) -> dict[str, Any]:
    """Hora em que o aparelho salvou o laudo e quanto o relógio dele difere do servidor (segundos).
    Só devolve o que veio, para não apagar o que versões antigas do app não mandam."""
    campos: dict[str, Any] = {}
    salvo = _ler_data_hora(item.get("device_saved_at"))
    if salvo:
        campos["device_saved_at"] = salvo.isoformat()
    relogio = _ler_data_hora(item.get("device_clock"))
    if relogio:
        campos["device_clock_offset_s"] = round((relogio - datetime.now(timezone.utc)).total_seconds())
    return campos


async def _process_report(
    sb: Any,
    item: SyncReportItem,
    tenant_id: str,
    user_id: str,
    role: str,
    client_id: str,
    client_revision: int,
) -> SyncItemResponse:
    if item.get("method") not in METODOS_END:
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="VALIDATION_ERROR",
            message="Método END inválido",
        )

    # Verifica se a OS existe neste tenant
    wo_check = sb.table("work_orders").select("id, tenant_id").eq("id", item["work_order_id"]).eq("tenant_id", tenant_id).execute()
    if not wo_check.data or len(wo_check.data) == 0:
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="WORK_ORDER_NOT_FOUND",
            message="Ordem de serviço não encontrada neste tenant",
        )

    # Verifica idempotência: laudo já existe com esse client_id?
    existing = sb.table("reports").select("id, status, client_revision").eq("id", client_id).execute()
    if existing.data and len(existing.data) > 0:
        row = existing.data[0]
        if client_revision <= row.get("client_revision", 0):
            # Reenvio seguro: não altera nada
            return SyncItemResponse(
                client_id=client_id, ok=True,
                server_id=row["id"], server_revision=row["client_revision"],
                message="Já sincronizado (idempotente)",
            )
        # Se client_revision > revision, permite atualizar (apenas se draft/returned)
        if row["status"] not in ("draft", "returned"):
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="LOCKED",
                message="Laudo já foi submetido e não pode ser alterado",
            )

    # Resolve o template ativo do tenant para o método
    template_res = sb.table("report_templates").select("id").eq("method", item["method"]).eq("published", True).eq("tenant_id", tenant_id).execute()
    if not template_res.data or len(template_res.data) == 0:
        # Tenta template global (tenant_id null)
        template_res = sb.table("report_templates").select("id").eq("method", item["method"]).eq("published", True).is_("tenant_id", "null").execute()
    if not template_res.data or len(template_res.data) == 0:
        return SyncItemResponse(
            client_id=client_id, ok=False, error_code="TEMPLATE_NOT_FOUND",
            message=f"Nenhum template publicado para o método {item['method']} neste tenant",
        )
    template_id = template_res.data[0]["id"]

    # Qualificação só vale se for do próprio inspetor, deste tenant e do mesmo método.
    # Inválida fica vazia: o rascunho continua sincronizando e o envio para revisão volta a exigir.
    qualification_id = item.get("qualification_id")
    if qualification_id:
        qualif = (
            sb.table("qualifications").select("id")
            .eq("id", qualification_id).eq("tenant_id", tenant_id)
            .eq("user_id", user_id).eq("method", item["method"]).execute()
        )
        if not qualif.data:
            qualification_id = None

    # Procedimento e aparelhos: só os desta empresa (e o procedimento do mesmo método).
    # Inválido fica de fora; o envio para revisão volta a exigir.
    campos_62: dict[str, Any] = {}
    if "procedure_id" in item:
        procedure_id = item.get("procedure_id")
        if procedure_id:
            proc = (
                sb.table("procedures").select("id")
                .eq("id", procedure_id).eq("tenant_id", tenant_id)
                .eq("method", item["method"]).execute()
            )
            if not proc.data:
                procedure_id = None
        campos_62["procedure_id"] = procedure_id or None

    instrument_ids: list[str] | None = None
    if isinstance(item.get("instrument_ids"), list):
        pedidos = [str(i) for i in item["instrument_ids"] if i][:20]
        instrument_ids = []
        if pedidos:
            achados = (
                sb.table("instruments").select("id")
                .eq("tenant_id", tenant_id).in_("id", pedidos).execute()
            )
            validos = {r["id"] for r in (achados.data or [])}
            instrument_ids = [i for i in dict.fromkeys(pedidos) if i in validos]

    # Cria ou atualiza o laudo
    try:
        if existing.data and len(existing.data) > 0:
            # Atualização (apenas draft/returned)
            res = sb.table("reports").update({
                "equipment_tag": item["equipment_tag"],
                "inspection_date": item["inspection_date"],
                "technical_data": item["technical_data"],
                "administrative_data": item["administrative_data"],
                "qualification_id": qualification_id,
                "client_revision": client_revision,
                **campos_62,
                **_hora_do_aparelho(item),
            }).eq("id", client_id).execute()
        else:
            # Criação: status draft, tenant_id e inspector_id do token
            res = sb.table("reports").insert({
                "id": client_id,
                "tenant_id": tenant_id,
                "work_order_id": item["work_order_id"],
                "template_id": template_id,
                "inspector_id": user_id,
                "status": "draft",
                "client_revision": client_revision,
                "equipment_tag": item["equipment_tag"],
                "inspection_date": item["inspection_date"],
                "technical_data": item["technical_data"],
                "administrative_data": item["administrative_data"],
                "qualification_id": qualification_id,
                **campos_62,
                **_hora_do_aparelho(item),
            }).execute()

        if not res.data:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="UNKNOWN",
                message="Falha ao gravar laudo",
            )

        server_id = res.data[0]["id"]

        if item.get("vinculo"):
            _gravar_vinculo(sb, tenant_id, server_id, item["vinculo"])

        if instrument_ids is not None:
            _gravar_aparelhos(sb, tenant_id, server_id, instrument_ids)

        # Se submit=true, transição draft → submitted (gatilhos rodam)
        if item.get("submit"):
            # Rascunho ou devolvido pelo revisor podem ir para revisão
            submit_res = sb.table("reports").update({
                "status": "submitted",
            }).eq("id", server_id).in_("status", ["draft", "returned"]).execute()

            if not submit_res.data:
                # Pode ser LOCKED (não é draft) ou outra exceção do trigger
                return SyncItemResponse(
                    client_id=client_id, ok=False, error_code="LOCKED",
                    message="Não foi possível submeter o laudo (não está em rascunho nem devolvido)",
                )

            # Após submeter, buscar número do laudo se já foi emitido (improvável no mesmo request)
            report_res = sb.table("reports").select("report_number, status").eq("id", server_id).execute()
            report_rows = report_res.data or []
            report_number = report_rows[0].get("report_number") if report_rows else None
            workflow_status = report_rows[0].get("status") if report_rows else "submitted"

            return SyncItemResponse(
                client_id=client_id, ok=True,
                server_id=server_id, server_revision=client_revision,
                workflow_status=workflow_status,
                report_number=report_number,
            )

        # Sem submit: retorna status draft
        report_res = sb.table("reports").select("report_number, status").eq("id", server_id).execute()
        report_rows = report_res.data or []
        report_number = report_rows[0].get("report_number") if report_rows else None
        workflow_status = report_rows[0].get("status") if report_rows else "draft"

        return SyncItemResponse(
            client_id=client_id, ok=True,
            server_id=server_id, server_revision=client_revision,
            workflow_status=workflow_status,
            report_number=report_number,
        )

    except HTTPException:
        raise
    except Exception as exc:
        msg = str(exc)
        if "QUALIFICATION_INVALID" in msg:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="QUALIFICATION_EXPIRED",
                message="Qualificação ausente, de outro método ou vencida",
            )
        if "INSTRUMENT_CALIBRATION_EXPIRED" in msg:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="INSTRUMENT_EXPIRED",
                message="Há aparelho sem calibração válida na data do ensaio",
            )
        for codigo, texto in _RECUSAS_PORTARIA_62.items():
            if codigo in msg:
                return SyncItemResponse(
                    client_id=client_id, ok=False, error_code=codigo, message=texto,
                )
        if "REPORT_INCOMPLETE" in msg:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="MISSING_REQUIRED",
                message="Informe TAG, data da inspeção e qualificação do inspetor",
            )
        if "REPORT_IMMUTABLE" in msg or "LOCKED" in msg:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="LOCKED",
                message="Laudo não pode ser alterado neste estado",
            )
        if "TEMPLATE_NOT_FOUND" in msg:
            return SyncItemResponse(
                client_id=client_id, ok=False, error_code="TEMPLATE_NOT_FOUND",
                message="Template não encontrado",
            )
        return _falha_interna(client_id, exc)


# ─────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────

# Recusas do envio para revisão (migração 0016)
_RECUSAS_PORTARIA_62 = {
    "PROCEDURE_REQUIRED": "Escolha o procedimento do ensaio, do mesmo método do laudo",
    "INSTRUMENT_REQUIRED": "Escolha o aparelho usado no ensaio",
    "INSTRUMENT_WRONG_METHOD": "Há aparelho que não é usado neste método",
    "INSTRUMENT_NOT_RELIABLE": "Há aparelho marcado como não confiável. Troque o aparelho",
    "VISION_EXAM_INVALID": "O exame de vista do inspetor não vale na data do ensaio",
}


def _gravar_aparelhos(sb: Any, tenant_id: str, report_id: str, instrument_ids: list[str]) -> None:
    """Deixa no laudo exatamente os aparelhos escolhidos (só rascunho ou devolvido, pelo banco)."""
    atuais_res = (
        sb.table("report_instruments").select("instrument_id")
        .eq("report_id", report_id).execute()
    )
    atuais = {r["instrument_id"] for r in (atuais_res.data or [])}
    sair = [i for i in atuais if i not in instrument_ids]
    entrar = [i for i in instrument_ids if i not in atuais]
    if sair:
        sb.table("report_instruments").delete().eq("report_id", report_id).in_("instrument_id", sair).execute()
    if entrar:
        sb.table("report_instruments").insert([
            {"report_id": report_id, "instrument_id": i, "tenant_id": tenant_id} for i in entrar
        ]).execute()

def current_user_can_inspect(role: str) -> bool:
    return role in ("inspector", "admin", "supervisor")


def _valid_cnpj(cnpj: str) -> bool:
    digits = "".join(ch for ch in cnpj if ch.isdigit())
    if len(digits) != 14 or len(set(digits)) == 1:
        return False
    try:
        nums = [int(d) for d in digits]
    except ValueError:
        return False
    # Primeiro dígito verificador
    weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    total1 = sum(n * w for n, w in zip(nums[:12], weights1))
    d1 = 0 if total1 % 11 < 2 else 11 - (total1 % 11)
    # Segundo dígito verificador
    weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    total2 = sum(n * w for n, w in zip(nums[:13], weights2))
    d2 = 0 if total2 % 11 < 2 else 11 - (total2 % 11)
    return nums[12] == d1 and nums[13] == d2


# ─────────────────────────────────────────────────────────
# Rotas de status e DLQ (para jobs de PDF/email via ARQ)
# ─────────────────────────────────────────────────────────

@router.get(
    "/status/{job_id}",
    summary="Consulta o status de um job de processamento (PDF/email)",
)
async def get_sync_status(
    job_id: str,
    arq: ArqDep,
    current_user: CurrentUserDep,
) -> dict[str, Any]:
    """Retorna o status de um job ARQ (PDF ou e-mail). Somente supervisor ou admin."""
    if not current_user.is_reviewer:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acesso restrito a supervisores e administradores",
        )

    try:
        job = Job(job_id=job_id, redis=arq)
        info = await job.info()
        if info is None:
            raise HTTPException(status_code=404, detail="Job não encontrado.")
        return {
            "job_id": job_id,
            "status": info.status,
            "result": info.result,
        }
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=503, detail="Erro interno ao consultar status do job")


@router.get(
    "/dlq",
    summary="Lista erros da Dead Letter Queue (PDF/email)",
)
async def list_dlq(
    arq: ArqDep,
    current_user: CurrentUserDep,
) -> dict[str, Any]:
    """Retorna os itens com falha da DLQ. Somente supervisor ou admin."""
    if not current_user.is_reviewer:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acesso restrito a supervisores e administradores",
        )

    import json

    try:
        keys = await arq.keys("dlq:sync:laudos:*")
        items = []
        for key in keys:
            raw = await arq.get(key)
            if raw:
                try:
                    parsed = json.loads(raw)
                    if parsed.get("tenant_id") == current_user.tenant_id:
                        items.append(parsed)
                except Exception:
                    continue
        return {"total": len(items), "tenant_id": current_user.tenant_id, "items": items}
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=503, detail="Erro interno ao consultar DLQ")


# ─────────────────────────────────────────────────────────
# Health-check da rota de sync
# ─────────────────────────────────────────────────────────

@router.get("/healthz", summary="Health-check da rota de sincronização")
async def sync_healthz() -> dict[str, str]:
    return {"status": "ok", "service": "sync"}


# ─────────────────────────────────────────────────────────
# Emissão de laudo – gera PDF e marca como emitido (imutável)
# ─────────────────────────────────────────────────────────

def _supabase_admin() -> Any:
    """Chave de serviço: só para Storage e PDF oficial, depois de conferir o acesso do usuário."""
    return create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)


async def _gerar_pdf(report_id: str, tenant_id: str) -> dict[str, Any]:
    return await run_in_threadpool(gerar_pdf_oficial, _supabase_admin(), report_id, tenant_id, settings.QR_BASE_URL)


class EmitResponse(BaseModel):
    ok: bool
    report_id: str
    report_number: str | None = None
    pdf_job_id: str | None = None
    message: str


@router.post(
    "/emitir/{report_id}",
    summary="Emite um laudo aprovado (approved → issued) e gera o PDF oficial",
)
async def emitir_laudo(
    report_id: str,
    current_user: CurrentUserDep,
    token: Annotated[str, Depends(get_user_token)],
) -> EmitResponse:
    """Emite com o JWT do usuário: o gatilho do banco confere o papel e grava número, snapshot e hash."""
    if not current_user.is_reviewer:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acesso restrito a supervisores e administradores",
        )

    sb = _supabase_user_client(token)
    res = sb.table("reports").select("id, status").eq("id", report_id).eq("tenant_id", current_user.tenant_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Laudo não encontrado")
    if res.data[0]["status"] != "approved":
        raise HTTPException(status_code=400, detail="Só é possível emitir laudos aprovados")

    try:
        emitido = sb.table("reports").update({"status": "issued"}).eq("id", report_id).eq("status", "approved").execute()
    except Exception as exc:
        logger.error("Erro ao emitir laudo %s: %s", report_id, exc)
        raise HTTPException(status_code=409, detail="Não foi possível emitir o laudo") from exc
    if not emitido.data:
        raise HTTPException(status_code=409, detail="Não foi possível emitir o laudo")

    # Laudo já emitido: falha no PDF não desfaz a emissão; o revisor pode gerar de novo depois
    message = "Laudo emitido. PDF oficial gerado."
    try:
        await _gerar_pdf(report_id, current_user.tenant_id)
    except ErroPdf as exc:
        logger.error("Laudo %s emitido, mas o PDF não foi gerado: %s", report_id, exc)
        message = f"Laudo emitido. PDF oficial pendente: {exc}"
    except Exception as exc:
        logger.exception("Laudo %s emitido, mas o PDF falhou: %s", report_id, exc)
        message = "Laudo emitido. PDF oficial pendente: tente gerar de novo em instantes."

    return EmitResponse(
        ok=True,
        report_id=report_id,
        report_number=emitido.data[0].get("report_number"),
        message=message,
    )


@router.post("/pdf/{report_id}/gerar", summary="Gera o PDF oficial de um laudo emitido que ficou sem PDF")
async def gerar_pdf_laudo(report_id: str, current_user: CurrentUserDep, token: Annotated[str, Depends(get_user_token)]) -> dict[str, Any]:
    if not current_user.is_reviewer:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Acesso restrito a supervisores e administradores")
    visivel = _supabase_user_client(token).table("reports").select("id").eq("id", report_id).eq("tenant_id", current_user.tenant_id).execute()
    if not visivel.data:
        raise HTTPException(status_code=404, detail="Laudo não encontrado")
    try:
        resultado = await _gerar_pdf(report_id, current_user.tenant_id)
    except ErroPdf as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"ok": True, "status": resultado["status"], "sha256": resultado.get("sha256")}


@router.get("/pdf/{report_id}", summary="Baixa o PDF oficial do laudo, conferido pelo SHA-256 registrado")
async def baixar_pdf_laudo(report_id: str, current_user: CurrentUserDep, token: Annotated[str, Depends(get_user_token)]) -> Response:
    # O acesso segue as regras do banco: inspetor dono ou revisor da empresa
    visivel = (
        _supabase_user_client(token).table("reports").select("id, report_number, revision, equipment_tag")
        .eq("id", report_id).eq("tenant_id", current_user.tenant_id).execute()
    )
    if not visivel.data:
        raise HTTPException(status_code=404, detail="Laudo não encontrado")
    laudo = visivel.data[0]
    admin = _supabase_admin()
    registro = admin.table("report_pdfs").select("storage_path, sha256").eq("report_id", report_id).eq("tenant_id", current_user.tenant_id).execute()
    if not registro.data:
        raise HTTPException(status_code=404, detail="Este laudo ainda não tem PDF oficial")
    pdf = admin.storage.from_("report-pdfs").download(registro.data[0]["storage_path"])
    if sha256_hex(pdf) != registro.data[0]["sha256"]:
        logger.error("PDF do laudo %s não confere com o SHA-256 registrado", report_id)
        raise HTTPException(status_code=409, detail="O arquivo do PDF não confere com o registro. Fale com o suporte.")
    # Número, revisão e TAG no nome: na pasta de downloads se acha o laudo pela peça
    partes = [laudo.get("report_number") or "laudo", f"rev{laudo.get('revision') or 0}", laudo.get("equipment_tag")]
    nome = "-".join(p for p in (re.sub(r"[^A-Za-z0-9._-]+", "-", str(x or "")).strip("-")[:60] for x in partes) if p) + ".pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{nome}"', "X-Content-SHA256": registro.data[0]["sha256"]},
    )
