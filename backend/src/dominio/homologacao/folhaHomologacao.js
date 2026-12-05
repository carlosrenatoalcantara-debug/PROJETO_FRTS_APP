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

/** Blocos da folha por motivo. Motivos 4–7 confirmados só na 1ª solicitação real. */
const BLOCOS_POR_MOTIVO = {
  ligacao_nova: ['identificacao', 'coordenadas', 'geracao', 'uc', 'solicitante'],
  modificacao_contratual_conexao: ['identificacao', 'coordenadas', 'geracao', 'uc', 'solicitante'],
  modificacao_projeto: ['identificacao', 'coordenadas', 'geracao', 'uc', 'solicitante'],
  desconexao: ['identificacao', 'solicitante'],
  alteracao_modalidade: ['identificacao', 'uc', 'solicitante'],
  lista_compensacao: ['identificacao', 'compensacao', 'solicitante'],
  email_fatura: ['identificacao', 'solicitante'],
}

export const MODALIDADES = Object.freeze([
  { chave: 'compensacao_local', rotulo: 'Compensação local' },
  { chave: 'autoconsumo_remoto', rotulo: 'Autoconsumo remoto' },
  { chave: 'geracao_compartilhada', rotulo: 'Geração compartilhada' },
  { chave: 'multiplas_ucs', rotulo: 'Múltiplas unidades consumidoras' },
])
export const RAMAL_TIPOS = Object.freeze([{ chave: 'aereo', rotulo: 'Aéreo' }, { chave: 'subterraneo', rotulo: 'Subterrâneo' }])
export const RAMAL_ISOLACOES = Object.freeze([
  { chave: 'xlpe_hepr_cobre', rotulo: 'XLPE/HEPR cobre' }, { chave: 'pvc_cobre', rotulo: 'PVC cobre' },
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
})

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

const ROTULO_TIPO_LIGACAO = { monofasico: 'Monofásico', bifasico: 'Bifásico', trifasico: 'Trifásico' }
const tensaoPadrao = (lig) => (/^mono|^bi/i.test(String(lig ?? '')) ? 220 : /^tri/i.test(String(lig ?? '')) ? 380 : null)

/**
 * @returns {{ motivo, motivo_sugerido, blocos: [{chave, titulo, campos:[{chave, rotulo, valor, origem, obrigatorio}]}],
 *             faltando: [{chave, rotulo, bloco}], dados }}
 *   origem: 'sistema' (cadastro/fatura/projeto) | 'folha' (digitado aqui) | 'fixo' | 'derivado'
 */
