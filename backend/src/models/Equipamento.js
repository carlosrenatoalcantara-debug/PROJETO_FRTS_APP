import mongoose from 'mongoose'
import { processarEquipamento, aplicarResultadoNoDoc } from '../services/catalogoQualidade.js'
import {
  normalizarNumerosEspecificacoes, normalizarNumerosNoUpdate,
  descartarNumerosInvalidos, descartarNumerosInvalidosNoUpdate,
} from '../dominio/catalogo/numerosEspecificacoes.js'
import { sincronizarGruposMppt } from '../equipamentos/inversores/index.js'

/**
 * Sincroniza os grupos de MPPT até não mudar mais (no máximo 3 passadas). A
 * 2ª passada é a que transforma a corrente em texto ("25/12.5") em número,
 * depois que os grupos já guardaram o valor de cada MPPT.
 */
function sincronizarGruposMpptAteEstavel(esp, ctx) {
  let especificacoes = esp
  const alteracoes = {}
  for (let i = 0; i < 3; i++) {
    const g = sincronizarGruposMppt(especificacoes, ctx)
    if (!Object.keys(g.alteracoes).length) break
    Object.assign(alteracoes, g.alteracoes)
    especificacoes = g.especificacoes
  }
  return { especificacoes, alteracoes, mudou: Object.keys(alteracoes).length > 0 }
}

/**
 * Equipamento — schema EXISTENTE preservado.
 * S2.6.1 adicionou SOMENTE campos NOVOS opcionais.
 *
 * Garantias:
 *  - especificacoes (Mixed original): o único ajuste é número-em-texto limpo
 *    ("2") virar número (2) — ver dominio/catalogo/numerosEspecificacoes.js
 *  - todos os campos antigos continuam aceitando os mesmos valores
 *  - novos campos têm defaults null/[]
 *  - hook pre('save') é síncrono, idempotente, e nunca lança erro
 */

// ─── Subdocs aditivos (estritos onde possível) ─────────────────────────────

const OrigemSchema = new mongoose.Schema({
  tipo: {
    type: String,
    enum: ['manual','datasheet_gemini','datasheet_pdfparse','import_planilha','import_solarmarket','derivado_modelo','import_legado','desconhecido', null],
    default: null,
  },
  fonte: { type: String, default: null },
  arquivo_original_url: { type: String, default: null },
  em: { type: Date, default: null },
}, { _id: false })

const IdentificacaoSchema = new mongoose.Schema({
  fabricante_normalizado: { type: String, default: null, index: true },
  modelo_normalizado:     { type: String, default: null, index: true },
  hash_unico:             { type: String, default: null, index: true },
  aliases:                { type: [String], default: [] },
}, { _id: false })

const AlertaSchema = new mongoose.Schema({
  codigo:             String,
  severidade:         { type: String, enum: ['critico','alto','medio','baixo','info'] },
  campo:              String,
  descricao:          String,
  mensagem:           String,
  valor_atual:        mongoose.Schema.Types.Mixed,
  valor_esperado_min: { type: Number, default: null },
  valor_esperado_max: { type: Number, default: null },
  detectado_em:       { type: Date, default: () => new Date() },
}, { _id: false })

const QualidadeSchema = new mongoose.Schema({
  completude_score: { type: Number, default: null },
  confianca_score:  { type: Number, default: null },
  score_global:     { type: Number, default: null, index: true },
  nivel: {
    type: String,
    enum: ['validado','utilizavel','incompleto','suspeito','invalido','aguardando_revisao', null],
    default: null,
    index: true,
  },
  campos_faltantes: { type: [String], default: [] },
  alertas:          { type: [AlertaSchema], default: [] },
  calculado_em:     { type: Date, default: null },
  motor_versao:     { type: String, default: null },
}, { _id: false })

const StatusOperacionalSchema = new mongoose.Schema({
  pode_ser_selecionado: { type: Boolean, default: true, index: true },
  aviso_ao_selecionar:  { type: String, default: null },
  bloqueado_em:         { type: Date, default: null },
  motivo_bloqueio:      { type: String, default: null },
}, { _id: false })

const EventoHistoricoSchema = new mongoose.Schema({
  em:    { type: Date, default: () => new Date() },
  // P1-BUG-HIST-ENUM-01: enum sincronizado com os tipoEvento que o código realmente
  // emite via processarEquipamento (catalogoQualidade.js:415). Os fluxos de admin
  // (adminCatalogo.js) gravam reprocessamento_manual/edicao_manual/validacao_lote/
  // reprocessamento_lote — antes ausentes aqui → save() falhava com 422 em 168 registros.
  tipo:  { type: String, enum: ['validacao_automatica','correcao_manual','reprocessamento_gemini','reprocessamento_manual','edicao_manual','validacao_lote','reprocessamento_lote','import'] },
  por:   { type: String, default: 'sistema' },
  antes: mongoose.Schema.Types.Mixed,
  depois: mongoose.Schema.Types.Mixed,
  campos_alterados: { type: [String], default: [] },
  observacao: { type: String, default: null },
}, { _id: false })

