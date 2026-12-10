import React, { useCallback, useEffect, useState } from 'react'
import { termo } from '../termos'
import { FilePlus2, FileText, Plus } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { Campo, CampoArquivo, Secao, Selecao } from '../components/laudo/CamposLaudo'
import { METHOD_LABELS } from '../types/inspection'
import {
  ACEITA_ARQUIVO, abrirArquivo, ativarProcedimento, cadastrarProcedimento, listarProcedimentos, mensagemArquivo,
  mensagemCadastro, removerProcedimento, type Procedimento,
} from '../services/cadastrosTecnicos'
import { LOCALE, t } from '../i18n'

const METODOS = Object.entries(METHOD_LABELS).map(([valor, m]) => ({ valor, rotulo: `${termo(m.label)}, ${termo(m.full)}` }))
const VAZIO = { code: '', title: '', method: '', revision: '', previous_id: null as string | null }

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString(LOCALE)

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
      setErro(t('Não foi possível carregar os procedimentos. Confira a conexão e tente novamente.', 'Could not load procedures. Check the connection and try again.', 'No fue posible cargar los procedimientos. Revise la conexión e intente de nuevo.'))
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
      setAviso(novo.previous_id ? t('Revisão cadastrada. A anterior saiu da lista de escolha, e os laudos que a usaram continuam ligados a ela.', 'Revision registered. The previous one left the selection list, and reports that used it stay linked to it.', 'Revisión registrada. La anterior salió de la lista de selección, y los informes que la usaron siguen vinculados a ella.') : t('Procedimento cadastrado.', 'Procedure registered.', 'Procedimiento registrado.'))
      setNovo(VAZIO); setArquivo(null); setFormKey((n) => n + 1)
      await carregar()
    } catch (err) {
      setErro(mensagemArquivo(err) ?? mensagemCadastro(err, t('Não foi possível cadastrar o procedimento. Confira os dados e tente novamente.', 'Could not register the procedure. Check the data and try again.', 'No fue posible registrar el procedimiento. Revise los datos e intente de nuevo.')))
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
      setErro(mensagemCadastro(err, t('Não foi possível alterar o procedimento. Tente novamente.', 'Could not change the procedure. Please try again.', 'No fue posible modificar el procedimiento. Intente de nuevo.')))
    }
  }

  const remover = async (p: Procedimento) => {
    setErro(null); setAviso(null)
    try {
      await removerProcedimento(p.id)
      await carregar()
    } catch (err) {
      setErro(mensagemCadastro(err, t('Não foi possível remover o procedimento. Tente novamente.', 'Could not remove the procedure. Please try again.', 'No fue posible quitar el procedimiento. Intente de nuevo.')))
    }
  }

  const verArquivo = async (caminho: string) => {
    try { await abrirArquivo(caminho) } catch { setErro(t('Não foi possível abrir o arquivo. Tente novamente.', 'Could not open the file. Please try again.', 'No fue posible abrir el archivo. Intente de nuevo.')) }
  }

  const anterior = novo.previous_id ? lista.find((p) => p.id === novo.previous_id) : null
  const substituidos = new Set(lista.map((p) => p.previous_id).filter(Boolean))

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">{t('Procedimentos', 'Procedures', 'Procedimientos')}</h1>
      <div className="lf-coluna-secoes" style={{ maxWidth: '860px' }}>
        {erro && <p className="lf-alerta" role="alert">{erro}</p>}
        {aviso && <p className="lf-descricao" role="status"><strong>{aviso}</strong></p>}

        {podeCadastrar && (
          <Secao
            titulo={anterior ? t(`Nova revisão de ${anterior.code}`, `New revision of ${anterior.code}`, `Nueva revisión de ${anterior.code}`) : t('Cadastrar procedimento', 'Register procedure', 'Registrar procedimiento')}
            descricao={anterior
              ? t(`A revisão ${anterior.revision} continua guardada e ligada aos laudos que a usaram.`, `Revision ${anterior.revision} remains stored and linked to the reports that used it.`, `La revisión ${anterior.revision} sigue guardada y vinculada a los informes que la usaron.`)
              : t('O inspetor escolhe o procedimento no laudo, e o PDF mostra o código e a revisão usados.', 'The inspector chooses the procedure in the report, and the PDF shows the code and revision used.', 'El inspector elige el procedimiento en el informe, y el PDF muestra el código y la revisión usados.')}
          >
            <form key={formKey} onSubmit={salvar} className="lf-coluna">
              <div className="lf-grade">
                <Campo rotulo={t('Código', 'Code', 'Código')} obrigatorio placeholder={t('Ex: PR-US-001', 'E.g.: PR-US-001', 'Ej.: PR-US-001')} valor={novo.code} aoMudar={(v) => setNovo((n) => ({ ...n, code: v }))} />
                <Campo rotulo={t('Revisão', 'Revision', 'Revisión')} obrigatorio placeholder={t('Ex: 0, 1, A', 'E.g.: 0, 1, A', 'Ej.: 0, 1, A')} valor={novo.revision} aoMudar={(v) => setNovo((n) => ({ ...n, revision: v }))} />
                <Campo rotulo={t('Título', 'Title', 'Título')} obrigatorio valor={novo.title} aoMudar={(v) => setNovo((n) => ({ ...n, title: v }))} />
                <Selecao rotulo={t('Método', 'Method', 'Método')} valor={novo.method} vazio={t('Escolha o método', 'Choose the method', 'Elija el método')} aoMudar={(v) => setNovo((n) => ({ ...n, method: v }))} opcoes={METODOS} />
                <CampoArquivo rotulo={t('Procedimento (PDF, opcional)', 'Procedure (PDF, optional)', 'Procedimiento (PDF, opcional)')} aceita={ACEITA_ARQUIVO} arquivo={arquivo} aoMudar={setArquivo} />
              </div>
              <p className="lf-descricao">{t('Depois de cadastrado, o procedimento não muda. Para corrigir, cadastre uma nova revisão.', 'Once registered, the procedure does not change. To correct it, register a new revision.', 'Una vez registrado, el procedimiento no cambia. Para corregirlo, registre una nueva revisión.')}</p>
              <div className="lf-linha-botoes">
                <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando || !novo.method || !novo.code.trim() || !novo.revision.trim() || !novo.title.trim()}>
                  <Plus size={16} strokeWidth={1.75} /> {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : anterior ? t('Cadastrar revisão', 'Register revision', 'Registrar revisión') : t('Cadastrar procedimento', 'Register procedure', 'Registrar procedimiento')}
                </button>
                {anterior && (
                  <button type="button" className="lf-botao" onClick={() => { setNovo(VAZIO); setFormKey((n) => n + 1) }}>{t('Cancelar revisão', 'Cancel revision', 'Cancelar revisión')}</button>
                )}
              </div>
            </form>
          </Secao>
        )}

        <Secao titulo={t('Procedimentos da empresa', 'Company procedures', 'Procedimientos de la empresa')}>
          {carregando ? <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p> : lista.length === 0 ? (
            <p className="lf-descricao">{t('Nenhum procedimento cadastrado.', 'No procedures registered.', 'Ningún procedimiento registrado.')}</p>
          ) : (
            <ul className="lf-lista">
              {lista.map((p) => (
                <li key={p.id}>
                  <div>
                    <strong>{p.code} rev. {p.revision}: {p.title}</strong>
                    <span className="lf-descricao">{METHOD_LABELS[p.method]?.label ?? p.method}, cadastrado em {dataCurta(p.created_at)}</span>
                    {!p.active && <span className="lf-descricao"><strong>{substituidos.has(p.id) ? t('Substituído por revisão nova', 'Replaced by a new revision', 'Sustituido por una revisión nueva') : t('Desativado', 'Deactivated', 'Desactivado')}</strong>: {t('não aparece para escolha no laudo', 'not available for selection in the report', 'no aparece para elegir en el informe')}</span>}
                  </div>
                  <div className="lf-linha-botoes" style={{ flexDirection: 'row' }}>
                    {p.file_path && (
                      <button type="button" className="lf-botao" onClick={() => void verArquivo(p.file_path!)} aria-label={t(`Ver ${p.code} revisão ${p.revision}`, `View ${p.code} revision ${p.revision}`, `Ver ${p.code} revisión ${p.revision}`)}>
                        <FileText size={16} strokeWidth={1.75} /> {t('Ver PDF', 'View PDF', 'Ver PDF')}
                      </button>
                    )}
                    {podeCadastrar && p.active && (
                      <button type="button" className="lf-botao" onClick={() => novaRevisao(p)} aria-label={t(`Nova revisão de ${p.code}`, `New revision of ${p.code}`, `Nueva revisión de ${p.code}`)}>
                        <FilePlus2 size={16} strokeWidth={1.75} /> {t('Nova revisão', 'New revision', 'Nueva revisión')}
                      </button>
                    )}
                    {podeCadastrar && !substituidos.has(p.id) && (
                      <button type="button" className="lf-botao" onClick={() => void alternar(p)} aria-label={`${p.active ? t('Desativar', 'Deactivate', 'Desactivar') : t('Reativar', 'Reactivate', 'Reactivar')} ${p.code} ${t('revisão', 'revision', 'revisión')} ${p.revision}`}>
                        {p.active ? t('Desativar', 'Deactivate', 'Desactivar') : t('Reativar', 'Reactivate', 'Reactivar')}
                      </button>
                    )}
                    {podeCadastrar && !substituidos.has(p.id) && !p.previous_id && (
                      <button type="button" className="lf-botao" onClick={() => void remover(p)} aria-label={t(`Remover ${p.code} revisão ${p.revision}`, `Remove ${p.code} revision ${p.revision}`, `Quitar ${p.code} revisión ${p.revision}`)}>{t('Remover', 'Remove', 'Quitar')}</button>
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
