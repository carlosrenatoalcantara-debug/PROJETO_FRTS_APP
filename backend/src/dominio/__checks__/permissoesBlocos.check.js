/**
 * permissoesBlocos.check.js — 2026-12-01
 *
 * Permissões por PESSOA e por BLOCO:
 *   1. padrões aprovados por perfil;
 *   2. abas: Financeiro em FV e EV; EV sem homologação; contrato EV "em breve";
 *   3. ajustes: só níveis que o bloco oferece; grava só o que difere do perfil;
 *   4. classificador de rotas do projeto FV/EV;
 *   5. ponta a ponta (banco em memória): conceder e retirar muda a resposta
 *      da API na hora; auditoria; último administrador protegido; equipe
 *      (usuários) exige administrar.
 *
 *   node backend/src/dominio/__checks__/permissoesBlocos.check.js
 */
import http from 'node:http'
import crypto from 'node:crypto'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(48).toString('hex')

const B = await import('../../services/rbacBlocos.js')
const { classificarProjetosFV, classificarProjetosEV } = await import('../../services/rbacRotas.js')
const { decodificarUsuario, protegerProjetosFV, exigirOrganizacao } = await import('../../middleware/rbacMiddleware.js')
const { GESTAO } = await import('../../middleware/guardasDeArea.js')
const { default: rotasGestao } = await import('../../routes/gestao.js')
const { default: User } = await import('../../models/User.js')
const { AuditLog } = await import('../../models/AuditLog.js')
const { default: JWTService } = await import('../../security/jwt.js')

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)

// ── 1 · padrões ──────────────────────────────────────────────────────────
secao('padrões por perfil (aprovados)')
const com = B.padraoDoPerfil('comercial')
ok(com['fv.cadastro'] === 'editar' && com['fv.comercial'] === 'editar' && com.financeiro === 'nenhum',
  'comercial: cadastro e comercial editam; financeiro sem acesso')
const eng = B.padraoDoPerfil('engenheiro')
ok(eng['fv.engenharia'] === 'editar' && eng['fv.homologacao'] === 'visualizar', 'engenheiro: engenharia edita; homologação vê')
ok(B.padraoDoPerfil('financeiro').financeiro === 'aprovar', 'financeiro: aprova')
ok(B.padraoDoPerfil('tecnico')['fv.engenharia'] === 'editar', 'técnico: engenharia edita')
const dir = B.padraoDoPerfil('diretor')
ok(dir['fv.comercial'] === 'aprovar' && dir.financeiro === 'aprovar' && dir.configuracoes === 'aprovar',
  'diretor: aprova comercial, financeiro e configurações')
ok(Object.values(B.padraoDoPerfil('admin')).every((n) => n === 'administrar'), 'administrador: tudo')
ok(B.padraoDoPerfil('perfil-inexistente').configuracoes === 'nenhum', 'perfil desconhecido não ganha Configurações')

// ── 2 · abas ─────────────────────────────────────────────────────────────
secao('abas')
const chavesDe = (aba) => B.blocosDaAba(aba).map((b) => b.chave)
ok(chavesDe('fv').includes('financeiro') && chavesDe('ev').includes('financeiro'), 'Financeiro aparece em FV e EV')
ok(!chavesDe('ev').some((c) => c.includes('homologacao')), 'EV não tem homologação')
ok(B.CATALOGO_BLOCOS.find((b) => b.chave === 'ev.contrato').emBreve === true, 'contrato EV marcado "em breve"')
ok(JSON.stringify(chavesDe('sistema')) === JSON.stringify(['charge', 'catalogo', 'configuracoes']), 'Sistema: Forte Charge, Catálogo e Configurações')
ok(['diretor', 'engenheiro', 'tecnico', 'comercial', 'financeiro', 'visualizador', 'perfil-inexistente'].every((p) => B.padraoDoPerfil(p).charge === 'nenhum'),
  'Forte Charge: só o administrador vê por padrão')
