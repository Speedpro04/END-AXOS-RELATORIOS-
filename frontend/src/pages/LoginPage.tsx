/**
 * LoginPage – Axos Relatórios
 * Autenticação Real Supabase Auth (E-mail + Senha de no mínimo 8 dígitos)
 * Layout split oficial: painel de marca (grafite) + formulário com suporte a tema
 * Fontes: do próprio sistema, sem serviços externos
 */

import React, { useEffect, useState } from 'react'
import { Eye, EyeOff, Moon, Sun, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react'
import { useTheme } from '../contexts/ThemeContext'
import { CHAVE_CONVITE, useAuth } from '../contexts/AuthContext'
import { CadastroForm, NovaSenhaForm } from './AcessoForms'
import { SeletorIdioma } from '../components/SeletorIdioma'
import { t } from '../i18n'

/* ─── Paletas ────────────────────────────────────────── */
const DARK = {
  pageBg:     '#121315',
  formBg:     '#1A1C1F',
  fieldBg:    '#24272B',
  border:     '#34383D',
  text:       '#E6E8EA',
  textSec:    '#9AA0A6',
  cyan:       '#2FB8D6',
  btnText:    '#06222B',
  labelColor: '#9AA0A6',
  errorBg:    'rgba(239, 68, 68, 0.15)',
  errorBorder:'#ef4444',
  errorText:  '#fca5a5',
  successBg:  'rgba(16, 185, 129, 0.15)',
  successBorder: '#10b981',
  successText: '#6ee7b7',
}

const LIGHT = {
  pageBg:     '#F1F3F4',
  formBg:     '#FFFFFF',
  fieldBg:    '#F1F3F4',
  border:     '#D5DADD',
  text:       '#14181B',
  textSec:    '#5A646B',
  cyan:       '#2FB8D6',
  btnBg:      '#0B3A5B',
  btnText:    '#FFFFFF',
  labelColor: '#5A646B',
  errorBg:    '#fee2e2',
  errorBorder:'#ef4444',
  errorText:  '#991b1b',
  successBg:  '#d1fae5',
  successBorder: '#10b981',
  successText: '#065f46',
}

const BRAND = {
  bg:       '#0D0F11',
  stripe:   '#16191D',
  text:     '#E6E8EA',
  textSec:  '#9AA0A6',
  cyan:     '#2FB8D6',
}

/* ─── A-Scan SVG animado ─────────────────────────────── */
function AScanLine({ color }: { color: string }) {
  const path =
    'M0,40 L60,40 L70,40 L75,10 L80,70 L85,40 L130,40 L140,40 ' +
    'L145,25 L150,55 L155,40 L200,40 L215,40 L220,15 L225,65 ' +
    'L230,40 L280,40 L285,38 L290,42 L340,40 L360,40'

  return (
    <svg
      viewBox="0 0 360 80"
      width="100%"
      height="80"
      aria-hidden="true"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <defs>
        <style>{`
          @media (prefers-reduced-motion: no-preference) {
            .ascan-path {
              stroke-dasharray: 700;
              stroke-dashoffset: 700;
              animation: drawLine 3s ease forwards, pulse 4s 3s ease-in-out infinite;
            }
            @keyframes drawLine {
              to { stroke-dashoffset: 0; }
            }
            @keyframes pulse {
              0%, 100% { opacity: 1; }
              50%       { opacity: 0.55; }
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .ascan-path { stroke-dasharray: none; stroke-dashoffset: 0; }
          }
        `}</style>
      </defs>
      <path
        className="ascan-path"
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/* ─── Componente Principal ───────────────────────────── */
export const LoginPage: React.FC<{ aoEntrar: () => void }> = ({ aoEntrar }) => {
  const { theme, toggleTheme } = useTheme()
  const { emRecuperacao, erroLinkRecuperacao, primeiroAcesso, cancelarRecuperacao, signIn, resetPassword, error: authError, isLoading } = useAuth()
  const C = theme === 'dark' ? DARK : LIGHT

  const [email, setEmail]               = useState('')
  const [password, setPassword]         = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [focusedField, setFocusedField] = useState<string | null>(null)
  const [localError, setLocalError]     = useState<string | null>(null)

  // Fluxo simples de Esqueci a senha
  const [isResetMode, setIsResetMode]   = useState(false)
  // Teste grátis só com cartão (19/11/2026): criar conta pela tela é só para quem recebeu convite da equipe
  const temConvite = Boolean(localStorage.getItem(CHAVE_CONVITE))
  const [isCadastro, setIsCadastro]     = useState(temConvite)
  const [cadastroEnviado, setCadastroEnviado] = useState<string | null>(null)
  const [resetSent, setResetSent]       = useState(false)
  const [resetLoading, setResetLoading] = useState(false)

  // Título próprio da tela de acesso
  useEffect(() => {
    document.title = `${t('Entrar', 'Sign in', 'Ingresar')} | Axos Relatórios`
    return () => { document.title = 'Axos Relatórios' }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLocalError(null)

    if (!email.trim() || !password) {
      setLocalError(t('Por favor, informe seu e-mail e senha.', 'Please enter your email and password.', 'Por favor, ingrese su correo y contraseña.'))
      return
    }

    if (password.length < 8) {
      setLocalError(t('A senha deve ter no mínimo 8 caracteres.', 'The password must have at least 8 characters.', 'La contraseña debe tener al menos 8 caracteres.'))
      return
    }

    const res = await signIn(email, password)
    if (res.success) {
      aoEntrar()
    } else if (res.error) {
      setLocalError(res.error)
    }
  }

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLocalError(null)

    if (!email.trim()) {
      setLocalError(t('Informe o seu e-mail para receber o link de recuperação.', 'Enter your email to receive the recovery link.', 'Ingrese su correo para recibir el enlace de recuperación.'))
      return
    }

    setResetLoading(true)
    const res = await resetPassword(email)
    setResetLoading(false)

    if (res.success) {
      setResetSent(true)
    } else if (res.error) {
      setLocalError(res.error)
    }
  }

  const estiloAcesso = {
    get rotulo() { return labelStyle },
    get campo() { return fieldStyle('acesso') },
    botao: {
      width: '100%', padding: '13px', fontSize: '15px', fontWeight: 700, fontFamily: "'Arial', sans-serif",
      backgroundColor: C.cyan, color: theme === 'dark' ? '#06222B' : '#FFFFFF', border: 'none', borderRadius: '6px',
    } as React.CSSProperties,
    voltar: {
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: 'none', border: 'none',
      color: C.textSec, fontSize: '14px', cursor: 'pointer', padding: '6px',
    } as React.CSSProperties,
    corLink: C.cyan,
    corTexto: C.textSec,
  }

  const fieldStyle = (name: string): React.CSSProperties => ({
    width: '100%',
    boxSizing: 'border-box',
    backgroundColor: C.fieldBg,
    border: `1.5px solid ${focusedField === name ? C.cyan : C.border}`,
    borderRadius: '6px',
    color: C.text,
    fontSize: '15px',
    fontFamily: "'IBM Plex Sans', sans-serif",
    padding: '11px 14px',
    outline: 'none',
    transition: 'border-color 0.15s ease, background-color 0.15s ease',
  })

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '13px',
    fontWeight: 600,
    fontFamily: "'IBM Plex Sans', sans-serif",
    color: C.labelColor,
    marginBottom: '6px',
    letterSpacing: '0.03em',
  }

  // Link vencido ou já usado: volta ao pedido de novo link
  useEffect(() => {
    if (!erroLinkRecuperacao) return
    cancelarRecuperacao()
    setIsResetMode(true)
    setLocalError(t('O link de recuperação expirou ou já foi usado. Peça um novo link.', 'The recovery link has expired or was already used. Request a new link.', 'El enlace de recuperación venció o ya fue usado. Solicite un nuevo enlace.'))
    // Só ao abrir a tela
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const novaSenha = emRecuperacao && !erroLinkRecuperacao
  // Em nova senha e cadastro, o erro de perfil do contexto não interessa
  const activeError = localError || (novaSenha || isCadastro ? null : authError)

  return (
    <>
      <style>{`
        .login-root * { box-sizing: border-box; }
        .login-root { transition: background-color 0.2s ease, color 0.2s ease; }
        .login-form-panel { transition: background-color 0.2s ease; }
        .login-toggle-btn { cursor: pointer; transition: opacity 0.15s ease; }
        .login-toggle-btn:hover { opacity: 0.75; }
      `}</style>

      <div
        className="login-root"
        style={{
          minHeight: '100vh',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: C.pageBg,
          fontFamily: "'IBM Plex Sans', sans-serif",
          position: 'relative',
          padding: '24px 16px',
        }}
      >
        {/* Idioma e tema */}
        <div style={{ position: 'fixed', top: '16px', right: '16px', zIndex: 100, display: 'flex', gap: '8px' }}>
        <SeletorIdioma corTexto={C.textSec} corBorda={C.border} corAtivo={C.cyan} fundo={C.formBg} />
        <button
          type="button"
          aria-label={t('Alternar tema', 'Toggle theme', 'Cambiar tema')}
          onClick={toggleTheme}
          className="login-toggle-btn"
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '8px',
            border: `1px solid ${C.border}`,
            backgroundColor: C.formBg,
            color: C.textSec,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0,
          }}
        >
          {theme === 'dark' ? <Sun size={20} color="#E6E8EA" /> : <Moon size={20} color="#5A646B" />}
        </button>
        </div>

        {/* Container 1140px Unificado */}
        <div
          className={isCadastro ? 'login-container login-com-marca' : 'login-container'}
          style={{
            width: '100%',
            maxWidth: '1140px',
            minHeight: 'min(740px, calc(100vh - 48px))',
            display: 'flex',
            margin: 'auto',
            borderRadius: '16px',
            overflow: 'hidden',
            border: `1px solid ${theme === 'dark' ? '#24272B' : '#D5DADD'}`,
            boxShadow: theme === 'dark'
              ? '0 25px 70px rgba(0, 0, 0, 0.65)'
              : '0 20px 60px rgba(0, 0, 0, 0.08)',
            position: 'relative',
          }}
        >
          {/* PAINEL ESQUERDO – Marca */}
          <div
            className="login-brand-panel"
            style={{
              flex: '1 1 50%',
              minWidth: 0,
              backgroundColor: BRAND.bg,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: '44px 48px',
              position: 'relative',
              overflow: 'hidden',
              borderRight: `1px solid ${theme === 'dark' ? '#24272B' : '#E2E6E9'}`,
            }}
          >
            <div style={{
              position: 'absolute',
              inset: 0,
              background: `linear-gradient(135deg, ${BRAND.stripe} 0%, transparent 60%)`,
              pointerEvents: 'none',
            }} />

            {/* Logo Oficial Axos Relatórios */}
            <div style={{
              position: 'relative',
              zIndex: 1,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              width: '100%',
            }}>
              <img
                src="/logo-axos.png"
                alt={t('Axos Relatórios – Tecnologia em Inspeção', 'Axos Relatórios – Inspection Technology', 'Axos Relatórios – Tecnología en Inspección')}
                style={{
                  width: '100%',
                  maxWidth: '300px',
                  height: 'auto',
                  display: 'block',
                  margin: '0 auto',
                  objectFit: 'contain',
                }}
              />
            </div>

            {/* A-Scan animado */}
            <div style={{
              position: 'relative',
              zIndex: 1,
              margin: '0 -16px',
              padding: '24px 0',
            }}>
              <div style={{
                position: 'absolute',
                left: '16px', right: '16px',
                top: '50%',
                height: '1px',
                background: `${BRAND.cyan}22`,
              }} />
              <AScanLine color={BRAND.cyan} />
            </div>

            {/* Textos da marca */}
            <div style={{ position: 'relative', zIndex: 1 }}>
              <h2 style={{
                fontFamily: "'Arial', sans-serif",
                fontWeight: 800,
                fontSize: 'clamp(24px, 2.6vw, 34px)',
                color: BRAND.text,
                lineHeight: 1.15,
                margin: '0 0 20px 0',
                letterSpacing: '-0.01em',
              }}>
                {t('Laudo rápido.', 'Fast reports.', 'Informe rápido.')}<br />
                {t('Registro organizado.', 'Organized records.', 'Registro organizado.')}
              </h2>

              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {[
                  t('16 métodos de END em um só sistema', '16 non-destructive testing methods in one system', '16 métodos de END en un solo sistema'),
                  t('Funciona sem internet no campo', 'Works without internet in the field', 'Funciona sin internet en campo'),
                  t('Laudo em PDF com dados técnicos e fotos', 'PDF report with technical data and photos', 'Informe en PDF con datos técnicos y fotos'),
                ].map((item) => (
                  <li key={item} style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    fontSize: '14px',
                    color: BRAND.textSec,
                    fontFamily: "'IBM Plex Sans', sans-serif",
                  }}>
                    <span style={{ color: BRAND.cyan, marginTop: '2px', flexShrink: 0 }}>—</span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* PAINEL DIREITO – Formulário */}
          <div
            className="login-form-panel"
            role="main"
            style={{
              flex: '1 1 50%',
              minWidth: 0,
              backgroundColor: C.formBg,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: '44px 48px',
              overflowY: 'auto',
            }}
          >
            <div style={{
              width: '100%',
              maxWidth: '440px',
              margin: '0 auto',
              display: 'flex',
              flexDirection: 'column',
              height: '100%',
              justifyContent: 'space-between',
            }}>
              <div>
                <div className="login-mobile-logo" style={{ display: 'none', marginBottom: '20px', textAlign: 'center' }}>
                  <img
                    src="/logo-axos.png"
                    alt="Axos Relatórios"
                    style={{ maxWidth: '220px', width: '100%', height: 'auto', margin: '0 auto', display: 'block' }}
                  />
                </div>

                <div style={{
                  display: 'inline-block',
                  fontSize: '11px',
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: C.cyan,
                  backgroundColor: theme === 'dark' ? '#1e3a40' : '#e0f5f9',
                  border: `1px solid ${C.cyan}44`,
                  borderRadius: '4px',
                  padding: '4px 12px',
                  marginBottom: '12px',
                  fontFamily: "'IBM Plex Sans', sans-serif",
                }}>
                  {t('Portal de Acesso', 'Access Portal', 'Portal de Acceso')}
                </div>

                <h1 style={{
                  fontFamily: "'Arial', sans-serif",
                  fontWeight: 800,
                  fontSize: '28px',
                  color: C.text,
                  letterSpacing: '-0.02em',
                  margin: '0 0 6px 0',
                }}>
                  {novaSenha ? (primeiroAcesso ? t('Primeiro acesso', 'First access', 'Primer acceso') : t('Criar nova senha', 'Create new password', 'Crear nueva contraseña')) : isCadastro ? t('Criar conta', 'Create account', 'Crear cuenta') : isResetMode ? t('Redefinir senha', 'Reset password', 'Restablecer contraseña') : t('Entrar na plataforma', 'Sign in to the platform', 'Ingresar a la plataforma')}
                </h1>
                <p style={{
                  fontSize: '14px',
                  color: C.textSec,
                  margin: '0 0 24px 0',
                  fontFamily: "'IBM Plex Sans', sans-serif",
                }}>
                  {novaSenha
                    ? (primeiroAcesso ? t('Crie a senha da sua conta. Nas próximas vezes, entre com este e-mail e esta senha.', 'Create your account password. Next time, sign in with this email and password.', 'Cree la contraseña de su cuenta. Las próximas veces, ingrese con este correo y esta contraseña.') : t('Escolha a nova senha da sua conta.', 'Choose the new password for your account.', 'Elija la nueva contraseña de su cuenta.'))
                    : isCadastro
                    ? t('Você foi convidado para a equipe de uma empresa. Crie seu acesso ou volte para entrar.', 'You were invited to a company team. Create your access or go back to sign in.', 'Fue invitado al equipo de una empresa. Cree su acceso o vuelva para ingresar.')
                    : isResetMode
                    ? t('Informe seu e-mail para receber o link de recuperação.', 'Enter your email to receive the recovery link.', 'Ingrese su correo para recibir el enlace de recuperación.')
                    : t('Use o e-mail e a senha da sua conta.', 'Use your account email and password.', 'Use el correo y la contraseña de su cuenta.')}
                </p>

                {/* Banner de Erro */}
                {activeError && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: '8px',
                    backgroundColor: C.errorBg,
                    border: `1px solid ${C.errorBorder}`,
                    color: C.errorText,
                    fontSize: '13px',
                    marginBottom: '20px',
                    lineHeight: 1.4,
                  }}>
                    <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>{activeError}</div>
                  </div>
                )}

                {cadastroEnviado && (
                  <div role="status" style={{
                    display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '8px',
                    backgroundColor: C.successBg, border: `1px solid ${C.successBorder}`, color: C.successText,
                    fontSize: '13px', marginBottom: '20px', lineHeight: 1.4,
                  }}>
                    <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>{t('Enviamos um link de confirmação para', 'We sent a confirmation link to', 'Enviamos un enlace de confirmación a')} <strong>{cadastroEnviado}</strong>. {t('Abra o e-mail, confirme e entre com a sua senha.', 'Open the email, confirm and sign in with your password.', 'Abra el correo, confirme e ingrese con su contraseña.')}</div>
                  </div>
                )}

                {/* Banner de Sucesso (Reset de Senha) */}
                {resetSent && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: '8px',
                    backgroundColor: C.successBg,
                    border: `1px solid ${C.successBorder}`,
                    color: C.successText,
                    fontSize: '13px',
                    marginBottom: '20px',
                    lineHeight: 1.4,
                  }}>
                    <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      {t('Link de recuperação enviado para', 'Recovery link sent to', 'Enlace de recuperación enviado a')} <strong>{email}</strong>. {t('Verifique sua caixa de entrada e pasta de spam.', 'Check your inbox and spam folder.', 'Revise su bandeja de entrada y la carpeta de spam.')}
                    </div>
                  </div>
                )}

                {novaSenha ? (
                  <NovaSenhaForm estilo={estiloAcesso} aoErro={setLocalError} />
                ) : isCadastro ? (
                  <CadastroForm
                    estilo={estiloAcesso}
                    aoErro={setLocalError}
                    aoVoltar={() => { setIsCadastro(false); setLocalError(null) }}
                    aoEnviar={(enviadoPara) => { setCadastroEnviado(enviadoPara); setEmail(enviadoPara); setIsCadastro(false); setLocalError(null) }}
                  />
                ) : !isResetMode ? (
                  /* Formulário de Login */
                  <>
                  <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                    {/* E-mail */}
                    <div>
                      <label htmlFor="login-email" style={labelStyle}>{t('E-mail', 'Email', 'Correo')}</label>
                      <input
                        id="login-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onFocus={() => setFocusedField('email')}
                        onBlur={()  => setFocusedField(null)}
                        required
                        autoComplete="email"
                        placeholder={t('seu@email.com', 'you@email.com', 'su@correo.com')}
                        style={fieldStyle('email')}
                      />
                    </div>

                    {/* Senha (com 8 dígitos e link Esqueci minha senha) */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <label htmlFor="login-senha" style={{ ...labelStyle, marginBottom: 0 }}>{t('Senha', 'Password', 'Contraseña')}</label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsResetMode(true)
                            setCadastroEnviado(null)
                            setLocalError(null)
                          }}
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            fontSize: '13px',
                            color: C.cyan,
                            textDecoration: 'underline',
                            padding: 0,
                            minHeight: '24px',
                            fontFamily: "'IBM Plex Sans', sans-serif",
                          }}
                        >
                          {t('Esqueci minha senha', 'Forgot my password', 'Olvidé mi contraseña')}
                        </button>
                      </div>
                      <div style={{ position: 'relative' }}>
                        <input
                          id="login-senha"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          onFocus={() => setFocusedField('senha')}
                          onBlur={()  => setFocusedField(null)}
                          required
                          minLength={8}
                          autoComplete="current-password"
                          placeholder={t('Sua senha', 'Your password', 'Su contraseña')}
                          style={{ ...fieldStyle('senha'), paddingRight: '48px' }}
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? t('Ocultar senha', 'Hide password', 'Ocultar contraseña') : t('Mostrar senha', 'Show password', 'Mostrar contraseña')}
                          onClick={() => setShowPassword(!showPassword)}
                          style={{
                            position: 'absolute', right: '12px', top: '50%',
                            transform: 'translateY(-50%)',
                            background: 'none', border: 'none',
                            cursor: 'pointer', padding: '4px',
                            color: C.textSec, display: 'flex',
                            alignItems: 'center', justifyContent: 'center',
                          }}
                        >
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                    </div>

                    {/* Botão Entrar */}
                    <button
                      type="submit"
                      disabled={isLoading}
                      style={{
                        width: '100%',
                        padding: '13px',
                        fontSize: '16px',
                        fontWeight: 700,
                        fontFamily: "'Arial', sans-serif",
                        letterSpacing: '0.01em',
                        backgroundColor: C.cyan,
                        color: theme === 'dark' ? '#06222B' : '#FFFFFF',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: isLoading ? 'not-allowed' : 'pointer',
                        opacity: isLoading ? 0.75 : 1,
                        transition: 'opacity 0.15s ease, background-color 0.15s ease',
                        marginTop: '4px',
                      }}
                    >
                      {isLoading ? t('Autenticando...', 'Signing in...', 'Ingresando...') : t('Entrar', 'Sign in', 'Ingresar')}
                    </button>
                  </form>

                  {/* 15px abaixo do botão Entrar */}
                  <div style={{ marginTop: '15px', display: 'flex' }}>
                    {temConvite ? (
                      <button
                        type="button"
                        onClick={() => { setIsCadastro(true); setCadastroEnviado(null); setLocalError(null) }}
                        style={{
                          background: 'none', border: 'none', cursor: 'pointer',
                          fontSize: '13px', fontWeight: 600, color: C.cyan, textDecoration: 'underline',
                          padding: 0, minHeight: '24px', fontFamily: "'IBM Plex Sans', sans-serif",
                        }}
                      >
                        {t('Criar conta', 'Create account', 'Crear cuenta')}
                      </button>
                    ) : (
                      // Sem convite, a conta nasce na contratação (30 dias grátis com cartão, pela Stripe)
                      <a
                        href="/#valores"
                        style={{
                          display: 'inline-flex', alignItems: 'center', minHeight: '24px',
                          fontSize: '13px', fontWeight: 600, color: C.cyan, textDecoration: 'underline',
                          fontFamily: "'IBM Plex Sans', sans-serif",
                        }}
                      >
                        {t('Não tem conta? Ver planos', 'No account? See plans', '¿No tiene cuenta? Ver planes')}
                      </a>
                    )}
                  </div>
                  </>
                ) : (
                  /* Formulário de Recuperação de Senha */
                  <form onSubmit={handleResetSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                    <div>
                      <label htmlFor="reset-email" style={labelStyle}>{t('E-mail cadastrado', 'Registered email', 'Correo registrado')}</label>
                      <input
                        id="reset-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onFocus={() => setFocusedField('reset-email')}
                        onBlur={()  => setFocusedField(null)}
                        required
                        placeholder={t('voce@empresa.com.br', 'you@company.com', 'usted@empresa.com')}
                        style={fieldStyle('reset-email')}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={resetLoading}
                      style={{
                        width: '100%',
                        padding: '13px',
                        fontSize: '15px',
                        fontWeight: 700,
                        fontFamily: "'Arial', sans-serif",
                        backgroundColor: C.cyan,
                        color: theme === 'dark' ? '#06222B' : '#FFFFFF',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: resetLoading ? 'not-allowed' : 'pointer',
                        opacity: resetLoading ? 0.75 : 1,
                      }}
                    >
                      {resetLoading ? t('Enviando...', 'Sending...', 'Enviando...') : t('Enviar link de recuperação', 'Send recovery link', 'Enviar enlace de recuperación')}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsResetMode(false)
                        setLocalError(null)
                        setResetSent(false)
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        background: 'none',
                        border: 'none',
                        color: C.textSec,
                        fontSize: '14px',
                        cursor: 'pointer',
                        padding: '6px',
                      }}
                    >
                      <ArrowLeft size={16} /> {t('Voltar para o login', 'Back to sign in', 'Volver al inicio de sesión')}
                    </button>
                  </form>
                )}
              </div>

              {/* Rodapé do formulário */}
              <div style={{ marginTop: 'auto', paddingTop: '24px' }}>
                {!isResetMode && !isCadastro && !novaSenha && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    minHeight: '24px',
                    marginBottom: '16px',
                  }}>
                    <span style={{ fontSize: '13px', color: C.textSec }}>
                      {t('Suporte: suporte@axosrelatorios.com', 'Support: suporte@axosrelatorios.com', 'Soporte: suporte@axosrelatorios.com')}
                    </span>
                  </div>
                )}

                {/* Segurança */}
                <div style={{
                  fontSize: '12px',
                  color: C.textSec,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontFamily: "'IBM Plex Sans', sans-serif",
                }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  {t('Conexão segura SSL/TLS.', 'Secure SSL/TLS connection.', 'Conexión segura SSL/TLS.')}
                </div>
                <div style={{ textAlign: 'center', fontSize: '13px', color: C.textSec, marginTop: '8px' }}>
                  <a href="/termos-de-uso.html" style={{ display: 'inline-block', padding: '4px 0', color: C.cyan }}>{t('Termos de Uso', 'Terms of Use', 'Términos de Uso')}</a>
                  {' · '}
                  <a href="/politica-de-privacidade.html" style={{ display: 'inline-block', padding: '4px 0', color: C.cyan }}>{t('Política de Privacidade', 'Privacy Policy', 'Política de Privacidad')}</a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* CSS responsivo */}
        <style>{`
          @media (max-width: 900px) {
            .login-container:not(.login-com-marca) {
              max-width: 520px !important;
              min-height: auto !important;
            }
            .login-container:not(.login-com-marca) .login-brand-panel { display: none !important; }
            .login-container:not(.login-com-marca) .login-mobile-logo { display: block !important; }
            .login-container:not(.login-com-marca) .login-form-panel {
              flex: 1 1 100% !important;
              padding: 32px 24px !important;
              border-left: none !important;
            }
            /* Criar conta: mesmo conteúdo do computador, com o painel da marca */
            .login-com-marca .login-brand-panel,
            .login-com-marca .login-form-panel { padding: 32px 24px !important; }
          }
          @media (max-width: 640px) {
            .login-com-marca { flex-direction: column; }
            .login-com-marca .login-brand-panel,
            .login-com-marca .login-form-panel { flex: 0 0 auto !important; }
            .login-com-marca .login-brand-panel { border-right: none !important; }
            .login-com-marca .login-brand-panel img { max-width: 220px !important; }
          }
          @media (max-width: 540px) {
            .login-root { padding: 0 !important; }
            .login-container {
              border-radius: 0 !important;
              border: none !important;
              min-height: 100vh !important;
              box-shadow: none !important;
            }
            .login-form-panel { padding: 24px 16px !important; }
          }
        `}</style>
      </div>
    </>
  )
}