const ValidacaoSchema = new mongoose.Schema({
  historico:                { type: [EventoHistoricoSchema], default: [] },
  ultima_revisao_humana:    { type: Date, default: null },
  revisado_por:             { type: String, default: null },
}, { _id: false })

// ─── Equipamento (schema preservado + adições) ─────────────────────────────

const EquipamentoSchema = new mongoose.Schema(
  {
    // === CAMPOS EXISTENTES (intocados) ====================================
    tipo: {
      type: String,
      enum: ['modulo', 'inversor', 'estrutura', 'bateria', 'carregador_ev', 'otimizador'],
      required: true,
      index: true,
    },
    fabricante: { type: String, required: true, index: true },
    modelo:     { type: String, required: true, index: true },
    especificacoes: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    garantia_produto: {
      value: Number,
      unit: { type: String, enum: ['anos', 'meses'] },
    },
    garantia_performance: {
      value: Number,
      unit: { type: String, enum: ['anos', 'meses'] },
    },
    datasheet_url: String,
    preco_sugerido: { type: Number, default: 0 },
    ativo: { type: Boolean, default: true, index: true },

    // === NOVOS CAMPOS (S2.6.1) ============================================
    _schema_versao:     { type: String, default: '2.0' },
    origem:             { type: OrigemSchema, default: () => ({}) },
    identificacao:      { type: IdentificacaoSchema, default: () => ({}) },
    qualidade:          { type: QualidadeSchema, default: () => ({}) },
    status_operacional: { type: StatusOperacionalSchema, default: () => ({ pode_ser_selecionado: true }) },
    validacao:          { type: ValidacaoSchema, default: () => ({ historico: [] }) },
    specs_canonicas:    { type: mongoose.Schema.Types.Mixed, default: null },

    // === S8.0.1: datasheet original + liberação de engenharia ============
    // Guarda o PDF/imagem original (base64) p/ reprocessar com IA depois.
    datasheet_original: {
      nome:           { type: String, default: null },
      hash:           { type: String, default: null, index: true },
      data_upload:    { type: Date,   default: null },
      origem:         { type: String, default: null },
      conteudo_base64:{ type: String, default: null },   // dataURL (cap ~8MB)
    },
    // Proveniência por campo: { campo: { fonte, confianca } }
    fonte_dados: { type: mongoose.Schema.Types.Mixed, default: null },
    // Ficha do fabricante em TEXTO (ficha_fabricante/v1): leitura do datasheet
    // com fonte, data e versões. O PDF não é guardado. Fonte primária do AE.
    ficha_fabricante: { type: mongoose.Schema.Types.Mixed, default: null },
    // PDF original da ficha, guardado no OneDrive (2026-12-22): { caminho (a partir
    // da pasta OneDrive), sha256, tamanho_bytes, origem: 'enviado'|'link', url, salvo_em }.
    // Quem grava é o programa diário deste escritório (salvar-fichas.mjs), não o servidor.
    ficha_pdf: { type: mongoose.Schema.Types.Mixed, default: null },
    // Os números vieram da ficha de um modelo PARECIDO (2027-01-01): serve para estudo e
    // orçamento, nunca para homologar. { modelo_da_ficha, por, em } ou null.
    ficha_aproximada: { type: mongoose.Schema.Types.Mixed, default: null },
    // Flag de uso seguro em projeto (orçamento) — calculada por regras de campos
    utilizavel_em_projeto: { type: Boolean, default: true },
    bloqueio_engenharia:   { type: [String], default: [] },

    // === S8.6: Aprovação técnica (workflow) ==============================
    // RASCUNHO → PENDENTE → APROVADO / BLOQUEADO. Default 'aprovado' p/ compat com
    // equipamentos legados — engenharia continua usando `utilizavel_em_projeto`.
    aprovacao_tecnica: {
      status:      { type: String, enum: ['rascunho', 'pendente', 'aprovado', 'bloqueado'], default: 'aprovado' },
      aprovado_em: { type: Date, default: null },
      aprovado_por:{ type: String, default: null },
      motivo:      { type: String, default: null },
      historico:   { type: [{
        em: { type: Date, default: Date.now },
        de: String, para: String, por: String, motivo: String,
      }], default: [] },
    },

    // === S8.0.2: biblioteca documental + certificação ====================
    // documentos_tecnicos: datasheet/manual/INMETRO/IEC/declaração/garantia
    documentos_tecnicos: { type: [{
      tipo:         { type: String, default: null },   // datasheet|manual|inmetro|iec|declaracao|garantia
      nome:         { type: String, default: null },
      hash:         { type: String, default: null },
      data_upload:  { type: Date,   default: Date.now },
      origem:       { type: String, default: null },
      validade:     { type: Date,   default: null },
      modelo_relacionado: { type: String, default: null },
      conteudo_base64:    { type: String, default: null },
      // métricas de otimização (documentOptimizerService)
      tamanho_original: { type: Number, default: null },
      tamanho_final:    { type: Number, default: null },
      reducao_pct:      { type: Number, default: null },
      dpi_final:        { type: Number, default: null },
      // Certificado INMETRO/IEC (2026-12-26): os documentos de tipo 'inmetro' e 'iec'
      // são O lugar do certificado. Leitura única: dominio/catalogo/certificacao.js.
      // O que o fabricante só DECLARA na ficha fica em `especificacoes.certificacoes`.
      norma:        { type: String, default: null },   // 'IEC 62116' (só iec)
      numero:       { type: String, default: null },
      laboratorio:  { type: String, default: null },
      url:          { type: String, default: null },
      pdf:          { type: mongoose.Schema.Types.Mixed, default: null }, // { caminho, sha256, tamanho_bytes, origem, salvo_em }
      pdf_pendente: { type: mongoose.Schema.Types.Mixed, default: null }, // { sha256, nome } até ir ao OneDrive
      falha_link:   { type: mongoose.Schema.Types.Mixed, default: null }, // { em, motivo } quando o link não baixa
      criado_por:   { type: String, default: null },
    }], default: [] },
    // Certificação inteligente (INMETRO p/ pequenos; IEC p/ maiores/trifásicos)
    certificacao: {
      inmetro: {
        numero:      { type: String, default: null },
        validade:    { type: Date,   default: null },
        certificado: { type: String, default: null },  // ref/base64
      },
      // normas internacionais identificadas: [{ norma, laboratorio, validade, modelos }]
      normas_iec: { type: mongoose.Schema.Types.Mixed, default: [] },
    },

    // P5-GARANTIA-SIMPLES-01 — contato de suporte do fabricante (todos opcionais, aditivo)
    suporte: {
      telefone:              { type: String, default: null },
      email:                 { type: String, default: null },
      site:                  { type: String, default: null },
      portal_garantia:       { type: String, default: null },
      garantia_padrao_meses: { type: Number, default: null },
    },
  },
  { timestamps: true }
)

