/**
 * chargeService.js — Forte Charge: importação, conta de luz e fechamento do mês.
 * As regras ficam em dominio/charge (puras); aqui só banco e arquivos.
 */
import crypto from 'node:crypto'
import mongoose from 'mongoose'
import { ChargeFatura, ChargeFechamento, ChargeImportacao, ChargeLocal, ChargeRecarga } from '../models/Charge.js'
import { cifrar, decifrar } from '../security/cifraCampo.js'
import { calcularMes, vigenteNoMes } from '../dominio/charge/calculo.js'
import { carregadorDe, carregadoresDe, dividirRestituicao, totaisPorCarregador } from '../dominio/charge/carregadores.js'
import { CATEGORIAS_ITEM, lerFaturaFechamento, somaConfere } from '../dominio/charge/faturaFechamento.js'
import { pendenciasDoMes, soNoCsvPendentes } from '../dominio/charge/pendencias.js'
import { casar, chaveEstacao, ErroArquivo, lerCsvRecargas, lerPdfResultados } from '../dominio/charge/relatorioPlataforma.js'
import { chaveNome } from '../dominio/charge/util.js'
import { documentoValido } from '../dominio/charge/documento.js'
import { diaLocal, mesLocal, MES_VALIDO, somar, ultimoDiaDoMes } from '../dominio/charge/util.js'

export class ErroCharge extends Error {
  constructor(status, codigo, mensagem, extra = {}) { super(mensagem); Object.assign(this, { status, codigo, extra }) }
}
export const sha = (...partes) => { const h = crypto.createHash('sha256'); partes.forEach((p) => h.update(p)); return h.digest('hex') }
const digitos = (s) => String(s ?? '').replace(/\D/g, '')

/** Texto do PDF. Import tardio: o pdf-parse precisa dos polyfills que o server.js instala antes. */
export async function textoDoPdf(buffer) {
  const { PDFParse } = await import('pdf-parse')
  const parser = new PDFParse({ data: new Uint8Array(buffer) })
  try { return (await parser.getText()).text ?? '' } catch { throw new ErroArquivo('Não consegui abrir o PDF.') } finally { await parser.destroy().catch(() => {}) }
}

/** Pix e/ou conta bancária do condomínio. Tudo vazio → null. */
function dadosDeRecebimento(r) {
  const t = (k) => (typeof r?.[k] === 'string' || typeof r?.[k] === 'number' ? String(r[k]).trim().slice(0, 120) : '')
  const d = Object.fromEntries(['favorecido', 'documento', 'pix', 'banco', 'agencia', 'conta'].map((k) => [k, t(k)]))
  if (!Object.values(d).some(Boolean)) return null
  const conta = [d.banco, d.agencia, d.conta].filter(Boolean).length
  if (conta > 0 && conta < 3) throw new ErroCharge(400, 'CONTA_INCOMPLETA', 'Informe banco, agência e conta.')
  if (!d.pix && !conta) throw new ErroCharge(400, 'SEM_DESTINO', 'Informe a chave Pix ou a conta bancária.')
  if (!d.favorecido) throw new ErroCharge(400, 'SEM_FAVORECIDO', 'Informe o nome do favorecido.')
  if (d.documento && !(d.documento = documentoValido(d.documento))) throw new ErroCharge(400, 'DOCUMENTO_INVALIDO', 'CPF ou CNPJ do favorecido inválido.')
  return d
}

