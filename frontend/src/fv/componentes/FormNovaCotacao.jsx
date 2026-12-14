import { useState } from 'react'
import { useCotacoes } from '../providers/CotacoesProvider'

/** Tecnologias que o domínio já reconhece (`TECNOLOGIAS_COTACAO`). Lista aberta. */
const TECNOLOGIAS = ['string', 'micro', 'hibrido', 'bess', 'otimizador']

/** Número finito ou undefined — nunca NaN, nunca string vazia virando 0. */
function num(v) {
  if (v === '' || v == null) return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

/**
 * FormNovaCotacao — cria uma cotação — FV-UX-012.
 *
 * Só monta o payload e delega. Nenhuma validação de domínio acontece aqui: se a
 * tecnologia faltar ou o projeto não pertencer à organização, quem recusa é o
 * `CotacaoService`, e a mensagem exibida é a do servidor.
 *
 * O único tratamento local é de TIPO: campo vazio vira `undefined` em vez de 0,
 * para não afirmar uma premissa que o usuário não informou.
 */
export default function FormNovaCotacao({ aoCriar }) {
  const { acoes } = useCotacoes()
  const [aberto, setAberto] = useState(false)
  const [rotulo, setRotulo] = useState('')
  const [tecnologia, setTecnologia] = useState('string')
  const [consumo, setConsumo] = useState('')
  const [tarifa, setTarifa] = useState('')
  const [hsp, setHsp] = useState('')
  const [inflacao, setInflacao] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState(null)

  async function enviar(ev) {
    ev.preventDefault()
    setEnviando(true)
    setErro(null)
    try {
      const nova = await acoes.criar({
        rotulo: rotulo.trim() || null,
        tecnologia,
        premissas: {
          consumo_kwh_mes: num(consumo),
          tarifa_kwh: num(tarifa),
          hsp_kwh_m2_dia: num(hsp),
          // FV-UX-018 (D3): campo VAZIO vira `undefined` — o contrato declara
          // lacuna. `0` digitado é premissa legítima e é preservado como zero.
          // `num()` já distingue os dois casos; nenhum default é aplicado aqui.
          inflacao_energia_aa_pct: num(inflacao),
        },
      })
      setAberto(false)
      setRotulo(''); setConsumo(''); setTarifa(''); setHsp(''); setInflacao('')
      aoCriar?.(nova?.cotacao?._id ?? null)
    } catch (e) {
      setErro(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setEnviando(false)
    }
  }

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-forest"
      >
        Nova cotação
      </button>
    )
  }

  return (
    <form onSubmit={enviar} className="rounded border border-brand-line bg-white p-4">
      <h3 className="text-sm font-semibold text-brand-ink">Nova cotação</h3>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="text-brand-muted">Rótulo</span>
          <input
            value={rotulo} onChange={(e) => setRotulo(e.target.value)}
            placeholder="Cenário A — string"
            className="mt-1 w-full rounded border border-brand-line px-2 py-1"
          />
        </label>
        <label className="text-sm">
          <span className="text-brand-muted">Tecnologia</span>
          <select
            value={tecnologia} onChange={(e) => setTecnologia(e.target.value)}
            className="mt-1 w-full rounded border border-brand-line px-2 py-1"
          >
            {TECNOLOGIAS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-brand-muted">Consumo (kWh/mês)</span>
          <input type="number" min="0" step="any" value={consumo} onChange={(e) => setConsumo(e.target.value)}
            className="mt-1 w-full rounded border border-brand-line px-2 py-1" />
        </label>
        <label className="text-sm">
          <span className="text-brand-muted">Tarifa (R$/kWh)</span>
          <input type="number" min="0" step="any" value={tarifa} onChange={(e) => setTarifa(e.target.value)}
            className="mt-1 w-full rounded border border-brand-line px-2 py-1" />
        </label>
        <label className="text-sm">
          <span className="text-brand-muted">HSP (kWh/m²·dia)</span>
          <input type="number" min="0" step="any" value={hsp} onChange={(e) => setHsp(e.target.value)}
            className="mt-1 w-full rounded border border-brand-line px-2 py-1" />
        </label>
        <label className="text-sm">
          <span className="text-brand-muted">Inflação energética (% a.a.)</span>
          <input
            type="number" min="0" step="any" value={inflacao}
            onChange={(e) => setInflacao(e.target.value)}
            className="mt-1 w-full rounded border border-brand-line px-2 py-1"
          />
          <span className="mt-1 block text-xs text-brand-muted">
            Inflação energética anual considerada neste cenário. Informe 0% se não
            considerar reajuste.
          </span>
        </label>
      </div>

      {erro && <p role="alert" className="mt-3 text-xs text-red-600">{erro}</p>}

      <div className="mt-4 flex gap-2">
        <button type="submit" disabled={enviando}
          className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-forest disabled:bg-brand-muted">
          {enviando ? 'Criando…' : 'Criar cotação'}
        </button>
        <button type="button" onClick={() => { setAberto(false); setErro(null) }}
          className="rounded border border-brand-line px-3 py-1.5 text-sm text-brand-ink hover:bg-brand-cream">
          Cancelar
        </button>
      </div>
    </form>
  )
}
