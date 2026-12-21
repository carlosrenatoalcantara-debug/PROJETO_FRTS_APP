/**
 * documentoProposta.js — FV-ORC-001 (b)
 *
 * Modelo PURO da proposta técnico-comercial de grupo — o que cada página do PDF
 * mostra, já decidido. O renderer (services/propostaGrupoPdf.js) só desenha.
 *
 *   capa → diagnóstico da UC → 1 página por opção → comparativo (≥ 2 opções)
 *   → condições comerciais → monitoramento + aceite
 *
 * Fontes (nada é recalculado aqui que já tenha dono):
 *   fatura          → projeto.fatura_extracao (+ dados_brutos para ano/postos)
 *   geração         → fv-shared compararOpcoes (kWp × HSP × 30 × eficiência)
 *   arranjo         → arranjoDaOpcao
 *   investimento    → Orcamento.itens (kit / estrutura / Forte Solar)
 *   textos          → resolverTextos (EmpresaConfig.textos_proposta_fv)
 *
 * Lacuna é declarada em `lacunas`, nunca preenchida com número plausível.
 */
import { numeroDaUC } from '../cliente/unidadeConsumidora.js'
import { compararOpcoes, produtividadeMensal, DIAS_MES_PADRAO } from '@fortesolar/fv-shared/financeiro/comparativo-energetico'
import { arranjoDaOpcao } from './arranjoDaOpcao.js'
import { resolverTextos } from './textosProposta.js'

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']
const MESES_EXT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const cap = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : s)

/** Prefixo do item de kit gravado pelo Preço (frontend/src/fv/orcamentoOpcao.js). */
export const PREFIXO_KIT = 'Kit fotovoltaico'

export const dataPorExtenso = (d) => `${d.getDate()} de ${MESES_EXT[d.getMonth()]} de ${d.getFullYear()}`

const valorItem = (i) => (num(i?.quantidade) ?? 0) * (num(i?.valor_unitario_r) ?? 0)

/**
 * Investimento em 3 ou 4 colunas a partir dos itens do Orçamento.
 *   kit        material cuja descrição começa por "Kit fotovoltaico"
 *   estrutura  material com "estrutura" na descrição (extra cobrado)
 *   forte      todo o resto (serviço Forte Solar e materiais do escopo)
 */
export function investimentoDosItens(itens) {
  const lista = Array.isArray(itens) ? itens : []
  if (lista.length === 0) return null
  let kit = 0; let estrutura = 0; let forte = 0
  for (const i of lista) {
    const v = valorItem(i)
    const d = String(i?.descricao ?? '')
    if (i?.tipo !== 'servico' && d.startsWith(PREFIXO_KIT)) kit += v
    else if (i?.tipo !== 'servico' && /estrutura/i.test(d)) estrutura += v
    else forte += v
  }
  const r2 = (x) => Math.round(x * 100) / 100
  return {
    kit_r: r2(kit),
    estrutura_r: estrutura > 0 ? r2(estrutura) : null,
    forte_r: r2(forte),
    total_r: r2(kit + estrutura + forte),
  }
}

/** Histórico em ordem cronológica, com rótulo "Mar/26" quando o ano é conhecido. */
export function historicoDaFatura(fe) {
  const bruto = fe?.dados_brutos?.historico12Meses
  const fonte = Array.isArray(bruto) && bruto.length > 0 ? bruto : (fe?.historico_12meses ?? [])
  const lista = fonte
    .map((h) => {
      const mes = String(h?.mes ?? '').toUpperCase().slice(0, 3)
      const idx = MESES.indexOf(mes)
      const ano = h?.ano != null && /^\d{2}$/.test(String(h.ano)) ? String(h.ano) : null
      return { idx, ano, kwh: num(h?.consumo ?? h?.kwh), rotulo: idx >= 0 ? `${cap(mes)}${ano ? `/${ano}` : ''}` : (h?.mes ?? '') }
    })
    .filter((h) => h.kwh !== null)
  // Com ano: ordena de verdade. Sem ano: o extrator grava do mais recente ao
  // mais antigo — inverte.
  if (lista.length > 0 && lista.every((h) => h.ano && h.idx >= 0)) {
    lista.sort((a, b) => (Number(a.ano) * 100 + a.idx) - (Number(b.ano) * 100 + b.idx))
  } else lista.reverse()
  return lista.map((h) => ({ mes: h.rotulo, kwh: h.kwh }))
}

/**
 * Tarifas: grupo B → uma linha (TUSD + TE). Grupo A / rural irrigante → por
 * posto, quando o extrator separou (`dados_brutos.tarifas_postos`).
 */