export function montarFolha({ projeto = null, cliente = null, empresa = null, beneficiarias = [], dados = {} } = {}) {
  const fe = projeto?.fatura_extracao ?? {}
  const loc = projeto?.localizacao ?? {}
  const ec = empresa?.empresa_config ?? {}
  const sugerido = motivoSugerido(projeto)
  const motivo = CHAVES_MOTIVO.includes(dados?.motivo) ? dados.motivo : null

  const doc = digitos(cliente?.cpf_cnpj) || digitos(fe.cpf_cnpj)
  const tipoDoc = doc.length === 14 ? 'CNPJ' : doc.length === 11 ? 'CPF' : null
  // `classificacao` às vezes traz o subgrupo (B1, A4…): aí não é a classe.
  const ehSubgrupo = (x) => /^[AB]\d?[a-z]?$/i.test(String(x ?? '').trim())
  const classe = ehSubgrupo(fe.classificacao) ? null : txt(fe.classificacao)
  const subgrupo = [fe.subgrupo, fe.classificacao, fe.grupo_tarifario].map(txt).find((x) => x && ehSubgrupo(x)) ?? txt(fe.subgrupo)
  const nivel = subgrupo ? (/^B/i.test(subgrupo) ? 'Baixa tensão' : /^A[34]/i.test(subgrupo) ? 'Média tensão' : /^A/i.test(subgrupo) ? 'Alta tensão' : null) : null
  const tensao = num(fe.tensao_v) ?? tensaoPadrao(fe.tipo_ligacao)
  const lat = paraGMS(loc.latitude ?? fe.latitude)
  const lon = paraGMS(loc.longitude ?? fe.longitude)
  const modalidadeDerivada = beneficiarias.length ? null : 'compensacao_local'
  const modalidade = dados?.modalidade ?? modalidadeDerivada
  const opcao = (lista, chave) => lista.find((o) => o.chave === chave)?.rotulo ?? null
  const sim = (b) => (b === true ? 'Sim' : b === false ? 'Não' : null)

  const c = (chave, rotulo, valor, origem, obrigatorio = false) =>
    ({ chave, rotulo, valor: valor === null || valor === undefined || valor === '' ? null : String(valor), origem, obrigatorio })

  const BLOCOS = {
    identificacao: { titulo: 'Identificação da unidade consumidora', campos: [
      c('motivo', 'Motivo da solicitação', opcao(MOTIVOS, motivo), 'folha', true),
      c('tipo_documento', 'Tipo de documento', tipoDoc, 'sistema', true),
      c('documento', 'CPF/CNPJ', doc || null, 'sistema', true),
      c('classe', 'Classe', classe, 'sistema'),
      ...(tipoDoc === 'CNPJ' ? [
        c('cnae_codigo', 'Código da atividade (CNAE)', dados.cnae_codigo, 'folha'),
        c('cnae_descricao', 'Descrição da atividade', dados.cnae_descricao, 'folha'),
      ] : []),
      c('titular', 'Nome do titular da conta contrato', txt(fe.nome) ?? txt(cliente?.nome), 'sistema', true),
      c('email_titular', 'E-mail do titular', txt(cliente?.email), 'sistema', true),
      c('uc_cep', 'CEP', dados.uc_cep ?? txt(fe.cep) ?? txt(cliente?.cep), dados.uc_cep ? 'folha' : 'sistema', true),
      c('uc_logradouro', 'Logradouro', dados.uc_logradouro, 'folha', true),
      c('uc_numero', 'Número', dados.uc_numero, 'folha', true),
      c('uc_bairro', 'Bairro', dados.uc_bairro, 'folha', true),
      c('uc_cidade', 'Cidade', txt(fe.cidade) ?? txt(cliente?.cidade), 'sistema', true),
      c('uc_complemento', 'Complemento', dados.uc_complemento, 'folha'),
      c('celular', 'Celular do titular', txt(cliente?.telefone) ?? txt(fe.telefone), 'sistema', true),
      c('subgrupo', 'Subgrupo tarifário', subgrupo, 'sistema'),
      c('modalidade', 'Modalidade', opcao(MODALIDADES, modalidade), dados?.modalidade ? 'folha' : 'derivado', true),
      c('data_implantacao', 'Data da implantação da unidade geradora',
        dados.data_implantacao ? dados.data_implantacao.split('-').reverse().join('/') : null, 'folha'),
    ] },
    coordenadas: { titulo: 'Coordenadas (SIRGAS2000)', campos: [
      c('lat_graus', 'Latitude — graus', lat?.graus, 'derivado', true),
      c('lat_minutos', 'Latitude — minutos', lat?.minutos, 'derivado', true),
      c('lat_segundos', 'Latitude — segundos', lat ? br(lat.segundos) : null, 'derivado', true),
      c('lon_graus', 'Longitude — graus', lon?.graus, 'derivado', true),
      c('lon_minutos', 'Longitude — minutos', lon?.minutos, 'derivado', true),
      c('lon_segundos', 'Longitude — segundos', lon ? br(lon.segundos) : null, 'derivado', true),
    ] },
    geracao: { titulo: 'Dados de geração', campos: [
      c('tipo_geracao', 'Tipo de geração', 'Conversor eletrônico/inversor', 'fixo', true),
      c('tipo_fonte', 'Tipo de fonte', 'Não despachável', 'fixo', true),
      c('fonte', 'Fonte', 'Solar', 'fixo', true),
    ] },
    uc: { titulo: 'Dados da unidade consumidora', campos: [
      c('carga_instalada_kw', 'Carga instalada (kW)', num(dados.carga_instalada_kw) !== null ? br(dados.carga_instalada_kw) : null, 'folha', true),
      c('nivel_tensao', 'Nível de tensão', nivel, 'derivado', true),
      c('tipo_conexao', 'Tipo de conexão', ROTULO_TIPO_LIGACAO[String(fe.tipo_ligacao ?? '').toLowerCase()] ?? txt(fe.tipo_ligacao), 'sistema', true),
      c('tensao_atendimento', 'Tensão de atendimento (V)', tensao, num(fe.tensao_v) !== null ? 'sistema' : 'derivado', true),
      c('fator_potencia', 'Fator de potência da carga', num(dados.fator_potencia) !== null ? br(dados.fator_potencia) : null, 'folha', true),
      c('ramal_tipo', 'Tipo de ramal de entrada', opcao(RAMAL_TIPOS, dados.ramal_tipo), 'folha', true),
      c('ramal_isolacao', 'Isolação do ramal de entrada', opcao(RAMAL_ISOLACOES, dados.ramal_isolacao), 'folha', true),
      c('ramal_bitola_mm2', 'Bitola do ramal de entrada (mm²)', num(dados.ramal_bitola_mm2) !== null ? br(dados.ramal_bitola_mm2) : null, 'folha', true),
      c('disjuntor_entrada_a', 'Corrente do disjuntor de entrada (A)', num(dados.disjuntor_entrada_a) !== null ? br(dados.disjuntor_entrada_a, 0) : null, 'folha', true),
      c('tarifa_branca', 'Tarifa branca', sim(dados.tarifa_branca) ?? 'Não', dados.tarifa_branca !== undefined && dados.tarifa_branca !== null ? 'folha' : 'derivado'),
      c('carga_perturbadora', 'Carga perturbadora', sim(dados.carga_perturbadora) ?? 'Não', dados.carga_perturbadora !== undefined && dados.carga_perturbadora !== null ? 'folha' : 'derivado'),
    ] },
    compensacao: { titulo: 'Lista de compensação', campos: beneficiarias.length
      ? beneficiarias.map((b, i) => c(`benef_${i + 1}`, `Unidade ${i + 1}`,
        [b.contaContrato, b.titular, b.tipoRateio === 'percentual' ? `${br(b.valor)}%` : `prioridade ${b.valor}`].filter(Boolean).join(' · '), 'sistema'))
      : [c('benef_nenhuma', 'Unidades beneficiárias', null, 'sistema', true)] },
    solicitante: { titulo: 'Solicitante', campos: [
      c('solicitante_nome', 'Nome do solicitante', txt(ec.razaoSocial) ?? txt(ec.nomeFantasia), 'sistema', true),
      c('solicitante_telefone', 'Telefone do solicitante', txt(ec.telefone) ?? txt(ec.whatsapp), 'sistema', true),
      c('solicitante_email', 'E-mail do solicitante', txt(ec.email), 'sistema', true),
      c('email_fatura', 'E-mail da fatura eletrônica', dados.email_fatura ?? txt(cliente?.email), dados.email_fatura ? 'folha' : 'sistema', true),
      c('email_demonstrativos', 'E-mail dos demonstrativos', dados.email_fatura ?? txt(cliente?.email), dados.email_fatura ? 'folha' : 'sistema'),
    ] },
  }

  const chaves = motivo ? BLOCOS_POR_MOTIVO[motivo] : ['identificacao']
  const blocos = chaves.map((k) => ({ chave: k, ...BLOCOS[k] }))
  const faltando = blocos.flatMap((b) => b.campos.filter((x) => x.obrigatorio && x.valor === null)
    .map((x) => ({ chave: x.chave, rotulo: x.rotulo, bloco: b.titulo })))
  return { motivo, motivo_sugerido: sugerido, blocos, faltando, dados: dados ?? {} }
}
