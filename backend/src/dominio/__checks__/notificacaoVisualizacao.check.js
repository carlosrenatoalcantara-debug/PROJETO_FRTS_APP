/**
 * notificacaoVisualizacao.check.js — 2026-12-20
 *
 * Aviso no sino quando o cliente abre o link da proposta:
 *   1. regras puras (config, intervalo, visita interna, texto sem IP);
 *   2. destinatário padrão = vendedor do projeto (usuario_id ou e-mail),
 *      depois quem enviou o link, depois administradores;
 *   3. modos 'administradores' e 'usuarios'; só da mesma organização e ativos;
 *   4. trava de 30 min por link; erro nunca vaza.
 *
 *   node backend/src/dominio/__checks__/notificacaoVisualizacao.check.js
 */
import {
  lerConfig, validarConfigNotificacoes, ehVisitaInterna, podeAvisar, montarAviso, INTERVALO_AVISO_MS,
} from '../notificacoes/visualizacaoProposta.js'
import { avisarVisualizacaoProposta, resolverDestinatarios } from '../../services/NotificacaoService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const E1 = 'e00000000000000000000001'
const E2 = 'e00000000000000000000002'
const id = (n) => String(n).padStart(24, 'a')

// ─── 1. Regras puras ─────────────────────────────────────────────────────────
ok(lerConfig(null).modo === 'vendedor' && lerConfig(null).ativo === true, 'padrão: ativo, modo vendedor')
ok(lerConfig({ notificacoes: { proposta_visualizada: { modo: 'xpto' } } }).modo === 'vendedor', 'modo inválido salvo → vendedor')
ok(lerConfig({ notificacoes: { proposta_visualizada: { usuarios: ['x', id(1)] } } }).usuarios.length === 1, 'ids inválidos descartados')
ok(validarConfigNotificacoes(undefined).ok, 'sem grupo → ok')
ok(!validarConfigNotificacoes({ outro: 1 }).ok, 'chave desconhecida → recusa')
ok(!validarConfigNotificacoes({ proposta_visualizada: { modo: 'todos' } }).ok, 'modo desconhecido → recusa')
ok(!validarConfigNotificacoes({ proposta_visualizada: { ativo: 'sim' } }).ok, 'ativo não booleano → recusa')
ok(!validarConfigNotificacoes({ proposta_visualizada: { modo: 'usuarios', usuarios: [] } }).ok, 'modo usuarios sem ninguém → recusa')
ok(!validarConfigNotificacoes({ proposta_visualizada: { modo: 'usuarios', usuarios: ['$ne'] } }).ok, 'id malicioso → recusa')
ok(validarConfigNotificacoes({ proposta_visualizada: { ativo: true, modo: 'usuarios', usuarios: [id(1)] } }).ok, 'config válida → ok')
ok(ehVisitaInterna({ empresa_id: E1 }, E1), 'logado na mesma organização = interna')
ok(!ehVisitaInterna({ empresa_id: E2 }, E1), 'outra organização = externa')
ok(!ehVisitaInterna(undefined, E1), 'sem login = externa')
const agora = new Date('2026-12-20T12:00:00Z')
ok(podeAvisar(null, agora), 'sem aviso anterior → avisa')
ok(!podeAvisar(new Date(agora - 10 * 60e3), agora), '10 min depois → não avisa')
ok(podeAvisar(new Date(agora - INTERVALO_AVISO_MS), agora), '30 min depois → avisa')
ok(podeAvisar('lixo', agora), 'data inválida → avisa (não trava para sempre)')
const av = montarAviso({ projeto: { _id: id(9), nome: 'Hagiv', clienteId: { nome: 'Cliente X' } }, primeira: true })
ok(av.titulo === 'Cliente abriu a proposta' && av.mensagem === 'Cliente X — Hagiv', 'texto do aviso')
ok(av.link === `/fv/projetos/${id(9)}/proposta`, 'link para a etapa Proposta')
ok(!('ip' in av) && !/\d+\.\d+\.\d+\.\d+/.test(JSON.stringify(av)), 'aviso sem IP')

// ─── Banco falso ─────────────────────────────────────────────────────────────
function banco({ users = [], vendedores = [], config = null, ultimoAviso = null, falhar = false } = {}) {
  const criadas = []
  let ultimo = ultimoAviso
  const casa = (u, f) => (!f._id || f._id.$in.includes(u._id)) && (!f.empresa_id || u.empresa_id === f.empresa_id)
    && (f.ativo?.$ne === undefined || u.ativo !== false) && (!f.perfil || f.perfil.$in.includes(u.perfil))
    && (!f.email || u.email === f.email)
  const q = (v) => ({ select: () => q(v), limit: () => q(v), lean: async () => v })
  return {
    criadas,
    deps: {
      User: { find: (f) => q(users.filter((u) => casa(u, f))), findOne: (f) => q(users.find((u) => casa(u, f)) ?? null) },
      Vendedor: { findById: (v) => q(vendedores.find((x) => x._id === String(v)) ?? null) },
      EmpresaConfig: { findOne: () => q(falhar ? (() => { throw new Error('db caiu') })() : config) },
      ProjetoFV: { updateOne: async (filtro, upd) => {
        const lim = filtro['governanca.comercial.compartilhamentos'].$elemMatch.$or[1]['tracking.ultimo_aviso_em'].$lt
        if (ultimo && ultimo >= lim) return { modifiedCount: 0 }
        ultimo = upd.$set['governanca.comercial.compartilhamentos.$.tracking.ultimo_aviso_em']
        return { modifiedCount: 1 }
      } },
      Notificacao: { insertMany: async (docs) => { criadas.push(...docs) } },
    },
  }
}

