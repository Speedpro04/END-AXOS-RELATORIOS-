import React, { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Download, PackageCheck, ShieldCheck, XCircle } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { Secao } from '../components/laudo/CamposLaudo'
import {
  PROBLEMAS, baixarPacoteDoFornecedor, conferirAgora, exportarAcervo, ultimasConferencias,
  type Conferencia, type Resposta,
} from '../services/acervo'
import { LOCALE, t } from '../i18n'

// Acervo e auditoria (Portaria 62, Fases 4 e 5): pacote do fornecedor para o cliente,
// conferência de integridade (diária e na hora) e exportação completa do acervo.

const dataHora = (iso: string) => new Date(iso).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })

export const AcervoPage: React.FC = () => {
  const { profile } = useAuth()
  const admin = profile?.role === 'admin'
  const [conferencias, setConferencias] = useState<Conferencia[] | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [resposta, setResposta] = useState<{ onde: string; r: Resposta } | null>(null)

  const carregar = useCallback(async () => {
    try { setConferencias(await ultimasConferencias()) } catch { setConferencias([]) }
  }, [])
  useEffect(() => { void carregar() }, [carregar])

  const executar = async (onde: string, acao: () => Promise<Resposta>) => {
    setOcupado(onde)
    setResposta(null)
    const r = await acao()
    setResposta({ onde, r })
    setOcupado(null)
    if (onde === 'conferir') await carregar()
  }

  const aviso = (onde: string) => resposta?.onde === onde && (
    <p className={resposta.r.ok ? (resposta.r.concluido ? 'lf-concluido' : 'lf-descricao') : 'lf-alerta'} role={resposta.r.ok ? 'status' : 'alert'}>{resposta.r.mensagem}</p>
  )
  const ultima = conferencias?.[0]

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">{t('Acervo e auditoria', 'Archive and audit', 'Archivo y auditoría')}</h1>

      <Secao titulo={t('Pacote do fornecedor', 'Supplier package', 'Paquete del proveedor')} descricao={t('Para enviar ao contratante: inspetores com os certificados ISO 9712 e a validade do exame de vista, e aparelhos com a calibração mais recente e o arquivo do certificado. Vai só o necessário: nada de CPF, e-mail ou telefone.', 'To send to the client: inspectors with their ISO 9712 certificates and vision exam validity, and instruments with the latest calibration and certificate file. Only what is needed: no taxpayer number (CPF), email or phone.', 'Para enviar al contratante: inspectores con los certificados ISO 9712 y la validez del examen de vista, y equipos con la calibración más reciente y el archivo del certificado. Solo lo necesario: nada de número fiscal (CPF), correo ni teléfono.')}>
        <div className="lf-linha-botoes">
          <button type="button" className="lf-botao lf-botao-primario" disabled={!!ocupado} onClick={() => void executar('fornecedor', baixarPacoteDoFornecedor)}>
            <PackageCheck size={16} strokeWidth={1.75} /> {ocupado === 'fornecedor' ? t('Montando...', 'Building...', 'Armando...') : t('Baixar pacote do fornecedor', 'Download supplier package', 'Descargar paquete del proveedor')}
          </button>
        </div>
        {aviso('fornecedor')}
        <p className="lf-descricao">{t('O pacote de auditoria de um laudo fica no próprio laudo emitido, no botão "Pacote de auditoria".', 'The audit package of a report is in the issued report itself, under the "Audit package" button.', 'El paquete de auditoría de un informe está en el propio informe emitido, en el botón "Paquete de auditoría".')}</p>
      </Secao>

      <Secao titulo={t('Conferência de integridade', 'Integrity check', 'Verificación de integridad')} descricao={t('Todo dia, às 3h, o sistema refaz o código de cada laudo emitido e confere a corrente de selos. A conferência na hora confere também o arquivo de cada PDF oficial.', 'Every day at 3 a.m., the system recomputes the code of each issued report and checks the seal chain. The on-demand check also verifies the file of each official PDF.', 'Todos los días, a las 3 h, el sistema recalcula el código de cada informe emitido y verifica la cadena de sellos. La verificación inmediata también verifica el archivo de cada PDF oficial.')}>
        {conferencias === null && <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p>}
        {conferencias !== null && !ultima && <p className="lf-descricao">{t('Ainda não há conferência: ela começa depois do primeiro laudo emitido.', 'No check yet: it starts after the first issued report.', 'Todavía no hay verificación: comienza después del primer informe emitido.')}</p>}
        {ultima && (
          <p className={ultima.ok ? 'lf-descricao' : 'lf-alerta'} role="status">
            {ultima.ok ? <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" /> : <XCircle size={16} strokeWidth={1.75} aria-hidden="true" />}{' '}
            <strong>{t('Última conferência, em', 'Last check, on', 'Última verificación, el')} {dataHora(ultima.created_at)}: {ultima.ok ? t('tudo confere.', 'everything matches.', 'todo coincide.') : t('há problemas.', 'there are problems.', 'hay problemas.')}</strong>
          </p>
        )}
        {conferencias && conferencias.length > 0 && (
          <ul className="lf-historico">
            {conferencias.map((c) => (
              <li key={c.id}>
                <p>
                  {dataHora(c.created_at)} · {c.origin === 'diaria' ? t('automática', 'automatic', 'automática') : t('na hora', 'on demand', 'inmediata')} · {c.seals_checked} {c.seals_checked === 1 ? t('selo', 'seal', 'sello') : t('selos', 'seals', 'sellos')}
                  {c.files_checked != null ? `, ${c.files_checked} ${c.files_checked === 1 ? 'arquivo' : 'arquivos'}` : ''} · {c.ok ? 'confere' : `${c.problems.length} ${c.problems.length === 1 ? 'problema' : 'problemas'}`}
                </p>
                {!c.ok && (
                  <ul>
                    {c.problems.map((p, i) => <li key={i}>{p.seq ? `Selo ${p.seq}: ` : ''}{PROBLEMAS[p.problema] ?? p.problema}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
        {admin && (
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao" disabled={!!ocupado} onClick={() => void executar('conferir', conferirAgora)}>
              <ShieldCheck size={16} strokeWidth={1.75} /> {ocupado === 'conferir' ? t('Conferindo...', 'Checking...', 'Verificando...') : t('Conferir agora', 'Check now', 'Verificar ahora')}
            </button>
          </div>
        )}
        {aviso('conferir')}
      </Secao>

      {admin && (
        <Secao titulo={t('Exportar o acervo', 'Export the archive', 'Exportar el archivo')} descricao={t('Baixa tudo da empresa num arquivo ZIP: dados, PDFs oficiais, fotos, certificados, procedimentos e evidências, com um programa que confere a corrente de selos sem internet. Seus laudos não ficam presos ao Axos Relatórios.', 'Downloads everything from the company in a ZIP file: data, official PDFs, photos, certificates, procedures and evidence, with a program that checks the seal chain without internet. Your reports are not locked into Axos Relatórios.', 'Descarga todo de la empresa en un archivo ZIP: datos, PDF oficiales, fotos, certificados, procedimientos y evidencias, con un programa que verifica la cadena de sellos sin internet. Sus informes no quedan atrapados en Axos Relatórios.')}>
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao" disabled={!!ocupado} onClick={() => void executar('exportar', exportarAcervo)}>
              <Download size={16} strokeWidth={1.75} /> {ocupado === 'exportar' ? t('Preparando... pode levar alguns minutos', 'Preparing... this may take a few minutes', 'Preparando... puede tardar unos minutos') : t('Exportar acervo completo', 'Export full archive', 'Exportar archivo completo')}
            </button>
          </div>
          {aviso('exportar')}
        </Secao>
      )}
    </div>
  )
}