// ── Locais ──────────────────────────────────────────────────────────────────
const MAX_CARREGADORES = 20
/** Lista validada. `atual` = cadastro antes da mudança; sem ele, o primeiro recebe o _id do local. */
function dadosDosCarregadores(corpo, localId, atual) {
  const antes = atual ? carregadoresDe(atual) : []
  // Pedido sem a lista (tela antiga aberta): troca só a estação do primeiro.
  const pedidos = corpo.carregadores ?? [{ ...(antes[0] ?? { nome: 'Carregador 1' }), estacao: corpo.estacao }, ...antes.slice(1)]
  if (!Array.isArray(pedidos) || !pedidos.length || pedidos.length > MAX_CARREGADORES) throw new ErroCharge(400, 'CARREGADORES_INVALIDOS', `Informe de 1 a ${MAX_CARREGADORES} carregadores.`)
  const lista = pedidos.map((c, i) => {
    const conhecido = c?._id ? antes.find((x) => String(x._id) === String(c._id)) : null
    if (c?._id && !conhecido) throw new ErroCharge(400, 'CARREGADOR_INVALIDO', 'Carregador não encontrado neste condomínio. Atualize a página.')
    const _id = conhecido?._id ?? (!atual && i === 0 ? localId : new mongoose.Types.ObjectId())
    const t = (v) => (typeof v === 'string' ? v.trim() : '')
    const estacao = t(c?.estacao)
    return { _id, nome: t(c?.nome) || `Carregador ${i + 1}`, estacao, estacao_chave: chaveEstacao(estacao) || `a instalar ${_id}` }
  })
  const repetido = (k) => new Set(lista.map((c) => String(c[k]).toLowerCase())).size !== lista.length
  if (!lista[0].estacao) throw new ErroCharge(400, 'CAMPO_OBRIGATORIO', 'Informe: estação do primeiro carregador.')
  if (repetido('_id')) throw new ErroCharge(400, 'CARREGADOR_REPETIDO', 'Carregador repetido.')
  if (repetido('nome')) throw new ErroCharge(400, 'CARREGADOR_REPETIDO', 'Dois carregadores estão com o mesmo nome.')
  if (repetido('estacao_chave')) throw new ErroCharge(400, 'CARREGADOR_REPETIDO', 'Dois carregadores estão com a mesma estação.')
  return lista
}
async function conferirCarregadores(empresa, localId, lista, atual) {
  const chaves = lista.map((c) => c.estacao_chave)
  if (await ChargeLocal.exists({ empresa_id: empresa, _id: { $ne: localId }, $or: [{ estacao_chave: { $in: chaves } }, { 'carregadores.estacao_chave': { $in: chaves } }] })) estacaoRepetida({ code: 11000 })
  const ficam = new Set(lista.map((c) => String(c._id)))
  for (const c of atual ? carregadoresDe(atual).filter((x) => !ficam.has(String(x._id))) : []) {
    const ids = String(c._id) === String(localId) ? [c._id, null] : [c._id]
    if (await ChargeRecarga.exists({ local_id: localId, carregador_id: { $in: ids } })) throw new ErroCharge(409, 'CARREGADOR_COM_RECARGAS', `${c.nome} tem recargas gravadas e não pode ser removido.`)
  }
}

