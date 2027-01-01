/**
 * folhaHomologacao.js — folha de homologação (2026-12-05).
 *
 * PURO. Monta, na ORDEM do portal da distribuidora, cada campo que a Alice
 * copia (ou que o robô preencherá — a mesma lista é o "roteiro"). Cada campo
 * diz de onde veio o valor; o que falta aparece como falta, nunca vazio mudo.
 *
 * Mapa do portal Cosern: docs/homologacao/COSERN_FORMULARIO_GD.md.
 *
 * O MOTIVO da solicitação é escolha humana (o sistema só sugere) e decide
 * quais blocos a folha mostra.
 */

export const MOTIVOS = Object.freeze([
  { chave: 'ligacao_nova', rotulo: '1. Ligação Nova - Conexão - MMGD',
    ajuda: 'Cliente sem ligação na distribuidora que já liga com geração.' },
  { chave: 'modificacao_contratual_conexao', rotulo: '2. Modificação Contratual com Conexão MMGD',
    ajuda: 'Cliente já ligado (mercado cativo) que passa a ter geração.' },
  { chave: 'modificacao_projeto', rotulo: '3. Modificação do Projeto MMGD (Existente)',
    ajuda: 'Usina existente: ampliar, reduzir ou trocar equipamento.' },
  { chave: 'desconexao', rotulo: '4. Modificação Contratual MMGD – Desconexão',
    ajuda: 'Cliente retira a geração.' },
  { chave: 'alteracao_modalidade', rotulo: '5. Alteração de Modalidade',
    ajuda: 'Troca de modalidade do cliente (ex.: grupo B para A ou o inverso).' },
  { chave: 'lista_compensacao', rotulo: '6. Alteração da Lista de Compensação',
    ajuda: 'Incluir/retirar unidades que recebem créditos ou mudar percentuais.' },
  { chave: 'email_fatura', rotulo: '7. Alteração Email Fatura-Documentos/Demonstrativo',
    ajuda: 'Só troca dos e-mails de fatura, documentos e demonstrativos.' },
])
const CHAVES_MOTIVO = MOTIVOS.map((m) => m.chave)

/**
 * Blocos da folha por motivo, na ORDEM das seções do portal Cosern
 * (observado em 05/12). Motivos 4–7 confirmados só na 1ª solicitação real.
 */
const COMPLETO = ['analise', 'identificacao', 'titular', 'unidade', 'compensacao', 'coordenadas', 'geracao', 'equipamentos', 'uc', 'solicitante']
/**
 * Análise de acesso (o que a Alice anotava no SolarMarket): classificação pela
 * potência de geração (CA, inversores). Lei 14.300/2022: micro até 75 kW;
 * mini acima, até 3 MW para fonte não despachável (solar); garantia de fiel
 * cumprimento acima de 500 kW.
 */
export function classificarGeracao(potenciaKw) {
  const p = Number(potenciaKw)
  if (!Number.isFinite(p) || p <= 0) return { classe: null, garantia: null }
  return {
    classe: p <= 75 ? 'Microgeração' : p <= 3000 ? 'Minigeração' : 'Acima do limite de MMGD (3 MW, solar)',
    garantia: p > 500,
  }
}

// Conferido no portal em 13/12/2026 (passo 1, motivo a motivo; nada enviado):
//   1–2 telas completas (1 e 2 mostram a Lista de Compensação; 3 não);
//   4 só identificação, modalidade/subgrupo (travados) e solicitante;
//   5–7 identificação, modalidade/subgrupo, 1 declaração, solicitante e e-mail de fatura.
// A lista de compensação do motivo 6 não aparece no passo 1: mantida aqui por ser o dado
// do pedido, mas a tela dela no portal ainda NÃO foi vista (passos seguintes).
const BLOCOS_POR_MOTIVO = {
  ligacao_nova: COMPLETO,
  modificacao_contratual_conexao: COMPLETO,
  modificacao_projeto: COMPLETO.filter((k) => k !== 'compensacao'),
  desconexao: ['identificacao', 'titular', 'unidade', 'solicitante'],
  alteracao_modalidade: ['identificacao', 'titular', 'unidade', 'solicitante'],
  lista_compensacao: ['identificacao', 'titular', 'unidade', 'compensacao', 'solicitante'],
  email_fatura: ['identificacao', 'titular', 'unidade', 'solicitante'],
}

/**
 * Com UC existente (todo motivo menos ligação nova), o portal busca estes dados
 * pelo código da UC + CPF/CNPJ e os trava: a Alice só confere.
 */
const PORTAL_PREENCHE = new Set(['classe', 'cnae_codigo', 'cnae_descricao', 'titular', 'uc_cep', 'uc_logradouro',
  'uc_numero', 'uc_bairro', 'uc_cidade', 'uc_complemento', 'subgrupo', 'latitude', 'longitude', 'nivel_tensao'])

/** Campos que o portal TRAVA além dos acima, por motivo (campo desabilitado na tela). */
const PORTAL_TRAVA_POR_MOTIVO = {
  // Ligação nova: carga, fases e tensão vêm do pedido de ligação nova (campos travados).
  ligacao_nova: ['carga_instalada_kw', 'tipo_conexao', 'tensao_atendimento'],
  modificacao_projeto: ['modalidade'],
  desconexao: ['modalidade'],
  lista_compensacao: ['modalidade'],
  email_fatura: ['modalidade'],
}
/** Campos que o portal NÃO mostra em certos motivos. */
const OCULTOS_POR_MOTIVO = {
  desconexao: ['email_fatura', 'email_demonstrativos', 'data_implantacao'],
  alteracao_modalidade: ['data_implantacao'],
  lista_compensacao: ['data_implantacao'],
  email_fatura: ['data_implantacao'],
}
/** Motivos em que o celular do titular é obrigatório (nos demais o portal o deixa opcional). */
const CELULAR_OBRIGATORIO = new Set(['ligacao_nova', 'modificacao_contratual_conexao', 'modificacao_projeto'])

// Rótulos como no portal Cosern.
export const MODALIDADES = Object.freeze([
  { chave: 'compensacao_local', rotulo: 'Compensação Local',
    ajuda: 'A geração abate só na própria unidade (sem beneficiárias).' },
  { chave: 'autoconsumo_remoto', rotulo: 'Autoconsumo remoto',
    ajuda: 'Beneficiárias do MESMO titular (mesmo CPF/CNPJ), na mesma distribuidora.' },
  { chave: 'geracao_compartilhada', rotulo: 'Geração compartilhada',
    ajuda: 'Titulares diferentes reunidos em consórcio, cooperativa ou associação.' },
  { chave: 'multiplas_ucs', rotulo: 'Múltiplas Unidades Consumidoras',
    ajuda: 'Condomínio (EMUC, Lei 14.300 art. 1º): unidades na mesma propriedade ou contíguas; a energia é rateada entre elas e a área comum é uma UC à parte.' },
])

/**
 * Modalidade pela lista de beneficiárias (regra da Forte Solar, 05/12):
 * nenhuma → compensação local; todas no CPF/CNPJ do titular → autoconsumo
 * remoto; marcadas como condomínio → múltiplas UCs; outro titular → geração
 * compartilhada (só vale com cooperativa/consórcio/associação: conferir).
 */
export function modalidadeSugerida({ beneficiarias = [], docTitular = '' }) {
  const ativas = beneficiarias.filter((b) => b && b.ativa !== false)
  if (!ativas.length) return { chave: 'compensacao_local', nota: 'Sem beneficiárias.' }
  if (ativas.some((b) => b.modalidade_gd === 'condominio')) return { chave: 'multiplas_ucs', nota: 'Beneficiárias marcadas como condomínio.' }
  const docs = ativas.map((b) => digitos(b.cpf_cnpj))
  if (docTitular && docs.every((d) => d === docTitular)) return { chave: 'autoconsumo_remoto', nota: 'Todas as beneficiárias no CPF/CNPJ do titular.' }
  if (ativas.some((b) => b.modalidade_gd === 'geracao_compartilhada')) return { chave: 'geracao_compartilhada', nota: 'Beneficiárias marcadas como geração compartilhada.' }
  if (docs.some((d) => !d) || !docTitular) return { chave: null, nota: 'Beneficiária ou titular sem CPF/CNPJ: não dá para separar autoconsumo remoto de geração compartilhada.' }
  return { chave: 'geracao_compartilhada', nota: 'Beneficiária de outro CPF/CNPJ: só vale como geração compartilhada (cooperativa, consórcio ou associação). Confira.' }
}
// Portal: tipo de proteção CA e CC (mesma lista).
export const PROTECAO_TIPOS = Object.freeze([
  { chave: 'disjuntor', rotulo: 'Disjuntor' }, { chave: 'fusivel', rotulo: 'Fusível' },
  { chave: 'integrada', rotulo: 'Integrada ao inversor' }, { chave: 'string_box', rotulo: 'String Box' },
])
const DISJUNTORES_COMERCIAIS = [10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400]