export function tarifasDaFatura(fe) {
  const postos = fe?.dados_brutos?.tarifas_postos
  if (Array.isArray(postos) && postos.length > 0) {
    const linhas = postos.map((p) => {
      const tusd = num(p?.tusd); const te = num(p?.te)
      return {
        posto: p?.posto ?? '—', consumo_kwh: num(p?.consumo_kwh), tusd, te,
        total: tusd !== null && te !== null ? Math.round((tusd + te) * 1e5) / 1e5 : num(p?.total),
      }
    })
    const soma = linhas.reduce((a, l) => (a === null || l.consumo_kwh === null ? null : a + l.consumo_kwh), 0)
    return { tipo: 'postos', linhas, consumo_total_kwh: soma }
  }
  const v = num(fe?.valor_kwh)
  return v !== null ? { tipo: 'unica', valor_kwh: v } : null
}

const ehPorPosto = (fe) => String(fe?.grupo_tarifario ?? '').toUpperCase() === 'A'
  || /irriga/i.test(`${fe?.subgrupo ?? ''} ${fe?.classificacao ?? ''}`)

function diagnostico(fe, lacunas, { projeto = null, cliente = null, local: localProj = null } = {}) {
  if (!fe) { lacunas.push('Projeto sem fatura extraída: página de diagnóstico sem dados.'); return null }
  const historico = historicoDaFatura(fe)
  const tarifas = tarifasDaFatura(fe)
  if (historico.length === 0) lacunas.push('Fatura sem histórico de 12 meses: comparação feita contra o consumo informado.')
  if (ehPorPosto(fe) && tarifas?.tipo !== 'postos') {
    lacunas.push('Fatura de grupo A / irrigante sem tarifas por posto extraídas: mostrada a tarifa única.')
  }
  const local = [fe.cidade, fe.estado].filter(Boolean).join('/') || localProj
  const classe = [fe.classificacao, fe.subgrupo, fe.tipo_ligacao].filter(Boolean).join(' · ')
  return {
    distribuidora: fe.concessionaria ?? null,
    titular: fe.nome ?? cliente?.nome ?? null,
    unidade: [numeroDaUC({ projeto: projeto ?? { fatura_extracao: fe }, cliente }), local].filter(Boolean).join(' · ') || null,
    endereco: fe.endereco ?? null,
    classe: classe || null,
    total_r: num(fe.valor_total_r),
    consumo_kwh: tarifas?.tipo === 'postos' && tarifas.consumo_total_kwh !== null
      ? tarifas.consumo_total_kwh : num(fe.consumo_mensal_kwh),
    historico,
    tarifas,
  }
}

function produtividadeDoProjeto(p, eficienciaPadrao) {
  const hsp = num(p?.localizacao?.irradiancia_kwh_kwp_dia)
  const efProj = num(p?.dimensionamento?.performance_ratio)
  const eficiencia = efProj ?? num(eficienciaPadrao)
  const valor = produtividadeMensal({ hsp, eficiencia })
  if (valor !== null) return { origem: 'local', hsp, eficiencia, dias: DIAS_MES_PADRAO, valor }
  // Sem HSP gravado: a produtividade do PRÓPRIO dimensionamento do projeto
  // (geração ÷ kWp que o operador já validou). Não é padrão inventado.
  const g = num(p?.dimensionamento?.geracao_mensal_kwh)
  const k = num(p?.dimensionamento?.potencia_kwp)
  if (g !== null && k !== null && g > 0 && k > 0) {
    return { origem: 'dimensionamento', hsp: null, eficiencia, dias: DIAS_MES_PADRAO, valor: g / k }
  }
  return { origem: null, hsp, eficiencia, dias: DIAS_MES_PADRAO, valor: null }
}