function dadosDoLocal(corpo, localId, atual = null) {
  const { documento: doCondominio, contato, titular_nome, classificacao, fornecimento, nome, endereco, distribuidora, uc, vigencias, ativo, titular_documento, codigo_cliente, recebimento } = corpo ?? {}
  for (const [rotulo, v] of [['nome', nome], ['unidade consumidora', uc]]) {
    if (typeof v !== 'string' || !v.trim()) throw new ErroCharge(400, 'CAMPO_OBRIGATORIO', `Informe: ${rotulo}.`)
  }
  if (digitos(uc).length < 5) throw new ErroCharge(400, 'UC_INVALIDA', 'Unidade consumidora inválida.')
  const documento = String(titular_documento ?? '').trim() ? documentoValido(titular_documento) : null
  if (String(titular_documento ?? '').trim() && !documento) throw new ErroCharge(400, 'DOCUMENTO_INVALIDO', 'CPF ou CNPJ do titular inválido.')
  const cnpj = String(doCondominio ?? '').trim() ? documentoValido(doCondominio) : null
  if (String(doCondominio ?? '').trim() && !cnpj) throw new ErroCharge(400, 'DOCUMENTO_INVALIDO', 'CNPJ do condomínio inválido.')
  if (!Array.isArray(vigencias) || !vigencias.length) throw new ErroCharge(400, 'SEM_VIGENCIA', 'Informe a alíquota e a comissão, com o mês de início.')
  const vig = vigencias.map((v) => {
    const pct = (x) => (typeof x === 'number' && x >= 0 && x <= 100)
    if (!MES_VALIDO.test(v?.desde ?? '') || !pct(v.aliquota_pct) || !pct(v.gestao_pct)) throw new ErroCharge(400, 'VIGENCIA_INVALIDA', 'Vigência com mês ou percentual inválido.')
    return { desde: v.desde, aliquota_pct: v.aliquota_pct, gestao_pct: v.gestao_pct }
  })
  if (new Set(vig.map((v) => v.desde)).size !== vig.length) throw new ErroCharge(400, 'VIGENCIA_REPETIDA', 'Há duas vigências no mesmo mês.')
  const carregadores = dadosDosCarregadores(corpo, localId, atual)
  return { nome: nome.trim(), endereco: String(endereco ?? '').trim(), carregadores, estacao: carregadores[0].estacao, estacao_chave: carregadores[0].estacao_chave,
    distribuidora: String(distribuidora ?? '').trim(), uc: uc.trim(), vigencias: vig.sort((a, b) => a.desde.localeCompare(b.desde)), ativo: ativo !== false,
    // Campo que não veio no pedido fica como está.
    ...Object.fromEntries(Object.entries({ titular_nome, classificacao, fornecimento }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v ?? '').trim()])),
    ...(doCondominio === undefined ? {} : { documento: cifrar(cnpj) }),
    ...(contato === undefined ? {} : { contato: guardarJson(dadosDeContato(contato)) }),
    ...(codigo_cliente === undefined ? {} : { codigo_cliente: String(codigo_cliente ?? '').trim() }),
    ...(titular_documento === undefined ? {} : { titular_documento: cifrar(documento) }),
    ...(recebimento === undefined ? {} : { recebimento: guardarJson(dadosDeRecebimento(recebimento)) }) }
}
const guardarJson = (d) => (d ? cifrar(JSON.stringify(d)) : null)
/** Síndico ou responsável. Tudo vazio → null. */
function dadosDeContato(c) {
  const d = Object.fromEntries(['nome', 'telefone', 'email'].map((k) => [k, typeof c?.[k] === 'string' ? c[k].trim().slice(0, 160) : '']))
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) throw new ErroCharge(400, 'EMAIL_INVALIDO', 'E-mail do síndico inválido.')
  return Object.values(d).some(Boolean) ? d : null
}
function lerJson(v) { try { return JSON.parse(decifrar(v ?? null)) } catch { return null } }
const estacaoRepetida = (e) => { if (e?.code === 11000) throw new ErroCharge(409, 'ESTACAO_REPETIDA', 'Uma destas estações já está em outro condomínio.'); throw e }

const mostrarLocal = (l) => ({ ...l, carregadores: carregadoresDe(l).map(({ _id, nome, estacao }) => ({ _id, nome, estacao })), titular_documento: decifrar(l.titular_documento ?? null), recebimento: lerJson(l.recebimento), contato: lerJson(l.contato), documento: cnpjDoCondominio(l) })
/** Sem CNPJ próprio, vale o do titular quando a conta está no nome do próprio condomínio. */
function cnpjDoCondominio(l) {
  const proprio = decifrar(l.documento ?? null)
  if (proprio || !l.titular_nome || chaveNome(l.titular_nome) !== chaveNome(l.nome)) return proprio
  return decifrar(l.titular_documento ?? null)
}
export const listarLocais = async (empresa) => (await ChargeLocal.find({ empresa_id: empresa }).sort({ nome: 1 }).lean()).map(mostrarLocal)
export async function criarLocal(empresa, corpo) {
  const _id = new mongoose.Types.ObjectId()
  const dados = dadosDoLocal(corpo, _id)
  await conferirCarregadores(empresa, _id, dados.carregadores, null)
  return mostrarLocal((await ChargeLocal.create({ ...dados, _id, empresa_id: empresa }).catch(estacaoRepetida)).toObject())
}
export async function atualizarLocal(empresa, id, corpo) {
  const atual = await localDaEmpresa(empresa, id)
  const dados = dadosDoLocal(corpo, atual._id, atual)
  await conferirCarregadores(empresa, atual._id, dados.carregadores, atual)
  const l = await ChargeLocal.findOneAndUpdate({ _id: id, empresa_id: empresa }, { $set: dados }, { returnDocument: 'after', runValidators: true }).lean().catch(estacaoRepetida)
  if (!l) throw new ErroCharge(404, 'LOCAL_NAO_ENCONTRADO', 'Local não encontrado.')
  return mostrarLocal(l)
}
export async function localDaEmpresa(empresa, id) {
  const l = await ChargeLocal.findOne({ _id: id, empresa_id: empresa }).lean()
  if (!l) throw new ErroCharge(404, 'LOCAL_NAO_ENCONTRADO', 'Local não encontrado.')
  return l
}

