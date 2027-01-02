/** Rotas da cotação de kit FV — P1-COT-KIT-01. Com a chave desligada, não existem (404). */
import { exigirTenant } from '../dominio/tenancy/index.js'
import { cotacaoKitLigada, respostaKitLigada } from '../services/chavesFv.js'
import * as svc from '../services/cotacaoKitService.js'

const rota = (fn) => async (req, res) => {
  try {
    if (!(await cotacaoKitLigada())) return res.status(404).json({ codigo: 'RECURSO_DESLIGADO', erro: 'A cotação de kit está desligada em Configurações.' })
    // A empresa vem sempre do login, nunca do corpo.
    const empresaId = exigirTenant(req, 'cotacaoKit')
    res.json({ sucesso: true, ...(await fn(req, { empresaId, projetoId: req.params.id, por: req.auth?.email ?? req.auth?.userId ?? null })) })
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    if (!err?.status) console.error('❌ Erro na cotação de kit:', err)
    res.status(err?.status || 500).json({ codigo: err?.codigo ?? null, erro: err?.status ? err.message : 'Não foi possível concluir. Tente de novo.', ...(err?.erros ? { erros: err.erros } : {}) })
  }
}

export const listarCotacoesKit = rota((_req, c) => svc.cotacoesDeKit(c))
export const pedirCotacoesKit = rota(async (req, c) => svc.pedirCotacaoDeKit({ ...c, corpo: req.body ?? {}, comLink: await respostaKitLigada() }))
export const mudarEstadoCotacaoKit = rota((req, c) => svc.mudarEstadoDoKit({ ...c, cotacaoId: req.params.cotacaoId, estado: req.body?.estado }))
export const salvarDistribuidor = rota((req, c) => svc.salvarDistribuidor({ empresaId: c.empresaId, id: req.params.fid ?? null, dados: req.body ?? {} }))
export const removerDistribuidor = rota((req, c) => svc.removerDistribuidor({ empresaId: c.empresaId, id: req.params.fid }))
