/**
 * documentoContrato.js — preenche um template com os dados do projeto (2026-12-05).
 *
 * PURO: recebe tudo pronto (empresa, cliente, projeto, orçamento aprovado,
 * previsto do caixa, financeiro) e devolve o documento já decidido. O PDF
 * (services/contratoPdf.js) só desenha.
 *
 * Regras:
 *   • campo sem dado NUNCA vira vazio silencioso: vira PENDÊNCIA, listada e
 *     destacada no documento;
 *   • valor do contrato = só o serviço (o kit é pago ao fornecedor, cláusula 3)
 *     — mesma conta do livro caixa (`previstoDoOrcamento`);
 *   • o anexo de resumo financeiro leva SEMPRE o aviso de que a geração não é
 *     garantida. O aviso está no código, não no template: não se remove.
 */
import { numeroDaUC } from '../cliente/unidadeConsumidora.js'
import crypto from 'node:crypto'
import { CAMPOS, camposDoTexto } from './camposTemplate.js'
import { dataPorExtenso } from '../proposta/documentoProposta.js'

export const AVISO_GERACAO = 'Os valores deste anexo são ESTIMATIVAS, não garantia. A geração real depende, entre outros fatores, '
  + 'da inclinação e da orientação do telhado em relação ao norte, de sombreamentos, sujeira nos módulos, clima e irradiação '
  + 'de cada período, condições da rede da distribuidora, disponibilidade dos equipamentos e da forma de uso da energia. '
  + 'Economia e retorno também dependem de tarifas, impostos e regras de compensação, que podem mudar. '
  + 'Não há garantia de geração, economia ou retorno financeiro, salvo compromisso expresso e mensurável em documento assinado.'

const ROTULO = Object.fromEntries(CAMPOS.map((c) => [c.chave, c.rotulo]))
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const txt = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const juntar = (lista, sep = ', ') => lista.map(txt).filter(Boolean).join(sep) || null

export const moeda = (v) => (num(v) === null ? null
  : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' '))
const dec = (v, casas = 2) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
const dataCurta = (d) => {
  const x = d ? new Date(d) : null
  return x && !Number.isNaN(x.getTime()) ? x.toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' }) : null
}

/** "CPF 000.000.000-00" / "CNPJ 00.000.000/0000-00"; outro formato volta como veio. */
export function documentoFormatado(bruto) {
  const s = txt(bruto)
  if (!s) return null
  const d = s.replace(/\D/g, '')
  if (d.length === 11) return `CPF ${d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')}`
  if (d.length === 14) return `CNPJ ${d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')}`
  return s
}

const cidadeUf = (cidade, uf) => juntar([cidade, uf], '/')