// ── Importação ──────────────────────────────────────────────────────────────
const VALORES = ['kwh', 'bruto', 'cupons', 'taxa', 'gestao', 'repasse']

/** Lê os dois arquivos e devolve a prévia; só grava com `gravar`. Com `local_id`, os outros condomínios do arquivo são ignorados. */
export async function importar({ empresa, csv, pdf, local_id = null, usuario = null, gravar = false }) {
  const soEste = local_id ? await localDaEmpresa(empresa, local_id) : null
  const doPdf = lerPdfResultados(await textoDoPdf(pdf))
  const doCsv = lerCsvRecargas(new TextDecoder('utf-8').decode(csv))
  const locais = await ChargeLocal.find({ empresa_id: empresa }).lean()
  const donoDe = (chave) => {
    for (const l of locais) { const c = carregadoresDe(l).find((x) => x.estacao_chave === chave); if (c) return { local: l, carregador: c } }
    return { local: null, carregador: null }
  }
  // Estação que não é de condomínio nenhum pode ser um carregador novo que faltou cadastrar.
  const sem_cadastro = [...new Map([...doPdf.totais, ...doCsv].map((x) => [chaveEstacao(x.estacao), x.estacao])).entries()].filter(([k]) => k && !donoDe(k).local).map(([, nome]) => nome)
  if (soEste) {
    const daqui = (x) => String(donoDe(chaveEstacao(x.estacao)).local?._id) === String(soEste._id)
    doPdf.totais = doPdf.totais.filter(daqui)
    // Carregador que só aparece no CSV também entra na conferência.
    const vistas = new Set(doPdf.totais.map((t) => chaveEstacao(t.estacao)))
    if (vistas.size) for (const l of doCsv.filter(daqui)) {
      const k = chaveEstacao(l.estacao)
      if (!vistas.has(k)) { vistas.add(k); doPdf.totais.push({ estacao: l.estacao, recargas: 0, kwh: 0, bruto: 0, cupons: 0, taxa: 0, repasse: 0, gestao: 0 }) }
    }
  }
  const estacoes = []
  const operacoes = []

  for (const total of doPdf.totais) {
    const chave = chaveEstacao(total.estacao)
    const { local, carregador } = donoDe(chave)
    const recargas = doPdf.recargas.filter((r) => r.estacao === total.estacao)
    const csvDaqui = doCsv.filter((l) => chaveEstacao(l.estacao) === chave)
    const gravadas = await ChargeRecarga.find({ empresa_id: empresa, plataforma: 'clube_charger', sessao_id: { $in: recargas.map((r) => r.sessao_id) } }).lean()
    if (local && gravadas.some((g) => String(g.local_id) !== String(local._id))) {
      throw new ErroCharge(409, 'RECARGA_DE_OUTRO_LOCAL', `Há recargas de "${total.estacao}" já gravadas em outro local.`)
    }
    // Uma recarga do mês anterior pode terminar dentro deste CSV: entra na busca de par.
    const noPdf = new Set(recargas.map((r) => r.sessao_id))
    const anteriores = local && csvDaqui.length
      ? (await ChargeRecarga.find({ empresa_id: empresa, local_id: local._id, inicio: { $gte: new Date(Math.min(...csvDaqui.map((l) => l.fim.getTime())) - 48 * 3600000) } }).lean())
        .filter((r) => !noPdf.has(r.sessao_id) && String(carregadorDe(local, r)._id) === String(carregador._id)).map((r) => ({ ...r, estacao: total.estacao }))
      : []
    const { pares, semCsv, semPdf } = casar([...recargas, ...anteriores], csvDaqui)
    const porId = new Map(gravadas.map((g) => [g.sessao_id, g]))
    const mudou = (r) => { const g = porId.get(r.sessao_id); return g && VALORES.some((c) => Math.abs(g[c] - r[c]) > 1e-9) }
    const soNoCsv = semPdf.filter((l) => l.kwh > 0).map((l) => ({ fim: l.fim, mes: mesLocal(l.fim), cliente_nome: l.cliente_nome, kwh: l.kwh, bruto: l.bruto }))
    const { estacao: _e, ...totais } = total

    estacoes.push({
      estacao: total.estacao, local: local ? { _id: local._id, nome: local.nome } : null, carregador: local && carregadoresDe(local).length > 1 ? carregador.nome : null, totais,
      novas: recargas.filter((r) => !porId.has(r.sessao_id)).length,
      alteradas: recargas.filter(mudou).length,
      ja_existentes: recargas.filter((r) => porId.has(r.sessao_id) && !mudou(r)).length,
      casadas: recargas.filter((r) => pares.has(r.sessao_id)).length,
      sem_termino: semCsv.filter((s) => noPdf.has(s.sessao_id) && !porId.get(s.sessao_id)?.fim)
        .map((s) => { const r = recargas.find((x) => x.sessao_id === s.sessao_id); return { sessao_id: s.sessao_id, ambigua: s.ambigua, inicio: r.inicio, cliente_nome: r.cliente_nome, kwh: r.kwh } }),
      so_no_csv: soNoCsv,
      sem_energia: semPdf.filter((l) => l.kwh === 0).length,
    })
    if (!local) continue
    for (const r of [...recargas, ...anteriores.filter((a) => pares.has(a.sessao_id) && !a.fim)]) {
      const par = pares.get(r.sessao_id)
      const set = noPdf.has(r.sessao_id)
        ? { carregador_id: carregador._id, inicio: r.inicio, mes: mesLocal(r.inicio), cliente_nome: r.cliente_nome, ...Object.fromEntries(VALORES.map((c) => [c, r[c]])) } : {}
      if (par) Object.assign(set, { fim: par.fim, conector: par.conector, origem: par.origem }, par.contato ? { contato: cifrar(par.contato) } : {})   // bulkWrite não passa pelo setter do schema
      operacoes.push({ updateOne: { filter: { empresa_id: empresa, plataforma: 'clube_charger', sessao_id: r.sessao_id },
        update: { $set: set, $setOnInsert: { local_id: local._id } }, upsert: noPdf.has(r.sessao_id) } })
    }
    // Uma importação por condomínio, com uma parte por carregador.
    const parte = { carregador_id: carregador._id, sessoes: [...noPdf], totais }
    const aberta = operacoes.find((o) => o.importacao && String(o.importacao.local_id) === String(local._id))?.importacao
    if (!aberta) operacoes.push({ importacao: { local_id: local._id, sessoes: [...noPdf], totais, so_no_csv: soNoCsv, partes: [parte] } })
    else {
      aberta.partes.push(parte); aberta.sessoes.push(...noPdf); aberta.so_no_csv.push(...soNoCsv)
      aberta.totais = Object.fromEntries(Object.keys(totais).map((k) => [k, somar([aberta.totais[k], totais[k]], k === 'kwh' ? 3 : 2)]))
    }
  }
  const comPdf = new Set(doPdf.totais.map((t) => chaveEstacao(t.estacao)))
  const soCsv = soEste ? [] : [...new Set(doCsv.filter((l) => !comPdf.has(chaveEstacao(l.estacao))).map((l) => l.estacao))]
  const resposta = { periodo: doPdf.periodo, estacoes, estacoes_so_no_csv: soCsv, estacoes_sem_cadastro: sem_cadastro, gravado: false }
  if (!gravar) return resposta
  if (!estacoes.some((e) => e.local)) throw new ErroCharge(422, 'NENHUM_LOCAL', 'Nenhuma estação destes arquivos está cadastrada em Locais.')

  // Recargas primeiro, registro da importação por último: se cair no meio, repetir completa sem duplicar.
  const bulk = operacoes.filter((o) => o.updateOne)
  if (bulk.length) await ChargeRecarga.bulkWrite(bulk, { ordered: true, runValidators: true })
  const arquivos_hash = sha(pdf, csv)
  for (const { importacao } of operacoes.filter((o) => o.importacao)) {
    await ChargeImportacao.updateOne({ empresa_id: empresa, local_id: importacao.local_id, arquivos_hash },
      { $set: { ...importacao, ...doPdf.periodo, por: usuario } }, { upsert: true, runValidators: true })
  }
  return { ...resposta, gravado: true }
}

