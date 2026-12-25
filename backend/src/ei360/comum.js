/** Peças comuns aos conectores EI360: série, datas locais e ativos da empresa. */
const HORA = 3600000
const DIA = 24 * HORA
export const FOLGA_FECHAMENTO_MS = 6 * HORA   // tempo para o datalogger terminar de enviar o dia

export const normalizarSerie = (v) => String(v ?? '').trim().toUpperCase()
export const emLotes = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n))

// ── Datas locais ────────────────────────────────────────────────────────────
function partes(instante, fuso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instante).map((x) => [x.type, x.value]))
  return { dia: `${p.year}-${p.month}-${p.day}`, comoUtc: Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) }
}
export const diaLocal = (instante, fuso) => partes(instante, fuso).dia
export const somarDias = (dia, n) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10)

/** Instante UTC da meia-noite local de `dia` (yyyy-MM-dd). */
export function inicioDoDia(dia, fuso) {
  const alvo = Date.parse(`${dia}T00:00:00Z`)
  let t = alvo
  for (let i = 0; i < 2; i++) t = alvo - (partes(new Date(t), fuso).comoUtc - t)
  return new Date(t)
}

/** Ativos geradores com número de série, sempre dentro da empresa da conexão. */
export function criarListarAtivos(Asset) {
  return ({ empresa_id, cliente_id, ativo_id }) => {
    if (!empresa_id) throw new TypeError('empresa_id é obrigatório para listar ativos.')
    const filtro = { empresa_id, tipo: { $in: ['inversor', 'microinversor'] }, numero_serie: { $nin: [null, ''] } }
    if (cliente_id) filtro.cliente_id = cliente_id
    if (ativo_id) filtro._id = ativo_id
    return Asset.find(filtro).select('_id numero_serie').lean()
  }
}

/** Ativos da conexão por número de série. Série em dois ativos sai: não dá para saber de quem é a energia. */
export async function ativosPorSerie(listarAtivos, connection, avisar) {
  const porSerie = new Map()
  const repetidas = new Set()
  for (const a of await listarAtivos({
    empresa_id: connection.empresa_id, cliente_id: connection.cliente_id, ativo_id: connection.ativo_id,
  })) {
    const serie = normalizarSerie(a.numero_serie)
    if (!serie) continue
    if (porSerie.has(serie)) repetidas.add(serie)
    porSerie.set(serie, a)
  }
  for (const s of repetidas) porSerie.delete(s)
  if (repetidas.size) avisar('SERIE_REPETIDA', { quantidade: repetidas.size })
  return porSerie
}