const br0 = (n) => Math.round(n).toLocaleString('pt-BR')
const br2 = (n) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Frase "geração × necessidade" da opção. */
export function comentarioGeracao({ cmp, consumo, prod }) {
  if (!cmp || cmp.geracao_nova_kwh === null || consumo?.media_kwh == null) return null
  const pct = Math.round(cmp.cobertura_media_pct)
  const base = `A geração estimada de ${br0(cmp.geracao_nova_kwh)} kWh/mês representa ${pct}% da média de consumo `
    + `(${br0(consumo.media_kwh)} kWh/mês), `
    + (prod.origem === 'local'
      ? `pela produtividade local de ${br0(prod.valor)} kWh/kWp/mês (irradiação ${br2(prod.hsp)} kWh/m²·dia × ${prod.dias} dias × eficiência ${Math.round(prod.eficiencia * 100)}%).`
      : `pela produtividade de ${br0(prod.valor)} kWh/kWp/mês do dimensionamento do projeto.`)
  const faltas = (cmp.comparacoes ?? []).filter((c) => c.mes && c.deficit_kwh > 0)
  if (faltas.length === 0) {
    const picos = (cmp.comparacoes ?? []).filter((c) => c.mes)
    return picos.length > 0
      ? `${base} Cobre também os meses recentes (${picos.map((c) => `${c.mes}: ${br0(c.kwh)} kWh`).join('; ')}).`
      : base
  }
  const pior = faltas.reduce((a, b) => (b.deficit_kwh > a.deficit_kwh ? b : a))
  return `${base} No mês de ${pior.mes} (${br0(pior.kwh)} kWh) faltariam ${br0(pior.deficit_kwh)} kWh — `
    + `cerca de ${br2(pior.kwp_adicional)} kWp a mais para cobrir esse pico.`
}

const dois = (n) => String(n).padStart(2, '0')

/**
 * @param {object} p
 * @param {Array<{projeto:object, orcamento:object|null}>} p.opcoes  na ordem do grupo
 * @param {object|null} p.cliente      { nome }
 * @param {object|null} p.empresa      EmpresaConfig lean
 * @param {Date}        p.hoje
 */
