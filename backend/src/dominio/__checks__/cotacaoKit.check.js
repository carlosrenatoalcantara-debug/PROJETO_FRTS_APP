/**
 * cotacaoKit.check.js — P1-COT-KIT-01: pedido de kit FV a distribuidor.
 *
 *   1. regra pura: requisitos, validação, compatibilidade, mensagem, estados;
 *   2. chave desligada: as rotas não existem;
 *   3. chave ligada (banco): pedido, toque duplo, empresa, desatualização,
 *      projeto intacto e cotação de material intacta.
 *
 *   node backend/src/dominio/__checks__/cotacaoKit.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { EmpresaConfig } from '../../models/EmpresaConfig.js'
import { Fornecedor } from '../../models/Fornecedor.js'
import { CotacaoMaterial } from '../../models/CotacaoMaterial.js'
import * as ctl from '../../controllers/cotacaoKitController.js'
import * as material from '../../services/cotacaoMaterialService.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import { validarFvPadroes } from '../empresa/fvPadroes.js'
import {
  ESTADOS_KIT, codigoDoKit, compatibilidadeDoDistribuidor, destinosDoEstado, listaDeMarcas, mensagemDoKit,
  mudancasDesdeOPedido, pendenciasDoKit, requisitosDoKit, validarPedidoKit,
} from '@fortesolar/fv-shared/projeto/cotacao-kit'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n══ ${t}`)

const PROJ = {
  dimensionamento: { potencia_kwp: 9.7612 },
  local_instalacao: { tipo: 'Cerâmico', descricao: '', apoio: 'madeira' },
  fatura_extracao: { tipo_ligacao: 'Trifásico', concessionaria: 'COSERN' },
  localizacao: { cidade: 'Mossoró', estado: 'RN' },
}
const PED = { topologias: ['string', 'micro'], kwp_min: '9,5', kwp_max: 10.5, marca: 'Deye', aceita_equivalente: true, cidade: 'Mossoró', uf: 'RN' }

secao('1 · Regra')
const R = requisitosDoKit(PROJ)
ok(R.kwp === 9.76 && R.fases === 'trifásica' && R.tensao_v === 380 && R.telhado.apoio === 'madeira', 'requisitos saem do projeto; trifásico na COSERN é 380 V')
ok(requisitosDoKit({ ...PROJ, localizacao: { estado: 'CE' }, fatura_extracao: { tipo_ligacao: 'Trifásico', concessionaria: 'ENEL CE' } }).tensao_v === null, 'fora da COSERN, sem tensão informada: não supõe')
ok(requisitosDoKit({ equipamentos: { estrutura: { tipo: 'Laje' } } }).telhado.tipo === 'Laje', 'telhado ainda na opção também serve')
ok(pendenciasDoKit(requisitosDoKit({})).length === 4 && pendenciasDoKit(requisitosDoKit(null)).length === 4, 'projeto vazio: falta potência, telhado, fases e tensão')
ok([0, -1, NaN, Infinity, '9'].every((k) => requisitosDoKit({ dimensionamento: { potencia_kwp: k } }).kwp === null), 'potência inválida não passa')
const val = (x) => validarPedidoKit({ ...PED, ...x }, R)
ok(val({}).ok && val({}).pedido.kwp_min === 9.5, 'aceita vírgula na faixa')
ok(val({ kwp_min: '', kwp_max: '' }).ok && val({ kwp_min: '', kwp_max: '' }).pedido.kwp_min === null, 'faixa é opcional')
ok([{ kwp_min: 10 }, { kwp_max: 9 }, { kwp_min: 'abc' }, { kwp_min: 0 }, { kwp_max: '-1' }, { kwp_min: { $gt: 0 } }].every((x) => !val(x).ok), 'faixa que não contém a necessidade ou não é número: recusa')
ok(!val({ topologias: [] }).ok && !val({ topologias: 'string' }).ok && !val({ cidade: ' ' }).ok && !val({ uf: 'XX' }).ok, 'tipo, cidade e UF são obrigatórios')
ok(val({ marca: '', aceita_equivalente: false }).pedido.aceita_equivalente === true, 'sem marca, equivalente não se aplica')
ok(listaDeMarcas('Deye, deye ; Growatt,').join() === 'Deye,Growatt', 'marcas sem repetição')
const D = { nome: 'Fotus', contato: 'João Silva', whatsapp: '5584999990001', topologias: ['string'], ufs: [], marcas: [] }
const comp = (d, x = {}) => compatibilidadeDoDistribuidor({ ...D, ...d }, val(x).pedido)
ok(comp({}).compativel && comp({}).topologias.join() === 'string', 'quem só vende string recebe só string')
ok(comp({}, { topologias: ['micro'] }).motivo === 'Não vende microinversor.' && comp({ ufs: ['CE'] }).motivo === 'Não atende RN.' && /WhatsApp/.test(comp({ whatsapp: null }).motivo), 'incompatível diz o motivo')
ok(comp({ marcas: ['Growatt'] }).compativel && !comp({ marcas: ['Growatt'] }, { aceita_equivalente: false }).compativel && comp({ marcas: ['DEYE'] }, { aceita_equivalente: false }).compativel, 'marca só impede quando não aceita equivalente')
ok(codigoDoKit(1042, 0) === 'KIT-1042-A' && codigoDoKit(1042, 25) === 'KIT-1042-Z', 'código')
const msg = (x, t) => mensagemDoKit({ codigo: 'KIT-1042-A', distribuidor: D, requisitos: R, pedido: val(x).pedido, topologias: t })
ok(msg({}, ['string']) === [
  'Olá, João! Cotação KIT-1042-A.', 'Kit FV string, 9,76 kWp (aceito de 9,5 a 10,5 kWp).',
  'Rede: trifásica, 380 V. Instalação: telhado cerâmico sobre madeira.', 'Entrega: Mossoró/RN. Marca: Deye. Equivalente: sim.',
  'Informe módulos, inversor, estrutura, cabos, proteções, preço total, frete, prazo e validade.'].join('\n'), 'mensagem completa, com acentos')
ok(/string e microinversor.*pode ser o kit mais próximo.*um preço para cada tipo/.test(msg({ kwp_min: '', kwp_max: '' })) && /sem preferência\.\n/.test(msg({ marca: '' })), 'sem faixa, dois tipos e sem marca')
ok(Object.keys(ESTADOS_KIT).every((e) => destinosDoEstado(e).every((d) => d in ESTADOS_KIT)) && !destinosDoEstado('rascunho').includes('respondido') && destinosDoEstado('cancelado').length === 0, 'estados fecham')
ok(mudancasDesdeOPedido(R, { ...R, kwp: 10, tensao_v: 220, fases: 'monofásica', telhado: { ...R.telhado, apoio: 'concreto' } }).join() === 'potência,telhado,fases,tensão' && mudancasDesdeOPedido(R, R).length === 0, 'diz o que mudou')
ok(!validarFvPadroes({ cotacao_kit: 1 }).ok && validarFvPadroes({ cotacao_kit: false }).ok, 'a chave só aceita verdadeiro ou falso')
ok(['/1/cotacoes-kit', '/distribuidores', '/distribuidores/2'].every((path) => classificarProjetosFV({ method: 'POST', path }).chaves[0] === 'fv.comercial'), 'quem pede é o Comercial')

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
try {
  await Promise.all([CotacaoMaterial.init(), ProjetoFV.init()])
  const EMP = new mongoose.Types.ObjectId(); const OUTRA = new mongoose.Types.ObjectId()
  const chamar = async (fn, { id, cid, fid, body = {}, empresa = EMP } = {}) => {
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } }
    await fn({ params: { id: id && String(id), cotacaoId: cid, fid }, body, query: {}, headers: {}, auth: empresa && { empresa_id: String(empresa), email: 'teste@local' } }, res)
    return { s: res.statusCode, b: JSON.parse(JSON.stringify(res.body)) }
  }
  const chave = (v) => EmpresaConfig.updateOne({ chave: 'default' }, { $set: { 'fv_padroes.cotacao_kit': v } }, { upsert: true })
  const grupo = new mongoose.Types.ObjectId()
  const novo = (d = {}) => ProjetoFV.create({ nome: 'Casa da Maria Segredo', clienteId: new mongoose.Types.ObjectId(), empresa_id: EMP, ...PROJ,
    localizacao: { ...PROJ.localizacao, endereco: 'Rua Secreta 123', cep: '59600-000' }, ...d })
  const a = await novo({ proposta_grupo_id: grupo }); const b = await novo({ proposta_grupo_id: grupo }); const c = await novo()

  secao('2 · Chave desligada')
  for (const [n, fn] of Object.entries(ctl)) ok((await chamar(fn, { id: a._id, fid: String(a._id), cid: String(a._id) })).s === 404, `${n}: 404`)

  secao('3 · Distribuidores')
  await chave(true)
  const sd = (body, x = {}) => chamar(ctl.salvarDistribuidor, { body, ...x })
  const base = { nome: 'Fotus', contato: 'João', whatsapp: '(84) 99999-0001', topologias: ['string', 'micro'], marcas: 'Deye, Jinko' }
  const f1 = (await sd(base)).b.distribuidor
  ok(f1.whatsapp === '5584999990001' && f1.marcas.length === 2, 'cadastra; WhatsApp em formato internacional')
  ok((await sd(base)).b.codigo === 'FORNECEDOR_DUPLICADO' && (await sd({ ...base, nome: 'X', whatsapp: '', email: 'a@b.co' })).b.codigo === 'SEM_WHATSAPP'
    && (await sd({ ...base, nome: 'X', topologias: [] })).b.codigo === 'SEM_TIPO' && (await sd({ ...base, nome: 'X', ufs: ['ZZ'] })).b.codigo === 'UF_INVALIDA', 'repetido, sem WhatsApp, sem tipo e UF errada: recusa')
  const loja = await material.salvarFornecedor({ empresaId: EMP, dados: { nome: 'Comcel', whatsapp: '84999990002', email: 'loja@exemplo.com' } })
  const f2 = (await sd({ nome: 'comcel', whatsapp: '84999990002', topologias: ['string'], ufs: ['RN'] })).b
  ok(f2.ja_existia && f2.distribuidor._id === loja._id && f2.distribuidor.email === 'loja@exemplo.com', 'loja de material vira distribuidor sem duplicar nem perder o e-mail')
  ok((await material.listarFornecedores(EMP)).map((f) => f.nome).join() === 'Comcel', 'quem só vende kit não aparece na cotação de material')
  const f3 = (await sd({ nome: 'Só CE', whatsapp: '85999990003', topologias: ['micro'], ufs: ['CE'] })).b.distribuidor
  const de = (await sd(base, { empresa: OUTRA })).b.distribuidor
  ok((await sd(base, { fid: f1._id, empresa: OUTRA })).s === 404 && (await chamar(ctl.removerDistribuidor, { fid: f1._id, empresa: OUTRA })).s === 404, 'outra empresa não edita nem remove')
  ok((await chamar(ctl.listarCotacoesKit, { id: a._id, empresa: null })).s === 403, 'sem empresa no login: recusa')

  secao('4 · Pedido')
  const antes = JSON.stringify(await ProjetoFV.find({ _id: { $in: [a._id, b._id] } }).lean())
  const corpo = { ...PED, distribuidor_ids: [f1._id, f2.distribuidor._id], chave: 'envio-0001', empresa_id: String(OUTRA) }
  const pedir = (x = {}, o = {}) => chamar(ctl.pedirCotacoesKit, { id: a._id, body: { ...corpo, ...x }, ...o })
  const juntos = await Promise.all([pedir(), pedir(), pedir()])
  const gravados = await CotacaoMaterial.find({ tipo: 'kit_fv' }).lean()
  ok(gravados.length === 2 && juntos.every((r) => r.s === 200 && r.b.pedidos.length === 2) && new Set(juntos.map((r) => r.b.pedidos[0].codigo)).size === 1, 'três toques ao mesmo tempo: um pedido só, e todos recebem o mesmo')
  ok((await pedir()).b.repetido === true && await CotacaoMaterial.countDocuments({ tipo: 'kit_fv' }) === 2, 'repetir depois também não duplica')
  ok(gravados.every((g) => String(g.empresa_id) === String(EMP)), 'a empresa vem do login, não do corpo')
  const [p1, p2] = juntos[0].b.pedidos
  ok(/^KIT-\d+-A$/.test(p1.codigo) && /^KIT-\d+-B$/.test(p2.codigo) && p1.numero === p2.numero, `códigos ${p1.codigo} e ${p2.codigo}`)
  const daComcel = [p1, p2].find((p) => p.distribuidor.nome === 'Comcel')
  ok(/Kit FV string, /.test(daComcel.mensagem) && daComcel.topologias.join() === 'string', 'quem só vende string não recebe pedido de micro')
  const url = new URL(daComcel.whatsapp)
  ok(url.host === 'wa.me' && url.searchParams.get('text') === daComcel.mensagem && daComcel.mensagem.includes('Mossoró/RN'), 'link do WhatsApp leva a mensagem inteira, com acentos')
  ok(!/Maria|Segredo|Secreta|59600|clienteId/.test(JSON.stringify([juntos[0].b, gravados.map((g) => g.kit)])), 'nenhum dado do cliente no pedido nem na mensagem')
  ok(JSON.stringify(await ProjetoFV.find({ _id: { $in: [a._id, b._id] } }).lean()) === antes, 'cotar string e micro não altera o projeto')
  const varios = await Promise.all([1, 2, 3, 4, 5].map((i) => pedir({ chave: `paralelo-${i}` })))
  ok(new Set(varios.flatMap((r) => r.b.pedidos.map((p) => p.codigo))).size === 10, 'cinco pedidos ao mesmo tempo: códigos todos diferentes')

  secao('5 · O que é recusado')
  const cod = async (x, o) => (await pedir({ chave: `recusa-${Math.random().toString(36).slice(2)}`, ...x }, o)).b.codigo
  ok(await cod({ distribuidor_ids: [] }) === 'SEM_FORNECEDOR' && await cod({ chave: undefined }) === 'SEM_CHAVE' && await cod({ chave: { $ne: 1 } }) === 'SEM_CHAVE', 'sem distribuidor ou sem chave')
  ok(await cod({ distribuidor_ids: [f3._id] }) === 'DISTRIBUIDOR_INCOMPATIVEL' && await cod({ distribuidor_ids: [de._id] }) === 'FORNECEDOR_INVALIDO', 'distribuidor que não atende o estado ou é de outra empresa')
  for (const [campo, v] of [['dimensionamento.potencia_kwp', null], ['local_instalacao', null], ['fatura_extracao.tipo_ligacao', null]]) {
    const x = await novo(); await ProjetoFV.collection.updateOne({ _id: x._id }, { $set: { [campo]: v } })
    ok((await pedir({ chave: 'falta-dado' }, { id: x._id })).s === 422, `sem ${campo}: recusa no servidor`)
  }
  ok((await pedir({ chave: 'outra-emp' }, { empresa: OUTRA })).s === 404 && (await chamar(ctl.listarCotacoesKit, { id: a._id, empresa: OUTRA })).s === 404, 'outra empresa não pede nem vê pelo endereço do projeto')

  secao('6 · Situação do pedido')
  const mudar = (estado, o = {}) => chamar(ctl.mudarEstadoCotacaoKit, { id: a._id, cid: p1._id, body: { estado }, ...o })
  ok((await mudar('respondido')).s === 409, 'não responde o que não foi enviado')
  ok((await mudar('whatsapp_aberto')).b.pedido.estado === 'whatsapp_aberto' && (await mudar('whatsapp_aberto')).b.pedido.historico.length === 2, 'abrir o WhatsApp duas vezes conta uma')
  ok((await mudar('enviado_confirmado')).b.pedido.estado === 'enviado_confirmado' && (await mudar('whatsapp_aberto')).b.pedido.estado === 'enviado_confirmado', 'só a pessoa confirma o envio; reabrir não volta atrás')
  ok((await mudar('respondido')).s === 200 && (await mudar('enviado_confirmado')).s === 200, 'resposta registrada e desfeita')
  ok((await mudar('inventado')).s === 400 && (await mudar({ $ne: 1 })).s === 400, 'situação desconhecida: recusa')
  ok((await mudar('cancelado', { empresa: OUTRA })).s === 404 && (await mudar('cancelado', { id: c._id })).s === 404, 'nem outra empresa nem outro projeto muda o pedido')
  ok((await mudar('sem_resposta', { id: b._id })).b.pedido?.estado === 'sem_resposta', 'a outra opção do cliente muda o mesmo pedido')

  secao('7 · Desatualização')
  const ver = async (id) => (await chamar(ctl.listarCotacoesKit, { id })).b.pedidos
  ok((await ver(b._id)).length === 12 && (await ver(c._id)).length === 0, 'as opções do cliente veem os pedidos; outro cliente não')
  ok((await ver(a._id)).every((p) => p.mudou.length === 0), 'em dia enquanto nada muda')
  await ProjetoFV.updateOne({ _id: a._id }, { $set: { 'dimensionamento.potencia_kwp': 11, 'local_instalacao.apoio': 'concreto' } })
  ok((await ver(a._id)).every((p) => p.mudou.join() === 'potência,telhado'), 'mudou a potência e o telhado: avisa')
  await ProjetoFV.updateOne({ _id: a._id }, { $set: { 'dimensionamento.potencia_kwp': 9.7612, 'local_instalacao.apoio': 'madeira' } })
  ok((await ver(a._id)).every((p) => p.mudou.length === 0), 'voltou ao que era: em dia')
  ok((await mudar('cancelado')).s === 200 && (await mudar('enviado_confirmado')).s === 409, 'cancelado não volta')

  secao('8 · Cotação de material')
  const m = await material.cotacoesDoProjeto({ projetoId: a._id, empresaId: EMP })
  ok(m.cotacoes.length === 0 && m.quadro === null, 'pedido de kit não aparece na cotação de material')
  const tenta = async (f) => { try { await f(); return null } catch (e) { return e.codigo } }
  ok(await tenta(() => material.revogarCotacao({ projetoId: a._id, cotacaoId: p2._id })) === 'COTACAO_NAO_ENCONTRADA', 'nem pode ser cancelado por lá')
  ok(await tenta(() => material.pedirCotacoes({ projetoId: a._id, empresaId: EMP, fornecedorIds: [loja._id] })) === 'SEM_EXECUTIVO', 'material continua exigindo o Executivo')
  ok((await CotacaoMaterial.create({ projeto_id: a._id, fornecedor: { fornecedor_id: loja._id, nome: 'x' }, token_hash: 't', expira_em: new Date() }).catch((e) => e.name)) === 'ValidationError', 'registro de material continua exigindo a revisão')
  await chamar(ctl.removerDistribuidor, { fid: loja._id }); await chamar(ctl.removerDistribuidor, { fid: f1._id })
  ok((await material.listarFornecedores(EMP)).map((f) => f.nome).join() === 'Comcel' && (await Fornecedor.findById(f1._id)).ativo === false, 'remover distribuidor não tira a loja de material')
  ok((await ver(a._id)).length === 12, 'e os pedidos antigos continuam')
} finally { await mongoose.disconnect(); await mongod.stop() }

console.log(falhas === 0 ? '\nOK — cotação de kit.' : `\n${falhas} FALHA(S).`)
process.exit(falhas === 0 ? 0 : 1)
