/**
 * Conector Growatt do EI360: energia gerada por dia, por equipamento.
 *
 * A V4 não tem total diário: devolve as leituras do dia (a cada ~5 min), cada uma com o
 * acumulado do dia. Conferido na conta real em 25/12/2026 no tipo max.
 * Só dias encerrados. A Growatt aceita um dia por chamada, então pede-se do mais novo
 * para o mais antigo e só o que falta: se o limite dela estourar, o essencial já veio.
 */
import { createGrowattClient, energiaHoje, GrowattApiError, MAX_SERIES_DIA } from './growattClient.js'
import { ativosPorSerie, diaLocal, emLotes, FOLGA_FECHAMENTO_MS, inicioDoDia, normalizarSerie, somarDias } from '../comum.js'

// A API não informa fuso; as horas vêm no horário local da usina (conferido: 4h55 às 17h50).
export const FUSO_GROWATT = 'America/Fortaleza'
// Fora: híbridos somam descarga de bateria; e no `min` o eacToday não é a geração do dia
// (conta real, 25/12/2026: 0,4 kWh na API contra 32,2 no portal). Volta quando achar o campo certo.
export const TIPOS_GERADORES = new Set(['inv', 'max'])
export const DIAS_RELEITURA = 7                          // relidos sempre: o datalogger pode completar o dia depois
const DIAS_PADRAO = 30
const ENTRE_CHAMADAS_MS = 1000
const ESPERA_LISTA_MS = 6000
const ESPERA_LIMITE_MS = 305000   // a Growatt libera a cada 5 min
const MAX_ESPERAS = 12            // no máximo ~1 h; o que faltar fica para a próxima coleta

export const idEnergiaDia = (serie, dia) => `${serie}:energia-dia:${dia}`

/**
 * kWh do dia a partir das leituras, ou null se não houver nenhuma.
 * De manhã o inversor pode repetir o total de ONTEM até zerar o contador: se o valor
 * cai antes do meio-dia, o que veio antes da queda é descartado.
 */
export function energiaDoDia(leituras, dia) {
  const pontos = []
  let doDia = 0
  for (const l of leituras) {
    const hora = String(l?.time ?? '')
    if (!hora.startsWith(dia)) continue
    doDia++
    const bruto = energiaHoje(l)
    if (bruto == null || String(bruto).trim() === '') continue
    const v = Number(bruto)
    if (!Number.isFinite(v) || v < 0) throw new GrowattApiError('GROWATT_RESPOSTA', 'Energia do dia com valor fora do documentado.')
    pontos.push([hora, v])
  }
  // Leituras sem o campo ou sem data legível: o contrato mudou. Calar aqui viraria "não gerou".
  if (!pontos.length && (doDia || leituras.length)) throw new GrowattApiError('GROWATT_RESPOSTA', 'Leituras do dia sem data ou sem energia.')
  if (!pontos.length) return null
  pontos.sort((a, b) => (a[0] < b[0] ? -1 : 1))
  let inicio = 0
  for (let i = 1; i < pontos.length && pontos[i][0].slice(11, 13) < '12'; i++) if (pontos[i][1] < pontos[i - 1][1]) inicio = i
  return Number(Math.max(...pontos.slice(inicio).map((p) => p[1])).toFixed(3))   // a origem é float de 32 bits
}

/**
 * @param listarAtivos ({ empresa_id, cliente_id, ativo_id }) → [{ _id, numero_serie }], já no escopo da empresa
 * @param jaGravados ids (idEnergiaDia) que não precisam ser pedidos de novo
 * @param avisar (codigo, { quantidade }) → o que ficou de fora, sem número de série
 */