const vendUser = { _id: id(1), empresa_id: E1, perfil: 'comercial', email: 'v@x.com' }
const admin = { _id: id(2), empresa_id: E1, perfil: 'admin' }
const remetente = { _id: id(3), empresa_id: E1, perfil: 'engenheiro' }
const intruso = { _id: id(4), empresa_id: E2, perfil: 'admin', email: 'v@x.com' }
const inativo = { _id: id(5), empresa_id: E1, perfil: 'admin', ativo: false }
const users = [vendUser, admin, remetente, intruso, inativo]
const projeto = { _id: id(9), nome: 'Hagiv', empresa_id: E1, vendedor_id: id(7) }
const share = { token: 'tok', criado_por: id(3), tracking: { visualizacoes: 1 } }
const cfg = (c) => ({ notificacoes: { proposta_visualizada: c } })

// ─── 2. Destinatários ────────────────────────────────────────────────────────
const dest = async (b, p = projeto, c = lerConfig(null)) => (await resolverDestinatarios({ projeto: p, share, config: c }, b.deps)).sort()
ok((await dest(banco({ users, vendedores: [{ _id: id(7), usuario_id: id(1) }] }))).join() === id(1), 'padrão: vendedor via usuario_id')
ok((await dest(banco({ users, vendedores: [{ _id: id(7), email: 'V@x.com ' }] }))).join() === id(1), 'vendedor via e-mail (mesma organização, ignora a outra)')
ok((await dest(banco({ users, vendedores: [] }))).join() === id(3), 'sem vendedor com login → quem enviou o link')
ok((await dest(banco({ users: [admin, inativo, intruso], vendedores: [] }))).join() === id(2), 'sem vendedor nem remetente → admins ativos da organização')
ok((await dest(banco({ users, vendedores: [{ _id: id(7), usuario_id: id(4) }] }))).join() === id(3), 'usuario_id de outra organização é ignorado')
ok((await dest(banco({ users }), projeto, lerConfig(cfg({ modo: 'administradores' })))).join() === id(2), 'modo administradores: só ativos e da organização')
ok((await dest(banco({ users }), projeto, lerConfig(cfg({ modo: 'usuarios', usuarios: [id(3), id(4), id(5)] })))).join() === id(3), 'modo usuarios: filtra organização e inativos')

// ─── 3. Fluxo completo e trava ───────────────────────────────────────────────
{
  const b = banco({ users, vendedores: [{ _id: id(7), usuario_id: id(1) }] })
  const r1 = await avisarVisualizacaoProposta({ projeto, share, auth: undefined, agora }, b.deps)
  ok(r1.avisou && b.criadas.length === 1 && b.criadas[0].usuario_id === id(1) && b.criadas[0].empresa_id === E1, '1º acesso avisa o vendedor, com tenant')
  const r2 = await avisarVisualizacaoProposta({ projeto, share, agora: new Date(+agora + 5 * 60e3) }, b.deps)
  ok(!r2.avisou && r2.motivo === 'intervalo' && b.criadas.length === 1, '5 min depois: não repete')
  const r3 = await avisarVisualizacaoProposta({ projeto, share, agora: new Date(+agora + 31 * 60e3) }, b.deps)
  ok(r3.avisou && b.criadas.length === 2, '31 min depois: avisa de novo')
}
{
  const b = banco({ users })
  const r = await avisarVisualizacaoProposta({ projeto, share, auth: { empresa_id: E1 }, agora }, b.deps)
  ok(!r.avisou && r.motivo === 'interna' && !b.criadas.length, 'visita interna não avisa')
}
{
  const b = banco({ users, config: cfg({ ativo: false }) })
  const r = await avisarVisualizacaoProposta({ projeto, share, agora }, b.deps)
  ok(!r.avisou && r.motivo === 'desligado', 'aviso desligado nas configurações')
}
{
  const b = banco({ users, falhar: true })
  const r = await avisarVisualizacaoProposta({ projeto, share, agora }, b.deps)
  ok(!r.avisou && r.motivo === 'erro', 'falha de banco não lança')
}
ok((await avisarVisualizacaoProposta({ projeto: null, share }, banco().deps)).motivo === 'sem_dados', 'sem projeto → nada')

console.log(falhas === 0 ? '\nOK — aviso de visualização da proposta' : `\n${falhas} FALHA(S)`)
process.exit(falhas ? 1 : 0)