export function montarDocumentoProposta({ opcoes = [], cliente = null, empresa = null, hoje = new Date() } = {}) {
  const lacunas = []
  if (opcoes.length === 0) throw new Error('Proposta sem opções.')
  const base = opcoes[0].projeto
  const fe = base?.fatura_extracao ?? null
  const ec = empresa?.empresa_config ?? {}
  const eficienciaPadrao = empresa?.fv_padroes?.eficiencia_padrao ?? null

  // Endereço da instalação = o do projeto (localizacao); a fatura só cobre
  // projetos antigos sem endereço próprio (2026-12-08).
  const lc = base?.localizacao ?? {}
  const local = [lc.cidade ?? fe?.cidade, lc.estado ?? fe?.estado].filter(Boolean).join('/') || null
  const enderecoConta = [lc.endereco_completo ?? fe?.endereco, local].filter(Boolean).join(', ') || null
  const nomeCliente = cliente?.nome ?? fe?.nome ?? base?.nome ?? null
  const diag = diagnostico(fe, lacunas, { projeto: base, cliente, local })
  const historico = diag?.historico ?? []
  // Sem histórico, compara contra o consumo informado (um ponto só, sem mês:
  // não vira "pico" nem coluna de déficit).
  const consumoInformado = num(fe?.consumo_mensal_kwh)
  const baseConsumo = historico.length > 0
    ? historico.map((h) => ({ mes: h.mes, kwh: h.kwh }))
    : (consumoInformado !== null ? [{ mes: null, kwh: consumoInformado }] : [])

  const paginas = opcoes.map(({ projeto, orcamento }, i) => {
    const n = num(projeto?.opcao_numero) ?? i + 1
    const arranjo = arranjoDaOpcao(projeto)
    const prod = produtividadeDoProjeto(projeto, eficienciaPadrao)
    const lac = []
    if (prod.valor === null) lac.push('sem irradiação gravada nem dimensionamento: geração não calculada')
    const r = compararOpcoes({
      historico: baseConsumo,
      produtividadeKwhKwpMes: prod.valor,
      opcoes: [{ id: String(n), potencia_kwp: arranjo.potencia_cc_kwp }],
    })
    const cmp = r.opcoes[0]
    const investimento = investimentoDosItens(orcamento?.itens)
    if (!investimento) lac.push('sem orçamento')
    const comp = arranjo.inversores
    const mods = (projeto?.arranjos ?? []).flatMap((a) => a?.paineis ?? [])
    const modTxt = mods.length > 0
      ? mods.map((m) => `${m.quantidade ?? '?'} módulos · ${[m.marca ?? m.fabricante, m.modelo].filter(Boolean).join(' ')}${m.potencia_w ? ` · ${m.potencia_w} Wp` : ''}`).join(' + ')
      : null
    const wp = mods.length === 1 ? num(mods[0].potencia_w) : null
    if (lac.length) lacunas.push(`Opção ${dois(n)}: ${lac.join('; ')}.`)
    return {
      numero: n,
      titulo: `Sugestão de kit fotovoltaico ${dois(n)}`,
      rotulo: projeto?.opcao_rotulo ?? null,
      kit: {
        modulos: modTxt,
        potencia_cc: arranjo.potencia_cc_kwp !== null
          ? (wp !== null ? `${arranjo.total_modulos} × ${wp} Wp = ${br2(arranjo.potencia_cc_kwp)} kWp` : `${br2(arranjo.potencia_cc_kwp)} kWp`)
          : null,
        inversores: comp.length > 0
          ? `${comp.map((c) => `${c.quantidade ?? 1} × ${[c.marca, c.modelo].filter(Boolean).join(' ')}${c.potencia_kw ? ` · ${br2(c.potencia_kw)} kW` : ''}`).join(' + ')}`
            + `${arranjo.potencia_ca_kw !== null ? ` · potência CA total de ${br2(arranjo.potencia_ca_kw)} kW` : ''}`
          : null,
        otimizadores: arranjo.otimizadores?.length
          ? arranjo.otimizadores.map((x) => `${x.quantidade} × ${[x.marca, x.modelo].filter(Boolean).join(' ')} · ${x.modulos_por_otimizador === 2 ? '1 para cada 2 módulos' : '1 por módulo'}`).join(' + ')
          : null,
        geracao_kwh: cmp.geracao_nova_kwh,
      },
      comentario: comentarioGeracao({ cmp, consumo: r.consumo, prod }),
      arranjo,
      investimento,
      barra: cmp.geracao_nova_kwh !== null ? {
        geracao_kwh: cmp.geracao_nova_kwh,
        referencias: [
          r.consumo.media_kwh !== null ? { rotulo: 'Média', kwh: r.consumo.media_kwh } : null,
          ...r.consumo.ultimos.filter((u) => u.mes).map((u) => ({ rotulo: u.mes, kwh: u.kwh })),
        ].filter(Boolean),
      } : null,
      _cmp: cmp,
    }
  })

  const comEstrutura = paginas.some((p) => p.investimento?.estrutura_r != null)
  const comparativo = paginas.length >= 2 ? {
    referencias: (() => {
      const c = paginas[0]._cmp
      return (c?.comparacoes ?? []).filter((x) => x.mes).map((x) => ({ rotulo: x.mes, kwh: x.kwh }))
    })(),
    media_kwh: baseConsumo.length ? baseConsumo.reduce((a, h) => a + h.kwh, 0) / baseConsumo.length : null,
    linhas: paginas.map((p) => ({
      numero: p.numero, rotulo: p.rotulo ?? p.titulo,
      geracao_kwh: p._cmp?.geracao_nova_kwh ?? null,
      cobertura_pct: p._cmp?.cobertura_media_pct ?? null,
      faltas: (p._cmp?.comparacoes ?? []).filter((x) => x.mes).map((x) => x.deficit_kwh),
      investimento: p.investimento,
    })),
    com_estrutura: comEstrutura,
  } : null

  const textos = resolverTextos(empresa?.textos_proposta_fv, {
    distribuidora: diag?.distribuidora ?? null,
    entrega: enderecoConta,
    instalacao: enderecoConta,
  })
  for (const f of textos.faltando) lacunas.push(`Texto da proposta sem valor para {${f}}.`)

  return {
    emissor: {
      nome: ec.nomeFantasia || 'Forte Solar',
      razao_social: ec.razaoSocial || null,
      cnpj: ec.cnpj || null,
      endereco: (ec.endereco || ec.cidade)
        ? [ec.endereco, [ec.cidade, ec.uf].filter(Boolean).join('/'), ec.cep ? `CEP ${ec.cep}` : null].filter(Boolean).join(' – ')
        : null,
      telefone: ec.telefone || ec.whatsapp || null,
      email: ec.email || null,
      logo: empresa?.branding?.logo ?? null,
    },
    capa: {
      cliente: nomeCliente,
      unidade: local,
      data: dataPorExtenso(hoje),
      resumo: paginas.length > 1
        ? `${paginas.length} alternativas de fornecimento e integração fotovoltaica, com comparação de potência instalada, equipamentos, geração estimada e investimento total.`
        : 'Alternativa de fornecimento e integração fotovoltaica, com potência instalada, equipamentos, geração estimada e investimento total.',
      entrega: enderecoConta,
    },
    diagnostico: diag,
    opcoes: paginas.map(({ _cmp, ...p }) => p),
    comparativo,
    textos: textos.secoes,
    aceite: {
      cliente: nomeCliente,
      alternativas: paginas.map((p) => `${p.numero} · ${p.rotulo ?? p.titulo}`),
    },
    lacunas,
  }
}

export default montarDocumentoProposta
