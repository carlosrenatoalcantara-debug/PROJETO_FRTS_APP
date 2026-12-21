/**
 * cifraCliente.check.js — LGPD Fase 2 (2026-12-21)
 *
 * E-mail, telefone e CPF/CNPJ do cadastro de clientes gravados CIFRADOS
 * (AES-256-GCM) com índice cego (HMAC) para busca e duplicidade:
 *   1. primitivas (cifra aleatória, decifra, índice normalizado, chave errada);
 *   2. no banco: o que fica gravado é cifra; a API lê em claro (hidratado e lean);
 *   3. busca por igualdade (CPF com/sem pontuação, e-mail em maiúsculas), $in, $or;
 *   4. updateOne/findOneAndUpdate cifram; e-mail único por empresa;
 *   5. migração dos cadastros antigos em claro; populate.
 *
 *   node backend/src/dominio/__checks__/cifraCliente.check.js
 *   (MONGO_URI_TESTE=mongodb://... usa um mongod já rodando)
 */
import mongoose from 'mongoose'

process.env.ENCRYPTION_KEY = 'b'.repeat(64)
const { cifrar, decifrar, estaCifrado, indiceCego, _reiniciarCifra } = await import('../../security/cifraCampo.js')
const { Cliente, migrarCifragemCliente, reescreverFiltro } = await import('../../models/Cliente.js')

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)

// ─── 1. Primitivas ──────────────────────────────────────────────────────────
secao('1 · Cifra e índice cego')
const a = cifrar('123.456.789-01'); const b = cifrar('123.456.789-01')
ok(estaCifrado(a) && a !== b, 'mesmo CPF → cifras diferentes (IV aleatório)')
ok(decifrar(a) === '123.456.789-01', 'decifra')
ok(!a.includes('123'), 'cifra não contém o número')
ok(indiceCego('123.456.789-01', 'documento') === indiceCego('12345678901', 'documento'), 'índice ignora pontuação do CPF')
ok(indiceCego('Ana@X.com ', 'email') === indiceCego('ana@x.com', 'email'), 'índice ignora maiúsculas/espaços do e-mail')
ok(indiceCego('(84) 99999-0000', 'telefone') === indiceCego('+55 84 99999-0000', 'telefone'), 'índice ignora +55 e máscara do telefone')
ok(indiceCego('12345678901', 'documento') !== indiceCego('12345678901', 'telefone'), 'índice separado por tipo')
ok(cifrar('') === '' && cifrar(null) === null && decifrar('texto antigo') === 'texto antigo', 'vazio e texto antigo passam')
const t = a.slice(0, -3) + (a.endsWith('A') ? 'BBB' : 'AAA')
const erro = console.error; console.error = () => {}
ok(decifrar(t) === null, 'cifra adulterada → null (GCM autentica)')
process.env.ENCRYPTION_KEY = 'c'.repeat(64); _reiniciarCifra()
ok(decifrar(a) === null, 'outra chave não decifra')
console.error = erro
process.env.ENCRYPTION_KEY = 'b'.repeat(64); _reiniciarCifra()
const prod = process.env.NODE_ENV
delete process.env.ENCRYPTION_KEY; process.env.NODE_ENV = 'production'; _reiniciarCifra()
let recusou = false
try { cifrar('x@y.com') } catch (e) { recusou = e.codigo === 'CIFRA_INDISPONIVEL' }
ok(recusou, 'produção sem ENCRYPTION_KEY: recusa gravar em claro')
process.env.NODE_ENV = prod ?? ''; if (!prod) delete process.env.NODE_ENV
process.env.ENCRYPTION_KEY = 'b'.repeat(64); _reiniciarCifra()
let invalida = false
process.env.ENCRYPTION_KEY = 'curta'; _reiniciarCifra()
try { cifrar('x') } catch { invalida = true }
ok(invalida, 'chave fora do formato (64 hex) é recusada')
process.env.ENCRYPTION_KEY = 'b'.repeat(64); _reiniciarCifra()
let regex = false
try { reescreverFiltro({ email: /ana/i }) } catch { regex = true }
ok(regex, 'regex em campo cifrado é recusada (não busca em silêncio errado)')