/**
 * Disjuntor CA sugerido do inversor: corrente de saída + 5 % (regra do RT) → próximo valor
 * comercial. Mono/bi pela tensão de fase (220 V); tri por √3·380 V.
 * Sugestão: o unifilar e a ficha do inversor prevalecem.
 */
export function disjuntorCaSugerido({ potenciaKw, fases, correnteSaidaA = null }) {
  // Corrente de saída do cadastro do inversor manda; sem ela, potência ÷ tensão.
  const ic = Number(correnteSaidaA)
  if (Number.isFinite(ic) && ic > 0) return DISJUNTORES_COMERCIAIS.find((v) => v >= Math.round(ic * 105) / 100) ?? null
  const p = Number(potenciaKw)
  if (!Number.isFinite(p) || p <= 0 || ![1, 2, 3].includes(fases)) return null
  const i = fases === 3 ? (p * 1000) / (Math.sqrt(3) * 380) : (p * 1000) / 220
  return DISJUNTORES_COMERCIAIS.find((v) => v >= Math.round(i * 105) / 100) ?? null
}

export const RAMAL_TIPOS = Object.freeze([{ chave: 'aereo', rotulo: 'Aéreo' }, { chave: 'subterraneo', rotulo: 'Subterrâneo' }])
export const RAMAL_ISOLACOES = Object.freeze([
  { chave: 'xlpe_hepr_cobre', rotulo: 'XLPE/HEPR Cobre' }, { chave: 'pvc_cobre', rotulo: 'PVC Cobre' },
])

/**
 * Campos que a folha GUARDA (o que o sistema não tem em outro lugar).
 * tipo: texto | numero | data | opcao | booleano
 */
export const CAMPOS_FOLHA = Object.freeze({
  motivo: { tipo: 'opcao', opcoes: CHAVES_MOTIVO },
  modalidade: { tipo: 'opcao', opcoes: MODALIDADES.map((m) => m.chave) },
  uc_logradouro: { tipo: 'texto' }, uc_numero: { tipo: 'texto' }, uc_bairro: { tipo: 'texto' },
  uc_complemento: { tipo: 'texto' }, uc_cep: { tipo: 'texto' },
  // Portal: "Código da unidade" aceita só números (máx. 15).
  uc_codigo: { tipo: 'digitos', max: 15 },
  // CPF/CNPJ do titular digitado na homologação (também vai ao cadastro do cliente).
  documento: { tipo: 'cpf_cnpj' },
  cnae_codigo: { tipo: 'texto' }, cnae_descricao: { tipo: 'texto' },
  data_implantacao: { tipo: 'data' },
  carga_instalada_kw: { tipo: 'numero', min: 0.01, max: 100000 },
  fator_potencia: { tipo: 'numero', min: 0.01, max: 1 },
  ramal_tipo: { tipo: 'opcao', opcoes: RAMAL_TIPOS.map((m) => m.chave) },
  ramal_isolacao: { tipo: 'opcao', opcoes: RAMAL_ISOLACOES.map((m) => m.chave) },
  ramal_bitola_mm2: { tipo: 'numero', min: 1, max: 1000 },
  disjuntor_entrada_a: { tipo: 'numero', min: 1, max: 10000 },
  tarifa_branca: { tipo: 'booleano' }, carga_perturbadora: { tipo: 'booleano' },
  email_fatura: { tipo: 'texto' },
  categoria_padrao: { tipo: 'opcao', opcoes: CATEGORIAS_COSERN.map((c) => c.chave) },
  protecao_ca_tipo: { tipo: 'opcao', opcoes: PROTECAO_TIPOS.map((m) => m.chave) },
  protecao_ca_a: { tipo: 'numero', min: 1, max: 10000 },
  protecao_cc_tipo: { tipo: 'opcao', opcoes: PROTECAO_TIPOS.map((m) => m.chave) },
  protecao_cc_a: { tipo: 'numero', min: 1, max: 10000 },
})

/** CPF (11) ou CNPJ (14) com dígitos verificadores corretos. */
export function documentoValido(d) {
  d = String(d ?? '').replace(/\D/g, '')
  if (!/^(\d{11}|\d{14})$/.test(d) || /^(\d)\1+$/.test(d)) return false
  const dv = (base, pesos) => {
    const r = base.split('').reduce((a, x, i) => a + Number(x) * pesos[i], 0) % 11
    return r < 2 ? 0 : 11 - r
  }
  if (d.length === 11) {
    const p1 = [10, 9, 8, 7, 6, 5, 4, 3, 2]
    const d1 = (() => { const r = (d.slice(0, 9).split('').reduce((a, x, i) => a + Number(x) * p1[i], 0) * 10) % 11; return r === 10 ? 0 : r })()
    const p2 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]
    const d2 = (() => { const r = (d.slice(0, 10).split('').reduce((a, x, i) => a + Number(x) * p2[i], 0) * 10) % 11; return r === 10 ? 0 : r })()
    return d1 === Number(d[9]) && d2 === Number(d[10])
  }
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const p2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  return dv(d.slice(0, 12), p1) === Number(d[12]) && dv(d.slice(0, 13), p2) === Number(d[13])
}

/** Máscara de exibição: 000.000.000-00 / 00.000.000/0000-00. */
export function formatarDocumento(d) {
  d = String(d ?? '').replace(/\D/g, '')
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return d
}

