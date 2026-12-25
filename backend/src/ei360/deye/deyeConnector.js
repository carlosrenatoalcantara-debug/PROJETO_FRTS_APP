/**
 * Conector Deye do EI360: energia gerada por dia e potência atual, por equipamento.
 *
 * Chaves conferidas na conta real em 25/12/2026 (micro e string). A documentação
 * diverge: chama a energia diária de `generation`, mas a API devolve `Production`;
 * e /device/list volta vazio em conta de empresa, por isso a busca é por usina.
 *
 * Só dias ENCERRADOS: a ingestão grava cada leitura uma única vez, então a geração
 * parcial de hoje ficaria congelada como se fosse a do dia inteiro.
 */
import { createDeyeClient, DeyeApiError } from './deyeClient.js'

const HORA = 3600000
const DIA = 24 * HORA
export const FOLGA_FECHAMENTO_MS = 6 * HORA   // tempo para o datalogger terminar de enviar o dia
const DIAS_PADRAO = 30
const DIAS_POR_CHAMADA = 30                    // limite da Deye: 31
const TIPOS_GERADORES = new Set(['INVERTER', 'MICRO_INVERTER', 'MICRO_STORAGE_IN_ONE'])
const USINAS_POR_CHAMADA = 10
const ATUAIS_POR_CHAMADA = 10
const CHAVES_ENERGIA_DIA = ['Production', 'generation']
const CHAVE_POTENCIA = 'TotalActiveACOutputPower'
const PARA_KWH = { wh: 0.001, kwh: 1, mwh: 1000 }

export const normalizarSerie = (v) => String(v ?? '').trim().toUpperCase()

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

function fusoValido(fuso) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: fuso }); return Boolean(fuso) } catch { return false }
}

// ── Conversão ───────────────────────────────────────────────────────────────
/** kWh da linha diária, ou null quando a Deye não informou valor. */
function geracaoKwh(linha) {
  const itens = linha.itemList || []
  const item = itens.find((i) => CHAVES_ENERGIA_DIA.includes(i?.key))
  // Linha com dados mas sem a chave: o contrato mudou. Calar aqui viraria "não gerou".
  if (!item && itens.length) throw new DeyeApiError('DEYE_RESPOSTA', 'Histórico diário sem o campo de geração.')
  if (!item || item.value == null || String(item.value).trim() === '') return null
  const valor = Number(item.value)
  const fator = PARA_KWH[String(item.unit ?? '').trim().toLowerCase()]
  if (!Number.isFinite(valor) || valor < 0 || !fator) {
    throw new DeyeApiError('DEYE_RESPOSTA', 'Geração diária com valor ou unidade fora do documentado.')
  }
  return Number((valor * fator).toFixed(6))
}

/** Potência CA atual, ou null quando o equipamento não informa. */
function leituraPotencia(dado, agora) {
  const ponto = (dado.dataList || []).find((p) => p?.key === CHAVE_POTENCIA)
  const segundos = Number(dado.collectionTime)
  if (!ponto || ponto.value == null || String(ponto.value).trim() === '' || !(segundos > 0)) return null
  const value = Number(ponto.value)
  if (!Number.isFinite(value) || !['W', 'kW'].includes(ponto.unit)) {
    throw new DeyeApiError('DEYE_RESPOSTA', 'Potência atual com valor ou unidade fora do esperado.')
  }
  const medidaEm = new Date(segundos * 1000)
  return medidaEm.getTime() > agora.getTime() + HORA ? null : { value, unit: ponto.unit, measured_at: medidaEm }
}

const emLotes = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n))

/**
 * @param listarAtivos ({ empresa_id, cliente_id, ativo_id }) → [{ _id, numero_serie }], já no escopo da empresa
 * @param avisar (codigo, detalhe) → registra o que foi ignorado, sem número de série
 */
