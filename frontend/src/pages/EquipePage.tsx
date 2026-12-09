import React, { useCallback, useEffect, useState } from 'react'
import { BadgeCheck, Check, Copy, Eye, RefreshCw, UserPlus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Campo, Secao, Selecao } from '../components/laudo/CamposLaudo'
import { mensagemErroAuth } from '../utils/errosAuth'
import { METHOD_LABELS, type ENDMethod } from '../types/inspection'
import { cadastrarQualificacao, descreverQualificacao, qualificacaoValida, qualificacoesDaEquipe, removerQualificacao, type Qualificacao } from '../services/qualificacoes'
import { cadastrarExameVista, diasAte, examesDeVista, mensagemCadastro, situacaoValidade, type ExameVista } from '../services/cadastrosTecnicos'

interface Membro {
  id: string
  full_name: string
  role: 'admin' | 'supervisor' | 'inspector'
  active: boolean
}

interface Convite {
  id: string
  email: string
  papel: 'inspector' | 'supervisor'
  expira_em: string
}

const NOME_FUNCAO: Record<Membro['role'], string> = {
  admin: 'Administrador',
  supervisor: 'Supervisor',
  inspector: 'Inspetor',
}

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR')
const dataDoDia = (aaaammdd: string) => aaaammdd.split('-').reverse().join('/')
const METODOS = Object.entries(METHOD_LABELS).map(([valor, m]) => ({ valor, rotulo: `${m.label}, ${m.full}` }))
const QUALIFICACAO_VAZIA = { userId: '', method: '', level: '2', certNumber: '', issuer: '', validUntil: '', renewsId: null as string | null }
const EXAME_VAZIO = { userId: '', examDate: '', attestedBy: '' }
const hoje = () => new Date().toLocaleDateString('sv-SE')

