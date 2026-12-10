import React, { useCallback, useEffect, useState } from 'react'
import { termo } from '../termos'
import { BadgeCheck, Check, Copy, Eye, RefreshCw, UserPlus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Campo, Secao, Selecao } from '../components/laudo/CamposLaudo'
import { mensagemErroAuth } from '../utils/errosAuth'
import { METHOD_LABELS, type ENDMethod } from '../types/inspection'
import { cadastrarQualificacao, descreverQualificacao, qualificacaoValida, qualificacoesDaEquipe, removerQualificacao, type Qualificacao } from '../services/qualificacoes'
import { cadastrarExameVista, diasAte, examesDeVista, mensagemCadastro, situacaoValidade, type ExameVista } from '../services/cadastrosTecnicos'
import { LOCALE, t } from '../i18n'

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
  admin: t('Administrador', 'Administrator', 'Administrador'),
  supervisor: t('Supervisor', 'Supervisor', 'Supervisor'),
  inspector: t('Inspetor', 'Inspector', 'Inspector'),
}

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString(LOCALE)
const dataDoDia = (aaaammdd: string) => aaaammdd.split('-').reverse().join('/')
const METODOS = Object.entries(METHOD_LABELS).map(([valor, m]) => ({ valor, rotulo: `${termo(m.label)}, ${termo(m.full)}` }))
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
      setErro(t('Não foi possível carregar a equipe. Confira a conexão e tente novamente.', 'Could not load the team. Check the connection and try again.', 'No fue posible cargar el equipo. Revise la conexión e intente de nuevo.'))
    } else {
      setMembros((m.data ?? []) as Membro[])
      setConvites((c.data ?? []) as Convite[])
    }
    try {
      const [q, e] = await Promise.all([qualificacoesDaEquipe(), examesDeVista()])
      setQualificacoes(q)
      setExames(e)
    } catch {
      setErro(t('Não foi possível carregar os certificados e exames. Confira a conexão e tente novamente.', 'Could not load certificates and exams. Check the connection and try again.', 'No fue posible cargar los certificados y exámenes. Revise la conexión e intente de nuevo.'))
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
    if (error) return setErro(mensagemErroAuth(error.message, t('Não foi possível criar o convite. Tente novamente.', 'Could not create the invitation. Please try again.', 'No fue posible crear la invitación. Intente de nuevo.')))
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
      setErro(t('Não foi possível copiar. Selecione o link e copie manualmente.', 'Could not copy. Select the link and copy it manually.', 'No fue posible copiar. Seleccione el enlace y cópielo manualmente.'))
    }
  }

  const cancelar = async (id: string) => {
    setErro(null)
    const { error } = await supabase.from('convites').update({ cancelado_em: new Date().toISOString() }).eq('id', id)
    if (error) return setErro(t('Não foi possível cancelar o convite. Tente novamente.', 'Could not cancel the invitation. Please try again.', 'No fue posible cancelar la invitación. Intente de nuevo.'))
    setLink(null)
    void carregar()
  }

  const alterarAcesso = async (membro: Membro) => {
    setErro(null)
    const { error } = await supabase.from('profiles').update({ active: !membro.active }).eq('id', membro.id)
    if (error) return setErro(mensagemErroAuth(error.message, t('Não foi possível alterar o acesso. Tente novamente.', 'Could not change the access. Please try again.', 'No fue posible cambiar el acceso. Intente de nuevo.')))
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
      setAviso(novaQualif.renewsId ? t('Renovação cadastrada. O certificado anterior fica no histórico.', 'Renewal registered. The previous certificate stays in the history.', 'Renovación registrada. El certificado anterior queda en el historial.') : t('Certificado cadastrado.', 'Certificate registered.', 'Certificado registrado.'))
      setNovaQualif(QUALIFICACAO_VAZIA)
      setQualificacoes(await qualificacoesDaEquipe())
    } catch (err) {
      setErro(mensagemCadastro(err, t('Não foi possível cadastrar o certificado. Confira os dados e tente novamente.', 'Could not register the certificate. Check the data and try again.', 'No fue posible registrar el certificado. Revise los datos e intente de nuevo.')))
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
      setAviso(t('Exame de vista registrado.', 'Vision exam recorded.', 'Examen de vista registrado.'))
      setExames(await examesDeVista())
    } catch (err) {
      setErro(mensagemCadastro(err, t('Não foi possível registrar o exame. Confira os dados e tente novamente.', 'Could not record the exam. Check the data and try again.', 'No fue posible registrar el examen. Revise los datos e intente de nuevo.')))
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
        ? t('Este certificado já foi usado em laudo ou renovado e fica guardado no histórico. Ele não pode ser removido.', 'This certificate was already used in a report or renewed and is kept in the history. It cannot be removed.', 'Este certificado ya fue usado en un informe o renovado y queda guardado en el historial. No puede quitarse.')
        : t('Não foi possível remover o certificado. Tente novamente.', 'Could not remove the certificate. Please try again.', 'No fue posible quitar el certificado. Intente de nuevo.'))
    }
  }

  const nomeDe = (id: string) => membros.find((m) => m.id === id)?.full_name ?? t('Pessoa removida', 'Person removed', 'Persona quitada')
  const renovados = new Set(qualificacoes.map((q) => q.renews_id).filter(Boolean))
  const renovando = novaQualif.renewsId ? qualificacoes.find((q) => q.id === novaQualif.renewsId) : null
  const ultimoExame = (userId: string) => exames.find((e) => e.user_id === userId)

  if (profile?.role !== 'admin') {
    return (
      <div className="lf-pagina">
        <h1 className="lf-titulo">{t('Equipe', 'Team', 'Equipo')}</h1>
        <p className="lf-descricao">{t('Só o administrador da conta gerencia a equipe.', 'Only the account administrator manages the team.', 'Solo el administrador de la cuenta gestiona el equipo.')}</p>
      </div>
    )
  }

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">{t('Equipe', 'Team', 'Equipo')}</h1>
      <div className="lf-coluna-secoes" style={{ maxWidth: '760px' }}>
        {erro && <p className="lf-alerta" role="alert">{erro}</p>}
        {aviso && <p className="lf-descricao" role="status"><strong>{aviso}</strong></p>}

        <Secao titulo={t('Convidar pessoa', 'Invite person', 'Invitar persona')} descricao={t('A pessoa entra na sua empresa, sem preencher dados da empresa nem pagamento.', 'The person joins your company without filling in company data or payment.', 'La persona entra en su empresa, sin completar datos de la empresa ni pago.')}>
          <form onSubmit={convidar} className="lf-coluna">
            <div className="lf-grade">
              <Campo rotulo={t('E-mail da pessoa', 'Person’s email', 'Correo de la persona')} tipo="email" obrigatorio valor={email} aoMudar={setEmail} />
              <Selecao
                rotulo={t('Função', 'Role', 'Función')}
                valor={papel}
                aoMudar={(v) => setPapel(v as Convite['papel'])}
                opcoes={[
                  { valor: 'inspector', rotulo: t('Inspetor', 'Inspector', 'Inspector') },
                  { valor: 'supervisor', rotulo: t('Supervisor', 'Supervisor', 'Supervisor') },
                ]}
              />
            </div>
            <button type="submit" className="lf-botao lf-botao-primario" disabled={enviando}>
              <UserPlus size={16} strokeWidth={1.75} /> {enviando ? t('Criando...', 'Creating...', 'Creando...') : t('Criar convite', 'Create invitation', 'Crear invitación')}
            </button>
          </form>
          {link && (
            <div className="lf-linha" role="status">
              <strong>{t(`Convite criado para ${link.email}`, `Invitation created for ${link.email}`, `Invitación creada para ${link.email}`)}</strong>
              <p className="lf-descricao">{t('Envie este link por e-mail ou mensagem. Ele vale por 7 dias, serve só para esse e-mail e não aparece de novo depois que você sair desta tela.', 'Send this link by email or message. It is valid for 7 days, works only for that email and will not appear again after you leave this screen.', 'Envíe este enlace por correo o mensaje. Vale por 7 días, sirve solo para ese correo y no vuelve a aparecer después de salir de esta pantalla.')}</p>
              <Campo rotulo={t('Link do convite', 'Invitation link', 'Enlace de invitación')} valor={link.endereco} aoMudar={() => undefined} />
              <button type="button" className="lf-botao" onClick={copiar}>
                {copiado ? <Check size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />} {copiado ? t('Link copiado', 'Link copied', 'Enlace copiado') : t('Copiar link', 'Copy link', 'Copiar enlace')}
              </button>
            </div>
          )}
        </Secao>

        <Secao titulo={t('Convites abertos', 'Open invitations', 'Invitaciones abiertas')}>
          {carregando ? <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p> : convites.length === 0 ? (
            <p className="lf-descricao">{t('Nenhum convite aberto.', 'No open invitations.', 'Ninguna invitación abierta.')}</p>
          ) : (
            <ul className="lf-lista">
              {convites.map((c) => (
                <li key={c.id}>
                  <div>
                    <strong>{c.email}</strong>
                    <span className="lf-descricao">{NOME_FUNCAO[c.papel]}, vale até {dataCurta(c.expira_em)}</span>
                  </div>
                  <button type="button" className="lf-botao" onClick={() => void cancelar(c.id)} aria-label={t(`Cancelar convite de ${c.email}`, `Cancel invitation for ${c.email}`, `Cancelar invitación de ${c.email}`)}>{t('Cancelar convite', 'Cancel invitation', 'Cancelar invitación')}</button>
                </li>
              ))}
            </ul>
          )}
        </Secao>

        <Secao titulo={t('Certificados ISO 9712', 'ISO 9712 Certificates', 'Certificados ISO 9712')} descricao={t('Certificado de cada pessoa por método e nível (no Brasil, emitido pelo SNQC/Abendi). Depois de cadastrado, o certificado não muda: na renovação, cadastre o novo e o anterior fica no histórico. O laudo só é enviado com o certificado do próprio inspetor, do mesmo método e válido na data do ensaio.', 'Each person’s certificate by method and level (in Brazil, issued by SNQC/Abendi). Once registered, the certificate does not change: on renewal, register the new one and the previous one stays in the history. A report is only submitted with the inspector’s own certificate, for the same method and valid on the test date.', 'Certificado de cada persona por método y nivel (en Brasil, emitido por SNQC/Abendi). Una vez registrado, el certificado no cambia: en la renovación, registre el nuevo y el anterior queda en el historial. El informe solo se envía con el certificado del propio inspector, del mismo método y válido en la fecha del ensayo.')}>
          <form id="form-certificado" onSubmit={salvarQualificacao} className="lf-coluna">
            {renovando && <p className="lf-descricao"><strong>Renovando {descreverQualificacao(renovando)} de {nomeDe(renovando.user_id)}</strong></p>}
            <div className="lf-grade">
              <Selecao rotulo={t('Pessoa', 'Person', 'Persona')} valor={novaQualif.userId} vazio={t('Escolha a pessoa', 'Choose the person', 'Elija la persona')} aoMudar={(v) => setNovaQualif((q) => ({ ...q, userId: v, renewsId: null }))}
                opcoes={membros.filter((m) => m.active).map((m) => ({ valor: m.id, rotulo: m.full_name }))} />
              <Selecao rotulo={t('Método', 'Method', 'Método')} valor={novaQualif.method} vazio={t('Escolha o método', 'Choose the method', 'Elija el método')} aoMudar={(v) => setNovaQualif((q) => ({ ...q, method: v, renewsId: null }))} opcoes={METODOS} />
              <Selecao rotulo={t('Nível', 'Level', 'Nivel')} valor={novaQualif.level} aoMudar={(v) => setNovaQualif((q) => ({ ...q, level: v }))}
                opcoes={[{ valor: '1', rotulo: t('Nível 1', 'Level 1', 'Nivel 1') }, { valor: '2', rotulo: t('Nível 2', 'Level 2', 'Nivel 2') }, { valor: '3', rotulo: t('Nível 3', 'Level 3', 'Nivel 3') }]} />
              <Campo rotulo={t('Número do certificado', 'Certificate number', 'Número del certificado')} obrigatorio valor={novaQualif.certNumber} aoMudar={(v) => setNovaQualif((q) => ({ ...q, certNumber: v }))} />
              <Campo rotulo={t('Organismo certificador', 'Certification body', 'Organismo certificador')} obrigatorio placeholder={t('Ex: SNQC/Abendi', 'E.g.: SNQC/Abendi', 'Ej.: SNQC/Abendi')} valor={novaQualif.issuer} aoMudar={(v) => setNovaQualif((q) => ({ ...q, issuer: v }))} />
              <Campo rotulo={t('Válido até', 'Valid until', 'Válido hasta')} tipo="date" obrigatorio valor={novaQualif.validUntil} aoMudar={(v) => setNovaQualif((q) => ({ ...q, validUntil: v }))} />
            </div>
            <div className="lf-linha-botoes">
              <button type="submit" className="lf-botao lf-botao-primario" disabled={salvandoQualif || !novaQualif.userId || !novaQualif.method}>
                <BadgeCheck size={16} strokeWidth={1.75} /> {salvandoQualif ? t('Salvando...', 'Saving...', 'Guardando...') : renovando ? t('Cadastrar renovação', 'Register renewal', 'Registrar renovación') : t('Cadastrar certificado', 'Register certificate', 'Registrar certificado')}
              </button>
              {renovando && <button type="button" className="lf-botao" onClick={() => setNovaQualif(QUALIFICACAO_VAZIA)}>{t('Cancelar renovação', 'Cancel renewal', 'Cancelar renovación')}</button>}
            </div>
          </form>
          {carregando ? <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p> : qualificacoes.length === 0 ? (
            <p className="lf-descricao">{t('Nenhum certificado cadastrado.', 'No certificates registered.', 'Ningún certificado registrado.')}</p>
          ) : (
            <ul className="lf-lista">
              {qualificacoes.map((q) => {
                const historico = renovados.has(q.id)
                const dias = diasAte(q.valid_until)
                return (
                  <li key={q.id}>
                    <div>
                      <strong>{nomeDe(q.user_id)}: {METHOD_LABELS[q.method]?.label ?? q.method}</strong>
                      <span className="lf-descricao">{descreverQualificacao(q)}, {t('válido até', 'valid until', 'válido hasta')} {dataDoDia(q.valid_until)}</span>
                      {historico && <span className="lf-descricao"><strong>{t('Renovado', 'Renewed', 'Renovado')}</strong>: {t('fica no histórico', 'kept in the history', 'queda en el historial')}</span>}
                      {!historico && !qualificacaoValida(q) && <span className="lf-alerta" role="status">{t('Vencido', 'Expired', 'Vencido')}</span>}
                      {!historico && qualificacaoValida(q) && dias <= 60 && <span className="lf-descricao"><strong>{dias === 1 ? t('Vence em 1 dia', 'Expires in 1 day', 'Vence en 1 día') : t(`Vence em ${dias} dias`, `Expires in ${dias} days`, `Vence en ${dias} días`)}</strong></span>}
                    </div>
                    {!historico && (
                      <div className="lf-linha-botoes" style={{ flexDirection: 'row' }}>
                        <button type="button" className="lf-botao" onClick={() => renovar(q)} aria-label={t(`Renovar certificado ${q.cert_number} de ${nomeDe(q.user_id)}`, `Renew certificate ${q.cert_number} of ${nomeDe(q.user_id)}`, `Renovar certificado ${q.cert_number} de ${nomeDe(q.user_id)}`)}>
                          <RefreshCw size={16} strokeWidth={1.75} /> {t('Renovar', 'Renew', 'Renovar')}
                        </button>
                        <button type="button" className="lf-botao" onClick={() => void apagarQualificacao(q)} aria-label={t(`Remover certificado ${q.cert_number} de ${nomeDe(q.user_id)}`, `Remove certificate ${q.cert_number} of ${nomeDe(q.user_id)}`, `Quitar certificado ${q.cert_number} de ${nomeDe(q.user_id)}`)}>{t('Remover', 'Remove', 'Quitar')}</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Secao>

        <Secao titulo={t('Exame de vista', 'Vision exam', 'Examen de vista')} descricao={t('A ISO 9712 exige exame de vista do inspetor uma vez por ano. Registre só quando a pessoa estiver apta. Por ser dado de saúde, o sistema guarda apenas a data, a validade (1 ano) e quem atestou. O registro não pode ser alterado nem apagado.', 'ISO 9712 requires the inspector’s vision exam once a year. Record it only when the person is fit. Since it is health data, the system keeps only the date, the validity (1 year) and who certified it. The record cannot be changed or deleted.', 'La ISO 9712 exige el examen de vista del inspector una vez al año. Regístrelo solo cuando la persona esté apta. Por ser un dato de salud, el sistema guarda solo la fecha, la validez (1 año) y quién lo certificó. El registro no puede modificarse ni borrarse.')}>
          <form onSubmit={salvarExame} className="lf-coluna">
            <div className="lf-grade">
              <Selecao rotulo={t('Pessoa', 'Person', 'Persona')} valor={novoExame.userId} vazio={t('Escolha a pessoa', 'Choose the person', 'Elija la persona')} aoMudar={(v) => setNovoExame((x) => ({ ...x, userId: v }))}
                opcoes={membros.filter((m) => m.active).map((m) => ({ valor: m.id, rotulo: m.full_name }))} />
              <Campo rotulo={t('Data do exame', 'Exam date', 'Fecha del examen')} tipo="date" obrigatorio valor={novoExame.examDate} aoMudar={(v) => setNovoExame((x) => ({ ...x, examDate: v }))} />
              <Campo rotulo={t('Atestado por', 'Certified by', 'Certificado por')} obrigatorio placeholder={t('Médico ou clínica', 'Doctor or clinic', 'Médico o clínica')} valor={novoExame.attestedBy} aoMudar={(v) => setNovoExame((x) => ({ ...x, attestedBy: v }))} />
            </div>
            <button type="submit" className="lf-botao lf-botao-primario" disabled={salvandoExame || !novoExame.userId || !novoExame.examDate || novoExame.examDate > hoje()}>
              <Eye size={16} strokeWidth={1.75} /> {salvandoExame ? t('Salvando...', 'Saving...', 'Guardando...') : t('Registrar exame', 'Record exam', 'Registrar examen')}
            </button>
          </form>
          {carregando ? <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p> : (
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
                        ? <span className="lf-alerta" role="status">{ex ? t(`Exame vencido em ${dataDoDia(ex.valid_until)}`, `Exam expired on ${dataDoDia(ex.valid_until)}`, `Examen vencido el ${dataDoDia(ex.valid_until)}`) : t('Sem exame de vista registrado', 'No vision exam recorded', 'Sin examen de vista registrado')}</span>
                        : <span className="lf-descricao">{s.perto ? <strong>{s.texto}</strong> : s.texto}</span>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Secao>

        <Secao titulo={t('Pessoas da equipe', 'Team members', 'Personas del equipo')}>
          {carregando ? <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p> : (
            <ul className="lf-lista">
              {membros.map((m) => (
                <li key={m.id}>
                  <div>
                    <strong>{m.full_name}</strong>
                    <span className="lf-descricao">{NOME_FUNCAO[m.role]}, {m.active ? 'ativo' : 'desativado'}</span>
                  </div>
                  {m.id !== user?.id && (
                    <button type="button" className="lf-botao" onClick={() => void alterarAcesso(m)} aria-label={`${m.active ? t('Desativar', 'Deactivate', 'Desactivar') : t('Reativar', 'Reactivate', 'Reactivar')} ${m.full_name}`}>
                      {m.active ? t('Desativar', 'Deactivate', 'Desactivar') : t('Reativar', 'Reactivate', 'Reactivar')}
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
