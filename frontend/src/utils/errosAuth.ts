import { t } from '../i18n'
// Traduz os erros de autenticação para o que a pessoa consegue resolver.
export function mensagemErroAuth(mensagem: string | undefined, padrao: string): string {
  const m = (mensagem ?? '').toLowerCase()
  if (m.includes('invalid api key') || m.includes('no api key')) {
    return t('O sistema está temporariamente indisponível por um erro de configuração. Fale com suporte@axosrelatorios.com.', 'The system is temporarily unavailable due to a configuration error. Contact suporte@axosrelatorios.com.', 'El sistema no está disponible temporalmente por un error de configuración. Escriba a suporte@axosrelatorios.com.')
  }
  if (m.includes('failed to fetch') || m.includes('network')) {
    return t('Sem conexão com o servidor. Confira a internet e tente novamente.', 'No connection to the server. Check the internet and try again.', 'Sin conexión con el servidor. Revise internet e intente de nuevo.')
  }
  if (m.includes('invalid login credentials')) return t('E-mail ou senha incorretos.', 'Incorrect email or password.', 'Correo o contraseña incorrectos.')
  if (m.includes('email not confirmed')) return t('E-mail não confirmado. Verifique sua caixa de entrada.', 'Email not confirmed. Check your inbox.', 'Correo no confirmado. Revise su bandeja de entrada.')
  if (m.includes('already registered') || m.includes('already been registered')) {
    return t('Este e-mail já tem cadastro. Entre na plataforma ou recupere a senha.', 'This email is already registered. Sign in or recover your password.', 'Este correo ya está registrado. Ingrese a la plataforma o recupere la contraseña.')
  }
  if (m.includes('rate limit') || m.includes('security purposes')) {
    return t('Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.', 'Too many attempts in a short time. Wait a few minutes and try again.', 'Demasiados intentos en poco tiempo. Espere unos minutos e intente de nuevo.')
  }
  if (m.includes('should be different')) return t('A nova senha precisa ser diferente da anterior.', 'The new password must be different from the previous one.', 'La nueva contraseña debe ser distinta de la anterior.')
  if (m.includes('password should be') || m.includes('weak password')) {
    return t('Senha fraca. Use pelo menos 8 caracteres, com letras e números.', 'Weak password. Use at least 8 characters, with letters and numbers.', 'Contraseña débil. Use al menos 8 caracteres, con letras y números.')
  }
  if (m.includes('session') && m.includes('missing')) {
    return t('O link expirou. Peça um novo link de recuperação.', 'The link has expired. Request a new recovery link.', 'El enlace venció. Solicite un nuevo enlace de recuperación.')
  }
  if (m.includes('cnpj') || m.includes('cpf') || m.includes('informe o nome') || m.includes('entre na sua conta') || m.includes('escolha um plano') || m.includes('administrador da conta') || m.includes('convite') || m.includes('limite de inspetores') || m.includes('já pertence') || m.includes('e-mail válido') || m.includes('função da pessoa')) return mensagem as string
  return padrao
}