export async function complementarRecarga(empresa, id, { fim, contato }, usuario) {
  const r = await ChargeRecarga.findOne({ _id: id, empresa_id: empresa })
  if (!r) throw new ErroCharge(404, 'RECARGA_NAO_ENCONTRADA', 'Recarga não encontrada.')
  if (fim) {
    const d = new Date(`${fim}:00-03:00`)
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(fim) || Number.isNaN(d.getTime()) || d < r.inicio || d - r.inicio > 48 * 3600000) {
      throw new ErroCharge(400, 'TERMINO_INVALIDO', 'O término precisa ser depois do início e em até 48 horas.')
    }
    r.fim = d
  }
  if (typeof contato === 'string' && contato.trim()) r.contato = contato.trim().slice(0, 120)
  r.complementada_por = usuario
  await r.save()
}

// ── Conta de luz ────────────────────────────────────────────────────────────
export const ucConfere = (local, ucs) => { const alvo = digitos(local.uc); return ucs.map(digitos).some((u) => u.length >= 5 && (u === alvo)) }

export async function lerFatura(empresa, localId, buffer) {
  const local = await localDaEmpresa(empresa, localId)
  const f = lerFaturaFechamento(await textoDoPdf(buffer))
  const confere = f.uc.length ? ucConfere(local, f.uc) : null
  if (confere === false) f.avisos.unshift('Esta conta é de outra unidade consumidora, não a deste local.')
  return { ...f, uc: confere ? local.uc : (f.uc[0] ?? ''), uc_confere: confere, arquivo_hash: sha(buffer) }
}

