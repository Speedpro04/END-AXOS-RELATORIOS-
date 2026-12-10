import React, { useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { API_BASE_URL } from '../config'
import { CHAVE_CONVITE, useAuth, VERSAO_DOCUMENTOS_LEGAIS } from '../contexts/AuthContext'
import { CabecalhoLaudo, Campo, Secao, Selecao } from '../components/laudo/CamposLaudo'
import { mensagemErroAuth } from '../utils/errosAuth'
import { t } from '../i18n'

// Planos com pagamento pela Stripe: o servidor cria a página de pagamento de cada pedido
// (30 dias grátis na primeira contratação, cartão obrigatório). Ver routers/contratacao.py.
export const PLANOS: { valor: string; rotulo: string; pagamentoOnline?: boolean }[] = [
  { valor: 'individual', rotulo: t('Individual: 1 inspetor, R$ 147 por mês', 'Individual: 1 inspector, R$ 147 per month', 'Individual: 1 inspector, R$ 147 por mes'), pagamentoOnline: true },
  { valor: 'equipe_3', rotulo: t('Equipe 3: até 3 inspetores, R$ 397 por mês', 'Team 3: up to 3 inspectors, R$ 397 per month', 'Equipo 3: hasta 3 inspectores, R$ 397 por mes'), pagamentoOnline: true },
  { valor: 'equipe_5', rotulo: t('Equipe 5: até 5 inspetores, R$ 597 por mês', 'Team 5: up to 5 inspectors, R$ 597 per month', 'Equipo 5: hasta 5 inspectores, R$ 597 por mes'), pagamentoOnline: true },
  { valor: 'equipe_10', rotulo: t('Equipe 10: até 10 inspetores, R$ 997 por mês', 'Team 10: up to 10 inspectors, R$ 997 per month', 'Equipo 10: hasta 10 inspectores, R$ 997 por mes'), pagamentoOnline: true },
  { valor: 'sob_consulta', rotulo: t('Acima de 10 inspetores: sob consulta', 'Over 10 inspectors: on request', 'Más de 10 inspectores: a consultar') },
]

type Pagamento = { pagamento_url: string; teste_gratis: boolean }

export const CHAVE_PLANO_ESCOLHIDO = 'axos_plano_escolhido'

/** Guarda o plano do card da página inicial, inclusive durante o cadastro. */
export function lembrarPlanoDaUrl() {
  const plano = new URLSearchParams(window.location.search).get('plano')
  if (plano && PLANOS.some((p) => p.valor === plano)) localStorage.setItem(CHAVE_PLANO_ESCOLHIDO, plano)
  // O token do convite não fica no endereço nem no histórico do navegador
  const params = new URLSearchParams(window.location.search)
  const convite = params.get('convite')
  if (convite) {
    localStorage.setItem(CHAVE_CONVITE, convite)
    window.history.replaceState(null, '', '/app')
  }
}

export const ContratarPage: React.FC<{ aoVoltar: () => void; aoIrAoSistema: () => void; encerrado: boolean }> = ({ aoVoltar, aoIrAoSistema, encerrado }) => {
  const { user, profile } = useAuth()
  // Decisão do dono do produto (19/11/2026): o formulário começa vazio, sem plano nem dados preenchidos
  const [plano, setPlano] = useState('')
  const [razao, setRazao] = useState('')
  const [documento, setDocumento] = useState('')
  const [responsavel, setResponsavel] = useState('')
  const [telefone, setTelefone] = useState('')
  const [email, setEmail] = useState('')
  const [endereco, setEndereco] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [enviado, setEnviado] = useState(false)
  const [aceite, setAceite] = useState(false)
  // Quem já usou os 30 dias grátis: avisa que a cobrança começa hoje e espera a confirmação
  const [semTeste, setSemTeste] = useState<string | null>(null)

  const semConta = !user
  const individual = plano === 'individual'
  const digitos = documento.replace(/\D/g, '')
  const pagamentoOnline = Boolean(PLANOS.find((p) => p.valor === plano)?.pagamentoOnline)

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (semTeste) {
      window.location.assign(semTeste)
      return
    }
    setErro(null)
    if (!plano) return setErro(t('Escolha um plano.', 'Choose a plan.', 'Elija un plan.'))
    if (individual ? ![11, 14].includes(digitos.length) : digitos.length !== 14) {
      return setErro(individual ? t('Informe um CPF com 11 números ou um CNPJ com 14 números.', 'Enter a CPF with 11 digits or a CNPJ with 14 digits (Brazilian tax IDs).', 'Informe un CPF con 11 números o un CNPJ con 14 números (identificación fiscal de Brasil).') : t('Informe um CNPJ com 14 números.', 'Enter a CNPJ with 14 digits.', 'Informe un CNPJ con 14 números.'))
    }
    if (semConta && !aceite) return setErro(t('Para contratar, aceite os Termos de Uso e a Política de Privacidade.', 'To subscribe, accept the Terms of Use and the Privacy Policy.', 'Para contratar, acepte los Términos de Uso y la Política de Privacidad.'))
    setEnviando(true)
    const pedido = semConta ? await gravarPedidoSemConta() : await gravarPedidoDaConta()
    if ('erro' in pedido) {
      setEnviando(false)
      return setErro(pedido.erro)
    }
    localStorage.removeItem(CHAVE_PLANO_ESCOLHIDO)
    if (!pagamentoOnline) {
      setEnviando(false)
      setEnviado(true)
      return
    }
    // O servidor cria a página da Stripe deste pedido (o número do pedido já vai junto).
    // Sem conta, a página já veio junto com o pedido; com conta, o servidor cria agora.
    const pagamento: Pagamento | { erro: string } = semConta
      ? (pedido as { id: string } & Pagamento)
      : await abrirPagamentoDaConta(pedido.id)
    if ('erro' in pagamento) {
      setEnviando(false)
      return setErro(pagamento.erro)
    }
    if (!pagamento.teste_gratis) {
      setSemTeste(pagamento.pagamento_url)
      setEnviando(false)
      return
    }
    window.location.assign(pagamento.pagamento_url)
  }

  const abrirPagamentoDaConta = async (pedidoId: string): Promise<Pagamento | { erro: string }> => {
    const falha = t('Não foi possível abrir o pagamento. Tente novamente.', 'Could not open the payment. Please try again.', 'No fue posible abrir el pago. Intente de nuevo.')
    const { data: sessao } = await supabase.auth.getSession()
    const token = sessao.session?.access_token
    if (!token) return { erro: t('Sua sessão expirou. Entre de novo para contratar.', 'Your session expired. Sign in again to subscribe.', 'Su sesión venció. Ingrese de nuevo para contratar.') }
    try {
      const resposta = await fetch(`${API_BASE_URL}/api/contratacao/pagamento`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ pedido_id: pedidoId }),
      })
      const corpo = await resposta.json().catch(() => null)
      if (!resposta.ok) return { erro: typeof corpo?.detail === 'string' ? corpo.detail : falha }
      return corpo as Pagamento
    } catch {
      return { erro: falha }
    }
  }

  const gravarPedidoDaConta = async (): Promise<{ id: string } | { erro: string }> => {
    const { data, error } = await supabase.rpc('solicitar_contratacao', {
      p_plano: plano,
      p_razao_social: razao,
      p_documento: digitos,
      p_responsavel: responsavel,
      p_telefone: telefone,
      p_email: email,
      p_endereco: endereco,
    })
    if (error) return { erro: mensagemErroAuth(error.message, t('Não foi possível enviar o pedido. Tente novamente.', 'Could not send the request. Please try again.', 'No fue posible enviar el pedido. Intente de nuevo.')) }
    return { id: data as string }
  }

  const gravarPedidoSemConta = async (): Promise<({ id: string } & Pagamento) | { erro: string }> => {
    const falha = t('Não foi possível enviar o pedido. Tente novamente.', 'Could not send the request. Please try again.', 'No fue posible enviar el pedido. Intente de nuevo.')
    try {
      const resposta = await fetch(`${API_BASE_URL}/api/contratacao/pedido`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plano,
          razao_social: razao,
          documento: digitos,
          responsavel,
          email,
          aceite_versao: VERSAO_DOCUMENTOS_LEGAIS,
          telefone: telefone || null,
          endereco: endereco || null,
        }),
      })
      const corpo = await resposta.json().catch(() => null)
      if (!resposta.ok) return { erro: typeof corpo?.detail === 'string' ? corpo.detail : falha }
      return { id: corpo.pedido_id, pagamento_url: corpo.pagamento_url, teste_gratis: corpo.teste_gratis }
    } catch {
      return { erro: falha }
    }
  }

  if (!semConta && profile?.role !== 'admin') {
    return (
      <div className="lf-pagina">
        <h1 className="lf-titulo">{t('Contratar plano', 'Subscribe to a plan', 'Contratar plan')}</h1>
        <p className="lf-descricao">{t('Só o administrador da conta pode contratar um plano. Fale com o responsável pela sua empresa.', 'Only the account administrator can subscribe to a plan. Talk to the person in charge at your company.', 'Solo el administrador de la cuenta puede contratar un plan. Hable con el responsable de su empresa.')}</p>
        <button type="button" className="lf-botao" onClick={aoVoltar}>{t('Voltar', 'Back', 'Volver')}</button>
      </div>
    )
  }

  if (enviado) {
    return (
      <div className="lf-pagina">
        <section className="lf-secao" role="status">
          <h1 className="lf-titulo" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={24} strokeWidth={1.75} /> {t('Pedido recebido', 'Request received', 'Pedido recibido')}
          </h1>
          <p className="lf-descricao">{t('Vamos entrar em contato para combinar o pagamento e liberar o plano. Os dados da sua conta continuam guardados.', 'We will contact you to arrange payment and activate the plan. Your account data remains stored.', 'Nos comunicaremos para acordar el pago y liberar el plan. Los datos de su cuenta siguen guardados.')}</p>
          <button type="button" className="lf-botao" onClick={aoIrAoSistema}>{t('Voltar ao sistema', 'Back to the system', 'Volver al sistema')}</button>
        </section>
      </div>
    )
  }

  return (
    <div className="lf-pagina">
      <CabecalhoLaudo titulo={t('Contratar plano', 'Subscribe to a plan', 'Contratar plan')} aoVoltar={aoVoltar} />
      {encerrado && (
        <p className="lf-alerta" role="alert" style={{ marginBottom: '24px' }}>
          {t('Sua conta está sem plano ativo. Seus dados continuam guardados: escolha um plano para registrar laudos.', 'Your account has no active plan. Your data remains stored: choose a plan to save reports.', 'Su cuenta no tiene un plan activo. Sus datos siguen guardados: elija un plan para registrar informes.')}
        </p>
      )}
      {semConta && (
        <p className="lf-descricao" style={{ marginBottom: '24px' }}>
          {t('Já tem conta?', 'Already have an account?', '¿Ya tiene cuenta?')} <a href={`/app?entrar=1${plano ? `&plano=${plano}` : ''}`} style={{ color: 'var(--accent-text)' }}>{t('Entre para contratar', 'Sign in to subscribe', 'Ingrese para contratar')}</a>.
        </p>
      )}
      {/* O aviso de erro some assim que o cliente corrige algo (antes ficava até o próximo clique) */}
      {/* Mudou algo depois do aviso de "sem teste grátis": o próximo clique cria um pedido novo */}
      <form onSubmit={enviar} onChange={() => { setErro(null); setSemTeste(null) }} className="lf-coluna-secoes contratar-form">
        <Secao titulo={t('Plano', 'Plan', 'Plan')}>
          <Selecao rotulo={t('Plano escolhido', 'Chosen plan', 'Plan elegido')} valor={plano} vazio={t('Escolha um plano', 'Choose a plan', 'Elija un plan')} opcoes={semConta ? PLANOS.filter((p) => p.pagamentoOnline) : PLANOS} aoMudar={setPlano} />
        </Secao>
        <Secao
          titulo={t('Dados da empresa', 'Company data', 'Datos de la empresa')}
          descricao={semConta
            ? t('Esses dados vão para o pedido e para a cobrança. Use um e-mail que você acessa: é para ele que mandamos o link de criar a senha.', 'This data goes on the order and the billing. Use an email you can access: we send the link to create your password there.', 'Estos datos van al pedido y a la facturación. Use un correo al que tenga acceso: allí enviamos el enlace para crear la contraseña.')
            : t('Esses dados vão para o pedido e para a cobrança.', 'This data goes on the order and the billing.', 'Estos datos van al pedido y a la facturación.')}
        >
          <div className="lf-grade contratar-grade">
            <Campo rotulo={individual ? t('Nome ou razão social', 'Name or company name', 'Nombre o razón social') : t('Razão social', 'Company name', 'Razón social')} obrigatorio valor={razao} aoMudar={setRazao} />
            <Campo rotulo={individual ? t('CPF ou CNPJ', 'CPF or CNPJ', 'CPF o CNPJ') : 'CNPJ'} obrigatorio numerico valor={documento} aoMudar={setDocumento} />
            <Campo rotulo={t('Responsável', 'Contact person', 'Responsable')} obrigatorio valor={responsavel} aoMudar={setResponsavel} />
            <Campo rotulo={t('Telefone', 'Phone', 'Teléfono')} valor={telefone} aoMudar={setTelefone} />
            <Campo rotulo={semConta ? t('E-mail', 'Email', 'Correo') : t('E-mail de cobrança', 'Billing email', 'Correo de facturación')} obrigatorio={semConta} tipo={semConta ? 'email' : 'text'} valor={email} aoMudar={setEmail} />
            <Campo rotulo={t('Endereço', 'Address', 'Dirección')} valor={endereco} aoMudar={setEndereco} />
          </div>
        </Secao>
        <Secao
          titulo={t('Pagamento', 'Payment', 'Pago')}
          descricao={plano === 'sob_consulta'
            ? t('Depois do pedido, entramos em contato para combinar o pagamento e liberar o plano.', 'After the request, we will contact you to arrange payment and activate the plan.', 'Después del pedido, nos comunicamos para acordar el pago y liberar el plan.')
            : `${t('No próximo passo, você informa o cartão na página segura da Stripe. Na primeira contratação, são 30 dias grátis e a primeira cobrança vem só no 31º dia.', 'In the next step, you enter your card on the secure Stripe page. On the first subscription you get 30 days free and the first charge comes only on day 31.', 'En el siguiente paso, informa la tarjeta en la página segura de Stripe. En la primera contratación son 30 días gratis y el primer cobro llega recién el día 31.')} ${semConta ? t('Em seguida, enviamos para o e-mail acima o link para criar sua senha.', 'Then we send the link to create your password to the email above.', 'Luego enviamos al correo de arriba el enlace para crear su contraseña.') : t('Liberamos o plano assim que a Stripe confirmar.', 'We activate the plan as soon as Stripe confirms.', 'Liberamos el plan en cuanto Stripe confirme.')}`}
        >
          {semConta && (
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', lineHeight: 1.4, marginBottom: '16px' }}>
              <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} style={{ width: '20px', height: '20px', flexShrink: 0 }} />
              <span>
                {t('Li e aceito os', 'I have read and accept the', 'Leí y acepto los')} <a href="/termos-de-uso.html" target="_blank" rel="noreferrer" style={{ color: 'var(--accent-text)' }}>{t('Termos de Uso', 'Terms of Use', 'Términos de Uso')}</a> e a{' '}
                <a href="/politica-de-privacidade.html" target="_blank" rel="noreferrer" style={{ color: 'var(--accent-text)' }}>{t('Política de Privacidade', 'Privacy Policy', 'Política de Privacidad')}</a>.
              </span>
            </label>
          )}
          {erro && <p className="lf-alerta" role="alert">{erro}</p>}
          {semTeste && (
            <p className="lf-alerta" role="alert">
              {t('Este CPF ou CNPJ, este e-mail ou esta empresa já usou os 30 dias grátis. Se continuar, a primeira cobrança é feita hoje.', 'This CPF or CNPJ, email or company has already used the 30-day free trial. If you continue, the first charge is made today.', 'Este CPF o CNPJ, este correo o esta empresa ya usó los 30 días gratis. Si continúa, el primer cobro se hace hoy.')}
            </p>
          )}
          <div className="lf-acoes">
            <button type="button" className="lf-botao" onClick={aoVoltar}>{t('Cancelar', 'Cancel', 'Cancelar')}</button>
            <button type="submit" className="lf-botao lf-botao-primario" disabled={enviando}>
              {enviando ? t('Enviando...', 'Sending...', 'Enviando...') : semTeste ? t('Continuar, com cobrança hoje', 'Continue, charged today', 'Continuar, con cobro hoy') : plano === 'sob_consulta' ? t('Enviar pedido', 'Send request', 'Enviar pedido') : t('Continuar para o pagamento', 'Continue to payment', 'Continuar al pago')}
            </button>
          </div>
        </Secao>
      </form>
    </div>
  )
}

/** Dias restantes do teste, ou null quando a empresa já tem plano contratado. */
export function diasDeTeste(plan: string | undefined, fim: string | null | undefined): number | null {
  if (plan !== 'trial' || !fim) return null
  return Math.ceil((new Date(fim).getTime() - Date.now()) / 86_400_000)
}
