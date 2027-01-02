/**
 * telhadoNaNecessidade.check.js — P1-FV-LOCAL-01.
 *
 *   1. regra pura: tipos, apoio, leitura do projeto antigo;
 *   2. chave desligada: a etapa não existe e nada muda;
 *   3. chave ligada: grava fonte + espelho, replica no grupo, respeita congelada,
 *      empresa e valor antigo; o preço extra sai igual ao de antes.
 *
 *   node backend/src/dominio/__checks__/telhadoNaNecessidade.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { Cliente } from '../../models/Cliente.js'
import { EmpresaConfig } from '../../models/EmpresaConfig.js'
import '../../models/Local.js'   // a leitura do projeto popula `local_ref`
import {
  salvarEtapaProjetoFV, buscarProjetoFV, criarOpcaoFV, corpoSemTelhado,
} from '../../controllers/projetosFVController.js'
import { validarFvPadroes } from '../empresa/fvPadroes.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import { TIPOS_ESTRUTURA } from '../estrutura/index.js'
import { precificarOpcao } from '@fortesolar/fv-shared/financeiro/precificacao-opcao'
import {
  TIPOS_TELHADO, apoioSugerido, normalizarTelhado, validarTelhado, telhadoDoProjeto, textoDoTelhado,
} from '@fortesolar/fv-shared/telhado'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n══ ${t}`)

secao('1 · Regra')
ok(!TIPOS_TELHADO.some((t) => t.valor === 'Madeira') && TIPOS_TELHADO.length === TIPOS_ESTRUTURA.length - 1, 'Madeira sai dos tipos; os outros são os mesmos do preço')
ok(apoioSugerido('Cerâmico') === 'madeira' && apoioSugerido('Fibrocimento') === 'madeira' && apoioSugerido('Laje') === 'concreto' && apoioSugerido('Metálico') === null, 'sugestão de apoio pela convenção')
ok(normalizarTelhado({ tipo: 'Solo', apoio: 'madeira' }).apoio === null, 'solo não tem apoio')
ok(!validarTelhado({ tipo: '' }).valido && !validarTelhado({ tipo: 'solo' }).valido && !validarTelhado({ tipo: 'Madeira' }).valido, 'vazio, minúsculo e Madeira são recusados')
ok(!validarTelhado({ tipo: 'Cerâmico', apoio: 'bambu' }).valido && !validarTelhado({ tipo: 'Cerâmico', apoio: { $gt: '' } }).telhado.apoio, 'apoio desconhecido é recusado; objeto não passa')
ok(!validarTelhado({ tipo: 'Outro' }).valido && validarTelhado({ tipo: 'Outro', descricao: 'pergolado' }).valido, '"Outro" exige descrição')
ok(validarTelhado({ tipo: 'Cerâmico' }).valido && validarTelhado({ tipo: 'Cerâmico' }).lacunas.length === 1, 'sem apoio salva, declarando o que falta')
ok(!validarTelhado({ tipo: 'Mini Trilho' }).valido && validarTelhado({ tipo: 'Mini Trilho' }, 'Mini Trilho').valido, 'valor antigo pode ser mantido, não inventado')
const antigo = telhadoDoProjeto({ equipamentos: { estrutura: { tipo: 'Madeira' } } })
ok(antigo.tipo === '' && antigo.apoio === 'madeira' && antigo.legado === 'Madeira', '"Madeira" antiga: apoio madeira, cobertura a definir')
ok(telhadoDoProjeto({}).origem === null && telhadoDoProjeto(null).tipo === '', 'projeto sem telhado: nada é assumido')
ok(textoDoTelhado({ tipo: 'Cerâmico', apoio: 'perfil_metalico' }) === 'Telhado cerâmico sobre perfil metálico' && textoDoTelhado({ tipo: 'Solo' }) === 'Solo', 'texto do telhado')
ok(validarFvPadroes({ telhado_na_necessidade: true }).ok && !validarFvPadroes({ telhado_na_necessidade: 'sim' }).ok, 'a chave só aceita verdadeiro ou falso')
ok(!('local_instalacao' in corpoSemTelhado({ nome: 'x', local_instalacao: { tipo: 'X' } })), 'PUT do projeto inteiro não regrava o telhado')
ok(classificarProjetosFV({ method: 'PUT', path: '/1/etapa', body: { etapa: 'local_instalacao' } }).chaves[0] === 'fv.comercial', 'quem edita é o Comercial')

const EMP = new mongoose.Types.ObjectId()
const OUTRA = new mongoose.Types.ObjectId()
const chamar = async (fn, { id, body = {}, empresa = EMP }) => {
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } }
  await fn({ params: { id: String(id) }, body, query: {}, headers: {}, auth: { empresa_id: String(empresa), email: 'teste@local' } }, res)
  return { s: res.statusCode, b: res.body ? JSON.parse(JSON.stringify(res.body)) : null }
}
const etapa = (id, nome, dados, empresa) => chamar(salvarEtapaProjetoFV, { id, body: { etapa: nome, dados }, empresa })
const ler = (id) => ProjetoFV.findById(id).lean()
const chave = (v) => EmpresaConfig.updateOne({ chave: 'default' }, { $set: { 'fv_padroes.telhado_na_necessidade': v } }, { upsert: true })

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
try {
  const cli = await Cliente.create({ nome: 'Teste', email: 'cliente@exemplo.com', empresa_id: EMP })
  const novo = (d) => ProjetoFV.create({ nome: 'P', clienteId: cli._id, empresa_id: EMP, ...d })
  const est = (tipo) => ({ paineis: [], inversor: {}, estrutura: { tipo, descricao: '' } })

  secao('2 · Chave desligada: como sempre foi')
  const a = await novo({ equipamentos: est('Laje') })
  let r = await etapa(a._id, 'local_instalacao', { tipo: 'Solo' })
  ok(r.s === 400 && !r.b.etapas_validas.includes('local_instalacao'), 'a etapa não é reconhecida')
  r = await etapa(a._id, 'equipamentos', est('Metálico'))
  ok(r.s === 200 && (await ler(a._id)).equipamentos.estrutura.tipo === 'Metálico', 'a estrutura continua na opção')
  r = await chamar(buscarProjetoFV, { id: a._id })
  ok(r.s === 200 && !('recursos' in r.b) && !('local_instalacao' in r.b), 'a leitura do projeto não ganha campo nenhum')

  secao('3 · Chave ligada')
  await chave(true)
  ok((await chamar(buscarProjetoFV, { id: a._id })).b.recursos?.telhado_na_necessidade === true, 'a tela sabe que está ligada')
  const grupo = new mongoose.Types.ObjectId()
  const g = (n, d) => novo({ proposta_grupo_id: grupo, tipo_projeto: 'opcao', opcao_numero: n, opcao_rotulo: `Opção 0${n}`, ...d })
  const o1 = await g(1, { equipamentos: est('Cerâmico') })
  const o2 = await g(2, { equipamentos: { ...est('Laje'), inversor: { marca: 'X', modelo: 'Y' } } })
  const o3 = await g(3, { equipamentos: est('Solo'), governanca: { freeze_status: 'CONGELADO' } })
  const o4 = await g(4, {})
  await ProjetoFV.collection.updateOne({ _id: o4._id }, { $set: { equipamentos: null } })
  r = await etapa(o1._id, 'local_instalacao', { tipo: 'Fibrocimento', apoio: 'madeira', invadir: 1 })
  ok(r.s === 200 && r.b.local_instalacao.tipo === 'Fibrocimento', 'grava')
  let p = await ler(o1._id)
  ok(p.local_instalacao.apoio === 'madeira' && p.equipamentos.estrutura.tipo === 'Fibrocimento' && !('invadir' in p.local_instalacao), 'fonte e espelho juntos; campo estranho não entra')
  p = await ler(o2._id)
  ok(p.local_instalacao.tipo === 'Fibrocimento' && p.equipamentos.estrutura.tipo === 'Fibrocimento' && p.equipamentos.inversor.modelo === 'Y', 'a outra opção recebe o telhado e mantém o kit')
  ok(JSON.stringify(r.b.grupo.mudaram) === '["Opção 02 (era Laje)"]', 'avisa qual opção tinha outro telhado')
  p = await ler(o3._id)
  ok(!p.local_instalacao && p.equipamentos.estrutura.tipo === 'Solo' && r.b.grupo.congeladas[0] === 'Opção 03', 'opção congelada não muda')
  ok((await ler(o4._id)).equipamentos?.estrutura?.tipo === 'Fibrocimento', 'opção sem equipamentos recebe sem erro')
  const antes = JSON.stringify((await ler(o1._id)).local_instalacao)
  await etapa(o1._id, 'local_instalacao', { tipo: 'Fibrocimento', apoio: 'madeira' })
  ok(JSON.stringify((await ler(o1._id)).local_instalacao) === antes, 'gravar de novo não muda nada')
  ok((await etapa(o3._id, 'local_instalacao', { tipo: 'Laje' })).b.codigo === 'PROJETO_CONGELADO', 'gravar na congelada é recusado')
  ok((await etapa(o1._id, 'local_instalacao', { tipo: 'Laje' }, OUTRA)).s >= 400 && (await ler(o1._id)).local_instalacao.tipo === 'Fibrocimento', 'outra empresa não altera')
  ok((await etapa(o1._id, 'local_instalacao', { tipo: 'telha' })).b.codigo === 'TELHADO_INVALIDO', 'tipo inválido é recusado no servidor')
  await etapa(o1._id, 'equipamentos', est('Laje'))
  ok((await ler(o1._id)).equipamentos.estrutura.tipo === 'Fibrocimento', 'salvar a opção não troca o telhado')
  await etapa(a._id, 'equipamentos', est('Solo'))
  ok((await ler(a._id)).equipamentos.estrutura.tipo === 'Solo', 'projeto antigo sem telhado informado segue como estava')
  r = await chamar(criarOpcaoFV, { id: o1._id })
  p = await ler(r.b.item._id)
  ok(r.s === 201 && p.local_instalacao.tipo === 'Fibrocimento' && p.equipamentos.estrutura.tipo === 'Fibrocimento', 'opção nova nasce com o telhado')

  secao('4 · Preço')
  const politica = { pacote_pct: 20, extra_estrutura_r_por_modulo: { Solo: 125, Laje: 25 } }
  for (const t of TIPOS_TELHADO.map((x) => x.valor)) {
    await etapa(a._id, 'local_instalacao', { tipo: t, descricao: t === 'Outro' ? 'x' : '' })
    const preco = (tipoEstrutura) => JSON.stringify(precificarOpcao({ valorKitR: 10000, quantidadeModulos: 10, tipoEstrutura, politica }))
    const gravado = (await ler(a._id)).equipamentos.estrutura.tipo
    ok(gravado === t && preco(gravado) === preco(t), `${t}: mesma chave de preço`)
  }

  secao('5 · Desligar de novo')
  await chave(false)
  ok((await ler(o1._id)).equipamentos.estrutura.tipo === 'Fibrocimento', 'o telhado continua em cada opção')
  await etapa(o1._id, 'equipamentos', est('Laje'))
  ok((await ler(o1._id)).equipamentos.estrutura.tipo === 'Laje', 'e volta a ser editável nela')
  await chave(true)
  p = telhadoDoProjeto(await ler(o1._id))
  ok(p.tipo === 'Laje' && p.origem === 'opcao', 'religada: mostra o telhado que o preço usa e pede confirmação')
  await etapa(o1._id, 'equipamentos', est('Laje'))
  ok((await ler(o1._id)).equipamentos.estrutura.tipo === 'Laje', 'e salvar a opção não troca o telhado por trás')
} finally { await mongoose.disconnect(); await mongod.stop() }

console.log(falhas === 0 ? '\nOK — telhado na Necessidade.' : `\n${falhas} FALHA(S).`)
process.exit(falhas === 0 ? 0 : 1)