export async function confirmarFatura(empresa, localId, c, usuario, { automatica = false } = {}) {
  const local = await localDaEmpresa(empresa, localId)
  if (!MES_VALIDO.test(c?.referencia ?? '')) throw new ErroCharge(400, 'REFERENCIA_INVALIDA', 'Informe o mês de referência da conta.')
  if (!ucConfere(local, [c.uc])) throw new ErroCharge(422, 'UC_DIVERGENTE', 'A unidade consumidora da conta não é a deste local.')
  const num = (v) => typeof v === 'number' && Number.isFinite(v)
  if (!num(c.total) || c.total <= 0 || !num(c.kwh_faturado) || c.kwh_faturado <= 0) throw new ErroCharge(400, 'VALORES_INVALIDOS', 'Informe o total da conta e os kWh faturados.')
  if (c.creditos_pagos != null && (!num(c.creditos_pagos) || c.creditos_pagos < 0)) throw new ErroCharge(400, 'VALORES_INVALIDOS', 'Confira o valor pago pelos créditos solares.')
  if (!Array.isArray(c.itens) || !c.itens.length || c.itens.length > 60) throw new ErroCharge(400, 'SEM_ITENS', 'Informe os itens da conta.')
  const itens = c.itens.map((i) => {
    if (typeof i?.descricao !== 'string' || !i.descricao.trim() || !num(i.valor)) throw new ErroCharge(400, 'ITEM_INVALIDO', 'Há item da conta sem descrição ou valor.')
    return { descricao: i.descricao.trim().slice(0, 160), unidade: typeof i.unidade === 'string' ? i.unidade : null, quantidade: num(i.quantidade) ? i.quantidade : null,
      valor: i.valor, categoria: CATEGORIAS_ITEM.includes(i.categoria) ? i.categoria : 'outros', fora_do_calculo: i.fora_do_calculo === true }
  })
  if (!somaConfere({ itens, total: c.total })) throw new ErroCharge(422, 'SOMA_DIVERGENTE', 'A soma dos itens não bate com o total da conta.')
  const dia = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? v : null)
  return ChargeFatura.findOneAndUpdate({ empresa_id: empresa, local_id: local._id, referencia: c.referencia }, { $set: {
    distribuidora: String(c.distribuidora || local.distribuidora || '').slice(0, 80), uc: local.uc, leitura_anterior: dia(c.leitura_anterior), leitura_atual: dia(c.leitura_atual),
    total: c.total, kwh_faturado: c.kwh_faturado, itens, arquivo_hash: typeof c.arquivo_hash === 'string' ? c.arquivo_hash.slice(0, 64) : null,
    creditos_pagos: c.creditos_pagos ?? null, automatica, confirmada_por: usuario, confirmada_em: new Date(),
  } }, { upsert: true, returnDocument: 'after', runValidators: true })
}