/** Valida e normaliza o que veio da tela. `null`/'' apaga o campo. */
export function validarDadosFolha(entrada) {
  const dados = {}
  const erros = []
  if (!entrada || typeof entrada !== 'object') return { ok: false, erros: ['Dados inválidos.'] }
  for (const [k, v] of Object.entries(entrada)) {
    const def = CAMPOS_FOLHA[k]
    if (!def) { erros.push(`Campo desconhecido: ${k}`); continue }
    if (v === null || v === '') { dados[k] = null; continue }
    if (def.tipo === 'texto') {
      if (typeof v !== 'string') erros.push(`${k}: texto esperado`)
      else dados[k] = v.trim().slice(0, 300) || null
    } else if (def.tipo === 'digitos') {
      const d = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\D/g, '') : ''
      if (!d) erros.push(`${k}: só números`)
      else if (d.length > def.max) erros.push(`${k}: no máximo ${def.max} dígitos`)
      else dados[k] = d
    } else if (def.tipo === 'cpf_cnpj') {
      const d = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\D/g, '') : ''
      if (!documentoValido(d)) erros.push(`${k}: CPF/CNPJ inválido (confira os dígitos)`)
      else dados[k] = d
    } else if (def.tipo === 'numero') {
      const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v
      if (typeof n !== 'number' || !Number.isFinite(n)) erros.push(`${k}: número inválido`)
      else if (n < def.min || n > def.max) erros.push(`${k}: fora da faixa ${def.min}–${def.max}`)
      else dados[k] = n
    } else if (def.tipo === 'opcao') {
      if (!def.opcoes.includes(v)) erros.push(`${k}: opção inválida`)
      else dados[k] = v
    } else if (def.tipo === 'booleano') {
      if (typeof v !== 'boolean') erros.push(`${k}: sim/não esperado`)
      else dados[k] = v
    } else if (def.tipo === 'data') {
      const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T12:00:00Z`) : null
      if (!d || Number.isNaN(d.getTime())) erros.push(`${k}: data AAAA-MM-DD`)
      else dados[k] = String(v)
    }
  }
  return erros.length ? { ok: false, erros } : { ok: true, dados }
}

const txt = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const br = (n, casas = 2) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas })
const digitos = (s) => String(s ?? '').replace(/\D/g, '')

import { bloqueioAproximada } from '../equipamento/fichaAproximada.js'
import { numeroDaUC } from '../cliente/unidadeConsumidora.js'
import {
  CATEGORIAS_COSERN, FONTE_TABELA, categoriaSugerida, bitolaDaTabela, fasesDaLigacao, potenciaDisponivelKw,
} from './padraoEntradaCosern.js'


/**
 * Identificador do campo equivalente no portal Cosern (atributo `id` do HTML, sem o
 * prefixo "solicitacao:"), levantado em 13/12/2026. É para o robô (Alice) achar o campo
 * sem depender de texto. Campo ausente = id ainda não visto (ex.: CNAE só aparece p/ CNPJ).
 * Campos de LINHA de equipamento têm prefixo dinâmico (`j_idtNNN:0:`): casar pelo SUFIXO.
 */
export const PORTAL_IDS = Object.freeze({
  motivo: 'motivoSolicitacao', uc_codigo: 'codUC', documento: 'cadNacional', classe: 'classeUC',
  titular: 'titular', email_titular: 'email', uc_cep: 'cep', uc_logradouro: 'logradouro', uc_numero: 'numero',
  uc_bairro: 'bairro', uc_cidade: 'cidade', uc_complemento: 'complemento', celular: 'celular',
  subgrupo: 'subGrupoUC', modalidade: 'modalidadeUC', data_implantacao: 'dataImplantacaoUnidadeGeradoraUC',
  tipo_geracao: 'tipoGeracao', tipo_fonte: 'tipoDeFonte', fonte: 'tipoFonte',
  area_modulos_m2: 'areaModulo', modulos_qtd: 'qtdeModulo', modulos_kwp_total: 'potenciaModulo',
  inversor_qtd: 'qtdeInversor', inversor_kw_total: 'potenciaInversor',
  micro_qtd: 'qtdeMicroInversor', micro_kw_total: 'potenciaMicroInversor',
  carga_instalada_kw: 'cargaInstalada', nivel_tensao: 'nivelTensao', tipo_conexao: 'qtdeFases',
  tensao_atendimento: 'tensaoAtendimento', fator_potencia: 'fatorPotencia', ramal_tipo: 'ramal',
  ramal_isolacao: 'isolacaoRamal', ramal_bitola_mm2: 'bitolaRamal', disjuntor_entrada_a: 'disjuntor',
  tarifa_branca: 'tarifaBranca', carga_perturbadora: 'possuiCargaPertubadora',
  solicitante_nome: 'nomeResp', solicitante_telefone: 'telefoneSol', solicitante_email: 'emailSol',
  email_fatura: 'emailFatura', email_demonstrativos: 'emailDemonstrativo',
})
/** Ids de uma linha de equipamento (sufixo), por tipo e por parte. */
const PORTAL_LINHA = Object.freeze({
  modulo: { fabricante: 'fabricanteModuloSolar', modelo: 'modeloModuloSolar', 'potência unitária (kWp)': 'potKwpModuloSolar', quantidade: 'qtdGer' },
  inversor: { fabricante: 'fabricanteModuloInversor', modelo: 'modeloModuloInversor', 'potência unitária (kW)': 'potKwpModuloInversor', quantidade: 'Inversor_quantidade' },
  micro: { fabricante: 'fabricanteModuloMicroInversor', modelo: 'modeloModuloMicroInversor', 'potência unitária (kW)': 'potKwpModuloMicroInversor',
    fase: 'MicroInversor_fase', quantidade: 'MicroInversor_quantidade' },
})
/** Latitude/longitude: id de cada parte (graus, minutos, segundos). */
const PORTAL_GMS = Object.freeze({
  latitude: { graus: 'grauLa', min: 'minutosLa', seg: 'segundosLa' },
  longitude: { graus: 'grauLong', min: 'minutosLong', seg: 'segundosLong' },
})
/** Proteções e conexão do inversor: id por linha (string × micro). */
const PORTAL_PROTECAO = Object.freeze({
  inversor_conexao: ['tipoConexao', 'MicroInversor_tipoConexao'],
  protecao_ca_tipo: ['tipoProtecaoCACadastrado', 'MicroInversor_tipoProtecaoCACadastrado'],
  protecao_ca_a: ['protecaoCACadastrado', 'MicroInversor_protecaoCACadastrado'],
  protecao_cc_tipo: ['tipoProtecaoCCCadastrado', 'MicroInversor_tipoProtecaoCCCadastrado'],
  protecao_cc_a: ['protecaoCCCadastrado', 'MicroInversor_protecaoCCCadastrado'],
})

/** Anota o campo com o id do portal (e das partes). Não altera valor nem ação. */
function comIdPortal(x) {
  const out = { ...x, portal_id: PORTAL_IDS[x.chave] ?? null }
  const m = /^(?:existente_)?(modulo|inversor|micro)_\d+$/.exec(x.chave)
  if (m && x.partes) {
    out.portal_escopo = 'linha'
    out.partes = x.partes.map((p) => ({ ...p, portal_id: PORTAL_LINHA[m[1]][p.rotulo] ?? null }))
  } else if (PORTAL_GMS[x.chave] && x.partes) {
    out.partes = x.partes.map((p) => ({ ...p, portal_id: PORTAL_GMS[x.chave][p.rotulo] ?? null }))
  } else if (PORTAL_PROTECAO[x.chave]) {
    out.portal_id = PORTAL_PROTECAO[x.chave][0]
    out.portal_id_micro = PORTAL_PROTECAO[x.chave][1]
    out.portal_escopo = 'linha'
  }
  return out
}

/** Decimal → graus/minutos/segundos (SIRGAS2000). Graus levam o sinal (S/O negativos). */
export function paraGMS(decimal) {
  const d = num(decimal)
  if (d === null || Math.abs(d) > 180) return null
  const abs = Math.abs(d)
  let graus = Math.floor(abs)
  let minutos = Math.floor((abs - graus) * 60)
  let segundos = Math.round(((abs - graus) * 60 - minutos) * 60 * 100) / 100
  if (segundos >= 60) { segundos = 0; minutos += 1 }
  if (minutos >= 60) { minutos = 0; graus += 1 }
  return { graus: d < 0 ? -graus : graus, minutos, segundos, negativo: d < 0 }
}

/** Sugestão de motivo (a escolha é humana). */
export function motivoSugerido(projeto) {
  if (projeto?.tipo_projeto === 'ampliacao') return 'modificacao_projeto'
  const fe = projeto?.fatura_extracao ?? {}
  if (txt(fe.codigo_instalacao) || txt(fe.numero_cliente)) return 'modificacao_contratual_conexao'
  return 'ligacao_nova'
}

/**
 * Tensão como o portal lista (fase-fase/fase-neutro): a rede da Cosern em BT é
 * 380/220 V — monofásico 220 V é fase-neutro dela. Grupo A: tensão nominal.
 */
export function tensaoPortal(v, grupoA = false) {
  const t = Number(v)
  if (!Number.isFinite(t) || t <= 0) return null
  if (grupoA) return `${t}V`
  if (t === 127) return '220/127V'
  if (t === 220 || t === 380) return '380/220V'
  if (t === 277 || t === 460) return '460/277V'
  return `${t}V`
}

const MODALIDADES_TARIFARIAS = { verde: 'Horo-sazonal Verde', azul: 'Horo-sazonal Azul', convencional: 'Convencional' }
const rotuloFases = { 1: 'Monofásica', 2: 'Bifásica', 3: 'Trifásica' }   // como no portal

/**
 * Separa um endereço de texto único em partes (sugestão; a Alice ajusta).
 *   "RUA X 299 AP-301"            → logradouro "RUA X", número "299", complemento "AP-301"
 *   "Rua X, 123, Centro"          → logradouro, número, bairro
 *   "Av. Y, 45 - Bloco B, Lagoa"  → logradouro, número, complemento, bairro
 */
export function separarEndereco(texto) {
  const s = txt(texto)
  if (!s) return {}
  const partes = s.split(',').map((x) => x.trim()).filter(Boolean)
  const NUM = /^(\d+[A-Za-z]?|S\/?N)\b\s*(?:[-–]\s*)?(.*)$/i
  const NO_FIM = /^(.*?\D)\s+(\d+[A-Za-z]?|S\/?N)(?:\s+(.+))?$/i
  const out = {}
  const primeiro = partes.shift()
  const m = primeiro.match(NO_FIM)
  if (m && !/^\d/.test(primeiro)) {
    out.logradouro = m[1].trim(); out.numero = m[2].toUpperCase(); if (m[3]) out.complemento = m[3].trim()
  } else {
    out.logradouro = primeiro
  }
  if (!out.numero && partes.length) {
    const n = partes[0].match(NUM)
    if (n) { out.numero = n[1].toUpperCase(); if (n[2]) out.complemento = n[2].trim(); partes.shift() }
  }
  // O que sobra: bairro (o primeiro que não é cidade/UF/CEP).
  const bairro = partes.find((x) => !/\d{5}-?\d{3}/.test(x) && !/^[A-Z]{2}$/.test(x) && !/\/\s*[A-Z]{2}$/.test(x))
  if (bairro) out.bairro = bairro.replace(/^bairro\s*:?\s*/i, '')
  return out
}

const GRUPO_EXISTENTE = 'Existente (já instalado e homologado)'
const GRUPO_NOVO = 'Novo (esta solicitação)'
const desinst = (x) => x?.situacao === 'desinstalado'
/**
 * Situação do equipamento existente, para o operador e a Alice: continua ou saiu.
 * No portal, o existente se preenche como o novo, com "(existente)" ou "(desinstalado)" depois do modelo.
 * Sem confirmação no Projeto, conta como existente e a folha avisa.
 */
const SITUACAO_EXISTENTE = Object.freeze({
  mantido: { situacao_rotulo: 'Continua instalado', sufixo: '(existente)' },
  desinstalado: { situacao_rotulo: 'Desinstalado', sufixo: '(desinstalado)' },
  a_confirmar: { situacao_rotulo: 'A confirmar em Projeto › Sistema existente', sufixo: '(existente)' },
})
const situacaoDe = (x, prefixo) => {
  if (prefixo !== 'existente_') return {}
  const situacao = desinst(x) ? 'desinstalado' : x?.situacao === 'mantido' ? 'mantido' : 'a_confirmar'
  const { situacao_rotulo, sufixo } = SITUACAO_EXISTENTE[situacao]
  return { situacao, situacao_rotulo, sufixo }
}
const semSufixo = ({ sufixo, ...resto }) => resto
const comSufixo = (modelo, sit) => (modelo && sit.sufixo ? `${modelo} ${sit.sufixo}` : modelo ?? null)

/** Campos de módulos e inversores de uma composição; `grupo` separa existente × novo. */
function camposEquipamentos(comp, prefixo, grupo, areaCampo = null) {
  // Existente: linhas desinstaladas aparecem (com a situação) mas não somam; ficam por último.
  const ordem = (l) => [...l.filter((x) => !desinst(x)), ...l.filter(desinst)]
  const modulos = ordem(comp?.modulos ?? [])
  const inversores = ordem(comp?.inversores ?? [])
  const modF = modulos.filter((x) => !desinst(x))
  const invF = inversores.filter((x) => !desinst(x))
  const nDes = [...modulos, ...inversores].filter(desinst).length
  // Totais no título do grupo: o operador compara existente × novo sem outra caixa.
  const nMod = modF.reduce((t, m) => t + (num(m.quantidade) ?? 0), 0)
  const kwp = modF.reduce((t, m) => t + (num(m.quantidade) ?? 0) * (num(m.potencia_w) ?? 0), 0) / 1000
  const nInv = invF.reduce((t, v) => t + (num(v.quantidade) ?? 0), 0)
  const kw = invF.reduce((t, v) => t + (num(v.quantidade) ?? 0) * (num(v.potencia_kw) ?? 0), 0)
  const totais = [nMod ? `${nMod} módulos` : null, kwp ? `${br(kwp)} kWp` : null,
    nInv ? `${nInv} inversor(es)` : null, kw ? `${br(kw)} kW` : null,
    nDes ? `${nDes} item(ns) desinstalado(s), fora da soma` : null].filter(Boolean).join(' · ')
  const g = grupo ? { grupo: totais ? `${grupo} — ${totais}` : grupo } : {}
  const campo = (chave, rotulo, valor, extra) => ({ chave, rotulo, valor: valor || null, origem: 'sistema', obrigatorio: true, ...g, ...extra })
  return [
    ...modulos.map((m, i) => {
      // Portal: "potência de geração unitária (kWp)" — 645 W → 0,645.
      const kwp = num(m.potencia_w) !== null && num(m.potencia_w) > 0 ? br(num(m.potencia_w) / 1000, 3) : null
      const sit = situacaoDe(m, prefixo)
      return campo(`${prefixo}modulo_${i + 1}`, `Módulo ${modulos.length > 1 ? i + 1 : ''}`.trim(),
        [m.marca, comSufixo(m.modelo, sit), kwp ? `${kwp} kWp` : null, `${m.quantidade} un.`].filter(Boolean).join(' · '),
        { partes: [{ rotulo: 'fabricante', valor: m.marca ?? null }, { rotulo: 'modelo', valor: comSufixo(m.modelo, sit) },
          { rotulo: 'potência unitária (kWp)', valor: kwp }, { rotulo: 'quantidade', valor: String(m.quantidade ?? '') || null }].filter((x) => x.valor),
        // Safira: o botão da folha pesquisa a ficha destes cadastros.
        equipamento_id: m.equipamento_id ? String(m.equipamento_id) : null, equipamento_tipo: 'modulo', ...semSufixo(sit) })
    }),
    ...(modulos.length ? [] : [campo(`${prefixo}modulo_1`, 'Módulo', null, {})]),
    ...(!modulos.length && areaCampo ? [areaCampo] : []),
    // Portal: "quantidade de módulos geradores" e "potência total do(s) módulo(s) gerador(es)".
    ...(modulos.length ? [
      // Existente: a quantidade já está em cada linha; o campo à parte repetia (e saía vazio no desinstalado).
      ...(prefixo === 'existente_' ? [] : [campo(`${prefixo}modulos_qtd`, 'Quantidade de módulos geradores', nMod ? String(nMod) : null, { origem: 'derivado' })]),
      prefixo === 'existente_'
        ? totalExistente(campo, `${prefixo}modulos_kwp_total`, modulos, (m) => num(m.potencia_w) / 1000, 'do(s) módulo(s)', 'kWp')
        : campo(`${prefixo}modulos_kwp_total`, 'Potência total do(s) módulo(s) gerador(es) (kWp)', kwp ? br(kwp, 3) : null, { origem: 'derivado',
          nota: kwp ? null : 'Algum módulo sem potência no cadastro: informe.' }),
      ...(areaCampo ? [areaCampo] : []),   // portal: a área vem logo após o total de módulos
    ] : []),
    // Portal: inversor e micro inversor são seções separadas, cada uma com potência unitária,
    // quantidade e potência total (kW). Mesma regra do memorial: `tipo === 'micro'`.
    ...secaoConversores(inversores.filter((v) => !ehMicro(v)), inversores, { prefixo, campo, nome: 'Inversor', plural: 'inversores', chave: 'inversor' }),
    ...secaoConversores(inversores.filter(ehMicro), inversores, { prefixo, campo, nome: 'Micro inversor', plural: 'micro inversores', chave: 'micro' }),
    ...(inversores.length ? [] : [campo(`${prefixo}inversor_1`, 'Inversor', null, {})]),
  ]
}

const ehMicro = (v) => String(v?.tipo ?? '').toLowerCase() === 'micro'

/**
 * Linhas + totais de uma seção do portal (inversor OU micro inversor).
 * Chaves das linhas: `inversor_N` (string, N = posição na lista inteira, como sempre foi) e
 * `micro_N`. Totais: quantidade e potência total (kW) da seção.
 */
function secaoConversores(lista, todos, { prefixo, campo, nome, plural, chave }) {
  if (!lista.length) return []
  const rotuloF = { 1: 'Monofásica', 2: 'Bifásica', 3: 'Trifásica' }
  const fasesDe = (f) => (typeof f === 'number' ? f : fasesDaLigacao(f))
  const linhas = lista.map((v, i) => {
    const pos = chave === 'inversor' ? todos.indexOf(v) + 1 : i + 1
    const kwUn = num(v.potencia_kw) !== null && num(v.potencia_kw) > 0 ? br(num(v.potencia_kw), 3) : null
    const fase = chave === 'micro' ? (rotuloF[fasesDe(v.fases)] ?? null) : null
    const sit = situacaoDe(v, prefixo)
    return campo(`${prefixo}${chave}_${pos}`, `${nome} ${lista.length > 1 ? i + 1 : ''}`.trim(),
      [v.marca, comSufixo(v.modelo, sit), kwUn ? `${kwUn} kW` : null, `${v.quantidade} un.`].filter(Boolean).join(' · '),
      { partes: [{ rotulo: 'fabricante', valor: v.marca ?? null }, { rotulo: 'modelo', valor: comSufixo(v.modelo, sit) },
        { rotulo: 'potência unitária (kW)', valor: kwUn }, { rotulo: 'fase', valor: fase },
        { rotulo: 'quantidade', valor: String(v.quantidade ?? '') || null }].filter((x) => x.valor),
      nota: kwUn ? null : 'Sem potência unitária no cadastro do equipamento: informe.',
      equipamento_id: v.equipamento_id ? String(v.equipamento_id) : null, equipamento_tipo: 'inversor', ...semSufixo(sit) })
  })
  const ficam = lista.filter((v) => !desinst(v))
  const qtd = ficam.reduce((t, v) => t + (num(v.quantidade) ?? 0), 0)
  const kw = ficam.reduce((t, v) => t + (num(v.quantidade) ?? 0) * (num(v.potencia_kw) ?? 0), 0)
  const semPot = ficam.some((v) => !(num(v.potencia_kw) > 0))
  return [
    ...linhas,
    ...(prefixo === 'existente_'
      ? [totalExistente(campo, `${prefixo}${chave}_kw_total`, lista, (v) => num(v.potencia_kw), `do(s) ${plural.replace(/es$/, '(es)')}`, 'kW')]
      : [
    campo(`${prefixo}${chave}_qtd`, `Quantidade de ${plural}`, qtd ? String(qtd) : null, { origem: 'derivado' }),
    campo(`${prefixo}${chave}_kw_total`, `Potência total do(s) ${plural.replace(/es$/, '(es)')} (kW)`, kw && !semPot ? br(kw, 3) : null, { origem: 'derivado',
      nota: semPot ? 'Algum equipamento sem potência unitária no cadastro: o total não fecha.' : null }),
      ]),
  ]
}

/**
 * Total de potência do grupo EXISTENTE: soma o que continua instalado; se tudo foi desinstalado,
 * mostra o total desinstalado (o rótulo diz qual é). Só fica vazio se faltar potência no cadastro.
 */
function totalExistente(campo, chave, lista, potenciaDe, nome, unidade) {
  const soma = (l) => (l.length && l.every((x) => potenciaDe(x) > 0 && num(x.quantidade) > 0)
    ? l.reduce((t, x) => t + num(x.quantidade) * potenciaDe(x), 0) : null)
  const ficam = lista.filter((x) => !desinst(x))
  const saem = lista.filter(desinst)
  const base = ficam.length ? ficam : saem
  const total = soma(base)
  const fora = ficam.length && saem.length ? soma(saem) : null
  const situacao = ficam.length ? 'que continua instalada' : 'desinstalada'
  return campo(chave, `Potência total ${situacao} ${nome} (${unidade})`, total === null ? null : br(total, 3), { origem: 'derivado',
    nota: total === null ? 'Algum equipamento sem potência ou quantidade: informe.'
      : fora ? `Desinstalado, fora desta soma: ${br(fora, 3)} ${unidade}.` : null })
}

/**
 * @param potenciaCaKw  potência CA da usina (sugere a categoria do padrão)
 * @returns {{ motivo, motivo_sugerido, blocos: [{chave, titulo, campos:[{chave, rotulo, valor, origem, obrigatorio, padrao?, partes?}]}],
 *             faltando: [{chave, rotulo, bloco}], dados, padrao_entrada }}
 *   origem: 'sistema' | 'folha' (digitado aqui) | 'fixo' | 'derivado' | 'tabela' (DIS-NOR-030) | 'padrao' (regra da empresa)
 */
export function montarFolha({ equipamentosCatalogo = [], projeto = null, cliente = null, empresa = null, beneficiarias = [], dados = {}, potenciaCaKw = null, composicao = null, composicaoExistente = null, catalogoInversores = {}, protecaoCa = null, protecaoCc = null, areaModulosM2 = null, modulosSemDimensao = [] } = {}) {
  dados = dados ?? {}
  const fe = projeto?.fatura_extracao ?? {}
  const loc = projeto?.localizacao ?? {}
  const ec = empresa?.empresa_config ?? {}
  const sugerido = motivoSugerido(projeto)
  const motivo = CHAVES_MOTIVO.includes(dados.motivo) ? dados.motivo : null
  const tem = (k) => dados[k] !== undefined && dados[k] !== null

  const emailsSolicitante = [txt(cliente?.email), txt(empresa?.portais_concessionarias?.cosern?.email)]
    .filter(Boolean).map((e) => e.toLowerCase()).filter((e, i, a) => a.indexOf(e) === i)
  const doc = digitos(dados.documento) || digitos(cliente?.cpf_cnpj) || digitos(fe.cpf_cnpj)
  const tipoDoc = doc.length === 14 ? 'CNPJ' : doc.length === 11 ? 'CPF' : null
  // A extração às vezes troca subgrupo e classe ("Residencial" em subgrupo, "B1" em classificacao).
  const ehSubgrupo = (x) => /^[AB]\d?[a-z]?$/i.test(String(x ?? '').trim())
  const brutos = [fe.subgrupo, fe.classificacao, fe.grupo_tarifario].map(txt).filter(Boolean)
  const subgrupo = brutos.find(ehSubgrupo) ?? null
  const classe = [fe.classificacao, fe.subgrupo].map(txt).find((x) => x && !ehSubgrupo(x)) ?? null

  // Endereço da INSTALAÇÃO (conta de energia da geradora / local do projeto).
  // Nunca o do cadastro do cliente: ele pode morar em outro lugar (05/12).
  const enderecoTexto = txt(fe.endereco) ?? txt(loc.endereco_completo) ?? txt(projeto?.endereco_completo)
  const end = separarEndereco(enderecoTexto)
  const cepSistema = txt(fe.cep) ?? txt(loc.cep)
  const cidade = txt(fe.cidade) ?? txt(loc.cidade)

  // Padrão de entrada (tabela da Cosern) — só baixa tensão. Grupo A (média
  // tensão) tem subestação própria: a tabela não se aplica.
  const fases = fasesDaLigacao(fe.tipo_ligacao)
  const grupoA = /^A/i.test(subgrupo ?? '')
  const sug = grupoA
    ? { categoria: null, motivo: 'Grupo A (média tensão): a tabela do padrão de baixa tensão não se aplica. Carga, disjuntor e ramal vêm do projeto da subestação.' }
    : categoriaSugerida({ fases, potenciaCaKw })
  const cat = grupoA ? null : (CATEGORIAS_COSERN.find((x) => x.chave === dados.categoria_padrao) ?? sug.categoria)
  const ramalTipo = dados.ramal_tipo ?? 'aereo'   // padrão da Forte Solar (05/12)
  const isolacao = dados.ramal_isolacao ?? 'xlpe_hepr_cobre'
  // Grupo A: disjuntor e bitola do ramal também vêm da tabela da Cosern, cruzada com a potência dos
  // inversores (regra do operador, 15/12/2026). `cat` segue null em Grupo A (sem categoria do padrão BT).
  // Sem inversor definido, ou com usina acima da maior categoria, a tabela não responde: fica vazio
  // para o operador (a sugestão seria o menor padrão, ou um disjuntor menor que a usina).
  const catGrupoA = grupoA && num(potenciaCaKw) > 0 ? categoriaSugerida({ fases: fases ?? 3, potenciaCaKw }).categoria : null
  const catEntrada = cat ?? (catGrupoA && potenciaDisponivelKw(catGrupoA) >= num(potenciaCaKw) ? catGrupoA : null)
  const bitolaTabela = bitolaDaTabela(catEntrada, { ramalTipo, isolacao })
  const tensaoFatura = num(fe.tensao_v) ?? num(String(fe.tipo_ligacao ?? '').match(/(\d{3})\s*V/i)?.[1])
  // Grupo A: a tensão de atendimento é de média tensão e a fatura não a traz. Não deduzir 380 V
  // da ligação trifásica (era chute): fica vazia, obrigatória, para o operador preencher.
  const tensao = grupoA ? tensaoFatura
    : tensaoFatura ?? (fases === 3 ? 380 : fases ? 220 : (cat ? (cat.fases === 3 ? 380 : 220) : null))
  const nivel = subgrupo ? (/^B/i.test(subgrupo) ? 'Baixa tensão' : /^A[34]/i.test(subgrupo) ? 'Média tensão' : 'Alta tensão')
    : (fases || cat ? 'Baixa tensão' : null)

  const lat = paraGMS(loc.latitude ?? fe.latitude)
  const lon = paraGMS(loc.longitude ?? fe.longitude)
  const modSug = modalidadeSugerida({ beneficiarias, docTitular: doc })
  // Beneficiárias do cadastro do projeto: por % ou por prioridade (ordem).
  const benefs = beneficiarias.filter((b) => b && b.ativa !== false)
    .sort((a, b) => (a.tipoRateio === 'prioridade' && b.tipoRateio === 'prioridade' ? Number(a.valor) - Number(b.valor) : 0))
  const tipoComp = !benefs.length ? null : benefs.every((b) => b.tipoRateio === 'percentual') ? 'Porcentagem'
    : benefs.every((b) => b.tipoRateio === 'prioridade') ? 'Prioridade' : null
  const somaPct = benefs.reduce((a, b) => a + (b.tipoRateio === 'percentual' ? Number(b.valor) || 0 : 0), 0)
  // Equipamentos (composição do projeto). Fabricante/modelo: procurar igual no catálogo do portal.
  const modulos = composicao?.modulos ?? []
  const inversores = composicao?.inversores ?? []
  const fasesNum = (f) => (typeof f === 'number' ? f : fasesDaLigacao(f))
  const fasesInv = inversores.length && inversores.every((v) => fasesNum(v.fases) === fasesNum(inversores[0].fases))
    ? fasesNum(inversores[0].fases) : null
  // Cadastro (catálogo) do inversor: corrente CC máx. por MPPT e corrente CA de saída.
  const cat0 = inversores.length === 1 ? (catalogoInversores?.[String(inversores[0].equipamento_id)] ?? null) : null
  // Proteção CA: a do unifilar do projeto manda; sem ela, pela saída do inversor.
  const disjProjeto = num(protecaoCa?.disjuntor_a)
  const disjCa = disjProjeto ?? (inversores.length === 1 && Number(inversores[0].quantidade ?? 1) === 1
    ? disjuntorCaSugerido({ potenciaKw: inversores[0].potencia_kw, fases: fasesInv, correnteSaidaA: cat0?.corrente_ac_saida }) : null)
  // Proteção CC (portal: "Corrente proteção CC") = corrente do DISPOSITIVO que protege o lado CC.
  // String box com fusível gPV → a do fusível (unifilar). Integrada ao inversor → limite por MPPT do
  // cadastro (nunca a soma dos MPPTs).
  const tipoCc = tem('protecao_cc_tipo') ? dados.protecao_cc_tipo
    : (projeto?.unifilar_opcoes?.protecao_cc === 'string_box' ? 'string_box' : 'integrada')
  const fusivelCc = tipoCc === 'string_box' ? num(protecaoCc?.fusivel_a) : null
  const correnteCc = fusivelCc ?? num(cat0?.corrente_max_por_mppt)
  const opcao = (lista, chave) => lista.find((o) => o.chave === chave)?.rotulo ?? null
  const sim = (b) => (b === true ? 'Sim' : b === false ? 'Não' : null)

  const c = (chave, rotulo, valor, origem, obrigatorio = false, extra = {}) =>
    ({ chave, rotulo, valor: valor === null || valor === undefined || valor === '' ? null : String(valor), origem, obrigatorio, ...extra })
  /** Mesmo dado, apesar do formato: "995.249.032-29" = "99524903229"; 0.92 = "0,92". */
  const mesmoDado = (a, b) => {
    const s = (x) => String(x).trim()
    if (s(a) === s(b)) return true
    const d = (x) => s(x).replace(/\D/g, '')
    if (/^[\d.\-/\s]+$/.test(s(a)) && /^[\d.\-/\s]+$/.test(s(b)) && d(a) && d(a) === d(b)
      && !/^\d+[.,]\d+$/.test(s(a)) && !/^\d+[.,]\d+$/.test(s(b))) return true
    const n = (x) => (typeof x === 'number' ? x : /^-?\d+(?:[.,]\d+)?$/.test(s(x)) ? Number(s(x).replace(',', '.')) : NaN)
    return !Number.isNaN(n(a)) && n(a) === n(b)
  }
  /** Campo digitável com valor pré-preenchido: `padrao` é o valor bruto para o editor. */
  const ed = (chave, rotulo, { padrao = null, origemPadrao = 'sistema', fmt = (x) => x, obrigatorio = false } = {}) => {
    const efetivo = tem(chave) ? dados[chave] : padrao
    // Digitado aqui e DIFERENTE do que o projeto/cadastro tem hoje (2026-12-22): a folha
    // escondia a correção feita depois no Projeto. Marca para a tela oferecer "usar o do projeto".
    // Só vale contra dado do projeto/cadastro ('sistema'); sugestão de tabela/padrão pode ser trocada.
    const divergente = tem(chave) && origemPadrao === 'sistema' && padrao !== null && padrao !== undefined
      && !mesmoDado(dados[chave], padrao)
    return c(chave, rotulo, efetivo === null || efetivo === undefined ? null : fmt(efetivo),
      tem(chave) ? 'folha' : (padrao !== null && padrao !== undefined ? origemPadrao : 'folha'), obrigatorio,
      { padrao: padrao ?? null, ...(divergente ? { divergente_do_projeto: true, valor_projeto: fmt(padrao) } : {}) })
  }
  // O portal da Cosern só aceita INTEIROS (listas: graus −60…60, min e seg 0…60).
  const gmsInt = (g) => {
    if (!g) return null
    let { graus, minutos } = g
    let seg = Math.round(g.segundos)
    if (seg === 60) { seg = 0; minutos += 1 }
    if (minutos === 60) { minutos = 0; graus += graus < 0 || g.negativo ? -1 : 1 }
    return { graus, minutos, segundos: seg }
  }
  const gms = (g) => { const x = gmsInt(g); return x ? [
    { rotulo: 'graus', valor: String(x.graus) }, { rotulo: 'min', valor: String(x.minutos) }, { rotulo: 'seg', valor: String(x.segundos) },
  ] : null }
  const gmsTexto = (g) => { const x = gmsInt(g); return x ? `${x.graus}° ${x.minutos}' ${x.segundos}"` : null }

  // Análise de acesso: o padrão informado (o existente do cliente) comporta a usina?
  const pGer = num(potenciaCaKw)
  // Grupo A: potência disponibilizada = demanda contratada (kW) lida da fatura.
  const contratadaA = grupoA ? num(fe.demanda_contratada_kw) : null
  const gA = fe.grupo_a ?? {}
  // A demanda que vale é a REAL (maior medida do ciclo, arredondada p/ cima), não a contratada: cliente
  // que ultrapassa todo mês tem contrato defasado. O operador ajusta se precisar de mais.
  const realA = grupoA && num(gA.demanda_real_kw) ? Math.ceil(num(gA.demanda_real_kw)) : null
  const demandaA = realA ?? contratadaA
  const pDisp = potenciaDisponivelKw(cat) ?? demandaA
  const cls = classificarGeracao(pGer)
  const precisaAumento = !grupoA && pGer !== null && pDisp !== null && pGer > pDisp
  const sugAumento = precisaAumento ? categoriaSugerida({ fases: cat?.fases ?? fases, potenciaCaKw: pGer }).categoria : null
  // UC já ligada: o portal traz a carga instalada REAL da unidade (conferido 13/12/2026: 20 kW no portal
  // contra 75 kW = máximo da categoria na nossa tabela). Nunca sugerir o máximo da categoria nesses motivos.
  const existeUC = !!motivo && motivo !== 'ligacao_nova'
  // Memorial descritivo da Cosern pede a área ocupada pelos módulos (07/12).
  const areaCampo = { ...ed('area_modulos_m2', 'Área do(s) módulo(s) gerador(es) (m²)', { padrao: num(areaModulosM2), origemPadrao: 'derivado', fmt: (x) => br(x, 1), obrigatorio: true }),
        nota: num(areaModulosM2) === null ? 'Sem quantidade de módulos: informe.'
          : modulosSemDimensao?.length ? `Estimada com 3 m² por módulo para: ${modulosSemDimensao.join(', ')} (sem dimensão no Catálogo; preencha lá, ex.: 2279x1134x30, para o valor exato).`
          : 'Dimensões do Catálogo × quantidade.' }
  const BLOCOS = {
    analise: { titulo: 'Análise de acesso', campos: [
      c('an_potencia_disponibilizada', 'Potência disponibilizada (kW)', pDisp !== null ? br(pDisp) : null, grupoA && demandaA !== null ? 'sistema' : 'derivado', true,
        { nota: cat ? `Padrão ${cat.chave} (${cat.disjuntor_a} A) × FP ${br(0.92)}.`
          : (grupoA ? (realA !== null
            ? `Grupo A: demanda REAL medida na fatura (${br(gA.demanda_real_kw)} kW → ${br(realA)}), não a contratada${contratadaA !== null ? ` (${br(contratadaA)} kW)` : ''}. Ajuste se precisar de mais.`
            : demandaA !== null ? 'Grupo A: demanda contratada da fatura.' : 'Grupo A: pela demanda contratada (a fatura não trouxe: informe).') : null) }),
      c('an_potencia_geracao', 'Potência de geração (kW)', pGer !== null ? br(pGer) : null, 'derivado', true,
        { nota: 'Soma dos inversores (CA).' }),
      c('an_classificacao', 'Classificação da geração', cls.classe, 'derivado', true),
      c('an_garantia', 'Garantia de fiel cumprimento?', cls.garantia === null ? null : cls.garantia ? 'Sim (acima de 500 kW)' : 'Não', 'derivado'),
      c('an_aumento_carga', 'Aumento de carga?', grupoA || pGer === null || pDisp === null ? null
        : precisaAumento ? `Sim: pedir junto, padrão ${sugAumento?.chave ?? 'maior'}` : 'Não', 'derivado', false,
        { nota: precisaAumento ? `A usina (${br(pGer)} kW) passa da potência disponibilizada (${br(pDisp)} kW).`
          : grupoA && pGer !== null && demandaA !== null
            ? `Grupo A: não há tabela de padrão. Usina ${br(pGer)} kW × demanda ${br(demandaA)} kW${gA.ultrapassagem_kw > 0 ? `; a fatura já tem ultrapassagem de demanda (${br(gA.ultrapassagem_kw)} kW)` : ''}: conferir com a distribuidora.`
            : null }),
    ] },
    identificacao: { titulo: 'Identificação da Unidade Consumidora', campos: [
      c('motivo', 'Motivo da solicitação', opcao(MOTIVOS, motivo), 'folha', true),
      ed('documento', 'CPF/CNPJ', { padrao: doc || null, obrigatorio: true }),
      // Conta contrato (padrão novo da concessionária) ou código do cliente (antigo): mesma função.
      // Ligação nova ainda não tem UC; o campo fica, mas não é obrigatório.
      // Número da UC (padrão atual) ou conta contrato (antigo): mesma função. Ver unidadeConsumidora.js.
      ed('uc_codigo', 'Código da unidade consumidora', {
        padrao: digitos(numeroDaUC({ projeto: { fatura_extracao: fe }, cliente })) || null, obrigatorio: motivo !== 'ligacao_nova' }),
    ] },
    titular: { titulo: null, campos: [
      c('classe', 'Classe', classe, 'sistema'),
      ...(tipoDoc === 'CNPJ' ? [
        ed('cnae_codigo', 'Código da atividade'),
        ed('cnae_descricao', 'Descrição da atividade'),
      ] : []),
      c('titular', 'Nome do titular da conta contrato', txt(fe.nome) ?? txt(cliente?.nome), 'sistema', true),
      c('email_titular', 'E-mail do titular da conta contrato', txt(cliente?.email), 'sistema', true),
      ed('uc_cep', 'CEP', { padrao: cepSistema, obrigatorio: true }),
      ed('uc_logradouro', 'Logradouro', { padrao: end.logradouro ?? null, obrigatorio: true }),
      ed('uc_numero', 'Número', { padrao: end.numero ?? null, obrigatorio: true }),
      ed('uc_bairro', 'Bairro', { padrao: txt(fe.bairro) ?? txt(loc.bairro) ?? end.bairro ?? null, obrigatorio: true }),
      c('uc_cidade', 'Cidade', cidade, 'sistema', true),
      ed('uc_complemento', 'Complemento', { padrao: end.complemento ?? null }),
      c('celular', 'Celular do titular', txt(cliente?.telefone) ?? txt(fe.telefone), 'sistema', !motivo || CELULAR_OBRIGATORIO.has(motivo)),
    ] },
    unidade: { titulo: null, campos: [
      c('subgrupo', 'Subgrupo tarifário', subgrupo, 'sistema'),
      // Grupo A: dados que o portal pede só deste cliente e que a conta traz. Ids do portal ainda não levantados.
      ...(grupoA ? [
        c('modalidade_tarifaria', 'Modalidade tarifária', MODALIDADES_TARIFARIAS[fe.modalidade_tarifaria] ?? null, fe.modalidade_tarifaria ? 'sistema' : 'folha', true,
          { nota: fe.modalidade_tarifaria ? null : 'A fatura não identificou verde/azul: informe.' }),
        c('demanda_contratada_kw', 'Demanda contratada (kW)', demandaA !== null ? br(demandaA) : null, demandaA !== null ? 'sistema' : 'folha', true,
          { nota: demandaA === null ? 'Não lida da fatura: informe.'
            : realA !== null && contratadaA !== null && realA > contratadaA * 1.05
              ? `Real (${br(realA)} kW) acima do contratado na fatura (${br(contratadaA)} kW): paga ultrapassagem. Confira o contrato atual no portal.` : null }),
      ] : []),
      { ...ed('modalidade', 'Modalidade', { padrao: tem('modalidade') ? null : modSug.chave, origemPadrao: 'derivado',
        fmt: (x) => opcao(MODALIDADES, x), obrigatorio: true }), nota: modSug.nota },
      ed('data_implantacao', 'Data da implantação da unidade geradora', { fmt: (x) => x.split('-').reverse().join('/') }),
    ] },
    coordenadas: { titulo: 'Coordenadas Geodésicas (SIRGAS2000) da localização da usina em Grau, Minuto e Segundo', campos: [
      c('latitude', 'Latitude', gmsTexto(lat), 'derivado', true, { partes: gms(lat) }),
      c('longitude', 'Longitude', gmsTexto(lon), 'derivado', true, { partes: gms(lon) }),
    ] },
    geracao: { titulo: 'Dados de Geração', campos: [
      c('tipo_geracao', 'Tipo de geração', 'Conversor eletrônico/inversor', 'fixo', true),
      c('tipo_fonte', 'Tipo de fonte', 'Não despachável', 'fixo', true),
      c('fonte', 'Tipo da fonte de geração', 'Solar', 'fixo', true),
    ] },
    equipamentos: { titulo: 'Dados da Solicitação', campos: [
      // Ampliação/modificação: o que JÁ EXISTE primeiro, depois o NOVO desta solicitação.
      ...(composicaoExistente ? camposEquipamentos(composicaoExistente, 'existente_', GRUPO_EXISTENTE) : []),
      ...camposEquipamentos(composicao, '', composicaoExistente ? GRUPO_NOVO : null, areaCampo),
      c('inversor_conexao', 'Tipo de conexão do inversor', rotuloFases[fasesInv] ?? null, 'sistema', true),
      ed('protecao_ca_tipo', 'Proteção CA: tipo', { padrao: 'disjuntor', origemPadrao: 'padrao', fmt: (x) => opcao(PROTECAO_TIPOS, x), obrigatorio: true }),
      { ...ed('protecao_ca_a', 'Proteção CA: corrente (A)', { padrao: disjCa, origemPadrao: disjProjeto !== null ? 'sistema' : 'derivado', fmt: (x) => br(x, 0), obrigatorio: true }),
        nota: disjProjeto !== null
          ? `Do unifilar do projeto${num(protecaoCa?.corrente_a) ? `: ${br(protecaoCa.corrente_a)} A + 5 %` : ''}.`
          : disjCa !== null ? 'Saída do inversor + 5 % (sem unifilar do projeto).' : null },
      ed('protecao_cc_tipo', 'Proteção CC: tipo', { padrao: projeto?.unifilar_opcoes?.protecao_cc === 'string_box' ? 'string_box' : 'integrada',
        origemPadrao: projeto?.unifilar_opcoes?.protecao_cc ? 'sistema' : 'padrao', fmt: (x) => opcao(PROTECAO_TIPOS, x), obrigatorio: true }),
      ed('protecao_cc_a', 'Proteção CC: corrente (A)', { padrao: correnteCc, origemPadrao: 'sistema', fmt: (x) => br(x, 1), obrigatorio: true }),
    ] },
    uc: { titulo: 'Dados da Unidade Consumidora', campos: [
      ...(grupoA ? [] : [{ ...ed('categoria_padrao', 'Categoria do padrão (DIS-NOR-030)', { padrao: dados.categoria_padrao ? null : sug.categoria?.chave ?? null,
        origemPadrao: 'tabela', obrigatorio: true }),
      nota: motivo && motivo !== 'ligacao_nova' ? 'Cliente já ligado: informe o padrão EXISTENTE; a análise diz se precisa de aumento de carga.' : null }]),
      ed('carga_instalada_kw', 'Carga instalada (kW)', { padrao: existeUC ? null : (cat?.carga_max_kw ?? null), origemPadrao: 'tabela', fmt: (x) => br(x), obrigatorio: true }),
      c('nivel_tensao', 'Nível de tensão', nivel, 'derivado', true),
      c('tipo_conexao', 'Tipo de conexão', rotuloFases[fases] ?? txt(fe.tipo_ligacao), 'sistema', true),
      c('tensao_atendimento', 'Tensão de atendimento', tensaoPortal(tensao, grupoA), tensaoFatura !== null ? 'sistema' : (grupoA ? 'folha' : 'derivado'), true,
        grupoA && tensaoFatura === null ? { nota: 'Grupo A: média tensão (ex.: 13.800 V na rede da Cosern). A fatura não informa; confirme no projeto da subestação.' } : {}),
      ...(grupoA ? [] : [c('tipo_padrao_entrada', 'Tipo de padrão de entrada', 'Não Se Aplica', 'fixo', true)]),
      { ...ed('fator_potencia', 'Fator de potência da carga', { padrao: 0.92, origemPadrao: 'padrao', fmt: (x) => br(x), obrigatorio: true }),
        nota: grupoA && num(gA.fator_potencia_medido) !== null
          ? `Medido na fatura (ativo × reativo): ${br(gA.fator_potencia_medido, 2)}${gA.fator_potencia_medido < 0.92 ? ', abaixo de 0,92 (há reativo excedente)' : ''}. Padrão 0,92 mantido: confira.` : null },
      ed('ramal_tipo', 'Tipo de ramal de entrada', { padrao: 'aereo', origemPadrao: 'padrao', fmt: (x) => opcao(RAMAL_TIPOS, x), obrigatorio: true }),
      ed('ramal_isolacao', 'Isolação do ramal de entrada', { padrao: 'xlpe_hepr_cobre', origemPadrao: 'padrao',
        fmt: (x) => opcao(RAMAL_ISOLACOES, x), obrigatorio: true }),
      ed('ramal_bitola_mm2', 'Bitola do ramal de entrada (mm²)', { padrao: bitolaTabela, origemPadrao: 'tabela', fmt: (x) => br(x), obrigatorio: true }),
      ed('disjuntor_entrada_a', 'Corrente de interrupção do disjuntor (A)', { padrao: catEntrada?.disjuntor_a ?? null, origemPadrao: 'tabela', fmt: (x) => br(x, 0), obrigatorio: true }),
      ed('tarifa_branca', 'Possui tarifa branca', { padrao: false, origemPadrao: 'padrao', fmt: sim }),
      ed('carga_perturbadora', 'Possui carga perturbadora', { padrao: false, origemPadrao: 'padrao', fmt: sim }),
    ] },
    compensacao: { titulo: 'Lista de Compensação', campos: benefs.length
      ? [
        c('tipo_compensacao', 'Tipo de compensação', tipoComp, 'sistema', true,
          { nota: tipoComp === 'Porcentagem' && Math.abs(somaPct - 100) > 0.01 ? `Os percentuais somam ${br(somaPct)}% (devem somar 100%).` : null }),
        ...benefs.map((b, i) => c(`benef_${i + 1}`, tipoComp === 'Prioridade' ? `${i + 1}ª prioridade` : `Unidade ${i + 1}`,
          [b.contaContrato, b.titular, b.tipoRateio === 'percentual' ? `${br(b.valor)}%` : null].filter(Boolean).join(' · '), 'sistema', false,
          // Portal (22/12): cada beneficiária pede CPF/CNPJ, UC e % (ou prioridade; a geradora é a 1ª).
          { partes: [{ rotulo: 'conta contrato', valor: digitos(b.contaContrato) || null },
            { rotulo: 'cpf/cnpj', valor: digitos(b.cpf_cnpj) || null },
            ...(b.tipoRateio === 'percentual' ? [{ rotulo: '%', valor: br(b.valor) }] : []),
            ...(tipoComp === 'Prioridade' ? [{ rotulo: 'prioridade', valor: String(i + 2) }] : [])].filter((x) => x.valor),
          nota: digitos(b.cpf_cnpj) ? null : 'Sem CPF/CNPJ no cadastro da beneficiária: o portal exige.' })),
      ]
      : [c('benef_nenhuma', 'Unidades beneficiárias', null, 'sistema', motivo === 'lista_compensacao')] },
    solicitante: { titulo: 'Solicitante', campos: [
      c('solicitante_nome', 'Nome/procurador legal', txt(ec.razaoSocial) ?? txt(ec.nomeFantasia), 'sistema', true),
      c('solicitante_telefone', 'Telefone', txt(ec.telefone) ?? txt(ec.whatsapp), 'sistema', true),
      // Ordem: e-mail do cliente (titular da UC) → conta da Forte Solar no portal → operador.
      // O portal só aceita e-mail = conta logada ou do titular; quem executa tenta o valor e,
      // se recusar, as `alternativas` na ordem; esgotadas, pede intervenção humana.
      c('solicitante_email', 'E-mail', emailsSolicitante[0] ?? null, 'sistema', true,
        { alternativas: emailsSolicitante.slice(1),
          nota: emailsSolicitante.length ? 'Se o portal recusar, tentar as alternativas; esgotadas, chamar o operador.' : 'Sem e-mail do cliente nem conta do portal em Configurações: o operador digita.' }),
      ed('email_fatura', 'E-mail para recebimento da fatura eletrônica - geradora', { padrao: txt(cliente?.email), obrigatorio: true }),
      c('email_demonstrativos', 'E-mail para recebimento dos demonstrativos de geração distribuidora', dados.email_fatura ?? txt(cliente?.email), tem('email_fatura') ? 'folha' : 'sistema'),
    ] },
  }

  // Compensação só aparece com beneficiárias (ou no motivo 6).
  const chaves = (motivo ? BLOCOS_POR_MOTIVO[motivo] : ['identificacao'])
    .filter((k) => k !== 'compensacao' || benefs.length || motivo === 'lista_compensacao')
  const ucExiste = motivo && motivo !== 'ligacao_nova'
  // O que a Alice faz em cada campo: preencher (falta ou é dela), conferir (veio pronto) ou nada (o portal traz).
  const trava = new Set([...(PORTAL_TRAVA_POR_MOTIVO[motivo] ?? []), ...(ucExiste ? ['carga_instalada_kw'] : [])])
  const oculto = new Set(OCULTOS_POR_MOTIVO[motivo] ?? [])
  const acao = (x) => ((ucExiste && PORTAL_PREENCHE.has(x.chave)) || trava.has(x.chave) ? 'portal'
    : x.valor === null || x.origem === 'folha' ? 'preencher' : 'conferir')
  const blocos = chaves.map((k) => ({ chave: k, ...BLOCOS[k],
    campos: BLOCOS[k].campos.filter((x) => !oculto.has(x.chave)).map((x) => comIdPortal({ ...x, acao: acao(x) })) }))
  const faltando = blocos.flatMap((b) => b.campos.filter((x) => x.obrigatorio && x.valor === null && x.acao !== 'portal')
    .map((x) => ({ chave: x.chave, rotulo: x.rotulo, bloco: b.titulo })))
  // Bloqueios: sem eles resolvidos, a homologação não anda.
  const bloqueios = []
  if (!tipoDoc) {
    bloqueios.push({ codigo: 'SEM_DOCUMENTO', campos: ['documento'],
      texto: 'Falta o CPF/CNPJ do titular. Sem ele não se homologa: digite no campo CPF/CNPJ (vai também para o cadastro do cliente) ou peça ao comercial.' })
  }
  if (fases === 2) {
    bloqueios.push({ codigo: 'BIFASICO', campos: ['tipo_conexao'],
      texto: 'A Cosern não trabalha com ligação bifásica: confira o tipo de ligação da fatura com o comercial.' })
  }
  const aproximada = bloqueioAproximada(equipamentosCatalogo)
  if (aproximada) bloqueios.push(aproximada)
  const padrao_entrada = {
    categoria: cat?.chave ?? null, sugerida: sug.categoria?.chave ?? null, motivo_sugestao: sug.motivo,
    potencia_disponivel_kw: pDisp, aumento_carga: precisaAumento ? (sugAumento?.chave ?? true) : false, potencia_usina_kw: num(potenciaCaKw), fonte: grupoA ? null : FONTE_TABELA, grupo_a: grupoA,
  }
  return { motivo, motivo_sugerido: sugerido, blocos, faltando, bloqueios, dados, padrao_entrada }
}