// ─── 2..5 · Banco ───────────────────────────────────────────────────────────
let srv = null
let uri = process.env.MONGO_URI_TESTE
if (!uri) {
  const { MongoMemoryServer } = await import('mongodb-memory-server')
  srv = await MongoMemoryServer.create()
  uri = srv.getUri()
}
await mongoose.connect(uri, { dbName: `cifra_${Date.now()}` })
try {
  await Cliente.init()
  const E1 = new mongoose.Types.ObjectId(); const E2 = new mongoose.Types.ObjectId()
  const bruto = (id) => Cliente.collection.findOne({ _id: id })

  secao('2 · Gravar e ler')
  const c = await Cliente.create({ empresa_id: E1, nome: 'Ana Teste', email: ' Ana@Teste.com ', telefone: '(84) 99999-0000', cpf_cnpj: '123.456.789-01' })
  ok(c.email === 'ana@teste.com' && c.cpf_cnpj === '123.456.789-01', 'resposta do create em claro')
  ok(!('email_hash' in c.toJSON()), 'índice cego não sai na resposta')
  const r = await bruto(c._id)
  ok(estaCifrado(r.email) && estaCifrado(r.telefone) && estaCifrado(r.cpf_cnpj), 'no banco: e-mail, telefone e CPF cifrados')
  ok(r.nome === 'Ana Teste', 'nome continua legível (fora do escopo desta fase)')
  ok(typeof r.email_hash === 'string' && typeof r.cpf_cnpj_hash === 'string', 'índices cegos gravados')
  const h = await Cliente.findById(c._id)
  ok(h.email === 'ana@teste.com' && h.telefone === '(84) 99999-0000', 'findById (hidratado) em claro')
  ok(!h.isModified('email'), 'decifrar na leitura não marca como modificado')
  const l = await Cliente.findById(c._id).lean()
  ok(l.cpf_cnpj === '123.456.789-01' && !('cpf_cnpj_hash' in l), 'lean em claro e sem índice')
  const lista = await Cliente.find({ empresa_id: E1 }).lean()
  ok(lista.length === 1 && lista[0].email === 'ana@teste.com', 'find (lista) em claro')
  h.nome = 'Ana T.'; await h.save()
  ok((await bruto(c._id)).email === r.email, 'salvar outro campo não regrava o e-mail')

  secao('3 · Busca por igualdade')
  ok(String((await Cliente.findOne({ cpf_cnpj: '12345678901' }))?._id) === String(c._id), 'CPF sem pontuação acha')
  ok(String((await Cliente.findOne({ email: 'ANA@teste.com' }))?._id) === String(c._id), 'e-mail em maiúsculas acha')
  ok(await Cliente.countDocuments({ telefone: '84999990000' }) === 1, 'telefone sem máscara (countDocuments)')
  ok((await Cliente.find({ $or: [{ cpf_cnpj: '999' }, { email: 'ana@teste.com' }] }).lean()).length === 1, '$or')
  ok((await Cliente.find({ cpf_cnpj: { $in: ['12345678901', 'outro'] } }).lean()).length === 1, '$in')
  ok(await Cliente.countDocuments({ cpf_cnpj: '000.000.000-00' }) === 0, 'CPF inexistente: nada')

  secao('4 · Atualizações e unicidade')
  await Cliente.updateOne({ _id: c._id }, { $set: { telefone: '84 3333-4444' } })
  const r2 = await bruto(c._id)
  ok(estaCifrado(r2.telefone) && decifrar(r2.telefone) === '84 3333-4444', 'updateOne $set cifra')
  const u = await Cliente.findOneAndUpdate({ _id: c._id }, { cpf_cnpj: '987.654.321-00' }, { returnDocument: 'after' })
  ok(u.cpf_cnpj === '987.654.321-00' && estaCifrado((await bruto(c._id)).cpf_cnpj), 'findOneAndUpdate (corpo direto) cifra e devolve claro')
  ok(await Cliente.countDocuments({ cpf_cnpj: '98765432100' }) === 1, 'índice atualizado junto')
  const v = await Cliente.create({ empresa_id: E1, nome: 'Sem doc', email: 'vazio@x.com' })
  await Cliente.updateOne({ _id: v._id, $or: [{ cpf_cnpj: '' }, { cpf_cnpj: null }] }, { $set: { cpf_cnpj: '111.222.333-44' } })
  ok(await Cliente.countDocuments({ cpf_cnpj: '11122233344' }) === 1, 'filtro "CPF vazio" (homologação) continua valendo')
  let dup = false
  try { await Cliente.create({ empresa_id: E1, nome: 'Dup', email: 'ANA@TESTE.COM' }) } catch (e) { dup = e.code === 11000 }
  ok(dup, 'mesmo e-mail na mesma empresa: recusado')
  const outra = await Cliente.create({ empresa_id: E2, nome: 'Outra', email: 'ana@teste.com' })
  ok(!!outra._id, 'mesmo e-mail em outra empresa: permitido')
  ok(await Cliente.countDocuments({ empresa_id: E2, email: 'ana@teste.com' }) === 1, 'escopo por empresa preservado')

  secao('5 · Migração e populate')
  const antigo = await Cliente.collection.insertOne({ empresa_id: E1, nome: 'Antigo', email: 'velho@x.com', telefone: '84 1111-2222', cpf_cnpj: '555.666.777-88', status: 'ativo' })
  const m = await migrarCifragemCliente()
  const ra = await bruto(antigo.insertedId)
  ok(m.cifrados >= 1 && estaCifrado(ra.email) && estaCifrado(ra.cpf_cnpj) && ra.cpf_cnpj_hash, 'cadastro antigo cifrado pela migração')
  ok((await Cliente.findOne({ cpf_cnpj: '55566677788' }).lean())?.nome === 'Antigo', 'cadastro migrado é encontrado')
  ok((await migrarCifragemCliente()).cifrados === 0, 'migração idempotente')
  const Proj = mongoose.models.ProjTeste || mongoose.model('ProjTeste', new mongoose.Schema({ clienteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cliente' } }))
  const p = await Proj.create({ clienteId: c._id })
  const pp = await Proj.findById(p._id).populate('clienteId', 'nome email telefone').lean()
  ok(pp.clienteId.email === 'ana@teste.com', 'populate (lean) em claro')
  const ph = await Proj.findById(p._id).populate('clienteId')
  ok(ph.clienteId.cpf_cnpj === '987.654.321-00', 'populate (hidratado) em claro')
  await Cliente.insertMany([{ empresa_id: E2, nome: 'Lote', email: 'lote@x.com', cpf_cnpj: '12.345.678/0001-99' }])
  const rl = await Cliente.collection.findOne({ nome: 'Lote' })
  ok(estaCifrado(rl.cpf_cnpj) && estaCifrado(rl.email), 'insertMany (seed) cifra')
} finally {
  await mongoose.connection.dropDatabase().catch(() => {})
  await mongoose.disconnect()
  if (srv) await srv.stop()
}

console.log(falhas === 0 ? '\nOK — cadastro de clientes cifrado.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