export const EquipePage: React.FC = () => {
  const { user, profile } = useAuth()
  const [membros, setMembros] = useState<Membro[]>([])
  const [convites, setConvites] = useState<Convite[]>([])
  const [carregando, setCarregando] = useState(true)
  const [email, setEmail] = useState('')
  const [papel, setPapel] = useState<Convite['papel']>('inspector')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [link, setLink] = useState<{ endereco: string; email: string } | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [qualificacoes, setQualificacoes] = useState<Qualificacao[]>([])
  const [novaQualif, setNovaQualif] = useState(QUALIFICACAO_VAZIA)
  const [salvandoQualif, setSalvandoQualif] = useState(false)
  const [exames, setExames] = useState<ExameVista[]>([])
  const [novoExame, setNovoExame] = useState(EXAME_VAZIO)
  const [salvandoExame, setSalvandoExame] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    const [m, c] = await Promise.all([
      supabase.from('profiles').select('id, full_name, role, active').order('full_name'),
      supabase.from('convites')
        .select('id, email, papel, expira_em')
        .is('aceito_em', null)
        .is('cancelado_em', null)
        .gt('expira_em', new Date().toISOString())
        .order('criado_em', { ascending: false }),
    ])
    if (m.error || c.error) {
      setErro('Não foi possível carregar a equipe. Confira a conexão e tente novamente.')
    } else {
      setMembros((m.data ?? []) as Membro[])
      setConvites((c.data ?? []) as Convite[])
    }
    try {
      const [q, e] = await Promise.all([qualificacoesDaEquipe(), examesDeVista()])
      setQualificacoes(q)
      setExames(e)
    } catch {
      setErro('Não foi possível carregar os certificados e exames. Confira a conexão e tente novamente.')
    }
    setCarregando(false)
  }, [])

  useEffect(() => {
    if (profile?.role === 'admin') void carregar()
  }, [carregar, profile?.role])

  const convidar = async (e: React.FormEvent) => {
    e.preventDefault()
    setErro(null)
    setLink(null)
    setCopiado(false)
    setEnviando(true)
    const { data, error } = await supabase.rpc('criar_convite', { p_email: email, p_papel: papel })
    setEnviando(false)
    if (error) return setErro(mensagemErroAuth(error.message, 'Não foi possível criar o convite. Tente novamente.'))
    setLink({ endereco: `${window.location.origin}/app?convite=${data as string}`, email: email.trim().toLowerCase() })
    setEmail('')
    void carregar()
  }

  const copiar = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.endereco)
      setCopiado(true)
    } catch {
      setErro('Não foi possível copiar. Selecione o link e copie manualmente.')
    }
  }

  const cancelar = async (id: string) => {
    setErro(null)
    const { error } = await supabase.from('convites').update({ cancelado_em: new Date().toISOString() }).eq('id', id)
    if (error) return setErro('Não foi possível cancelar o convite. Tente novamente.')
    setLink(null)
    void carregar()
  }

  const alterarAcesso = async (membro: Membro) => {
    setErro(null)
    const { error } = await supabase.from('profiles').update({ active: !membro.active }).eq('id', membro.id)
    if (error) return setErro(mensagemErroAuth(error.message, 'Não foi possível alterar o acesso. Tente novamente.'))
    void carregar()
  }

  const salvarQualificacao = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile?.tenant_id) return
    setErro(null)
    setAviso(null)
    setSalvandoQualif(true)
    try {
      await cadastrarQualificacao({
        renews_id: novaQualif.renewsId,
        tenant_id: profile.tenant_id,
        user_id: novaQualif.userId,
        method: novaQualif.method as ENDMethod,
        level: Number(novaQualif.level),
        cert_number: novaQualif.certNumber.trim(),
        issuer: novaQualif.issuer.trim(),
        valid_until: novaQualif.validUntil,
      })
      setAviso(novaQualif.renewsId ? 'Renovação cadastrada. O certificado anterior fica no histórico.' : 'Certificado cadastrado.')
      setNovaQualif(QUALIFICACAO_VAZIA)
      setQualificacoes(await qualificacoesDaEquipe())
    } catch (err) {
      setErro(mensagemCadastro(err, 'Não foi possível cadastrar o certificado. Confira os dados e tente novamente.'))
    } finally {
      setSalvandoQualif(false)
    }
  }

  const renovar = (q: Qualificacao) => {
    setErro(null)
    setAviso(null)
    setNovaQualif({ userId: q.user_id, method: q.method, level: String(q.level ?? 2), certNumber: '', issuer: q.issuer, validUntil: '', renewsId: q.id })
    document.getElementById('form-certificado')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const salvarExame = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile?.tenant_id) return
    setErro(null)
    setAviso(null)
    setSalvandoExame(true)
    try {
      await cadastrarExameVista(profile.tenant_id, { user_id: novoExame.userId, exam_date: novoExame.examDate, attested_by: novoExame.attestedBy.trim() })
      setNovoExame(EXAME_VAZIO)
      setAviso('Exame de vista registrado.')
      setExames(await examesDeVista())
    } catch (err) {
      setErro(mensagemCadastro(err, 'Não foi possível registrar o exame. Confira os dados e tente novamente.'))
    } finally {
      setSalvandoExame(false)
    }
  }

  const apagarQualificacao = async (q: Qualificacao) => {
    setErro(null)
    setAviso(null)
    try {
      await removerQualificacao(q.id)
      setQualificacoes(await qualificacoesDaEquipe())
    } catch (err) {
      const usada = (err as { code?: string })?.code === '23503'
      setErro(usada
        ? 'Este certificado já foi usado em laudo ou renovado e fica guardado no histórico. Ele não pode ser removido.'
        : 'Não foi possível remover o certificado. Tente novamente.')
    }
  }

  const nomeDe = (id: string) => membros.find((m) => m.id === id)?.full_name ?? 'Pessoa removida'
  const renovados = new Set(qualificacoes.map((q) => q.renews_id).filter(Boolean))
  const renovando = novaQualif.renewsId ? qualificacoes.find((q) => q.id === novaQualif.renewsId) : null
  const ultimoExame = (userId: string) => exames.find((e) => e.user_id === userId)

  if (profile?.role !== 'admin') {
    return (
      <div className="lf-pagina">
        <h1 className="lf-titulo">Equipe</h1>
        <p className="lf-descricao">Só o administrador da conta gerencia a equipe.</p>
      </div>
    )
  }

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">Equipe</h1>
      <div className="lf-coluna-secoes" style={{ maxWidth: '760px' }}>
        {erro && <p className="lf-alerta" role="alert">{erro}</p>}
        {aviso && <p className="lf-descricao" role="status"><strong>{aviso}</strong></p>}

        <Secao titulo="Convidar pessoa" descricao="A pessoa entra na sua empresa, sem preencher dados da empresa nem pagamento.">
          <form onSubmit={convidar} className="lf-coluna">
            <div className="lf-grade">
              <Campo rotulo="E-mail da pessoa" tipo="email" obrigatorio valor={email} aoMudar={setEmail} />
              <Selecao
                rotulo="Função"
                valor={papel}
                aoMudar={(v) => setPapel(v as Convite['papel'])}
                opcoes={[
                  { valor: 'inspector', rotulo: 'Inspetor' },
                  { valor: 'supervisor', rotulo: 'Supervisor' },
                ]}
              />
            </div>
            <button type="submit" className="lf-botao lf-botao-primario" disabled={enviando}>
              <UserPlus size={16} strokeWidth={1.75} /> {enviando ? 'Criando...' : 'Criar convite'}
            </button>
          </form>
          {link && (
            <div className="lf-linha" role="status">
              <strong>Convite criado para {link.email}</strong>
              <p className="lf-descricao">Envie este link por e-mail ou mensagem. Ele vale por 7 dias, serve só para esse e-mail e não aparece de novo depois que você sair desta tela.</p>
              <Campo rotulo="Link do convite" valor={link.endereco} aoMudar={() => undefined} />
              <button type="button" className="lf-botao" onClick={copiar}>
                {copiado ? <Check size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />} {copiado ? 'Link copiado' : 'Copiar link'}
              </button>
            </div>
          )}
        </Secao>

        <Secao titulo="Convites abertos">
          {carregando ? <p className="lf-descricao">Carregando...</p> : convites.length === 0 ? (
            <p className="lf-descricao">Nenhum convite aberto.</p>
          ) : (
            <ul className="lf-lista">
              {convites.map((c) => (
                <li key={c.id}>
                  <div>
                    <strong>{c.email}</strong>
                    <span className="lf-descricao">{NOME_FUNCAO[c.papel]}, vale até {dataCurta(c.expira_em)}</span>
                  </div>
                  <button type="button" className="lf-botao" onClick={() => void cancelar(c.id)} aria-label={`Cancelar convite de ${c.email}`}>Cancelar convite</button>
                </li>
              ))}
            </ul>
          )}
        </Secao>

        <Secao titulo="Certificados ISO 9712" descricao="Certificado de cada pessoa por método e nível (no Brasil, emitido pelo SNQC/Abendi). Depois de cadastrado, o certificado não muda: na renovação, cadastre o novo e o anterior fica no histórico. O laudo só é enviado com o certificado do próprio inspetor, do mesmo método e válido na data do ensaio.">
          <form id="form-certificado" onSubmit={salvarQualificacao} className="lf-coluna">
            {renovando && <p className="lf-descricao"><strong>Renovando {descreverQualificacao(renovando)} de {nomeDe(renovando.user_id)}</strong></p>}
            <div className="lf-grade">
              <Selecao rotulo="Pessoa" valor={novaQualif.userId} vazio="Escolha a pessoa" aoMudar={(v) => setNovaQualif((q) => ({ ...q, userId: v, renewsId: null }))}
                opcoes={membros.filter((m) => m.active).map((m) => ({ valor: m.id, rotulo: m.full_name }))} />
              <Selecao rotulo="Método" valor={novaQualif.method} vazio="Escolha o método" aoMudar={(v) => setNovaQualif((q) => ({ ...q, method: v, renewsId: null }))} opcoes={METODOS} />
              <Selecao rotulo="Nível" valor={novaQualif.level} aoMudar={(v) => setNovaQualif((q) => ({ ...q, level: v }))}
                opcoes={[{ valor: '1', rotulo: 'Nível 1' }, { valor: '2', rotulo: 'Nível 2' }, { valor: '3', rotulo: 'Nível 3' }]} />
              <Campo rotulo="Número do certificado" obrigatorio valor={novaQualif.certNumber} aoMudar={(v) => setNovaQualif((q) => ({ ...q, certNumber: v }))} />
              <Campo rotulo="Organismo certificador" obrigatorio placeholder="Ex: SNQC/Abendi" valor={novaQualif.issuer} aoMudar={(v) => setNovaQualif((q) => ({ ...q, issuer: v }))} />
              <Campo rotulo="Válido até" tipo="date" obrigatorio valor={novaQualif.validUntil} aoMudar={(v) => setNovaQualif((q) => ({ ...q, validUntil: v }))} />
            </div>
            <div className="lf-linha-botoes">
              <button type="submit" className="lf-botao lf-botao-primario" disabled={salvandoQualif || !novaQualif.userId || !novaQualif.method}>
                <BadgeCheck size={16} strokeWidth={1.75} /> {salvandoQualif ? 'Salvando...' : renovando ? 'Cadastrar renovação' : 'Cadastrar certificado'}
              </button>
              {renovando && <button type="button" className="lf-botao" onClick={() => setNovaQualif(QUALIFICACAO_VAZIA)}>Cancelar renovação</button>}
            </div>
          </form>
          {carregando ? <p className="lf-descricao">Carregando...</p> : qualificacoes.length === 0 ? (
            <p className="lf-descricao">Nenhum certificado cadastrado.</p>
          ) : (
            <ul className="lf-lista">
              {qualificacoes.map((q) => {
                const historico = renovados.has(q.id)
                const dias = diasAte(q.valid_until)
                return (
                  <li key={q.id}>
                    <div>
                      <strong>{nomeDe(q.user_id)}: {METHOD_LABELS[q.method]?.label ?? q.method}</strong>
                      <span className="lf-descricao">{descreverQualificacao(q)}, válido até {dataDoDia(q.valid_until)}</span>
                      {historico && <span className="lf-descricao"><strong>Renovado</strong>: fica no histórico</span>}
                      {!historico && !qualificacaoValida(q) && <span className="lf-alerta" role="status">Vencido</span>}
                      {!historico && qualificacaoValida(q) && dias <= 60 && <span className="lf-descricao"><strong>Vence em {dias} {dias === 1 ? 'dia' : 'dias'}</strong></span>}
                    </div>
                    {!historico && (
                      <div className="lf-linha-botoes" style={{ flexDirection: 'row' }}>
                        <button type="button" className="lf-botao" onClick={() => renovar(q)} aria-label={`Renovar certificado ${q.cert_number} de ${nomeDe(q.user_id)}`}>
                          <RefreshCw size={16} strokeWidth={1.75} /> Renovar
                        </button>
                        <button type="button" className="lf-botao" onClick={() => void apagarQualificacao(q)} aria-label={`Remover certificado ${q.cert_number} de ${nomeDe(q.user_id)}`}>Remover</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Secao>

        <Secao titulo="Exame de vista" descricao="A ISO 9712 exige exame de vista do inspetor uma vez por ano. Registre só quando a pessoa estiver apta. Por ser dado de saúde, o sistema guarda apenas a data, a validade (1 ano) e quem atestou. O registro não pode ser alterado nem apagado.">
          <form onSubmit={salvarExame} className="lf-coluna">
            <div className="lf-grade">
              <Selecao rotulo="Pessoa" valor={novoExame.userId} vazio="Escolha a pessoa" aoMudar={(v) => setNovoExame((x) => ({ ...x, userId: v }))}
                opcoes={membros.filter((m) => m.active).map((m) => ({ valor: m.id, rotulo: m.full_name }))} />
              <Campo rotulo="Data do exame" tipo="date" obrigatorio valor={novoExame.examDate} aoMudar={(v) => setNovoExame((x) => ({ ...x, examDate: v }))} />
              <Campo rotulo="Atestado por" obrigatorio placeholder="Médico ou clínica" valor={novoExame.attestedBy} aoMudar={(v) => setNovoExame((x) => ({ ...x, attestedBy: v }))} />
            </div>
            <button type="submit" className="lf-botao lf-botao-primario" disabled={salvandoExame || !novoExame.userId || !novoExame.examDate || novoExame.examDate > hoje()}>
              <Eye size={16} strokeWidth={1.75} /> {salvandoExame ? 'Salvando...' : 'Registrar exame'}
            </button>
          </form>
          {carregando ? <p className="lf-descricao">Carregando...</p> : (
            <ul className="lf-lista">
              {membros.filter((m) => m.active).map((m) => {
                const ex = ultimoExame(m.id)
                const s = situacaoValidade(ex?.valid_until ?? null)
                return (
                  <li key={m.id}>
                    <div>
                      <strong>{m.full_name}</strong>
                      {ex ? (
                        <span className="lf-descricao">Exame de {dataDoDia(ex.exam_date)}, atestado por {ex.attested_by}</span>
                      ) : null}
                      {!ex || s.vencida
                        ? <span className="lf-alerta" role="status">{ex ? `Exame vencido em ${dataDoDia(ex.valid_until)}` : 'Sem exame de vista registrado'}</span>
                        : <span className="lf-descricao">{s.perto ? <strong>{s.texto}</strong> : s.texto}</span>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Secao>

        <Secao titulo="Pessoas da equipe">
          {carregando ? <p className="lf-descricao">Carregando...</p> : (
            <ul className="lf-lista">
              {membros.map((m) => (
                <li key={m.id}>
                  <div>
                    <strong>{m.full_name}</strong>
                    <span className="lf-descricao">{NOME_FUNCAO[m.role]}, {m.active ? 'ativo' : 'desativado'}</span>
                  </div>
                  {m.id !== user?.id && (
                    <button type="button" className="lf-botao" onClick={() => void alterarAcesso(m)} aria-label={`${m.active ? 'Desativar' : 'Reativar'} ${m.full_name}`}>
                      {m.active ? 'Desativar' : 'Reativar'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Secao>
      </div>
    </div>
  )
}