// ── Mês ─────────────────────────────────────────────────────────────────────
const limparRecarga = (local) => (r) => ({ _id: r._id, sessao_id: r.sessao_id, carregador: carregadorDe(local, r).nome, inicio: r.inicio, fim: r.fim, cliente_nome: r.cliente_nome, contato: decifrar(r.contato),
  conector: r.conector, origem: r.origem, ...Object.fromEntries(VALORES.map((c) => [c, r[c]])) })
const limparFatura = (f) => f && ({ referencia: f.referencia, distribuidora: f.distribuidora, uc: f.uc, leitura_anterior: f.leitura_anterior, leitura_atual: f.leitura_atual,
  total: f.total, kwh_faturado: f.kwh_faturado, itens: f.itens, creditos_pagos: f.creditos_pagos ?? null, arquivo_hash: f.arquivo_hash, automatica: !!f.automatica, confirmada_por: f.confirmada_por, confirmada_em: f.confirmada_em })

const mesSeguinte = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 1)).toISOString().slice(0, 7)

export async function montarMes(empresa, localId, mes, { hoje = new Date() } = {}) {
  if (!MES_VALIDO.test(mes ?? '')) throw new ErroCharge(400, 'MES_INVALIDO', 'Mês inválido.')
  const local = await localDaEmpresa(empresa, localId)
  const base = { empresa_id: empresa, local_id: local._id }
  const [brutas, importacoes, contas, fechamentos, usados] = await Promise.all([
    ChargeRecarga.find({ ...base, mes }).sort({ inicio: 1, sessao_id: 1 }).lean(),
    ChargeImportacao.find({ ...base, de: { $lte: `${mes}-31` }, ate: { $gte: `${mes}-01` } }).lean(),
    ChargeFatura.find({ ...base, referencia: { $lte: mesSeguinte(mes) } }).sort({ referencia: -1 }).lean(),
    ChargeFechamento.find({ ...base, mes }).sort({ revisao: -1 }).lean(),
    ChargeRecarga.aggregate([{ $match: { empresa_id: local.empresa_id, local_id: local._id, mes: { $lte: mes } } }, { $group: { _id: '$carregador_id' } }]),
  ])
  const recargas = brutas.map(limparRecarga(local))
  // Recargas de 01 a 30/31; o valor do kWh vem da última conta disponível (decisão do dono, 26/12/2026).
  // Vai até a referência seguinte: ela pega o fim do mês. Mês fechado continua com a conta do fechamento.
  const doFechamento = fechamentos[0]?.registro.fatura?.referencia
  const usada = contas.find((x) => x.referencia === doFechamento) ?? contas[0] ?? null
  const { totais, lista } = totaisPorCarregador(local, brutas, importacoes)
  const vigente = vigenteNoMes(local.vigencias, mes)
  const calculo = calcularMes({ totais, fatura: usada, aliquota_pct: vigente?.aliquota_pct })
  // Só os que já tiveram recarga até este mês: o que ainda vai ser instalado não aparece no relatório.
  const emUso = new Set(usados.map((u) => String(carregadorDe(local, { carregador_id: u._id })._id)))
  calculo.carregadores = dividirRestituicao(lista.filter((c) => emUso.has(String(c._id))), calculo)
  const pendencias = pendenciasDoMes({ local, mes, recargas, importacoes, fatura: usada, calculo, hoje })
  const ultimo = fechamentos[0]
  // Período que os relatórios cobrem dentro do mês: vai escrito no PDF.
  const periodo = importacoes.length ? {
    de: [`${mes}-01`, importacoes.map((i) => i.de).sort()[0]].sort()[1],
    ate: [ultimoDiaDoMes(mes), importacoes.map((i) => i.ate).sort().at(-1)].sort()[0],
  } : null
  return {
    local: mostrarLocal(local), mes, periodo, recargas, so_no_csv: soNoCsvPendentes(mes, importacoes, recargas), fatura: limparFatura(usada), calculo, pendencias,
    fechamentos: fechamentos.map((f) => ({ _id: f._id, revisao: f.revisao, motivo: f.motivo, fechado_por: f.fechado_por, fechado_em: f.fechado_em, pagamento: f.pagamento,
      restituicao: f.registro.calculo.restituicao, resultado: f.registro.calculo.resultado })),
    mudou_depois_de_fechar: !!ultimo && ['restituicao', 'simples', 'resultado'].some((k) => ultimo.registro.calculo[k] !== calculo[k]),
  }
}

