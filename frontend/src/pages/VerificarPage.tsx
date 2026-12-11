import React, { useEffect, useState } from 'react'
import { termo } from '../termos'
import { AlertTriangle, CheckCircle2, FileSearch, ShieldCheck, XCircle } from 'lucide-react'
import { API_BASE_URL } from '../config'
import { LOCALE, t } from '../i18n'

// Página pública aberta pelo QR do PDF oficial: /verificar/{documento}/{revisão}.
// Não pede login. O arquivo conferido nunca sai do aparelho: o SHA-256 é calculado no navegador.

interface Verificacao {
  situacao: 'valido' | 'substituido' | 'cancelado'
  numero: string | null
  revisao: number
  revisao_vigente: number | null   // null: a última revisão emitida foi cancelada
  metodo: string | null
  emitido_em: string | null
  cancelado_em?: string | null
  emissora: { nome: string | null; cnpj: string | null }
  sha256_conteudo: string | null
  sha256_pdf: string | null
  selo: { numero: number; confere: boolean } | null
}

type Estado = { tipo: 'carregando' } | { tipo: 'ok'; dados: Verificacao } | { tipo: 'nao-encontrado' } | { tipo: 'erro'; mensagem: string }

const dataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(LOCALE, { dateStyle: 'long', timeStyle: 'short' }) : ''