/** Valor de cada campo do catálogo. `null` = sem dado (vira pendência se usado). */
export function resolverCampos({
  empresa = null, cliente = null, projeto = null, arranjo = null, previsto = null,
  envio = null, orcamento = null, manuais = {}, agora = new Date(),
} = {}) {
  const ec = empresa?.empresa_config ?? {}
  const fe = projeto?.fatura_extracao ?? {}
  const loc = projeto?.localizacao ?? {}

  const enderecoEmpresa = juntar([ec.endereco, cidadeUf(ec.cidade, ec.uf), ec.cep ? `CEP ${ec.cep}` : null])
  const enderecoCliente = txt(cliente?.endereco_completo)
    ?? juntar([cliente?.endereco, cidadeUf(cliente?.cidade, cliente?.estado), cliente?.cep ? `CEP ${cliente.cep}` : null])
    ?? juntar([fe.endereco, cidadeUf(fe.cidade, fe.estado), fe.cep ? `CEP ${fe.cep}` : null])
  // Obra = endereço do PROJETO (cada projeto = 1 UC + 1 endereço). Cidade/UF e
  // CEP entram quando o endereço gravado ainda não os traz.
  const ruaObra = txt(loc.endereco_completo) ?? txt(projeto?.endereco_completo)
  const contem = (v) => v && ruaObra && ruaObra.toLowerCase().includes(String(v).toLowerCase())
  const enderecoObra = ruaObra
    ? juntar([ruaObra, contem(loc.cidade) ? null : cidadeUf(loc.cidade, loc.estado), loc.cep && !contem(loc.cep) ? `CEP ${loc.cep}` : null])
    : juntar([fe.endereco, cidadeUf(fe.cidade, fe.estado)])

  // Kit — mesma leitura da proposta (documentoProposta.js).
  const paineis = (projeto?.arranjos ?? []).flatMap((a) => a?.paineis ?? [])
  const modulos = paineis.length
    ? paineis.map((m) => `${m.quantidade ?? '?'} × ${juntar([m.marca ?? m.fabricante, m.modelo], ' ') ?? 'módulo'}`
      + `${num(m.potencia_w) ? ` (${m.potencia_w} Wp)` : ''}`).join(' + ')
    : null
  const inversores = arranjo?.inversores?.length
    ? [...arranjo.inversores.map((c) => `${c.quantidade ?? 1} × ${juntar([c.marca, c.modelo], ' ') ?? 'inversor'}`
      + `${num(c.potencia_kw) ? ` (${dec(c.potencia_kw)} kW)` : ''}`),
    // Otimizador vendido precisa constar do contrato, junto do inversor que o exige.
    ...(arranjo.otimizadores ?? []).map((o) => `${o.quantidade} × ${juntar([o.marca, o.modelo], ' ')} (otimizador)`)].join(' + ')
    : null

  // Serviço — receitas do previsto (entrada + parcelas por marco).
  // Margem do kit é repasse do distribuidor: interna, o cliente não paga à empresa nem vê.
  const receitas = (previsto?.lancamentos ?? []).filter((l) => l.tipo === 'receita' && l.categoria !== 'margem_kit')
  const totalServico = receitas.length ? receitas.reduce((s, l) => s + (num(l.valor_r) ?? 0), 0) : null
  const entrada = receitas.find((l) => l.categoria === 'entrada') ?? null
  const parcelas = receitas.filter((l) => l.categoria !== 'entrada')

  const telefoneEmp = txt(ec.telefone) ?? txt(ec.whatsapp)
  const v = {
    'empresa.razao_social': txt(ec.razaoSocial),
    'empresa.nome_fantasia': txt(ec.nomeFantasia),
    'empresa.cnpj': txt(ec.cnpj),
    'empresa.endereco_completo': enderecoEmpresa,
    'empresa.cidade_uf': cidadeUf(ec.cidade, ec.uf),
    'empresa.telefone': telefoneEmp,
    'empresa.email': txt(ec.email),
    'empresa.representante_nome': txt(ec.representante_nome),
    'empresa.representante_cpf': txt(ec.representante_cpf),
    'empresa.representante_cargo': txt(ec.representante_cargo),
    'cliente.nome': txt(cliente?.nome) ?? txt(fe.nome),
    'cliente.documento': documentoFormatado(cliente?.cpf_cnpj) ?? documentoFormatado(fe.cpf_cnpj),
    'cliente.endereco_completo': enderecoCliente,
    'cliente.telefone': txt(cliente?.telefone) ?? txt(fe.telefone),
    'cliente.email': txt(cliente?.email),
    'cliente.contato': juntar([txt(cliente?.telefone) ?? txt(fe.telefone), txt(cliente?.email)], ' / '),
    'obra.endereco_completo': enderecoObra,
    'kit.modulos': modulos,
    'kit.inversores': inversores,
    'kit.potencia_cc_kwp': num(arranjo?.potencia_cc_kwp) ? `${dec(arranjo.potencia_cc_kwp)} kWp` : null,
    'kit.potencia_ca_kw': num(arranjo?.potencia_ca_kw) ? `${dec(arranjo.potencia_ca_kw)} kW` : null,
    'kit.estrutura': txt(projeto?.equipamentos?.estrutura?.tipo),
    'servico.valor_total': totalServico ? moeda(totalServico) : null,
    'servico.sinal': entrada ? moeda(entrada.valor_r) : null,
    'servico.parcelas': parcelas.length
      ? parcelas.map((p) => `${moeda(p.valor_r)} (${txt(p.descricao) ?? 'parcela'})`).join('; ')
      : null,
    // Proposta: o link enviado; sem envio por link, o orçamento aprovado.
    'proposta.numero': txt(envio?.share_id) ?? txt(orcamento?.numero) ?? numeroDoOrcamento(orcamento),
    'proposta.data': dataCurta(envio?.criado_em) ?? dataCurta(orcamento?.emitido_em ?? orcamento?.aprovado_em),
    // Contrato sai no aceite, antes da engenharia: sem unifilar, diz isso (cláusula 4).
    'unifilar.identificacao': projeto?.unifilar?.gerado_em
      ? `diagrama unifilar v${projeto.unifilar.versao ?? 1}, de ${dataCurta(projeto.unifilar.gerado_em)}`
      : 'a ser anexado ao exemplar assinado',
    'contrato.data_extenso': dataPorExtenso(agora),
    'contrato.cidade_uf': cidadeUf(ec.cidade, ec.uf),
  }
  for (const c of CAMPOS) if (c.origem === 'manual') v[c.chave] = txt(manuais?.[c.chave])
  return v
}