/** O que vai para o PDF e para o fechamento. */
function registroDoMes(m, { aceite = null } = {}) {
  return {
    local: { nome: m.local.nome, endereco: m.local.endereco, estacao: m.local.estacao, carregadores: m.local.carregadores.map(({ nome, estacao }) => ({ nome, estacao })), uc: m.local.uc },
    mes: m.mes, periodo: m.periodo, recargas: m.recargas.map(({ _id, ...r }) => r), fatura: m.fatura, calculo: m.calculo,
    pendencias: m.pendencias, aceite,
  }
}
/** Telefones cifrados também na fotografia. */
const guardar = (registro) => ({ ...registro, recargas: registro.recargas.map((r) => ({ ...r, contato: r.contato ? cifrar(r.contato) : null })) })

export async function fecharMes(empresa, localId, mes, { justificativa, motivo } = {}, usuario, { hoje = new Date() } = {}) {
  const m = await montarMes(empresa, localId, mes, { hoje })
  const travas = m.pendencias.filter((p) => p.bloqueia)
  if (travas.length) throw new ErroCharge(422, 'FECHAMENTO_BLOQUEADO', travas.map((p) => p.texto).join(' '))
  if (!m.recargas.length) throw new ErroCharge(422, 'SEM_RECARGAS', 'Não há recargas neste mês.')
  const texto = (v) => (typeof v === 'string' ? v.trim().slice(0, 500) : '')
  if (m.pendencias.length && texto(justificativa).length < 5) throw new ErroCharge(422, 'JUSTIFICATIVA', 'Há avisos em aberto. Escreva por que pode fechar assim mesmo.')
  const revisao = (m.fechamentos[0]?.revisao ?? 0) + 1
  if (revisao > 1 && texto(motivo).length < 5) throw new ErroCharge(422, 'MOTIVO', 'Este mês já foi fechado. Informe o motivo da revisão.')
  const registro = JSON.parse(JSON.stringify(guardar(registroDoMes(m, { aceite: m.pendencias.length ? texto(justificativa) : null }))))
  try {
    const f = await ChargeFechamento.create({ empresa_id: empresa, local_id: localId, mes, revisao, motivo: revisao > 1 ? texto(motivo) : null,
      registro, hash: sha(JSON.stringify(registro)), fechado_por: usuario, fechado_em: new Date() })
    return { _id: f._id, revisao }
  } catch (e) {
    if (e?.code === 11000) throw new ErroCharge(409, 'FECHADO_AGORA', 'Outra pessoa acabou de fechar este mês. Atualize a página.')
    throw e
  }
}

export async function registrarPagamento(empresa, id, { data, referencia }, usuario) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data ?? '') || data > diaLocal(new Date())) throw new ErroCharge(400, 'DATA_INVALIDA', 'Informe a data do pagamento (até hoje).')
  const f = await ChargeFechamento.findOneAndUpdate({ _id: id, empresa_id: empresa },
    { $set: { pagamento: { data, referencia: String(referencia ?? '').trim().slice(0, 200), por: usuario, em: new Date() } } }, { returnDocument: 'after' })
  if (!f) throw new ErroCharge(404, 'FECHAMENTO_NAO_ENCONTRADO', 'Fechamento não encontrado.')
}

/** Dados do PDF: do fechamento congelado ou, sem ele, a prévia do momento. */
export async function dadosDoPdfFechado(empresa, id) {
  const f = await ChargeFechamento.findOne({ _id: id, empresa_id: empresa }).lean()
  if (!f) throw new ErroCharge(404, 'FECHAMENTO_NAO_ENCONTRADO', 'Fechamento não encontrado.')
  return { ...f.registro, recargas: f.registro.recargas.map((r) => ({ ...r, contato: decifrar(r.contato) })), revisao: f.revisao, emitido_em: f.fechado_em, hash: f.hash, previa: false }
}
export const dadosDoPdfPrevia = async (empresa, localId, mes) => ({ ...registroDoMes(await montarMes(empresa, localId, mes)), revisao: null, emitido_em: new Date(), hash: null, previa: true })