async function sha256DoArquivo(arquivo: File): Promise<string> {
  const resumo = await crypto.subtle.digest('SHA-256', await arquivo.arrayBuffer())
  return [...new Uint8Array(resumo)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const VerificarPage: React.FC = () => {
  const [, , documento = '', revisao = ''] = window.location.pathname.split('/')
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' })
  const [conferencia, setConferencia] = useState<{ nome: string; igual: boolean } | null>(null)
  const [conferindo, setConferindo] = useState(false)

  useEffect(() => {
    document.title = t('Verificar laudo | Axos Relatórios', 'Verify report | Axos Relatórios', 'Verificar informe | Axos Relatórios')
    void (async () => {
      try {
        const resposta = await fetch(`${API_BASE_URL}/api/verificar/${encodeURIComponent(documento)}/${encodeURIComponent(revisao)}`)
        if (resposta.status === 404 || resposta.status === 422) return setEstado({ tipo: 'nao-encontrado' })
        if (!resposta.ok) {
          const corpo = await resposta.json().catch(() => ({}))
          return setEstado({ tipo: 'erro', mensagem: String(corpo.detail ?? t('Não foi possível consultar agora. Tente de novo em instantes.', 'Could not check now. Try again in a moment.', 'No fue posible consultar ahora. Intente de nuevo en unos instantes.')) })
        }
        setEstado({ tipo: 'ok', dados: (await resposta.json()) as Verificacao })
      } catch {
        setEstado({ tipo: 'erro', mensagem: t('Sem conexão com o servidor. Confira a internet e tente de novo.', 'No connection to the server. Check the internet and try again.', 'Sin conexión con el servidor. Revise internet e intente de nuevo.') })
      }
    })()
  }, [documento, revisao])

  const conferir = async (arquivo: File | undefined) => {
    if (!arquivo || estado.tipo !== 'ok' || !estado.dados.sha256_pdf) return
    setConferindo(true)
    const hash = await sha256DoArquivo(arquivo)
    setConferencia({ nome: arquivo.name, igual: hash === estado.dados.sha256_pdf })
    setConferindo(false)
  }

  return (
    <main className="verificar-pagina">
      <header className="verificar-topo">
        <img src="/logo-axos.png" alt="Axos Relatórios" />
        <h1><ShieldCheck size={22} strokeWidth={1.75} aria-hidden="true" /> {t('Verificação de laudo', 'Report verification', 'Verificación de informe')}</h1>
      </header>

      {estado.tipo === 'carregando' && <p className="lf-descricao" role="status">{t('Consultando o registro do laudo...', 'Checking the report record...', 'Consultando el registro del informe...')}</p>}

      {estado.tipo === 'nao-encontrado' && (
        <section className="lf-secao verificar-situacao verificar-ruim" role="alert">
          <h2><XCircle size={20} strokeWidth={1.75} aria-hidden="true" /> {t('Laudo não encontrado', 'Report not found', 'Informe no encontrado')}</h2>
          <p>{t('Não existe laudo emitido com este código. Confira se o endereço ou o código QR está completo. Se o problema continuar, peça ao emissor uma cópia do laudo.', 'There is no issued report with this code. Check that the address or QR code is complete. If the problem persists, ask the issuer for a copy of the report.', 'No existe un informe emitido con este código. Verifique que la dirección o el código QR estén completos. Si el problema continúa, pida al emisor una copia del informe.')}</p>
        </section>
      )}

      {estado.tipo === 'erro' && (
        <section className="lf-secao verificar-situacao" role="alert">
          <h2>{t('Não foi possível verificar agora', 'Could not verify now', 'No fue posible verificar ahora')}</h2>
          <p>{estado.mensagem}</p>
        </section>
      )}

      {estado.tipo === 'ok' && (
        <>
          {estado.dados.selo?.confere === false ? null : estado.dados.situacao === 'valido' ? (
            <section className="lf-secao verificar-situacao verificar-bom" role="status">
              <h2><CheckCircle2 size={20} strokeWidth={1.75} aria-hidden="true" /> {t('Laudo autêntico e vigente', 'Authentic report in force', 'Informe auténtico y vigente')}</h2>
              <p>{t('Este laudo está registrado no Axos Relatórios e esta é a revisão em vigor.', 'This report is registered in Axos Relatórios and this is the revision in force.', 'Este informe está registrado en Axos Relatórios y esta es la revisión vigente.')}</p>
            </section>
          ) : estado.dados.situacao === 'cancelado' ? (
            <section className="lf-secao verificar-situacao verificar-ruim" role="alert">
              <h2><XCircle size={20} strokeWidth={1.75} aria-hidden="true" /> {t('Laudo cancelado', 'Report canceled', 'Informe cancelado')}</h2>
              <p>{t('Este laudo foi registrado, mas o emissor o cancelou', 'This report was registered, but the issuer canceled it', 'Este informe fue registrado, pero el emisor lo canceló')}{estado.dados.cancelado_em ? ` ${t('em', 'on', 'el')} ${dataHora(estado.dados.cancelado_em)}` : ''}. {t('Ele não tem mais valor. Procure o emissor.', 'It is no longer valid. Contact the issuer.', 'Ya no tiene validez. Contacte al emisor.')}</p>
            </section>
          ) : (
            <section className="lf-secao verificar-situacao verificar-atencao" role="alert">
              <h2><AlertTriangle size={20} strokeWidth={1.75} aria-hidden="true" /> {t('Laudo substituído', 'Report replaced', 'Informe sustituido')}</h2>
              {estado.dados.revisao_vigente != null ? (
                <p>{t('Este laudo foi registrado, mas foi substituído pela', 'This report was registered, but it was replaced by', 'Este informe fue registrado, pero fue sustituido por la')} <strong>{t('revisão', 'revision', 'revisión')} {estado.dados.revisao_vigente}</strong>. {t('Peça ao emissor a revisão mais nova.', 'Ask the issuer for the newest revision.', 'Pida al emisor la revisión más nueva.')}</p>
              ) : (
                <p>{t('Este laudo foi registrado, mas foi substituído por uma revisão que depois foi cancelada. Ele não está em vigor. Procure o emissor.', 'This report was registered, but it was replaced by a revision that was later canceled. It is not in force. Contact the issuer.', 'Este informe fue registrado, pero fue sustituido por una revisión que luego fue cancelada. No está vigente. Contacte al emisor.')}</p>
              )}
            </section>
          )}

          {estado.dados.selo && !estado.dados.selo.confere && (
            <section className="lf-secao verificar-situacao verificar-ruim" role="alert">
              <h2><XCircle size={20} strokeWidth={1.75} aria-hidden="true" /> {t('Atenção: o selo não confere', 'Warning: the seal does not match', 'Atención: el sello no coincide')}</h2>
              <p>{t('O registro deste laudo não bate com o selo guardado na emissão. Ele pode ter sido alterado depois de emitido. Não use este laudo antes de falar com o emissor.', 'This report’s record does not match the seal stored at issue. It may have been altered after issue. Do not use this report before talking to the issuer.', 'El registro de este informe no coincide con el sello guardado en la emisión. Puede haber sido alterado después de emitido. No use este informe antes de hablar con el emisor.')}</p>
            </section>
          )}

          <section className="lf-secao">
            <h2>{t('Dados do registro', 'Record data', 'Datos del registro')}</h2>
            <dl className="verificar-dados">
              <div><dt>{t('Número do laudo', 'Report number', 'Número del informe')}</dt><dd>{estado.dados.numero}</dd></div>
              <div><dt>{t('Revisão', 'Revision', 'Revisión')}</dt><dd>{estado.dados.revisao}</dd></div>
              <div><dt>{t('Método', 'Method', 'Método')}</dt><dd>{estado.dados.metodo ? termo(estado.dados.metodo) : ''}</dd></div>
              <div><dt>{t('Emitido em', 'Issued on', 'Emitido el')}</dt><dd>{dataHora(estado.dados.emitido_em)}</dd></div>
              <div><dt>{t('Empresa emissora', 'Issuing company', 'Empresa emisora')}</dt><dd>{estado.dados.emissora.nome}{estado.dados.emissora.cnpj ? `, CNPJ ${estado.dados.emissora.cnpj}` : ''}</dd></div>
              <div className="verificar-hash"><dt>{t('SHA-256 do conteúdo', 'Content SHA-256', 'SHA-256 del contenido')}</dt><dd>{estado.dados.sha256_conteudo}</dd></div>
              <div className="verificar-hash"><dt>{t('SHA-256 do PDF oficial', 'Official PDF SHA-256', 'SHA-256 del PDF oficial')}</dt><dd>{estado.dados.sha256_pdf ?? t('PDF ainda não gerado', 'PDF not generated yet', 'PDF todavía no generado')}</dd></div>
              {estado.dados.selo && (
                <div>
                  <dt>{t('Selo da corrente', 'Chain seal', 'Sello de la cadena')}</dt>
                  <dd>
                    nº {estado.dados.selo.numero}:{' '}
                    {estado.dados.selo.confere
                      ? t('confere com o registro e com os selos vizinhos', 'matches the record and the neighboring seals', 'coincide con el registro y con los sellos vecinos')
                      : t('NÃO confere. O registro pode ter sido alterado. Procure o emissor.', 'does NOT match. The record may have been altered. Contact the issuer.', 'NO coincide. El registro puede haber sido alterado. Contacte al emisor.')}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {estado.dados.sha256_pdf && (
            <section className="lf-secao">
              <h2>{t('Conferir o arquivo que você recebeu', 'Check the file you received', 'Verificar el archivo que recibió')}</h2>
              <p className="lf-descricao">{t('Escolha o PDF. O seu aparelho calcula o código SHA-256 e compara com o original. O arquivo não é enviado a lugar nenhum.', 'Choose the PDF. Your device computes the SHA-256 code and compares it with the original. The file is not sent anywhere.', 'Elija el PDF. Su dispositivo calcula el código SHA-256 y lo compara con el original. El archivo no se envía a ningún lugar.')}</p>
              <p className="lf-descricao">{t('O PDF está no computador? Abra o laudo nele e clique no endereço da seção "Autenticidade": esta página abre lá, e você escolhe o arquivo.', 'Is the PDF on your computer? Open the report there and click the address in the "Authenticity" section: this page opens there, and you choose the file.', '¿El PDF está en la computadora? Abra el informe en ella y haga clic en la dirección de la sección "Autenticidad": esta página se abre allí y usted elige el archivo.')}</p>
              <label className="lf-botao lf-botao-primario verificar-arquivo">
                <FileSearch size={16} strokeWidth={1.75} aria-hidden="true" /> {conferindo ? t('Conferindo...', 'Checking...', 'Verificando...') : t('Escolher o PDF', 'Choose the PDF', 'Elegir el PDF')}
                <input type="file" accept="application/pdf,.pdf" onChange={(e) => { void conferir(e.target.files?.[0]); e.target.value = '' }} />
              </label>
              {conferencia && (conferencia.igual ? (
                <p className="verificar-resultado verificar-bom" role="status"><CheckCircle2 size={18} strokeWidth={1.75} aria-hidden="true" /> {t(`O arquivo "${conferencia.nome}" é idêntico ao PDF oficial.`, `The file "${conferencia.nome}" is identical to the official PDF.`, `El archivo "${conferencia.nome}" es idéntico al PDF oficial.`)}</p>
              ) : (
                <p className="verificar-resultado verificar-ruim" role="alert"><XCircle size={18} strokeWidth={1.75} aria-hidden="true" /> {t(`O arquivo "${conferencia.nome}" NÃO é idêntico ao PDF oficial. Ele foi alterado ou é outro documento.`, `The file "${conferencia.nome}" is NOT identical to the official PDF. It was altered or is another document.`, `El archivo "${conferencia.nome}" NO es idéntico al PDF oficial. Fue alterado o es otro documento.`)}</p>
              ))}
            </section>
          )}
        </>
      )}

      <p className="verificar-rodape">
        {t('A verificação confirma que o documento corresponde ao registro do sistema Axos Relatórios. Ela não substitui assinatura digital ICP-Brasil.', 'The verification confirms that the document matches the Axos Relatórios record. It does not replace an ICP-Brasil digital signature.', 'La verificación confirma que el documento corresponde al registro del sistema Axos Relatórios. No sustituye la firma digital ICP-Brasil.')}
      </p>
    </main>
  )
}