/**
 * Texto → segmentos `{ texto }` | `{ campo, rotulo, valor|null }`, para o PDF
 * destacar o que é pendência. Quebras de linha viram parágrafos.
 */
export function segmentar(texto, valores) {
  return String(texto ?? '').split('\n').map((linha) => {
    const partes = []
    let i = 0
    for (const m of linha.matchAll(/\{\{\s*([a-z_]+\.[a-z_]+)\s*\}\}/g)) {
      if (m.index > i) partes.push({ texto: linha.slice(i, m.index) })
      const valor = valores[m[1]] ?? null
      partes.push({ campo: m[1], rotulo: ROTULO[m[1]] ?? m[1], valor })
      i = m.index + m[0].length
    }
    if (i < linha.length) partes.push({ texto: linha.slice(i) })
    return partes
  }).filter((p) => p.length)
}

/** Conteúdo dos blocos do sistema (anexos e assinaturas). */
function conteudoDoBloco(bloco, { valores, financeiro, projeto, cliente }) {
  if (bloco === 'resumo_financeiro') {
    const f = financeiro ?? {}
    const linhas = [
      ['Investimento considerado', moeda(f.entradas?.investimento_r)],
      ['Geração anual estimada', num(f.entradas?.geracao_anual_kwh) ? `${dec(f.entradas.geracao_anual_kwh, 0)} kWh` : null],
      ['Economia estimada no 1º ano', moeda(f.economia?.anual_1ano_r)],
      ['Retorno estimado (payback)', num(f.payback?.anos) ? `${dec(f.payback.anos, 1)} anos` : null],
      ['TIR estimada', f.tir?.convergiu && num(f.tir?.valor_aa_pct) !== null ? `${dec(f.tir.valor_aa_pct, 1)}% a.a.` : null],
      ['Premissas', f.premissas ? juntar([
        num(f.premissas.tarifa_kwh) ? `tarifa R$ ${dec(f.premissas.tarifa_kwh, 2)}/kWh` : null,
        num(f.premissas.inflacao_energia_aa_pct) !== null ? `reajuste ${dec(f.premissas.inflacao_energia_aa_pct, 1)}% a.a.` : null,
        num(f.premissas.horizonte_anos) ? `horizonte ${f.premissas.horizonte_anos} anos` : null,
      ]) : null],
    ]
    return { tabela: linhas.filter(([, x]) => x), aviso: AVISO_GERACAO, sem_dados: !financeiro }
  }
  if (bloco === 'projeto') {
    return { tabela: [
      ['Módulos', valores['kit.modulos']], ['Inversores', valores['kit.inversores']],
      ['Potência CC', valores['kit.potencia_cc_kwp']], ['Potência CA', valores['kit.potencia_ca_kw']],
      ['Estrutura', valores['kit.estrutura']], ['Endereço da obra', valores['obra.endereco_completo']],
      ['Diagrama unifilar', valores['unifilar.identificacao']],
    ].filter(([, x]) => x) }
  }
  if (bloco === 'homologacao') {
    const fe = projeto?.fatura_extracao ?? {}
    const loc = projeto?.localizacao ?? {}
    const lat = num(loc.latitude ?? fe.latitude); const lon = num(loc.longitude ?? fe.longitude)
    return { tabela: [
      ['Distribuidora', txt(fe.concessionaria)],
      ['Titular da UC', txt(fe.nome) ?? txt(cliente?.nome)],
      ['CPF/CNPJ do titular', documentoFormatado(fe.cpf_cnpj) ?? documentoFormatado(cliente?.cpf_cnpj)],
      ['Unidade consumidora', numeroDaUC({ projeto, cliente })],
      ['Classe / subgrupo', juntar([fe.subgrupo, fe.classificacao], ' · ')],
      ['Ligação / tensão', juntar([fe.tipo_ligacao, num(fe.tensao_v) ? `${fe.tensao_v} V` : null], ' · ')],
      ['Endereço da UC', valores['obra.endereco_completo']],
      ['Coordenadas', lat !== null && lon !== null ? `${dec(lat, 6)}, ${dec(lon, 6)}` : null],
      ['Potência CC / CA', juntar([valores['kit.potencia_cc_kwp'], valores['kit.potencia_ca_kw']], ' / ')],
      ['Módulos', valores['kit.modulos']], ['Inversores', valores['kit.inversores']],
    ].filter(([, x]) => x) }
  }
  if (bloco === 'assinaturas') {
    return {
      local_data: { cidade: valores['contrato.cidade_uf'], data: valores['contrato.data_extenso'] },
      partes: [
        { papel: 'CONTRATADA', nome: valores['empresa.razao_social'] ?? valores['empresa.nome_fantasia'],
          linhas: [valores['empresa.representante_nome'] && `Representante: ${valores['empresa.representante_nome']}`,
            valores['empresa.representante_cpf'] && `CPF: ${valores['empresa.representante_cpf']}`].filter(Boolean) },
        { papel: 'CONTRATANTE', nome: valores['cliente.nome'],
          linhas: [valores['cliente.documento']].filter(Boolean) },
      ],
      testemunhas: 2,
    }
  }
  return null
}

