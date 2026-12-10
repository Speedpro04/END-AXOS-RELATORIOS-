import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Secao } from '../components/laudo/CamposLaudo'
import { METHOD_LABELS } from '../types/inspection'
import { descreverQualificacao, qualificacoesDaEquipe } from '../services/qualificacoes'
import { dataDoDia, diasAte, examesDeVista, listarAparelhos } from '../services/cadastrosTecnicos'
import { t } from '../i18n'

// Painel de vencimentos (Portaria 62, Fase 2c): certificados ISO 9712, calibrações
// e exames de vista vencidos ou que vencem em até 60 dias. Só na tela por enquanto.

interface Item {
  chave: string
  tipo: string
  descricao: string
  validade: string | null // AAAA-MM-DD; null = sem registro
}

interface Membro { id: string; full_name: string; role: string; can_inspect: boolean; active: boolean }

const GRUPOS = [
  { titulo: t('Vencidos ou sem registro', 'Expired or not recorded', 'Vencidos o sin registro'), descricao: t('Bloqueiam o envio de laudos com ensaio a partir da data de vencimento.', 'They block submitting reports with tests from the expiry date onward.', 'Bloquean el envío de informes con ensayo a partir de la fecha de vencimiento.'), filtro: (d: number | null) => d === null || d < 0 },
  { titulo: t('Vencem em até 30 dias', 'Expire within 30 days', 'Vencen en hasta 30 días'), descricao: t('Providencie a renovação.', 'Arrange the renewal.', 'Gestione la renovación.'), filtro: (d: number | null) => d !== null && d >= 0 && d <= 30 },
  { titulo: t('Vencem em 31 a 60 dias', 'Expire in 31 to 60 days', 'Vencen en 31 a 60 días'), descricao: t('Para planejar.', 'To plan ahead.', 'Para planificar.'), filtro: (d: number | null) => d !== null && d > 30 && d <= 60 },
]

export const VencimentosPage: React.FC = () => {
  const [itens, setItens] = useState<Item[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    ;(async () => {
      try {
        const [perfis, certificados, aparelhos, exames] = await Promise.all([
          supabase.from('profiles').select('id, full_name, role, can_inspect, active'),
          qualificacoesDaEquipe(),
          listarAparelhos(),
          examesDeVista(),
        ])
        if (perfis.error) throw perfis.error
        const membros = ((perfis.data ?? []) as Membro[]).filter((m) => m.active)
        const nome = (id: string) => membros.find((m) => m.id === id)?.full_name
        const lista: Item[] = []

        // Vale só o certificado mais novo de cada pessoa em cada método
        const maisNovo = new Map<string, (typeof certificados)[number]>()
        for (const q of certificados) {
          const chave = `${q.user_id}-${q.method}`
          if ((maisNovo.get(chave)?.valid_until ?? '') < q.valid_until) maisNovo.set(chave, q)
        }
        for (const q of maisNovo.values()) {
          if (!nome(q.user_id)) continue
          lista.push({ chave: `q-${q.id}`, tipo: t('Certificado ISO 9712', 'ISO 9712 Certificate', 'Certificado ISO 9712'), descricao: `${nome(q.user_id)}: ${METHOD_LABELS[q.method]?.label ?? q.method}, ${descreverQualificacao(q)}`, validade: q.valid_until })
        }
        for (const a of aparelhos) {
          if (a.situacao === 'fora_de_uso') continue
          lista.push({ chave: `a-${a.id}`, tipo: t('Calibração', 'Calibration', 'Calibración'), descricao: `${a.name}${a.patrimonio ? `, patrimônio ${a.patrimonio}` : ''}`, validade: a.calibration_valid_until })
        }
        for (const m of membros.filter((x) => x.role === 'inspector' || x.can_inspect)) {
          const ultimo = exames.filter((e) => e.user_id === m.id).sort((x, y) => y.exam_date.localeCompare(x.exam_date))[0]
          lista.push({ chave: `v-${m.id}`, tipo: t('Exame de vista', 'Vision exam', 'Examen de vista'), descricao: m.full_name, validade: ultimo?.valid_until ?? null })
        }
        if (ativo) setItens(lista.sort((x, y) => (x.validade ?? '').localeCompare(y.validade ?? '')))
      } catch {
        if (ativo) setErro(t('Não foi possível carregar os vencimentos. Confira a conexão e tente novamente.', 'Could not load expiry dates. Check the connection and try again.', 'No fue posible cargar los vencimientos. Revise la conexión e intente de nuevo.'))
      }
    })()
    return () => { ativo = false }
  }, [])

  const texto = (i: Item) => {
    if (!i.validade) return t('Sem registro', 'Not recorded', 'Sin registro')
    const dias = diasAte(i.validade)
    if (dias < 0) return t(`Venceu em ${dataDoDia(i.validade)}`, `Expired on ${dataDoDia(i.validade)}`, `Venció el ${dataDoDia(i.validade)}`)
    return `${t('Vence em', 'Expires on', 'Vence el')} ${dataDoDia(i.validade)} (${dias === 0 ? t('hoje', 'today', 'hoy') : dias === 1 ? t('amanhã', 'tomorrow', 'mañana') : t(`${dias} dias`, `${dias} days`, `${dias} días`)})`
  }

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">{t('Vencimentos', 'Expiry Dates', 'Vencimientos')}</h1>
      <div className="lf-coluna-secoes" style={{ maxWidth: '860px' }}>
        {erro && <p className="lf-alerta" role="alert">{erro}</p>}
        {!erro && itens === null && <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p>}
        {itens && GRUPOS.map((g) => {
          const doGrupo = itens.filter((i) => g.filtro(i.validade ? diasAte(i.validade) : null))
          return (
            <Secao key={g.titulo} titulo={`${g.titulo} (${doGrupo.length})`} descricao={g.descricao}>
              {doGrupo.length === 0 ? <p className="lf-descricao">{t('Nada aqui.', 'Nothing here.', 'Nada aquí.')}</p> : (
                <ul className="lf-lista">
                  {doGrupo.map((i) => (
                    <li key={i.chave}>
                      <div>
                        <strong>{i.tipo}</strong>
                        <span className="lf-descricao">{i.descricao}</span>
                        <span className="lf-descricao">{texto(i)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Secao>
          )
        })}
      </div>
    </div>
  )
}
