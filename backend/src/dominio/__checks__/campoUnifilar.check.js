/**
 * campoUnifilar.check.js — 2026-12-07
 *
 * Unifilar de campo (link do instalador):
 *   1. a 1ª abertura gera os ativos da obra (1 por inversor/micro), idempotente;
 *   2. gravar número de série, datalogger e senha: senha cifrada no banco e
 *      nunca devolvida; ativo passa a "instalado"; histórico com o envio;
 *   3. número de série repetido (nesta ou em outra obra) é recusado;
 *   4. equipamento de outra obra / link revogado: recusa.
 *
 *   node backend/src/dominio/__checks__/campoUnifilar.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { CongelamentoTecnico } from '../../models/CongelamentoTecnico.js'
import { AtivoEquipamento } from '../../models/AtivoEquipamento.js'
import User from '../../models/User.js'
import { criarEnvio, revogarEnvio, equipamentosCampo, registrarEquipamentoCampo, ativosRegistrados, revelarSenha, conferirModeloCampo, resolverDivergencia } from '../../services/campoService.js'
import { Notificacao } from '../../models/Notificacao.js'
import { mesmoModelo, limparModelo } from '../campo/conferenciaModelo.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import { descriptografar } from '../../services/ativoSeguranca.js'

process.env.ENCRYPTION_KEY ??= 'a'.repeat(64)
let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const tenta = async (fn) => { try { await fn(); return null } catch (e) { return e } }

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
try {
  const EMP = new mongoose.Types.ObjectId()
  const arranjos = [{
    id: 'arr-1', nome: 'Telhado',
    paineis: [{ modelo: 'MOD-600', fabricante: 'Fictícia', quantidade: 10, potencia_wp: 600 }],
    inversores: [
      { modelo: 'INV-5K', fabricante: 'Fictícia', quantidade: 1, tipo: 'string' },
      { modelo: 'MIC-2000', fabricante: 'Fictícia', quantidade: 2, tipo: 'microinversor' },
    ],
  }]
  const { insertedId: projetoId } = await ProjetoFV.collection.insertOne({ nome: 'Obra A', empresa_id: EMP, arranjos })
  const { insertedId: outraObra } = await ProjetoFV.collection.insertOne({ nome: 'Obra B', empresa_id: EMP, arranjos })
  const inst = await User.collection.insertOne({ nome: 'Instalador Fictício', email: 'i@teste.invalid', cargo: 'Instalador', empresa_id: EMP, ativo: true })
  for (const p of [projetoId, outraObra]) {
    await CongelamentoTecnico.create({ empresa_id: EMP, projeto_id: p, marco: 'executivo_emitido', revisao: 0, criado_em: new Date(),
      hash: 'h', unifilar_svg: '<svg/>', memorial: {} }).catch(async () => {
      await CongelamentoTecnico.collection.insertOne({ empresa_id: EMP, projeto_id: p, marco: 'executivo_emitido', revisao: 0, criado_em: new Date(), hash: 'h' })
    })
  }
  const tokenDe = async (p) => (await criarEnvio({ projetoId: p, empresaId: EMP, instaladorId: inst.insertedId })).link.split('/campo/')[1]
  const tA = await tokenDe(projetoId)
  const tB = await tokenDe(outraObra)

  // 1. geração
  const { equipamentos: eqs } = await equipamentosCampo(tA)
  ok(eqs.length === 3, `3 conversores na obra (1 inversor + 2 micros) — veio ${eqs.length}`)
  ok(eqs.map((e) => e.codigo).sort().join() === 'INV-01,MIC-01,MIC-02', 'códigos INV-01, MIC-01, MIC-02')
  ok(eqs.every((e) => !('senha' in e) && e.senha_definida === false), 'sem senha na resposta')
  await equipamentosCampo(tA)
  ok(await AtivoEquipamento.countDocuments({ projeto_id: projetoId, tipo: { $in: ['inversor', 'microinversor'] } }) === 3, 'reabrir o link não duplica os ativos')

  // 2. gravação
  const inv = eqs.find((e) => e.codigo === 'INV-01')
  const r = await registrarEquipamentoCampo(tA, inv._id, { numero_serie: ' sn 123 abc ', logger_id: 'lg-77', senha: 'segredo1' })
  ok(r.equipamento.numero_serie === 'SN123ABC' && r.equipamento.logger_id === 'LG-77' && r.equipamento.senha_definida, 'série e datalogger normalizados; senha definida')
  ok(!JSON.stringify(r).includes('segredo1'), 'senha não volta na resposta')
  const doc = await AtivoEquipamento.findById(inv._id).lean()
  ok(doc.monitoramento.senha && doc.monitoramento.senha !== 'segredo1' && descriptografar(doc.monitoramento.senha, doc._id) === 'segredo1', 'senha cifrada no banco (e decifrável pela engenharia)')
  ok(doc.status === 'instalado' && doc.comissionado_por === 'campo:Instalador Fictício', 'ativo instalado, por quem')
  const h = doc.historico.at(-1)
  ok(h.tipo === 'comissionamento' && /Rev 00/.test(h.descricao) && h.alteracoes.find((a) => a.campo === 'senha_datalogger')?.para === '••••••', 'histórico com a revisão e senha mascarada')
  const igual = await registrarEquipamentoCampo(tA, inv._id, { numero_serie: 'SN123ABC' })
  ok(igual.sem_mudanca === true, 'mesmo número de novo: sem mudança')

  // 3. duplicado
  const mic = eqs.find((e) => e.codigo === 'MIC-01')
  let e = await tenta(() => registrarEquipamentoCampo(tA, mic._id, { numero_serie: 'sn123abc' }))
  ok(e?.status === 409 && e.codigo === 'SERIE_DUPLICADA' && /desta obra/.test(e.message), 'série repetida na mesma obra: recusa')
  const { equipamentos: eqsB } = await equipamentosCampo(tB)
  e = await tenta(() => registrarEquipamentoCampo(tB, eqsB[0]._id, { numero_serie: 'SN123ABC' }))
  ok(e?.status === 409 && /outra obra/.test(e.message), 'série de outra obra: recusa')

  // 5. engenharia: lista sem senha; exibir registra quem viu
  const lista = await ativosRegistrados(projetoId, EMP)
  const linhaInv = lista.ativos.find((x) => x.codigo === 'INV-01')
  ok(lista.ativos.length === 3 && linhaInv.numero_serie === 'SN123ABC' && linhaInv.senha_definida && !JSON.stringify(lista).includes('segredo1'), 'lista da engenharia: série e datalogger, sem senha')
  ok((await revelarSenha({ projetoId, empresaId: EMP, ativoId: inv._id, por: 'eng@teste.invalid' })).senha === 'segredo1', 'exibir senha devolve o valor')
  const hist = (await AtivoEquipamento.findById(inv._id).lean()).historico.at(-1)
  ok(hist.descricao === 'Senha do datalogger exibida' && hist.usuario === 'eng@teste.invalid', 'exibição registrada no histórico (quem viu)')
  let semSenha = await tenta(() => revelarSenha({ projetoId, empresaId: EMP, ativoId: mic._id, por: 'x' }))
  ok(semSenha?.codigo === 'SEM_SENHA', 'sem senha registrada: 404 SEM_SENHA')
  semSenha = await tenta(() => revelarSenha({ projetoId, empresaId: new mongoose.Types.ObjectId(), ativoId: inv._id, por: 'x' }))
  ok(semSenha?.status === 404, 'outra empresa não vê a senha')

  // 6. etiqueta × projeto (2027-01-01)
  ok(mesmoModelo('SUN-5K-G05', 'deye sun 5k g05', 'Deye') && !mesmoModelo('SUN-5K-G05', 'SUN-5K-G05-LV', 'Deye') && !mesmoModelo('', '', 'Deye') && !mesmoModelo(null, null), 'mesmo modelo: ignora traço e marca; sufixo é outro produto; vazio nunca confere')
  ok(limparModelo(' <b>a') === null && limparModelo(5) === null && limparModelo('MOD-610') === 'MOD-610', 'modelo lixo é recusado')
  const engs = await User.collection.insertMany([
    { nome: 'Eng', email: 'e@teste.invalid', perfil: 'engenheiro', empresa_id: EMP, ativo: true },
    { nome: 'Eng de outra', email: 'o@teste.invalid', perfil: 'engenheiro', empresa_id: new mongoose.Types.ObjectId(), ativo: true }])
  const { placas } = await equipamentosCampo(tA)
  ok(placas.length === 1 && placas[0].codigo === 'MOD-01' && placas[0].quantidade === 10 && placas[0].conferencia === null, 'placas entram para conferir')
  ok((await conferirModeloCampo(tA, inv._id, { confere: true })).equipamento.conferencia.situacao === 'confere', 'etiqueta igual: confere')
  ok((await Notificacao.countDocuments()) === 0, 'igual não avisa ninguém')
  e = await tenta(() => conferirModeloCampo(tA, mic._id, { confere: false }))
  ok(e?.codigo === 'SEM_MODELO', '"não é igual" sem dizer qual: pede o modelo')
  ok((await conferirModeloCampo(tA, mic._id, { modelo_etiqueta: 'ficticia mic 2000' })).equipamento.conferencia.situacao === 'confere', 'modelo digitado igual: confere sozinho')
  await conferirModeloCampo(tA, placas[0]._id, { modelo_etiqueta: 'MOD-610' })
  const av = await Notificacao.find().lean()
  ok(av.length === 1 && String(av[0].usuario_id) === String(engs.insertedIds[0]) && /MOD-610/.test(av[0].mensagem) && av[0].link === `/fv/projetos/${projetoId}/executivo`, 'diferente: avisa só a engenharia da empresa')
  await conferirModeloCampo(tA, inv._id, { modelo_etiqueta: 'INV-6K' })
  ok((await Notificacao.find().lean()).length === 1 && /^2 etiquetas/.test((await Notificacao.findOne().lean()).titulo), 'segunda diferença atualiza o aviso, não empilha')
  ok((await ativosRegistrados(projetoId, EMP)).divergencias.map((d) => d.codigo).sort().join() === 'INV-01,MOD-01', 'engenharia vê as duas')
  e = await tenta(() => resolverDivergencia({ projetoId, empresaId: EMP, ativoId: inv._id, solucao: 'projeto_corrigido', por: 'eng' }))
  ok(e?.codigo === 'PROJETO_NAO_CORRIGIDO', '"já corrigi" sem corrigir o projeto: recusa')
  await ProjetoFV.collection.updateOne({ _id: projetoId }, { $set: { 'arranjos.0.inversores.0.modelo': 'INV-6K' } })
  await resolverDivergencia({ projetoId, empresaId: EMP, ativoId: inv._id, solucao: 'projeto_corrigido', por: 'eng' })
  const certo = await AtivoEquipamento.findById(inv._id).lean()
  ok(certo.modelo === 'INV-6K' && certo.numero_serie === 'SN123ABC' && certo.conferencia_modelo.situacao === 'resolvida', 'projeto corrigido: registro da obra acompanha e mantém a série')
  const { gerarAtivosProjeto } = await import('../../services/ativoService.js')
  ok((await gerarAtivosProjeto(await ProjetoFV.findById(projetoId).lean())).criados === 0, 'gerar de novo depois da correção não duplica')
  await resolverDivergencia({ projetoId, empresaId: EMP, ativoId: placas[0]._id, solucao: 'etiqueta_errada', por: 'eng' })
  ok((await AtivoEquipamento.findById(placas[0]._id).lean()).modelo === 'MOD-600' && (await Notificacao.countDocuments()) === 0 && (await ativosRegistrados(projetoId, EMP)).divergencias.length === 0, 'engano: vale o projeto e o alerta some')
  e = await tenta(() => resolverDivergencia({ projetoId, empresaId: EMP, ativoId: inv._id, solucao: 'etiqueta_errada' }))
  ok(e?.codigo === 'SEM_DIVERGENCIA', 'não resolve duas vezes')
  e = await tenta(() => resolverDivergencia({ projetoId, empresaId: new mongoose.Types.ObjectId(), ativoId: inv._id, solucao: 'etiqueta_errada' }))
  ok(e?.status === 404, 'outra empresa não resolve')

  // 4. fora do link
  e = await tenta(() => conferirModeloCampo(tA, eqsB[0]._id, { confere: true }))
  ok(e?.status === 404, 'conferir equipamento de outra obra: 404')
  e = await tenta(() => registrarEquipamentoCampo(tA, eqsB[0]._id, { numero_serie: 'X1' }))
  ok(e?.status === 404, 'equipamento de outra obra pelo link desta: 404')
  const envA = (await import('../../models/EnvioCampo.js')).EnvioCampo
  const ultimo = await envA.findOne({ projeto_id: projetoId }).lean()
  await revogarEnvio({ projetoId, envioId: ultimo._id, por: 'teste' })
  e = await tenta(() => registrarEquipamentoCampo(tA, mic._id, { numero_serie: 'X2' }))
  ok(e?.status === 410, 'link revogado não grava')
  e = await tenta(() => registrarEquipamentoCampo(tB, 'abc', { numero_serie: 'X3' }))
  ok(e?.status === 400, 'id inválido: 400')
} finally {
  await mongoose.disconnect()
  await mongod.stop()
}
{
  // RBAC: ver a lista = qualquer área do projeto; exibir a senha = Engenharia (editar).
  const ver = classificarProjetosFV({ method: 'GET', path: '/p1/campo/ativos' })
  const senha = classificarProjetosFV({ method: 'POST', path: '/p1/campo/ativos/a1/senha' })
  ok(ver?.modo === 'qualquer', 'RBAC: lista de ativos para qualquer área do projeto')
  ok(senha?.chaves?.join() === 'fv.engenharia' && senha.acao === 'editar', `RBAC: exibir senha exige Engenharia editar (${JSON.stringify(senha)})`)
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
