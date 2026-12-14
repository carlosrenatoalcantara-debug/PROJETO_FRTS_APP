/**
 * TextosPropostaFvConfig.jsx — editor dos textos da proposta FV de grupo.
 * Cada seção abre com o texto vigente (o da empresa ou o padrão do modelo aprovado);
 * só o que difere do padrão é gravado. Condição de pagamento e garantia do serviço
 * são valores estruturados que alimentam os marcadores {pagamento} e {garantia_servico}.
 */
import { useEffect, useState } from 'react'
import { Save, Plus, Trash2 } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../ui/Card'
import Button from '../ui/Button'
import { buscarTextosProposta, salvarTextosProposta } from '../../services/textosPropostaApi'

const num = (v) => (String(v).trim() === '' ? NaN : Number(String(v).replace(',', '.')))

function estadoInicial(padrao, gravado) {
  const secoes = {}
  for (const s of padrao.secoes) {
    const g = gravado.secoes?.[s.id]
    secoes[s.id] = typeof g === 'string' && g.trim() ? g : padrao.textos[s.id]
  }
  const pg = gravado.pagamento ?? padrao.valores.pagamento
  return {
    secoes,
    entrada: String(pg.entrada_r ?? 0),
    marcos: (pg.marcos ?? []).map((m) => ({ descricao: m.descricao ?? '', pct: String(m.pct ?? '') })),
    garantia: typeof gravado.garantia_servico === 'string' && gravado.garantia_servico.trim()
      ? gravado.garantia_servico : padrao.valores.garantia_servico,
  }
}

/** Valida o bloco de pagamento: entrada ≥ 0; marcos com % > 0 somando 100. */
function erroPagamento(e) {
  const entrada = num(e.entrada)
  if (!Number.isFinite(entrada) || entrada < 0) return 'Entrada deve ser um valor maior ou igual a zero.'
  if (e.marcos.length === 0) return null
  const pcts = e.marcos.map((m) => num(m.pct))
  if (pcts.some((p) => !Number.isFinite(p) || p <= 0)) return 'Cada etapa precisa de um percentual maior que zero.'
  const soma = pcts.reduce((a, b) => a + b, 0)
  if (Math.abs(soma - 100) > 0.001) return `Os percentuais das etapas somam ${String(soma).replace('.', ',')}%; precisam somar 100%.`
  return null
}