export function createDeyeConnector({
  listarAtivos,
  criarCliente = createDeyeClient,
  agora = () => new Date(),
  avisar = () => {},
}) {
  if (typeof listarAtivos !== 'function') throw new TypeError('Conector Deye precisa de listarAtivos.')

  return Object.freeze({
    provider: 'DEYE_DIRECT',
    version: '1',

    async fetchTelemetry({ connection, secrets, since = null, until = null }) {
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
      // Mesma série em dois ativos: não dá para saber de quem é a energia.
      for (const s of repetidas) porSerie.delete(s)
      if (repetidas.size) avisar('SERIE_REPETIDA', { quantidade: repetidas.size })
      if (porSerie.size === 0) return []

      const cliente = criarCliente(secrets)
      const encontrados = new Map()
      for (const lote of emLotes((await cliente.usinas()).map((u) => u.id), USINAS_POR_CHAMADA)) {
        for (const d of await cliente.equipamentosDasUsinas(lote)) {
          const serie = normalizarSerie(d.deviceSn)
          if (TIPOS_GERADORES.has(d.deviceType) && porSerie.has(serie)) encontrados.set(serie, d)
        }
      }
      const naConta = [...encontrados.values()]
      if (naConta.length < porSerie.size) avisar('ATIVO_FORA_DA_CONTA', { quantidade: porSerie.size - naConta.length })

      const limite = new Date(Math.min(agora().getTime(), until ? new Date(until).getTime() : Infinity))
      const leituras = []
      for (const { deviceSn, deviceType } of naConta) {
        const fuso = String((await cliente.pontos(deviceSn, deviceType)).timeZone ?? '').trim()
        if (!fusoValido(fuso)) throw new DeyeApiError('DEYE_FUSO', 'Equipamento sem fuso horário reconhecível.')

        // `fim` é exclusivo: primeiro dia que ainda não está encerrado com folga.
        const fim = diaLocal(new Date(limite.getTime() - FOLGA_FECHAMENTO_MS), fuso)
        const inicio = since ? diaLocal(new Date(since), fuso) : somarDias(fim, -DIAS_PADRAO)

        for (let de = inicio; de < fim; de = somarDias(de, DIAS_POR_CHAMADA)) {
          const candidato = somarDias(de, DIAS_POR_CHAMADA)
          const ate = candidato < fim ? candidato : fim
          for (const linha of await cliente.historicoDiario(deviceSn, deviceType, de, ate)) {
            // O esquema da Deye chama de `time`; o exemplo dela, de `collectionTime`.
            const dia = String(linha.time ?? linha.collectionTime ?? '').slice(0, 10)
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new DeyeApiError('DEYE_RESPOSTA', 'Histórico diário com data ilegível.')
            // Na prática a Deye inclui o dia de endAt: descarta o que sobrar.
            if (dia < de || dia >= ate) continue
            const value = geracaoKwh(linha)
            if (value == null) continue
            const fimDoDia = inicioDoDia(somarDias(dia, 1), fuso)
            const serie = normalizarSerie(deviceSn)
            leituras.push({
              ativo_id: porSerie.get(serie)._id,
              source_record_id: `${serie}:energia-dia:${dia}`,
              metric: 'generation_energy', reading_kind: 'interval', value, unit: 'kWh',
              measured_at: fimDoDia, period_start: inicioDoDia(dia, fuso), period_end: fimDoDia,
              source_timezone: fuso,
            })
          }
        }
      }

      // Potência é retrato de agora: não cabe numa busca de período passado.
      if (!until) {
        for (const tipo of new Set(naConta.map((d) => d.deviceType))) {
          const series = naConta.filter((d) => d.deviceType === tipo).map((d) => d.deviceSn)
          for (const lote of emLotes(series, ATUAIS_POR_CHAMADA)) {
            for (const dado of await cliente.atuais(lote, tipo)) {
              const serie = normalizarSerie(dado.deviceSn)
              const potencia = encontrados.has(serie) ? leituraPotencia(dado, agora()) : null
              if (!potencia) continue
              leituras.push({
                ativo_id: porSerie.get(serie)._id,
                source_record_id: `${serie}:${CHAVE_POTENCIA}`,
                metric: 'generation_power', reading_kind: 'instantaneous', ...potencia,
              })
            }
          }
        }
      }
      return leituras
    },
  })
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
