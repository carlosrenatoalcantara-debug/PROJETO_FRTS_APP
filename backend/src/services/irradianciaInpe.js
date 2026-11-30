/**
 * irradianciaInpe.js — HSP do INPE/LABREN pela localização do projeto.
 *
 * 1. Procura o ponto mais próximo na NOSSA base (`irradiancia_inpe`).
 * 2. Se o estado ainda não foi importado, baixa os CSVs do estado no LABREN
 *    (horizontal + inclinado na latitude, ~380 KB cada, 7-Zip), lê, grava os
 *    pontos e responde. Os projetos seguintes do estado só leem do banco.
 *
 * Endereço fixo (sem URL vinda de fora), tamanho limitado e uma importação por
 * estado de cada vez.
 */
import IrradianciaInpe from '../models/IrradianciaInpe.js'
import {
  siglaUF, lerCsvAtlas, montarPontos, pontoMaisProximo, respostaDoPonto, DISTANCIA_MAX_KM,
} from '../dominio/irradiancia/atlasInpe.js'

const BASE = 'https://labren.ccst.inpe.br/projetos/atlas_2017/'
const ARQUIVOS = {
  horizontal: (uf) => `GLOBAL_HORIZONTAL_${uf}_(csv).zip`,
  inclinado: (uf) => `TILTED_LATITUDE_${uf}_(csv).zip`,
}
const LIMITE_BYTES = 5 * 1024 * 1024
const TIMEOUT_MS = 30000
const JANELA_GRAUS = 0.2   // busca em caixa ±0,2° (~22 km) antes da distância exata

export async function baixarArquivoLabren(nome) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(BASE + encodeURIComponent(nome).replace(/%28/g, '(').replace(/%29/g, ')'),
      { signal: ctrl.signal, redirect: 'error' })
    if (!res.ok) throw new Error(`LABREN respondeu ${res.status} para ${nome}`)
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.length > LIMITE_BYTES) throw new Error(`arquivo do LABREN maior que o limite (${buf.length} bytes)`)
    return buf
  } finally { clearTimeout(t) }
}

/** Extrai o primeiro .csv de um arquivo 7-Zip (o LABREN usa 7z com nome .zip). */
export async function extrairCsv(buf) {
  const { default: SevenZip } = await import('7z-wasm')
  const sz = await SevenZip({ print: () => {}, printErr: () => {} })
  const dir = `/w${Date.now()}`
  sz.FS.mkdir(dir); sz.FS.chdir(dir)
  const s = sz.FS.open('a.7z', 'w+'); sz.FS.write(s, buf, 0, buf.length); sz.FS.close(s)
  sz.callMain(['x', 'a.7z', '-y', '-oout'])
  const acha = (p) => {
    for (const n of sz.FS.readdir(p)) {
      if (n === '.' || n === '..') continue
      const f = `${p}/${n}`
      if (sz.FS.isDir(sz.FS.stat(f).mode)) { const r = acha(f); if (r) return r } else if (/\.csv$/i.test(n)) return f
    }
    return null
  }
  const csv = acha(`${dir}/out`)
  if (!csv) throw new Error('arquivo do LABREN sem CSV')
  return new TextDecoder('latin1').decode(sz.FS.readFile(csv))
}

const emAndamento = new Map()

/** Importa um estado (uma vez por processo de cada vez). Devolve nº de pontos. */
export async function importarEstado(uf, deps = {}) {
  const baixar = deps.baixar ?? baixarArquivoLabren
  const extrair = deps.extrair ?? extrairCsv
  const Modelo = deps.Modelo ?? IrradianciaInpe
  if (emAndamento.has(uf)) return emAndamento.get(uf)
  const p = (async () => {
    const h = lerCsvAtlas(await extrair(await baixar(ARQUIVOS.horizontal(uf))))
    let t = new Map()
    try { t = lerCsvAtlas(await extrair(await baixar(ARQUIVOS.inclinado(uf)))) } catch { /* inclinado é complemento */ }
    const pontos = montarPontos(uf, h, t)
    if (!pontos.length) throw new Error(`Atlas do INPE sem pontos válidos para ${uf}`)
    await Modelo.bulkWrite(pontos.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })), { ordered: false })
    return pontos.length
  })()
  emAndamento.set(uf, p)
  try { return await p } finally { emAndamento.delete(uf) }
}

async function pontosPerto(Modelo, uf, lat, lon) {
  return Modelo.find({
    uf, lat: { $gte: lat - JANELA_GRAUS, $lte: lat + JANELA_GRAUS },
    lon: { $gte: lon - JANELA_GRAUS, $lte: lon + JANELA_GRAUS },
  }).lean()
}

/**
 * @returns {Promise<{ok:true, dados:object, importou:number|null} | {ok:false, motivo:string}>}
 */
export async function obterIrradianciaInpe({ latitude, longitude, uf }, deps = {}) {
  const Modelo = deps.Modelo ?? IrradianciaInpe
  const lat = Number(latitude); const lon = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, motivo: 'coordenadas inválidas' }
  const sigla = siglaUF(uf)
  if (!sigla) return { ok: false, motivo: 'estado (UF) do projeto não informado — o INPE é consultado por estado' }

  let perto = await pontosPerto(Modelo, sigla, lat, lon)
  let importou = null
  if (!perto.length && !(await Modelo.exists({ uf: sigla }))) {
    importou = await importarEstado(sigla, deps)
    perto = await pontosPerto(Modelo, sigla, lat, lon)
  }
  const melhor = pontoMaisProximo(perto, lat, lon)
  if (!melhor || melhor.distancia_km > DISTANCIA_MAX_KM) {
    return { ok: false, motivo: `nenhum ponto do Atlas INPE a menos de ${DISTANCIA_MAX_KM} km do local em ${sigla} — confira a UF e as coordenadas` }
  }
  return { ok: true, dados: respostaDoPonto(melhor.ponto, melhor.distancia_km), importou }
}