ok(B.CATALOGO_BLOCOS.find((b) => b.chave === 'fv.engenharia').rotulo === 'Engenharia e operação', 'rótulo "Engenharia e operação"')

// ── 3 · ajustes ──────────────────────────────────────────────────────────
secao('ajustes')
ok(JSON.stringify(B.sanitizarAjustes({ 'fv.homologacao': 'aprovar', xyz: 'editar', 'fv.comercial': 'aprovar' }))
  === JSON.stringify({ 'fv.comercial': 'aprovar' }), 'nível que o bloco não oferece e bloco desconhecido são descartados')
const efe = { ...com, financeiro: 'visualizar' }
ok(JSON.stringify(B.ajustesMinimos('comercial', efe)) === JSON.stringify({ financeiro: 'visualizar' }), 'grava só o que difere do perfil')
ok(B.permissoesEfetivas('comercial', { financeiro: 'visualizar' }).financeiro === 'visualizar', 'ajuste vence o padrão')
ok(B.nivelDoModuloLegado(com, 'fv') === 'editar' && B.nivelDoModuloLegado(com, 'financeiro') === 'nenhum', 'ponte para módulos antigos')

// ── 4 · classificador ────────────────────────────────────────────────────
secao('classificador de rotas')
const c = (method, path, body) => { const r = classificarProjetosFV({ method, path, body }); return `${r.chaves.join('|')}:${r.acao}` }
ok(c('GET', '/') === 'fv.cadastro:visualizar', 'listagem → cadastro')
ok(c('DELETE', '/abc') === 'fv.cadastro:administrar', 'excluir projeto → cadastro administrar')
ok(c('POST', '/abc/homologacao/x') === 'fv.homologacao:editar', 'homologação')
ok(c('POST', '/abc/financeiro/calcular') === 'fv.comercial:visualizar', 'indicadores: só ver')
ok(c('PUT', '/abc/etapa', { etapa: 'unifilar' }) === 'fv.engenharia:editar', 'etapa unifilar → engenharia')
ok(c('PUT', '/abc/etapa', { etapa: 'orcamento' }) === 'fv.comercial:editar', 'etapa orçamento → comercial')
ok(c('PUT', '/abc/etapa', { etapa: 'inventada' }) === 'fv.cadastro:editar', 'etapa desconhecida cai no cadastro')
ok(classificarProjetosFV({ method: 'GET', path: '/abc/gate' }).modo === 'qualquer', 'situação: qualquer área do projeto')
ok(classificarProjetosEV({ method: 'GET', path: '/abc/pdf' }).chaves[0] === 'ev.engenharia', 'EV: documentos → engenharia')
ok(classificarProjetosEV({ method: 'DELETE', path: '/abc' }).acao === 'administrar', 'EV: excluir → administrar')

// ── 5 · ponta a ponta ────────────────────────────────────────────────────
secao('ponta a ponta')
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const empresa = new mongoose.Types.ObjectId()
const criar = (nome, perfil) => User.create({
  nome, email: `${nome}@check.test`, perfil, empresa_id: empresa, ativo: true,
  senha_hash: 'x'.repeat(60),
})
const admin = await criar('ana', 'administrador')
const vend = await criar('bia', 'comercial')
const dire = await criar('caio', 'diretor')

const jwt = new JWTService()
const tok = (u) => jwt.generateTokenPair({ id: String(u._id), email: u.email, role: u.perfil, empresa_id: String(empresa) }).accessToken