// ─── Hook pre('save') — síncrono, idempotente, defensivo ────────────────────

// Nota: async style (sem next callback) — compatível com Mongoose 6+/7+/8+/9+
// O callback-style com `next` tem comportamento inconsistente em Mongoose 9.x + ESM.
EquipamentoSchema.pre('save', async function preCalcularQualidade() {
  // Número gravado como texto ("2", "20") vira número antes de tudo — só o
  // tipo muda, nunca o valor. Texto com informação ("2/2") fica intacto.
  try {
    const r = normalizarNumerosEspecificacoes(this.especificacoes)
    if (r.convertidos.length) { this.especificacoes = r.especificacoes; this.markModified('especificacoes') }
  } catch (err) {
    console.warn('[Equipamento.pre(save)] normalização numérica falhou:', err.message)
  }
  // Grupos de MPPT (inversor string) e campos antigos sempre coerentes — 2026-12-14.
  try {
    if (this.tipo === 'inversor') {
      const g = sincronizarGruposMpptAteEstavel(this.especificacoes, { fabricante: this.fabricante, modelo: this.modelo })
      if (g.mudou) { this.especificacoes = g.especificacoes; this.markModified('especificacoes') }
    }
  } catch (err) {
    console.warn('[Equipamento.pre(save)] grupos de MPPT falharam:', err.message)
  }
  // Campo numérico que segue não sendo número ("18 A", "1.000") não é gravado
  // (2026-12-22). A rota do operador já recusou antes; aqui chegam os caminhos
  // automáticos (leitura de ficha, Safira, importação), que ficam com a lacuna.
  try {
    const d = descartarNumerosInvalidos(this.tipo, this.especificacoes)
    if (d.descartados.length) {
      this.especificacoes = d.especificacoes
      this.markModified('especificacoes')
      for (const x of d.descartados) {
        console.warn(`[catalogo] campo numérico descartado: ${this._id} ${this.tipo} ${this.fabricante} ${this.modelo} ${x.campo}=${JSON.stringify(x.valor)} (não é número)`)
      }
    }
  } catch (err) {
    console.warn('[Equipamento.pre(save)] descarte de número inválido falhou:', err.message)
  }
  try {
    // Skip se for um doc novo sem dados mínimos (deixa as validações required cuidarem)
    if (!this.tipo || !this.fabricante || !this.modelo) return

    const equipamento = this.toObject({ depopulate: true, getters: false, virtuals: false })
    const resultado = processarEquipamento(equipamento, { tipoEvento: 'validacao_automatica' })
    aplicarResultadoNoDoc(this, resultado)
  } catch (err) {
    // Nunca derruba o save. Loga e prossegue — qualidade fica null se falhar.
    console.warn('[Equipamento.pre(save)] qualidade falhou:', err.message)
  }
})

