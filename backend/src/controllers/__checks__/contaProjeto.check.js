/**
 * contaProjeto.check.js — POST /api/projetos-fv/:id/conta (2026-12-22).
 *
 * Handler direto (req/res falsos) sobre MongoDB em memória. Dados FICTÍCIOS.
 *
 *   node backend/src/controllers/__checks__/contaProjeto.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { Cliente } from '../../models/Cliente.js'
import { anexarContaProjetoFV } from '../projetosFVController.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import { extrairDadosDoTexto } from '../../dominio/fatura/textoFatura.js'
import { FATURA_COSERN_A4_VERDE } from '../../dominio/fatura/__fixtures__/faturasSinteticas.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

function fakeRes() {
  return { statusCode: 200, body: null,
    status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } }
}
const EMPRESA = new mongoose.Types.ObjectId()
const OUTRA = new mongoose.Types.ObjectId()
const enviar = async (id, body, empresa_id = EMPRESA) => {
  const res = fakeRes()
  await anexarContaProjetoFV({ params: { id }, body, auth: { empresa_id, email: 'operador@example.com' } }, res)
  return res
}

// Leitura fictícia no formato de /api/fatura/extrair.
const CONTA_B = {
  numeroCliente: '9000000002', codigoInstalacao: '8000000002', distribuidora: 'COSERN',
  tipoLigacao: 'Trifásico', classificacao: 'B1', subgrupo: 'Residencial', grupoTarifario: 'B',
  consumoKwh: 410, mediaAnual: 400, valorKwh: 0.95,
  historico12Meses: [{ mes: 'JAN/26', consumo: 390 }, { mes: 'FEV/26', consumo: 410 }],
  nome: 'TITULAR FICTICIO', cpfCnpj: null, cpfCnpjMascarado: '123.4**.***-**',
  endereco: 'RUA EXEMPLO B, 200', bairro: 'BAIRRO B', cep: '59000-002', cidade: 'CIDADE B', estado: 'RN',
  _metodo: 'ocr_local',
}

async function main() {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())

  const cliente = await Cliente.create({
    nome: 'Cliente Ficticio', email: 'ficticio@example.com', empresa_id: EMPRESA,
    numero_cliente: '9000000001', endereco_completo: 'RUA EXEMPLO A, 100', cidade: 'CIDADE A', estado: 'RN',
  })
  // 1º projeto: UC/endereço do cadastro do cliente.
  const p1 = await ProjetoFV.create({ nome: 'P1', clienteId: cliente._id, empresa_id: EMPRESA,
    fatura_extracao: { numero_cliente: '9000000001' },
    localizacao: { endereco_completo: 'RUA EXEMPLO A, 100', cidade: 'CIDADE A', estado: 'RN' } })
  // 2º projeto: outro endereço, ainda sem conta lida (localizacao null).
  const p2 = await ProjetoFV.create({ nome: 'P2', clienteId: cliente._id, empresa_id: EMPRESA })

  // ── 1) projeto com UC própria diferente da do cliente ──────────────────────
  let r = await enviar(String(p2._id), { dados: CONTA_B, arquivo_nome: 'conta.pdf' })
  ok(r.statusCode === 200, `2º projeto vazio: 200 (veio ${r.statusCode} ${r.body?.erro ?? ''})`)
  let d2 = await ProjetoFV.findById(p2._id).lean()
  ok(d2.fatura_extracao.numero_cliente === '9000000002', 'UC do 2º projeto = UC da conta lida')
  ok(d2.fatura_extracao.codigo_instalacao === '8000000002', 'código da instalação gravado')
  ok(d2.fatura_extracao.concessionaria === 'COSERN', 'concessionária gravada')
  ok(d2.fatura_extracao.consumo_mensal_kwh === 400, 'consumo = média anual da conta')
  ok(d2.fatura_extracao.historico_12meses?.length === 2, 'histórico gravado')
  ok(d2.fatura_extracao.endereco === 'RUA EXEMPLO B, 200' && d2.fatura_extracao.cep === '59000-002', 'endereço da conta na fatura (a folha lê daqui)')
  ok(d2.localizacao?.endereco_completo === 'RUA EXEMPLO B, 200' && d2.localizacao?.estado === 'RN', 'localização do projeto preenchida (localizacao era null)')
  ok(d2.fatura_extracao.cpf_cnpj == null, 'CPF mascarado não é gravado')
  ok(d2.fatura_extracao.dados_brutos?.cpfCnpjMascarado === undefined, 'snapshot não guarda o CPF mascarado')
  ok(d2.fatura_extracao.arquivo_original_nome === 'conta.pdf' && d2.fatura_extracao.extraido_em, 'metadados da leitura gravados')

  const d1 = await ProjetoFV.findById(p1._id).lean()
  ok(d1.fatura_extracao.numero_cliente === '9000000001' && d1.localizacao.endereco_completo === 'RUA EXEMPLO A, 100', '1º projeto intocado')
  const c = await Cliente.findById(cliente._id).lean()
  ok(c.numero_cliente === '9000000001' && c.endereco_completo === 'RUA EXEMPLO A, 100', 'cadastro do cliente intocado')

  // ── 2) mesma conta de novo: nada diverge, sem conflito ─────────────────────
  r = await enviar(String(p2._id), { dados: CONTA_B })
  ok(r.statusCode === 200 && r.body.aplicados.length === 0, 'reler a mesma conta não gera conflito')

  // ── 3) não sobrescrever o que o operador digitou sem confirmar ─────────────
  await ProjetoFV.updateOne({ _id: p2._id }, { $set: { 'fatura_extracao.numero_cliente': '7777777777', 'fatura_extracao.tipo_ligacao': 'Monofásico' } })
  r = await enviar(String(p2._id), { dados: CONTA_B })
  ok(r.statusCode === 409 && r.body.codigo === 'CONTA_CONFLITO', 'valor digitado diferente → 409 CONTA_CONFLITO')
  const campos = (r.body.conflitos ?? []).map((x) => x.campo).sort()
  ok(campos.join() === 'fatura_extracao.numero_cliente,fatura_extracao.tipo_ligacao', `conflitos listados: ${campos.join()}`)
  ok(r.body.conflitos.find((x) => x.campo === 'fatura_extracao.numero_cliente')?.atual === '7777777777', 'conflito mostra o valor atual')
  d2 = await ProjetoFV.findById(p2._id).lean()
  ok(d2.fatura_extracao.numero_cliente === '7777777777', '409 não grava nada')

  r = await enviar(String(p2._id), { dados: CONTA_B, conflitos: 'manter' })
  d2 = await ProjetoFV.findById(p2._id).lean()
  ok(r.statusCode === 200 && d2.fatura_extracao.numero_cliente === '7777777777' && d2.fatura_extracao.tipo_ligacao === 'Monofásico', "'manter' preserva o digitado")

  r = await enviar(String(p2._id), { dados: CONTA_B, conflitos: 'substituir' })
  d2 = await ProjetoFV.findById(p2._id).lean()
  ok(r.statusCode === 200 && d2.fatura_extracao.numero_cliente === '9000000002' && d2.fatura_extracao.tipo_ligacao === 'Trifásico', "'substituir' (confirmado) grava a conta")

  // ── 4) UC com máscara diferente não é conflito ─────────────────────────────
  await ProjetoFV.updateOne({ _id: p2._id }, { $set: { 'fatura_extracao.numero_cliente': '9000.000.002' } })
  r = await enviar(String(p2._id), { dados: CONTA_B })
  ok(r.statusCode === 200, 'mesma UC com pontuação diferente não é conflito')

  // ── 5) entradas inválidas ──────────────────────────────────────────────────
  r = await enviar(String(p2._id), { dados: { distribuidora: 'COSERN' } })
  ok(r.statusCode === 422 && r.body.codigo === 'CONTA_SEM_UC', 'leitura sem UC nem endereço → 422')
  r = await enviar(String(p2._id), { dados: CONTA_B, conflitos: 'tudo' })
  ok(r.statusCode === 400 && r.body.codigo === 'MODO_INVALIDO', 'modo de conflito inválido → 400')
  r = await enviar(String(p2._id), {})
  ok(r.statusCode === 400 && r.body.codigo === 'CONTA_VAZIA', 'sem dados → 400')
  r = await enviar(String(new mongoose.Types.ObjectId()), { dados: CONTA_B })
  ok(r.statusCode === 404, 'projeto inexistente → 404')
  r = await enviar(String(p2._id), { dados: CONTA_B, conflitos: 'substituir' }, OUTRA)
  ok(r.statusCode === 404, 'projeto de outra organização → 404')
  r = await enviar(String(p2._id), { dados: CONTA_B }, null)
  ok(r.statusCode === 403, 'sem organização → 403 (fail-closed)')

  // ── 6) projeto congelado não muda a conta ──────────────────────────────────
  const p3 = await ProjetoFV.create({ nome: 'P3', clienteId: cliente._id, empresa_id: EMPRESA,
    governanca: { freeze_status: 'CONGELADO' } })
  r = await enviar(String(p3._id), { dados: CONTA_B })
  ok(r.statusCode === 409 && r.body.codigo === 'PROJETO_CONGELADO', `congelado → 409 PROJETO_CONGELADO (veio ${r.statusCode} ${r.body?.codigo})`)
  ok((await ProjetoFV.findById(p3._id).lean()).fatura_extracao?.numero_cliente == null, 'congelado: nada gravado')

  // ── 7) RBAC: quem edita o cadastro do projeto ──────────────────────────────
  const regra = classificarProjetosFV({ method: 'POST', path: `/${p2._id}/conta` })
  ok(regra.chaves?.[0] === 'fv.cadastro' && regra.acao === 'editar', 'RBAC: fv.cadastro/editar')

  // ── 8) Grupo A: medições entram, e a conta de outro mês é conflito ─────────
  const contaA = extrairDadosDoTexto(FATURA_COSERN_A4_VERDE)
  const p4 = await ProjetoFV.create({ nome: 'P4', clienteId: cliente._id, empresa_id: EMPRESA })
  const lerP4 = async () => (await ProjetoFV.findById(p4._id).lean()).fatura_extracao
  r = await enviar(String(p4._id), { dados: contaA })
  let f4 = await lerP4()
  ok(r.statusCode === 200 && f4.grupo_a?.demanda_real_kw === 92.6, `grupo A: demanda real gravada (veio ${r.statusCode}, ${f4.grupo_a?.demanda_real_kw})`)
  ok(f4.demanda_contratada_kw === 80 && f4.modalidade_tarifaria === 'verde', 'grupo A: demanda contratada e modalidade gravadas')
  r = await enviar(String(p4._id), { dados: contaA })
  ok(r.statusCode === 200 && r.body.aplicados.length === 0, 'grupo A: reler a mesma conta não é conflito')
  const contaMes = { ...contaA, grupoA: { ...contaA.grupoA, referencia: '11/2026', demandaRealKw: 97 } }
  r = await enviar(String(p4._id), { dados: contaMes })
  const cA = r.body.conflitos?.find((x) => x.campo === 'fatura_extracao.grupo_a')
  ok(r.statusCode === 409 && /10\/2026.*92,6/.test(cA?.atual) && /11\/2026.*97/.test(cA?.lido), 'grupo A: conta de outro mês → conflito legível')
  r = await enviar(String(p4._id), { dados: contaMes, conflitos: 'manter' })
  ok((await lerP4()).grupo_a.demanda_real_kw === 92.6, "grupo A: 'manter' preserva as medições")
  r = await enviar(String(p4._id), { dados: contaMes, conflitos: 'substituir' })
  f4 = await lerP4()
  ok(f4.grupo_a.demanda_real_kw === 97 && f4.grupo_a.referencia === '11/2026', "grupo A: 'substituir' troca o bloco inteiro")

  await mongoose.disconnect()
  await mongod.stop()
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.')
  process.exit(falhas ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