export default function TextosPropostaFvConfig() {
  const [padrao, setPadrao] = useState(null)
  const [e, setE] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [salvo, setSalvo] = useState(false)
  const [erro, setErro] = useState(null)

  useEffect(() => {
    buscarTextosProposta()
      .then(({ padrao: p, gravado }) => { setPadrao(p); setE(estadoInicial(p, gravado)) })
      .catch((x) => setErro(x.message))
      .finally(() => setCarregando(false))
  }, [])

  const mexer = (fn) => { setE((a) => fn(a)); setSalvo(false) }
  const errPg = e ? erroPagamento(e) : null
  const personalizada = (id) => e.secoes[id].trim() !== '' && e.secoes[id] !== padrao.textos[id]

  async function salvar() {
    setSalvando(true); setErro(null); setSalvo(false)
    try {
      const secoes = {}
      for (const s of padrao.secoes) if (personalizada(s.id)) secoes[s.id] = e.secoes[s.id]
      await salvarTextosProposta({
        secoes,
        pagamento: {
          entrada_r: num(e.entrada),
          marcos: e.marcos.map((m) => ({ descricao: m.descricao.trim(), pct: num(m.pct) })),
        },
        garantia_servico: e.garantia.trim() || padrao.valores.garantia_servico,
      })
      setSalvo(true)
    } catch (x) {
      setErro(x.message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="font-semibold text-brand-ink">Textos da proposta FV</h2>
      </CardHeader>
      <CardBody>
        {carregando && <p className="text-sm text-brand-muted">Carregando…</p>}
        {!carregando && !e && erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
        {e && (
          <div className="space-y-4">
            <p className="text-xs text-brand-muted">
              Textos fixos do PDF da proposta de grupo. Vale para propostas geradas daqui em diante.
              Use os marcadores entre chaves para valores que mudam por proposta:{' '}
              {Object.keys(padrao.marcadores).map((k) => (
                <code key={k} className="mr-1 rounded bg-brand-subtle px-1" title={padrao.marcadores[k]}>{`{${k}}`}</code>
              ))}
            </p>

            <fieldset className="rounded border border-brand-line p-3">
              <legend className="px-1 text-sm font-medium text-brand-ink">Condição de pagamento</legend>
              <label className="block text-sm text-brand-ink" htmlFor="tp-entrada">Entrada na assinatura (R$)</label>
              <input id="tp-entrada" type="text" inputMode="decimal" value={e.entrada}
                onChange={(ev) => mexer((a) => ({ ...a, entrada: ev.target.value }))}
                className="mt-1 w-32 rounded border border-brand-line px-2 py-1 text-sm" />
              <p className="mt-3 text-sm text-brand-ink">Etapas do saldo</p>
              {e.marcos.map((m, i) => (
                <div key={i} className="mt-1 flex items-center gap-2">
                  <input aria-label={`Descrição da etapa ${i + 1}`} value={m.descricao}
                    onChange={(ev) => mexer((a) => ({ ...a, marcos: a.marcos.map((x, j) => (j === i ? { ...x, descricao: ev.target.value } : x)) }))}
                    className="flex-1 rounded border border-brand-line px-2 py-1 text-sm" />
                  <input aria-label={`Percentual da etapa ${i + 1}`} value={m.pct}
                    onChange={(ev) => mexer((a) => ({ ...a, marcos: a.marcos.map((x, j) => (j === i ? { ...x, pct: ev.target.value } : x)) }))}
                    className="w-16 rounded border border-brand-line px-2 py-1 text-sm" />
                  <span className="text-sm text-brand-muted">%</span>
                  <button type="button" aria-label={`Remover etapa ${i + 1}`} className="text-brand-muted hover:text-red-600"
                    onClick={() => mexer((a) => ({ ...a, marcos: a.marcos.filter((_, j) => j !== i) }))}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <div className="mt-2">
                <Button variante="secundario" tamanho="sm" icone={Plus}
                  onClick={() => mexer((a) => ({ ...a, marcos: [...a.marcos, { descricao: '', pct: '' }] }))}>
                  Adicionar etapa
                </Button>
              </div>
              {errPg && <p role="alert" className="mt-2 text-xs text-red-600">{errPg}</p>}
              <label className="mt-3 block text-sm text-brand-ink" htmlFor="tp-garantia">Garantia do serviço de instalação</label>
              <input id="tp-garantia" value={e.garantia}
                onChange={(ev) => mexer((a) => ({ ...a, garantia: ev.target.value }))}
                className="mt-1 w-48 rounded border border-brand-line px-2 py-1 text-sm" />
            </fieldset>

            {padrao.secoes.map((s) => (
              <details key={s.id} className="rounded border border-brand-line p-3">
                <summary className="cursor-pointer text-sm font-medium text-brand-ink">
                  {s.titulo}{' '}
                  <span className="text-xs font-normal text-brand-muted">
                    {personalizada(s.id) ? '· personalizado' : '· padrão'}
                  </span>
                </summary>
                <textarea aria-label={s.titulo} rows={5} maxLength={4000} value={e.secoes[s.id]}
                  onChange={(ev) => mexer((a) => ({ ...a, secoes: { ...a.secoes, [s.id]: ev.target.value } }))}
                  className="mt-2 w-full rounded border border-brand-line px-2 py-1 text-sm" />
                {personalizada(s.id) && (
                  <div className="mt-1">
                    <Button variante="secundario" tamanho="sm"
                      onClick={() => mexer((a) => ({ ...a, secoes: { ...a.secoes, [s.id]: padrao.textos[s.id] } }))}>
                      Voltar ao texto padrão
                    </Button>
                  </div>
                )}
              </details>
            ))}

            <div className="flex items-center gap-3">
              <Button icone={Save} tamanho="sm" onClick={salvar} disabled={salvando || !!errPg}>Salvar textos</Button>
              {salvo && <span className="text-xs text-emerald-700">Textos salvos.</span>}
            </div>
            {erro && <p role="alert" className="text-xs text-red-600">{erro}</p>}
          </div>
        )}
      </CardBody>
    </Card>
  )
}