export function createGrowattConnector({
  listarAtivos,
  jaGravados = new Set(),
  criarCliente = createGrowattClient,
  agora = () => new Date(),
  avisar = () => {},
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  if (typeof listarAtivos !== 'function') throw new TypeError('Conector Growatt precisa de listarAtivos.')

  return Object.freeze({
    provider: 'GROWATT_DIRECT',
    version: '1',

    async fetchTelemetry({ connection, secrets, since = null, until = null }) {
      const porSerie = await ativosPorSerie(listarAtivos, connection, avisar)
      if (porSerie.size === 0) return []

      const cliente = criarCliente(secrets)
      let esperas = 0
      const comLimite = async (fn, ms) => {
        for (;;) {
          try { return await fn() } catch (e) {
            if (e?.codigo !== 'GROWATT_LIMITE' || esperas >= MAX_ESPERAS) throw e
            esperas++
            await esperar(ms)
          }
        }
      }

      const porTipo = new Map()
      const achados = new Set()
      let semSuporte = 0
      for (const d of await comLimite(() => cliente.equipamentos(), ESPERA_LISTA_MS)) {
        const serie = normalizarSerie(d.deviceSn)
        if (!porSerie.has(serie) || achados.has(serie)) continue
        achados.add(serie)
        if (!TIPOS_GERADORES.has(d.deviceType)) { semSuporte++; continue }
        porTipo.set(d.deviceType, [...(porTipo.get(d.deviceType) || []), String(d.deviceSn).trim()])
      }
      if (achados.size < porSerie.size) avisar('ATIVO_FORA_DA_CONTA', { quantidade: porSerie.size - achados.size })
      if (semSuporte) avisar('TIPO_SEM_SUPORTE', { quantidade: semSuporte })

      const limite = Math.min(agora().getTime(), until ? new Date(until).getTime() : Infinity)
      const fim = diaLocal(new Date(limite - FOLGA_FECHAMENTO_MS), FUSO_GROWATT)   // exclusivo
      const inicio = since ? diaLocal(new Date(since), FUSO_GROWATT) : somarDias(fim, -DIAS_PADRAO)
      const relerDesde = somarDias(fim, -DIAS_RELEITURA)

      const pedidos = []
      for (let dia = somarDias(fim, -1); dia >= inicio; dia = somarDias(dia, -1)) {
        for (const [tipo, series] of porTipo) {
          const faltam = series.filter((s) => dia >= relerDesde || !jaGravados.has(idEnergiaDia(normalizarSerie(s), dia)))
          for (const lote of emLotes(faltam, MAX_SERIES_DIA)) pedidos.push({ dia, tipo, lote })
        }
      }

      const leituras = []
      for (const [i, { dia, tipo, lote }] of pedidos.entries()) {
        if (i) await esperar(ENTRE_CHAMADAS_MS)
        let resposta
        try {
          resposta = await comLimite(() => cliente.dia(lote, tipo, dia), ESPERA_LIMITE_MS)
        } catch (e) {
          if (e?.codigo !== 'GROWATT_LIMITE' || !leituras.length) throw e
          avisar('DIAS_PENDENTES', { quantidade: new Set(pedidos.slice(i).map((p) => p.dia)).size })
          break
        }
        const pedidas = new Set(lote.map(normalizarSerie))
        for (const [sn, linhas] of Object.entries(resposta || {})) {
          const serie = normalizarSerie(sn)
          if (!pedidas.has(serie) || !Array.isArray(linhas)) {
            throw new GrowattApiError('GROWATT_RESPOSTA', 'Leituras do dia em formato diferente do esperado.')
          }
          const value = energiaDoDia(linhas, dia)
          if (value == null) continue
          const fimDoDia = inicioDoDia(somarDias(dia, 1), FUSO_GROWATT)
          leituras.push({
            ativo_id: porSerie.get(serie)._id,
            source_record_id: idEnergiaDia(serie, dia),
            metric: 'generation_energy', reading_kind: 'interval', value, unit: 'kWh',
            measured_at: fimDoDia, period_start: inicioDoDia(dia, FUSO_GROWATT), period_end: fimDoDia,
            source_timezone: FUSO_GROWATT,
          })
        }
      }
      return leituras
    },
  })
}
