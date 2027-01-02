import mongoose from 'mongoose'

/**
 * EmpresaConfig — Sprint 7.1
 *
 * Configuração institucional centralizada (singleton). Reúne dados da empresa,
 * responsável técnico, identidade visual e uploads (assinatura/carimbo/ART/docs).
 *
 * Singleton: identificado por `chave: 'default'`. Os 4 grupos são Mixed para
 * flexibilidade e evolução sem migração. Uploads guardados como base64/URL.
 *
 * NÃO contém usuários/permissões (fora de escopo da S7.1).
 */
const empresaConfigSchema = new mongoose.Schema({
  chave: { type: String, default: 'default', unique: true, index: true },

  // Dados institucionais
  empresa_config: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  // Responsável técnico (CREA/CFT, modalidade, etc.)
  responsavel_tecnico: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  // Identidade visual (logos + cores)
  branding: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  // Uploads: { assinatura, carimbo, art_padrao, documentos: [] } (base64/URL)
  uploads: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },

  // S8.3.2 — RBAC flexível por empresa: { perfil: { modulo: nivel } }. Vazio → matriz padrão.
  permissoes_customizadas: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  // S8.3.2 — dados bancários (múltiplas contas) p/ propostas/contratos/financeiro.
  // [{ banco, agencia, conta, tipo_conta, pix, titular, documento }]
  dados_bancarios: { type: [mongoose.Schema.Types.Mixed], default: () => ([]) },

  // 2026-12-01 — histórico dos dados institucionais (empresa, RT, contas): a
  // versão ANTERIOR é guardada a cada mudança (últimas 30), para recuperar um
  // apagamento. Sem logos/arquivos (pesados). Nunca vai para o navegador.
  historico_institucional: { type: [mongoose.Schema.Types.Mixed], default: () => ([]), select: false },

  // FEATURE-004 — Política Comercial EV: { padrao: {política}, perfis: [{política}] }.
  // A personalização de um projeto NUNCA altera isto (fica no ProjetoEV).
  politica_comercial_ev: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },

  // Padrões do módulo FV: { eficiencia_padrao: 0.50–1.00 | null, telhado_na_necessidade, cotacao_kit, resposta_kit, lista_kit: bool }. Valida em
  // dominio/empresa/fvPadroes.js. Só vale para projeto NOVO — nada retroativo.
  fv_padroes: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },

  // FV-ORC-001 — textos da proposta FV de grupo, editáveis por seção:
  // { secoes: { [id]: texto }, pagamento: { entrada_r, marcos[] }, garantia_servico }.
  // Vazio → textos do modelo aprovado. Valida em dominio/proposta/textosProposta.js.
  textos_proposta_fv: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },

  // 2026-12-14 — conta de acesso da Forte Solar no portal de cada concessionária:
  // { cosern: { email }, celpe: { email }, enel_ce: { email } }. SÓ o e-mail (login);
  // senha nunca é guardada aqui. A folha de homologação usa como 2ª tentativa do
  // e-mail do solicitante (o portal exige e-mail = conta logada ou do titular da UC).
  portais_concessionarias: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  // Avisos do sino — quem recebe 'cliente abriu a proposta' (padrão: vendedor do projeto).
  notificacoes: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
}, { timestamps: true })

export const EmpresaConfig = mongoose.model('EmpresaConfig', empresaConfigSchema)
