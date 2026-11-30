import React, { useId, useState } from 'react'
import { ArrowLeft, Eye, EyeOff } from 'lucide-react'
import { CHAVE_CONVITE, useAuth } from '../contexts/AuthContext'

const SENHA_MINIMA = 8

interface EstiloAcesso {
  rotulo: React.CSSProperties
  campo: React.CSSProperties
  botao: React.CSSProperties
  voltar: React.CSSProperties
  corLink: string
  corTexto: string
}

const CampoAcesso: React.FC<{
  rotulo: string
  valor: string
  aoMudar: (v: string) => void
  estilo: EstiloAcesso
  tipo?: string
  obrigatorio?: boolean
  autoComplete?: string
  placeholder?: string
}> = ({ rotulo, valor, aoMudar, estilo, tipo = 'text', obrigatorio = true, autoComplete, placeholder }) => {
  const id = useId()
  const [mostrar, setMostrar] = useState(false)
  const senha = tipo === 'password'
  return (
    <div>
      <label htmlFor={id} style={estilo.rotulo}>{rotulo}</label>
      <div style={{ position: 'relative' }}>
        <input
          id={id}
          type={senha && mostrar ? 'text' : tipo}
          value={valor}
          required={obrigatorio}
          autoComplete={autoComplete}
          placeholder={placeholder}
          onChange={(e) => aoMudar(e.target.value)}
          style={senha ? { ...estilo.campo, paddingRight: '48px' } : estilo.campo}
        />
        {senha && (
          <button
            type="button"
            aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'}
            onClick={() => setMostrar(!mostrar)}
            style={{
              position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)',
              background: 'none', border: 'none', cursor: 'pointer', color: estilo.corTexto,
              minWidth: '40px', minHeight: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            {mostrar ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
    </div>
  )
}

/** Criação do acesso para o teste de 30 dias. Os dados da empresa entram só na contratação. */
export const CadastroForm: React.FC<{
  estilo: EstiloAcesso
  aoVoltar: () => void
  aoErro: (mensagem: string | null) => void
  aoEnviar: (email: string) => void
}> = ({ estilo, aoVoltar, aoErro, aoEnviar }) => {
  const { signUp } = useAuth()
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [aceite, setAceite] = useState(false)
  const [enviando, setEnviando] = useState(false)

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    aoErro(null)
    if (senha.length < SENHA_MINIMA) return aoErro(`A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`)
    if (senha !== confirmacao) return aoErro('As senhas não são iguais.')
    if (!aceite) return aoErro('Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.')
    setEnviando(true)
    const res = await signUp({ email, senha, nome, convite: localStorage.getItem(CHAVE_CONVITE) })
    setEnviando(false)
    if (!res.success) return aoErro(res.error ?? 'Não foi possível criar a conta. Tente novamente.')
    if (res.precisaConfirmar) aoEnviar(email.trim())
  }

  return (
    <form onSubmit={enviar} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <CampoAcesso rotulo="Seu nome" valor={nome} aoMudar={setNome} estilo={estilo} autoComplete="name" />
      <CampoAcesso rotulo={localStorage.getItem(CHAVE_CONVITE) ? 'E-mail que recebeu o convite' : 'E-mail'} tipo="email" valor={email} aoMudar={setEmail} estilo={estilo} autoComplete="email" />
      <CampoAcesso rotulo={`Senha (mínimo ${SENHA_MINIMA} caracteres)`} tipo="password" valor={senha} aoMudar={setSenha} estilo={estilo} autoComplete="new-password" />
      <CampoAcesso rotulo="Confirmar senha" tipo="password" valor={confirmacao} aoMudar={setConfirmacao} estilo={estilo} autoComplete="new-password" />
      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '14px', color: estilo.corTexto, lineHeight: 1.4 }}>
        <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} style={{ width: '20px', height: '20px', flexShrink: 0 }} />
        <span>
          Li e aceito os <a href="/termos-de-uso.html" target="_blank" rel="noreferrer" style={{ color: estilo.corLink }}>Termos de Uso</a> e a{' '}
          <a href="/politica-de-privacidade.html" target="_blank" rel="noreferrer" style={{ color: estilo.corLink }}>Política de Privacidade</a>.
        </span>
      </label>
      <button type="submit" disabled={enviando} style={{ ...estilo.botao, cursor: enviando ? 'not-allowed' : 'pointer', opacity: enviando ? 0.75 : 1 }}>
        {enviando ? 'Criando conta...' : 'Criar conta'}
      </button>
      <button type="button" onClick={aoVoltar} style={estilo.voltar}>
        <ArrowLeft size={16} /> Voltar para o login
      </button>
    </form>
  )
}

/** Tela aberta pelo link do e-mail de recuperação ou de boas-vindas (primeiro acesso). */
export const NovaSenhaForm: React.FC<{
  estilo: EstiloAcesso
  aoErro: (mensagem: string | null) => void
}> = ({ estilo, aoErro }) => {
  const { updateUserPassword, concluirRecuperacao, primeiroAcesso, user } = useAuth()
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [salvando, setSalvando] = useState(false)

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    aoErro(null)
    if (senha.length < SENHA_MINIMA) return aoErro(`A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`)
    if (senha !== confirmacao) return aoErro('As senhas não são iguais.')
    setSalvando(true)
    const res = await updateUserPassword(senha)
    setSalvando(false)
    if (!res.success) return aoErro(res.error ?? 'Não foi possível salvar a senha. Tente novamente.')
    concluirRecuperacao()
  }

  return (
    <form onSubmit={enviar} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {user?.email && (
        <div>
          <label htmlFor="acesso-email" style={estilo.rotulo}>E-mail</label>
          <input id="acesso-email" type="email" value={user.email} readOnly autoComplete="username" style={{ ...estilo.campo, opacity: 0.8 }} />
        </div>
      )}
      <CampoAcesso rotulo={`${primeiroAcesso ? 'Senha' : 'Nova senha'} (mínimo ${SENHA_MINIMA} caracteres)`} tipo="password" valor={senha} aoMudar={setSenha} estilo={estilo} autoComplete="new-password" />
      <CampoAcesso rotulo={primeiroAcesso ? 'Confirmar senha' : 'Confirmar nova senha'} tipo="password" valor={confirmacao} aoMudar={setConfirmacao} estilo={estilo} autoComplete="new-password" />
      <button type="submit" disabled={salvando} style={{ ...estilo.botao, cursor: salvando ? 'not-allowed' : 'pointer', opacity: salvando ? 0.75 : 1 }}>
        {salvando ? 'Salvando...' : primeiroAcesso ? 'Criar senha e entrar' : 'Salvar nova senha'}
      </button>
    </form>
  )
}