// ─── Update por query (findByIdAndUpdate/updateOne/updateMany) — 2026-12-07 ──
// Esses caminhos pulam o pre('save'): se mexeram em `especificacoes`, a
// projeção `specs_canonicas` é refeita aqui, para nunca ficar com valor antigo.
export function updateTocaEspecificacoes(u) {
  if (!u || typeof u !== 'object' || Array.isArray(u)) return false
  const chaves = [...Object.keys(u), ...['$set', '$unset', '$setOnInsert', '$inc'].flatMap((op) => Object.keys(u[op] ?? {}))]
  return chaves.some((k) => k === 'especificacoes' || k.startsWith('especificacoes.'))
}
async function reprojetarAposUpdate() {
  try {
    if (!updateTocaEspecificacoes(this.getUpdate())) return
    const docs = await this.model.find(this.getFilter()).limit(1000).lean()
    for (const d of docs) {
      const set = {}
      if (d.tipo === 'inversor') {
        const g = sincronizarGruposMpptAteEstavel(d.especificacoes, { fabricante: d.fabricante, modelo: d.modelo })
        for (const [k, v] of Object.entries(g.alteracoes)) set[`especificacoes.${k}`] = v
        if (g.mudou) d.especificacoes = g.especificacoes
      }
      // O que os grupos não aproveitaram e segue não sendo número sai (2026-12-22).
      const unset = {}
      const x = descartarNumerosInvalidos(d.tipo, d.especificacoes)
      for (const i of x.descartados) {
        delete set[`especificacoes.${i.campo}`]
        unset[`especificacoes.${i.campo}`] = ''
        console.warn(`[catalogo] campo numérico descartado: ${d._id} ${d.tipo} ${d.fabricante} ${d.modelo} ${i.campo}=${JSON.stringify(i.valor)} (não é número)`)
      }
      d.especificacoes = x.especificacoes
      const r = processarEquipamento(d, { tipoEvento: 'reprojecao_automatica' })
      set.specs_canonicas = r.specs_canonicas
      await this.model.collection.updateOne({ _id: d._id }, Object.keys(unset).length ? { $set: set, $unset: unset } : { $set: set })
    }
  } catch (err) {
    console.warn('[Equipamento.post(update)] reprojeção falhou:', err.message)
  }
}
function normalizarNumerosAntesDoUpdate() {
  try { normalizarNumerosNoUpdate(this.getUpdate()) } catch (err) {
    console.warn('[Equipamento.pre(update)] normalização numérica falhou:', err.message)
  }
  try {
    for (const x of descartarNumerosInvalidosNoUpdate(this.getUpdate())) {
      console.warn(`[catalogo] campo numérico descartado no update: ${JSON.stringify(this.getFilter())} ${x.campo}=${JSON.stringify(x.valor)} (não é número)`)
    }
  } catch (err) {
    console.warn('[Equipamento.pre(update)] descarte de número inválido falhou:', err.message)
  }
}
EquipamentoSchema.pre('findOneAndUpdate', normalizarNumerosAntesDoUpdate)
EquipamentoSchema.pre('updateOne', normalizarNumerosAntesDoUpdate)
EquipamentoSchema.pre('updateMany', normalizarNumerosAntesDoUpdate)
EquipamentoSchema.post('findOneAndUpdate', reprojetarAposUpdate)
EquipamentoSchema.post('updateOne', reprojetarAposUpdate)
EquipamentoSchema.post('updateMany', reprojetarAposUpdate)

export const Equipamento = mongoose.model('Equipamento', EquipamentoSchema)

/**
 * Campos do equipamento que as telas do projeto FV leem (frontend/src/fv).
 * `specs_canonicas` vai só para o aviso de divergência do cadastro — nenhum
 * cálculo a usa (fontesDerivadasF10.check.js).
 */
export const CAMPOS_ENGENHARIA = 'tipo subtipo fabricante modelo especificacoes specs_canonicas '
  + 'utilizavel_em_projeto bloqueio_engenharia ficha_aproximada'
