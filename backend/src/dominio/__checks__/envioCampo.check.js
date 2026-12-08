/**
 * envioCampo.check.js — 2026-12-07
 *
 * Envio do Projeto Executivo para o instalador (link sem login):
 *   1. sem Executivo emitido → recusa; instalador precisa ter cargo Instalador;
 *   2. o link abre o pacote da ÚLTIMA revisão; o banco guarda só o hash;
 *   3. lista de material sem preço (a menos que o envio peça); parecer sem dado pessoal;
 *   4. revogado ou vencido → 410; outra empresa não envia.
 *
 *   node backend/src/dominio/__checks__/envioCampo.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { CongelamentoTecnico } from '../../models/CongelamentoTecnico.js'
import { EnvioCampo } from '../../models/EnvioCampo.js'
import User from '../../models/User.js'
import { criarEnvio, pacotePorToken, revogarEnvio, listarEnvios, listaParaCampo, parecerParaCampo } from '../../services/campoService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const tenta = async (fn) => { try { await fn(); return null } catch (e) { return e } }

// Puros
const l = listaParaCampo({ itens: [{ grupo: 'CA', descricao: 'Disjuntor 1P 25 A', unidade: 'un', quantidade: 1, material: { descricao: 'Disjuntor 1P 25 A', preco: 30 } }] }, false)
ok(!('preco' in l.itens[0]), 'lista sem preço por padrão')
ok(listaParaCampo({ itens: [{ material: { preco: 30 } }] }, true).itens[0].preco === 30, 'lista com preço quando o envio pede')
const par = parecerParaCampo({ estado: 'confirmado', numero_parecer: '123', dados: { potencia_aprovada_kw: 13.5, cpf_titular: '000', nome_titular: 'X', disjuntor_geral_a: 32 } })
ok(par.dados.potencia_aprovada_kw === 13.5 && par.dados.disjuntor_geral_a === 32 && !('cpf_titular' in par.dados) && !('nome_titular' in par.dados),
  'parecer: técnico sim, CPF/nome não')

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
try {
  const EMP = new mongoose.Types.ObjectId(), OUTRA = new mongoose.Types.ObjectId()
  const proj = await ProjetoFV.collection.insertOne({ nome: 'Obra Teste', empresa_id: EMP, localizacao: { cidade: 'Natal', endereco_completo: 'Rua Teste 1' } })
  const projetoId = proj.insertedId
  const inst = await User.collection.insertOne({ nome: 'Instalador Fictício', email: 'inst@teste.invalid', telefone: '84900000000', cargo: 'Instalador', empresa_id: EMP, ativo: true })
  const vend = await User.collection.insertOne({ nome: 'Vendedor', email: 'v@teste.invalid', cargo: 'Comercial', empresa_id: EMP, ativo: true })

  let e = await tenta(() => criarEnvio({ projetoId, empresaId: EMP, instaladorId: inst.insertedId }))
  ok(e?.codigo === 'SEM_EXECUTIVO', 'sem Executivo emitido: recusa')

  for (const revisao of [0, 1]) {
    await CongelamentoTecnico.create({ empresa_id: EMP, projeto_id: projetoId, marco: 'executivo_emitido', revisao, criado_em: new Date(),
      hash: `h${revisao}`, situacao: 'completo', unifilar_svg: `<svg>rev${revisao}</svg>`, memorial: { situacao: 'completo', secoes: [] } })
  }
  e = await tenta(() => criarEnvio({ projetoId, empresaId: EMP, instaladorId: vend.insertedId }))
  ok(e?.codigo === 'INSTALADOR_INVALIDO', 'cargo diferente de Instalador: recusa')
  e = await tenta(() => criarEnvio({ projetoId, empresaId: OUTRA, instaladorId: inst.insertedId }))
  ok(e?.codigo === 'PROJETO_NAO_ENCONTRADO', 'outra empresa não envia')

  const r = await criarEnvio({ projetoId, empresaId: EMP, instaladorId: inst.insertedId, por: 'teste' })
  const token = r.link.split('/campo/')[1]
  ok(r.envio.revisao === 1 && r.envio.situacao === 'ativo', `envia a última revisão (Rev ${r.envio.revisao})`)
  ok(!('token_hash' in r.envio) && (await EnvioCampo.findOne({ token_hash: token })) === null, 'banco guarda só o hash; resposta sem hash')
  ok(/Rev 01/.test(r.texto) && r.texto.includes(r.link), 'texto do convite com revisão e link')

  const p = await pacotePorToken(token)
  ok(p.unifilar_svg === '<svg>rev1</svg>' && p.revisao === 1, 'pacote: unifilar congelado da revisão enviada')
  ok(p.obra.cidade === 'Natal' && p.mostrar_preco === false, 'pacote: local da obra; sem preço')
  ok(!JSON.stringify(p).includes('inst@teste.invalid') && !JSON.stringify(p).includes('84900000000'), 'pacote sem e-mail/telefone')
  ok((await EnvioCampo.findById(r.envio._id).lean()).acessos === 1, 'acesso contado')
  ok((await listarEnvios(projetoId)).every((x) => !('token_hash' in x)), 'listagem sem hash')

  e = await tenta(() => pacotePorToken('0'.repeat(64)))
  ok(e?.status === 404, 'token desconhecido: 404')
  await revogarEnvio({ projetoId, envioId: r.envio._id, por: 'teste' })
  e = await tenta(() => pacotePorToken(token))
  ok(e?.status === 410 && e.codigo === 'LINK_REVOGADO', 'revogado: 410')
  const r2 = await criarEnvio({ projetoId, empresaId: EMP, instaladorId: inst.insertedId })
  await EnvioCampo.updateOne({ _id: r2.envio._id }, { $set: { expira_em: new Date(Date.now() - 1000) } })
  e = await tenta(() => pacotePorToken(r2.link.split('/campo/')[1]))
  ok(e?.status === 410 && e.codigo === 'LINK_VENCIDO', 'vencido: 410')
} finally {
  await mongoose.disconnect()
  await mongod.stop()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
