import React, { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Download, PackageCheck, ShieldCheck, XCircle } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { Secao } from '../components/laudo/CamposLaudo'
import {
  PROBLEMAS, baixarPacoteDoFornecedor, conferirAgora, exportarAcervo, ultimasConferencias,
  type Conferencia, type Resposta,
} from '../services/acervo'

// Acervo e auditoria (Portaria 62, Fases 4 e 5): pacote do fornecedor para o cliente,
// conferência de integridade (diária e na hora) e exportação completa do acervo.

const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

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
    <p className={resposta.r.ok ? 'lf-descricao' : 'lf-alerta'} role={resposta.r.ok ? 'status' : 'alert'}>{resposta.r.mensagem}</p>
  )
  const ultima = conferencias?.[0]

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">Acervo e auditoria</h1>

      <Secao titulo="Pacote do fornecedor" descricao="Para enviar ao cliente: inspetores com os certificados ISO 9712 e a validade do exame de vista, e aparelhos com a calibração mais recente e o arquivo do certificado. Vai só o necessário: nada de CPF, e-mail ou telefone.">
        <div className="lf-linha-botoes">
          <button type="button" className="lf-botao lf-botao-primario" disabled={!!ocupado} onClick={() => void executar('fornecedor', baixarPacoteDoFornecedor)}>
            <PackageCheck size={16} strokeWidth={1.75} /> {ocupado === 'fornecedor' ? 'Montando...' : 'Baixar pacote do fornecedor'}
          </button>
        </div>
        {aviso('fornecedor')}
        <p className="lf-descricao">O pacote de auditoria de um laudo fica no próprio laudo emitido, no botão "Pacote de auditoria".</p>
      </Secao>

      <Secao titulo="Conferência de integridade" descricao="Todo dia, às 3h, o sistema refaz o código de cada laudo emitido e confere a corrente de selos. A conferência na hora confere também o arquivo de cada PDF oficial.">
        {conferencias === null && <p className="lf-descricao">Carregando...</p>}
        {conferencias !== null && !ultima && <p className="lf-descricao">Ainda não há conferência: ela começa depois do primeiro laudo emitido.</p>}
        {ultima && (
          <p className={ultima.ok ? 'lf-descricao' : 'lf-alerta'} role="status">
            {ultima.ok ? <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" /> : <XCircle size={16} strokeWidth={1.75} aria-hidden="true" />}{' '}
            <strong>Última conferência, em {dataHora(ultima.created_at)}: {ultima.ok ? 'tudo confere.' : 'há problemas.'}</strong>
          </p>
        )}
        {conferencias && conferencias.length > 0 && (
          <ul className="lf-historico">
            {conferencias.map((c) => (
              <li key={c.id}>
                <p>
                  {dataHora(c.created_at)} · {c.origin === 'diaria' ? 'automática' : 'na hora'} · {c.seals_checked} {c.seals_checked === 1 ? 'selo' : 'selos'}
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
              <ShieldCheck size={16} strokeWidth={1.75} /> {ocupado === 'conferir' ? 'Conferindo...' : 'Conferir agora'}
            </button>
          </div>
        )}
        {aviso('conferir')}
      </Secao>

      {admin && (
        <Secao titulo="Exportar o acervo" descricao="Baixa tudo da empresa num arquivo ZIP: dados, PDFs oficiais, fotos, certificados, procedimentos e evidências, com um programa que confere a corrente de selos sem internet. Seus laudos não ficam presos ao Axos Relatórios.">
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao" disabled={!!ocupado} onClick={() => void executar('exportar', exportarAcervo)}>
              <Download size={16} strokeWidth={1.75} /> {ocupado === 'exportar' ? 'Preparando... pode levar alguns minutos' : 'Exportar acervo completo'}
            </button>
          </div>
          {aviso('exportar')}
        </Secao>
      )}
    </div>
  )
}
