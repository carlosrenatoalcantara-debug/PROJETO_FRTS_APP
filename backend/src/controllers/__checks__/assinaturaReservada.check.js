/**
 * assinaturaReservada.check.js — 2027-01-02
 *
 * A assinatura e o carimbo só saem para quem vê Configurações:
 *   1. /api/empresa (completa, leve e /uploads), pelo guard real, por perfil;
 *   2. projeto FV: nenhuma resposta traz a imagem do snapshot do RT;
 *   3. proposta pública antiga (sem login) não traz a imagem;
 *   4. o banco mantém o snapshot intacto;
 *   5. contas bancárias da empresa: só Configurações ou Financeiro;
 *   6. CPF do representante da empresa: só Configurações.
 *
 *   node backend/src/controllers/__checks__/assinaturaReservada.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

// Segredos só deste teste: o guard real exige JWT_SECRET para carregar.
process.env.JWT_SECRET ||= 'segredo-de-teste-assinatura-reservada-0001'
process.env.JWT_REFRESH_SECRET ||= 'segredo-de-teste-assinatura-reservada-0002'
const { EMPRESA } = await import('../../middleware/guardasDeArea.js')
const { default: rotasEmpresa, ARQUIVO_OMITIDO } = await import('../../routes/empresa.js')
const { ProjetoFV } = await import('../../models/ProjetoFV.js')
await import('../../models/Local.js')
const { Cliente } = await import('../../models/Cliente.js')
const { EmpresaConfig } = await import('../../models/EmpresaConfig.js')
const { buscarProjetoFV, listarProjetosFV, obterPropostaPublica } = await import('../projetosFVController.js')

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
const GRANDE = 'data:image/png;base64,' + 'SEGREDO'.repeat(3000)
const PEQUENA = 'data:image/png;base64,SEGREDO'
await EmpresaConfig.create({ chave: 'default', uploads: { assinatura: GRANDE, carimbo: PEQUENA, art_padrao: 'curto' }, branding: { corPrimaria: '#48887b' }, dados_bancarios: [{ banco: 'Banco Teste', conta: 'CONTA-SECRETA' }],
  empresa_config: { nomeFantasia: 'Empresa Teste', representante_nome: 'Representante Teste', representante_cpf: 'CPF-SECRETO' } })

const app = express()
app.use((req, _res, next) => { if (req.headers['x-perfil']) req.auth = { perfil: req.headers['x-perfil'] }; next() })
app.use('/api/empresa', EMPRESA, rotasEmpresa)
const servidor = http.createServer(app)
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${servidor.address().port}/api/empresa`
const ler = async (perfil, sufixo = '') => {
  const r = await fetch(base + sufixo, { headers: perfil ? { 'x-perfil': perfil } : {} })
  return { status: r.status, texto: await r.text() }
}

for (const p of ['comercial', 'financeiro', 'engenheiro', 'tecnico', 'visualizador']) {
  const [u, barra, maiuscula, cheia, leve] = await Promise.all(['/uploads', '/uploads/', '/UPLOADS', '', '?leve=1'].map((s) => ler(p, s)))
  ok([u, barra, maiuscula].every((r) => r.status === 403), `${p}: /uploads negado`)
  ok(cheia.status === 200 && leve.status === 200 && !(cheia.texto + leve.texto).includes('SEGREDO'), `${p}: leitura comum sem a imagem`)
  const cfg = JSON.parse(cheia.texto).config
  ok(cfg.uploads.assinatura === ARQUIVO_OMITIDO && cfg.uploads.carimbo === ARQUIVO_OMITIDO
    && cfg.uploads.art_padrao === 'curto' && cfg.branding.corPrimaria === '#48887b', `${p}: o resto segue igual`)
}
for (const p of ['administrador', 'diretor']) {
  const u = await ler(p, '/uploads')
  ok(u.status === 200 && JSON.parse(u.texto).uploads.assinatura === GRANDE, `${p}: recebe a assinatura`)
}
ok((await ler(null, '/uploads')).status === 401, 'sem login: 401')
for (const p of ['comercial', 'engenheiro', 'tecnico', 'visualizador']) {
  const rs = await Promise.all(['', '?leve=1', '/uploads'].map((s) => ler(p, s)))
  ok(rs.every((r) => !r.texto.includes('CONTA-SECRETA')) && !('dados_bancarios' in JSON.parse(rs[0].texto).config), `${p}: sem as contas bancárias`)
}
for (const p of ['administrador', 'diretor', 'financeiro']) {
  const rs = await Promise.all(['', '?leve=1'].map((s) => ler(p, s)))
  ok(rs.every((r) => JSON.parse(r.texto).config.dados_bancarios[0].conta === 'CONTA-SECRETA'), `${p}: recebe as contas bancárias`)
}

for (const p of ['comercial', 'engenheiro', 'tecnico', 'visualizador', 'financeiro']) {
  const rs = await Promise.all(['', '?leve=1'].map((s) => ler(p, s)))
  ok(rs.every((r) => !r.texto.includes('CPF-SECRETO') && JSON.parse(r.texto).config.empresa_config.representante_nome === 'Representante Teste'), `${p}: sem o CPF do representante, resto igual`)
}
for (const p of ['administrador', 'diretor']) {
  const rs = await Promise.all(['', '?leve=1'].map((s) => ler(p, s)))
  ok(rs.every((r) => r.texto.includes('CPF-SECRETO')), `${p}: recebe o CPF do representante`)
}

// Projeto congelado com a imagem dentro do snapshot do RT.
const empresa_id = new mongoose.Types.ObjectId()
const cli = await Cliente.create({ nome: 'Cliente Teste', email: 'cliente@teste.invalid', empresa_id })
const snap = { nome: 'RT Teste', registro: '123', assinatura: GRANDE, carimbo: PEQUENA }
const projeto = await ProjetoFV.create({
  clienteId: cli._id, empresa_id, nome: 'P', governanca: {
    freeze_status: 'CONGELADO', snapshot_tecnico_identificacao: snap,
    comercial: { compartilhamentos: [{ token: 'tok-publico', snapshot: { tipo: 'global' } }] },
  },
})
const chamar = async (h, extra = {}) => {
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } }
  await h({ auth: { empresa_id, email: 'c@teste.invalid' }, params: {}, query: {}, body: {}, headers: {}, socket: {}, ...extra }, res)
  return { status: res.statusCode, texto: JSON.stringify(res.body) }
}
const um = await chamar(buscarProjetoFV, { params: { id: String(projeto._id) } })
ok(um.status === 200 && um.texto.includes('RT Teste') && !um.texto.includes('SEGREDO'), 'projeto: RT sem a imagem')
const lista = await chamar(listarProjetosFV)
ok(lista.status === 200 && lista.texto.includes('RT Teste') && !lista.texto.includes('SEGREDO'), 'lista completa: RT sem a imagem')
const doc = await ProjetoFV.findById(projeto._id)
ok(!JSON.stringify({ governanca: doc.governanca, projeto: doc }).includes('SEGREDO'), 'documento serializado: sem a imagem')
const pub = await chamar(obterPropostaPublica, { auth: undefined, params: { token: 'tok-publico' } })
ok(pub.status === 200 && pub.texto.includes('RT Teste') && !pub.texto.includes('SEGREDO'), 'proposta pública: RT sem a imagem')
const cru = await ProjetoFV.collection.findOne({ _id: projeto._id })
ok(cru.governanca.snapshot_tecnico_identificacao.assinatura === GRANDE, 'banco: snapshot intacto, inclusive depois do save() da página pública')

servidor.close()
await mongoose.disconnect()
await mongod.stop()
console.log(falhas ? `\n✗ ${falhas} falha(s)` : '\n✓ tudo certo')
process.exit(falhas ? 1 : 0)
