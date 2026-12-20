/**
 * Aviso "o cliente abriu a proposta" — regras puras (sem banco).
 *
 * Destinatários configuráveis em Configurações → Notificações
 * (EmpresaConfig.notificacoes.proposta_visualizada):
 *   modo 'vendedor'        (padrão) — o vendedor do projeto (dono)
 *   modo 'administradores' — todos os administradores ativos da organização
 *   modo 'usuarios'        — pessoas escolhidas (usuarios: [ids])
 *   ativo: false           — desliga o aviso
 * Sem vendedor com login, cai para quem enviou o link; sem esse, administradores.
 */

export const INTERVALO_AVISO_MS = 30 * 60 * 1000
export const MODOS_DESTINO = ['vendedor', 'administradores', 'usuarios']
export const PERFIS_ADMIN = ['admin', 'administrador', 'diretor']
export const MAX_USUARIOS = 50

const RE_OBJECT_ID = /^[a-f0-9]{24}$/i

export function configPadrao() {
  return { ativo: true, modo: 'vendedor', usuarios: [] }
}

/** Lê a config salva, tolerando lixo: o que não for válido vira o padrão. */
export function lerConfig(empresaConfig) {
  const c = empresaConfig?.notificacoes?.proposta_visualizada
  const p = configPadrao()
  if (!c || typeof c !== 'object') return p
  return {
    ativo: c.ativo !== false,
    modo: MODOS_DESTINO.includes(c.modo) ? c.modo : p.modo,
    usuarios: Array.isArray(c.usuarios) ? c.usuarios.map(String).filter((id) => RE_OBJECT_ID.test(id)) : [],
  }
}

/** Valida o corpo do PUT /api/empresa (grupo `notificacoes`). */
export function validarConfigNotificacoes(n) {
  if (n === undefined) return { ok: true }
  if (!n || typeof n !== 'object' || Array.isArray(n)) return { ok: false, erro: 'notificacoes deve ser um objeto.' }
  const extras = Object.keys(n).filter((k) => k !== 'proposta_visualizada')
  if (extras.length) return { ok: false, erro: `Chave desconhecida em notificacoes: ${extras.join(', ')}.` }
  const c = n.proposta_visualizada
  if (c === undefined) return { ok: true }
  if (!c || typeof c !== 'object' || Array.isArray(c)) return { ok: false, erro: 'proposta_visualizada deve ser um objeto.' }
  if (c.ativo !== undefined && typeof c.ativo !== 'boolean') return { ok: false, erro: 'ativo deve ser true/false.' }
  if (c.modo !== undefined && !MODOS_DESTINO.includes(c.modo)) return { ok: false, erro: `modo inválido (use ${MODOS_DESTINO.join(', ')}).` }
  if (c.usuarios !== undefined) {
    if (!Array.isArray(c.usuarios)) return { ok: false, erro: 'usuarios deve ser uma lista.' }
    if (c.usuarios.length > MAX_USUARIOS) return { ok: false, erro: `No máximo ${MAX_USUARIOS} pessoas.` }
    if (c.usuarios.some((id) => typeof id !== 'string' || !RE_OBJECT_ID.test(id))) return { ok: false, erro: 'usuarios: ids inválidos.' }
  }
  if (c.modo === 'usuarios' && c.ativo !== false && !(c.usuarios?.length > 0)) {
    return { ok: false, erro: 'Escolha ao menos uma pessoa, ou outro modo.' }
  }
  return { ok: true }
}

/**
 * Visita interna (alguém da própria organização logado abriu o link)
 * não gera aviso.
 */
export function ehVisitaInterna(auth, empresaIdProjeto) {
  if (!auth?.empresa_id || empresaIdProjeto == null) return false
  return String(auth.empresa_id) === String(empresaIdProjeto)
}

/** Já passou o intervalo desde o último aviso deste link? */
export function podeAvisar(ultimoAvisoEm, agora = new Date()) {
  if (!ultimoAvisoEm) return true
  const t = new Date(ultimoAvisoEm).getTime()
  if (!Number.isFinite(t)) return true
  return agora.getTime() - t >= INTERVALO_AVISO_MS
}

/** Texto do aviso. Sem IP nem dado do visitante. */
export function montarAviso({ projeto, primeira }) {
  const nome = String(projeto?.nome || 'Projeto').slice(0, 120)
  const cliente = projeto?.clienteId?.nome || projeto?.cliente_nome || null
  return {
    tipo: 'proposta_visualizada',
    titulo: primeira ? 'Cliente abriu a proposta' : 'Cliente voltou à proposta',
    mensagem: cliente ? `${String(cliente).slice(0, 120)} — ${nome}` : nome,
    link: projeto?._id ? `/fv/projetos/${projeto._id}/proposta` : null,
    projeto_id: projeto?._id ?? null,
  }
}
