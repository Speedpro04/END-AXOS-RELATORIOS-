import React, { useCallback, useEffect, useState } from 'react'
import { FilePlus2, FileText, Plus } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { Campo, CampoArquivo, Secao, Selecao } from '../components/laudo/CamposLaudo'
import { METHOD_LABELS } from '../types/inspection'
import {
  ACEITA_ARQUIVO, abrirArquivo, ativarProcedimento, cadastrarProcedimento, listarProcedimentos, mensagemArquivo,
  mensagemCadastro, removerProcedimento, type Procedimento,
} from '../services/cadastrosTecnicos'

const METODOS = Object.entries(METHOD_LABELS).map(([valor, m]) => ({ valor, rotulo: `${m.label}, ${m.full}` }))
const VAZIO = { code: '', title: '', method: '', revision: '', previous_id: null as string | null }

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR')

export const ProcedimentosPage: React.FC = () => {
  const { profile } = useAuth()
  const podeCadastrar = profile?.role === 'admin' || profile?.role === 'supervisor'
  const [lista, setLista] = useState<Procedimento[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [novo, setNovo] = useState(VAZIO)
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [formKey, setFormKey] = useState(0)
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    try {
      setLista(await listarProcedimentos())
    } catch {
      setErro('Não foi possível carregar os procedimentos. Confira a conexão e tente novamente.')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => { void carregar() }, [carregar])

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile?.tenant_id) return
    setErro(null); setAviso(null); setSalvando(true)
    try {
      await cadastrarProcedimento(profile.tenant_id, {
        code: novo.code.trim(), title: novo.title.trim(), method: novo.method as Procedimento['method'],
        revision: novo.revision.trim(), previous_id: novo.previous_id,
      }, arquivo)
      setAviso(novo.previous_id ? 'Revisão cadastrada. A anterior saiu da lista de escolha, e os laudos que a usaram continuam ligados a ela.' : 'Procedimento cadastrado.')
      setNovo(VAZIO); setArquivo(null); setFormKey((n) => n + 1)
      await carregar()
    } catch (err) {
      setErro(mensagemArquivo(err) ?? mensagemCadastro(err, 'Não foi possível cadastrar o procedimento. Confira os dados e tente novamente.'))
    } finally {
      setSalvando(false)
    }
  }

  const novaRevisao = (p: Procedimento) => {
    setErro(null); setAviso(null)
    setNovo({ code: p.code, title: p.title, method: p.method, revision: '', previous_id: p.id })
    setArquivo(null); setFormKey((n) => n + 1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const alternar = async (p: Procedimento) => {
    setErro(null); setAviso(null)
    try {
      await ativarProcedimento(p.id, !p.active)
      await carregar()
    } catch (err) {
      setErro(mensagemCadastro(err, 'Não foi possível alterar o procedimento. Tente novamente.'))
    }
  }

  const remover = async (p: Procedimento) => {
    setErro(null); setAviso(null)
    try {
      await removerProcedimento(p.id)
      await carregar()
    } catch (err) {
      setErro(mensagemCadastro(err, 'Não foi possível remover o procedimento. Tente novamente.'))
    }
  }

  const verArquivo = async (caminho: string) => {
    try { await abrirArquivo(caminho) } catch { setErro('Não foi possível abrir o arquivo. Tente novamente.') }
  }

  const anterior = novo.previous_id ? lista.find((p) => p.id === novo.previous_id) : null
  const substituidos = new Set(lista.map((p) => p.previous_id).filter(Boolean))

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">Procedimentos</h1>
      <div className="lf-coluna-secoes" style={{ maxWidth: '860px' }}>
        {erro && <p className="lf-alerta" role="alert">{erro}</p>}
        {aviso && <p className="lf-descricao" role="status"><strong>{aviso}</strong></p>}

        {podeCadastrar && (
          <Secao
            titulo={anterior ? `Nova revisão de ${anterior.code}` : 'Cadastrar procedimento'}
            descricao={anterior
              ? `A revisão ${anterior.revision} continua guardada e ligada aos laudos que a usaram.`
              : 'O inspetor escolhe o procedimento no laudo, e o PDF mostra o código e a revisão usados.'}
          >
            <form key={formKey} onSubmit={salvar} className="lf-coluna">
              <div className="lf-grade">
                <Campo rotulo="Código" obrigatorio placeholder="Ex: PR-US-001" valor={novo.code} aoMudar={(v) => setNovo((n) => ({ ...n, code: v }))} />
                <Campo rotulo="Revisão" obrigatorio placeholder="Ex: 0, 1, A" valor={novo.revision} aoMudar={(v) => setNovo((n) => ({ ...n, revision: v }))} />
                <Campo rotulo="Título" obrigatorio valor={novo.title} aoMudar={(v) => setNovo((n) => ({ ...n, title: v }))} />
                <Selecao rotulo="Método" valor={novo.method} vazio="Escolha o método" aoMudar={(v) => setNovo((n) => ({ ...n, method: v }))} opcoes={METODOS} />
                <CampoArquivo rotulo="Procedimento (PDF, opcional)" aceita={ACEITA_ARQUIVO} arquivo={arquivo} aoMudar={setArquivo} />
              </div>
              <p className="lf-descricao">Depois de cadastrado, o procedimento não muda. Para corrigir, cadastre uma nova revisão.</p>
              <div className="lf-linha-botoes">
                <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando || !novo.method || !novo.code.trim() || !novo.revision.trim() || !novo.title.trim()}>
                  <Plus size={16} strokeWidth={1.75} /> {salvando ? 'Salvando...' : anterior ? 'Cadastrar revisão' : 'Cadastrar procedimento'}
                </button>
                {anterior && (
                  <button type="button" className="lf-botao" onClick={() => { setNovo(VAZIO); setFormKey((n) => n + 1) }}>Cancelar revisão</button>
                )}
              </div>
            </form>
          </Secao>
        )}

        <Secao titulo="Procedimentos da empresa">
          {carregando ? <p className="lf-descricao">Carregando...</p> : lista.length === 0 ? (
            <p className="lf-descricao">Nenhum procedimento cadastrado.</p>
          ) : (
            <ul className="lf-lista">
              {lista.map((p) => (
                <li key={p.id}>
                  <div>
                    <strong>{p.code} rev. {p.revision}: {p.title}</strong>
                    <span className="lf-descricao">{METHOD_LABELS[p.method]?.label ?? p.method}, cadastrado em {dataCurta(p.created_at)}</span>
                    {!p.active && <span className="lf-descricao"><strong>{substituidos.has(p.id) ? 'Substituído por revisão nova' : 'Desativado'}</strong>: não aparece para escolha no laudo</span>}
                  </div>
                  <div className="lf-linha-botoes" style={{ flexDirection: 'row' }}>
                    {p.file_path && (
                      <button type="button" className="lf-botao" onClick={() => void verArquivo(p.file_path!)} aria-label={`Ver ${p.code} revisão ${p.revision}`}>
                        <FileText size={16} strokeWidth={1.75} /> Ver PDF
                      </button>
                    )}
                    {podeCadastrar && p.active && (
                      <button type="button" className="lf-botao" onClick={() => novaRevisao(p)} aria-label={`Nova revisão de ${p.code}`}>
                        <FilePlus2 size={16} strokeWidth={1.75} /> Nova revisão
                      </button>
                    )}
                    {podeCadastrar && !substituidos.has(p.id) && (
                      <button type="button" className="lf-botao" onClick={() => void alternar(p)} aria-label={`${p.active ? 'Desativar' : 'Reativar'} ${p.code} revisão ${p.revision}`}>
                        {p.active ? 'Desativar' : 'Reativar'}
                      </button>
                    )}
                    {podeCadastrar && !substituidos.has(p.id) && !p.previous_id && (
                      <button type="button" className="lf-botao" onClick={() => void remover(p)} aria-label={`Remover ${p.code} revisão ${p.revision}`}>Remover</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Secao>
      </div>
    </div>
  )
}