const app = express()
app.use(express.json())
app.use(decodificarUsuario)
const sonda = express.Router()
sonda.all(/.*/, (req, res) => res.json({ passou: true }))
app.use('/api/projetos-fv', protegerProjetosFV, sonda)
app.use('/api/gestao', GESTAO, exigirOrganizacao, rotasGestao)
const servidor = http.createServer(app)
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${servidor.address().port}`
const chamar = async (metodo, rota, quem, corpo) => {
  const r = await fetch(base + rota, {
    method: metodo,
    headers: { Authorization: `Bearer ${tok(quem)}`, 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })
  return { status: r.status, json: await r.json().catch(() => null) }
}

const p1 = '/api/projetos-fv/p1/homologacao/etapas'
ok((await chamar('GET', p1, vend)).status === 200, 'comercial vê homologação (padrão)')
ok((await chamar('POST', p1, vend)).status === 403, 'comercial não edita homologação (padrão)')

const lista = await chamar('GET', '/api/gestao/permissoes', admin)
const bia = lista.json?.pessoas?.find((p) => p.nome === 'bia')
ok(lista.status === 200 && bia?.efetivas['fv.homologacao'] === 'visualizar' && lista.json.blocos.length === 13,
  'matriz por pessoa: 13 blocos, efetivas por pessoa')
ok((await chamar('GET', '/api/gestao/permissoes', vend)).status === 403, 'comercial não abre equipe e permissões')
ok((await chamar('GET', '/api/gestao/permissoes', dire)).status === 403, 'diretor (aprovar) não abre permissões')

const conceder = await chamar('PUT', `/api/gestao/permissoes/${vend._id}`, admin, { efetivas: { 'fv.homologacao': 'editar' } })
ok(conceder.status === 200 && conceder.json.ajustes['fv.homologacao'] === 'editar', 'conceder editar em homologação')
ok((await chamar('POST', p1, vend)).status === 200, 'concedido: comercial passa a editar NA HORA (cache invalidado)')
const aud = await AuditLog.findOne({ acao: 'PERMISSAO_ALTERADA' }).lean()
ok(aud && /fv\.homologacao/.test(aud.path) && String(aud.usuario) === String(admin._id), 'alteração auditada com o autor e o delta')

await chamar('PUT', `/api/gestao/permissoes/${vend._id}`, admin, { efetivas: { 'fv.homologacao': 'nenhum' } })
ok((await chamar('GET', p1, vend)).status === 403, 'retirado: nem ver')
const volta = await chamar('PUT', `/api/gestao/permissoes/${vend._id}`, admin, { efetivas: { 'fv.homologacao': 'visualizar' } })
ok(volta.status === 200 && Object.keys(volta.json.ajustes).length === 0, 'voltar ao padrão do perfil limpa o ajuste')

const lixo = await chamar('PUT', `/api/gestao/permissoes/${vend._id}`, admin, { efetivas: { 'fv.homologacao': 'aprovar' } })
ok(lixo.status === 200 && lixo.json.efetivas['fv.homologacao'] === 'visualizar', 'nível não oferecido é ignorado')

const ultimo = await chamar('PUT', `/api/gestao/permissoes/${admin._id}`, admin, { efetivas: { configuracoes: 'editar' } })
ok(ultimo.status === 409 && ultimo.json.codigo === 'ULTIMO_ADMINISTRADOR', 'último administrador não perde Configurações')
const perfil = await chamar('PUT', `/api/gestao/usuarios/${admin._id}`, admin, { perfil: 'comercial' })
ok(perfil.status === 409, 'nem trocando o perfil do último administrador')
const desat = await chamar('PUT', `/api/gestao/usuarios/${admin._id}`, admin, { ativo: false })
ok(desat.status === 409, 'nem desativando o último administrador')

const promover = await chamar('PUT', `/api/gestao/permissoes/${dire._id}`, admin, { efetivas: { configuracoes: 'administrar' } })
ok(promover.status === 200, 'segundo administrador de Configurações')
ok((await chamar('PUT', `/api/gestao/permissoes/${admin._id}`, admin, { efetivas: { configuracoes: 'editar' } })).status === 200,
  'com outro administrador, o primeiro pode baixar')

const escalada = await chamar('POST', '/api/gestao/usuarios', vend, { nome: 'x', email: 'x@check.test', perfil: 'administrador' })
ok(escalada.status === 403, 'sem administrar não cria usuário (nada de escalada)')

servidor.close()
await mongoose.disconnect()
await mongo.stop()
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
