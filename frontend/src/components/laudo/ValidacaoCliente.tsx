import React, { useCallback, useEffect, useId, useState } from 'react'
import { BadgeCheck, FileText } from 'lucide-react'
import { Campo, Secao } from './CamposLaudo'
import { ACEITA_ARQUIVO, abrirArquivo } from '../../services/cadastrosTecnicos'
import { registrarValidacao, validacoesDoLaudo, type Resposta, type ValidacaoCliente as Validacao } from '../../services/acervo'

// Validação do laudo pelo engenheiro responsável do cliente (PLH), registrada pela
// empresa de END com a evidência que o cliente mandou. Registro que não se altera.

const data = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

export const ValidacaoCliente: React.FC<{ laudoId: string; tenantId: string | undefined; podeRegistrar: boolean }> = ({ laudoId, tenantId, podeRegistrar }) => {
  const [lista, setLista] = useState<Validacao[] | null>(null)
  const [aberto, setAberto] = useState(false)
  const [nome, setNome] = useState('')
  const [quando, setQuando] = useState('')
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [resposta, setResposta] = useState<Resposta | null>(null)
  const idArquivo = useId()

  const carregar = useCallback(async () => {
    try { setLista(await validacoesDoLaudo([laudoId])) } catch { setLista([]) }
  }, [laudoId])
  useEffect(() => { void carregar() }, [carregar])

  const registrar = async () => {
    if (!tenantId) return
    setOcupado(true)
    setResposta(null)
    const r = await registrarValidacao(tenantId, laudoId, nome, quando, arquivo)
    setResposta(r)
    setOcupado(false)
    if (r.ok) {
      setAberto(false); setNome(''); setQuando(''); setArquivo(null)
      await carregar()
    }
  }

  if (lista === null || (lista.length === 0 && !podeRegistrar)) return null

  return (
    <Secao titulo="Validação do cliente" descricao="Registro de que o engenheiro responsável do cliente (PLH) conferiu este laudo, com a evidência que ele mandou. O registro não pode ser alterado.">
      {lista.length === 0 && <p className="lf-descricao">Nenhuma validação registrada.</p>}
      {lista.length > 0 && (
        <ul className="lf-historico">
          {lista.map((v) => (
            <li key={v.id}>
              <p>
                <BadgeCheck size={14} strokeWidth={1.75} aria-hidden="true" /> <strong>{v.plh_name}</strong> validou em {data(v.validated_on)}.{' '}
                <button type="button" className="lf-botao" onClick={() => void abrirArquivo(v.evidence_path).catch(() => setResposta({ ok: false, mensagem: 'Não foi possível abrir a evidência agora.' }))}>
                  <FileText size={14} strokeWidth={1.75} /> Ver evidência
                </button>
              </p>
            </li>
          ))}
        </ul>
      )}
      {podeRegistrar && !aberto && (
        <div className="lf-linha-botoes">
          <button type="button" className="lf-botao" onClick={() => { setAberto(true); setResposta(null) }}>
            <BadgeCheck size={16} strokeWidth={1.75} /> Registrar validação do cliente
          </button>
        </div>
      )}
      {podeRegistrar && aberto && (
        <div className="lf-coluna">
          <Campo rotulo="Nome do engenheiro do cliente (PLH)" valor={nome} aoMudar={setNome} obrigatorio />
          <Campo rotulo="Data da validação" valor={quando} aoMudar={setQuando} tipo="date" obrigatorio />
          <div className="lf-campo">
            <label htmlFor={idArquivo}>Evidência: e-mail ou documento do cliente, em PDF, JPG ou PNG, até 15 MB (obrigatório)</label>
            <input id={idArquivo} type="file" accept={ACEITA_ARQUIVO} onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </div>
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => void registrar()}>
              <BadgeCheck size={16} strokeWidth={1.75} /> {ocupado ? 'Registrando...' : 'Registrar validação'}
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={() => setAberto(false)}>Voltar</button>
          </div>
          <p className="lf-descricao">A data da validação fica entre a emissão do laudo e hoje.</p>
        </div>
      )}
      {resposta && <p className={resposta.ok ? 'lf-descricao' : 'lf-alerta'} role={resposta.ok ? 'status' : 'alert'}>{resposta.mensagem}</p>}
    </Secao>
  )
}