/** Pendências que o bloco de assinaturas cria (ele não usa {{campos}} no texto). */
const CAMPOS_DO_BLOCO = {
  assinaturas: ['contrato.cidade_uf', 'empresa.representante_nome', 'empresa.representante_cpf', 'cliente.nome', 'cliente.documento'],
  projeto: ['kit.modulos', 'kit.inversores', 'kit.potencia_cc_kwp'],
  homologacao: [],
  resumo_financeiro: [],
}

/**
 * Nº estável do orçamento aprovado quando não houve envio por link nem nº
 * gravado: ORC-<ano>-<6 últimos do id>. Sempre o mesmo para o mesmo orçamento.
 */
export function numeroDoOrcamento(orcamento) {
  if (!orcamento?._id) return null
  const d = new Date(orcamento.aprovado_em ?? orcamento.emitido_em ?? orcamento.createdAt ?? Date.now())
  const ano = Number.isFinite(d.getTime()) ? d.getFullYear() : new Date().getFullYear()
  return `ORC-${ano}-${String(orcamento._id).slice(-6).toUpperCase()}`
}

/**
 * Documento final. `anexos` = ids das seções anexo marcadas na geração.
 * @returns {{ titulo, secoes[], pendencias[], hash }}
 */
export function montarContrato({ template, valores, anexos = [], financeiro = null, projeto = null, cliente = null }) {
  const usados = new Set()
  const secoes = []
  for (const s of template.secoes ?? []) {
    if (s.tipo === 'anexo' && !anexos.includes(s.id)) continue
    for (const c of camposDoTexto(`${s.titulo}\n${s.texto}`)) usados.add(c)
    if (s.bloco) for (const c of CAMPOS_DO_BLOCO[s.bloco] ?? []) usados.add(c)
    secoes.push({
      id: s.id, tipo: s.tipo, bloco: s.bloco ?? null,
      titulo: segmentar(s.titulo, valores)[0] ?? [],
      paragrafos: segmentar(s.texto, valores),
      conteudo: s.bloco ? conteudoDoBloco(s.bloco, { valores, financeiro, projeto, cliente }) : null,
    })
  }
  for (const c of camposDoTexto(template.titulo)) usados.add(c)
  const pendencias = [...usados].filter((c) => !valores[c]).map((c) => ({ campo: c, rotulo: ROTULO[c] ?? c }))
  const titulo = segmentar(template.titulo || 'CONTRATO', valores)[0] ?? [{ texto: 'CONTRATO' }]
  const corpo = { titulo, secoes }
  const hash = crypto.createHash('sha256').update(JSON.stringify(corpo)).digest('hex')
  return { ...corpo, pendencias, hash }
}
