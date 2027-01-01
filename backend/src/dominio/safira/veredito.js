/**
 * veredito.js — a Safira dá a resposta pronta, em linguagem simples (2027-01-01).
 *
 * Quem decide no app não é engenheiro eletricista. A tela pedia que julgasse Voc, Isc
 * e corrente por MPPT; agora a parte técnica é resolvida aqui e a pessoa só confere
 * o que dá para LER (etiqueta, nota, ficha aberta):
 *
 *   verde     modelo igual, contas fecham e uma segunda fonte concorda → pode aprovar;
 *   amarelo   falta só uma conferência de leitura → diz exatamente o que olhar;
 *   vermelho  há conflito que leitura não resolve → não aprovar; levar ao engenheiro.
 *
 * Na dúvida, desce para amarelo ou vermelho: ausência de prova nunca vira verde.
 * Não aprova nada. Puro: sem I/O.
 */
import { lacunasDoEquipamento, CAMPOS_COBERTOS_POR_GRUPOS } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { STATUS_PROPOSTA } from '../../models/Safira.js'
import { chaveModelo, chaveFabricante, fabricanteAusente, versaoLVDiferente } from '../equipamento/identidade.js'
import { valoresSuspeitos, paresDe, compararComPares } from './safira.js'
import { nomeSemPotencia } from './modulosDosProjetos.js'
import { SITUACAO_CONFRONTO } from './confrontoMppt.js'

export const NIVEL = Object.freeze({ VERDE: 'verde', AMARELO: 'amarelo', VERMELHO: 'vermelho' })

/** Bateria. Só o que casa com o inversor, com a proteção ou com a energia prometida ao cliente. */
const CRITICOS_BATERIA = {
  capacidade_kwh: { nome: 'capacidade', un: 'kWh', le: true, risco: 'Ela é a energia que se promete ao cliente' },
  capacidade_ah: { nome: 'capacidade em Ah', un: 'Ah', le: true },
  capacidade_util_kwh: { nome: 'energia utilizável', un: 'kWh', le: true },
  tensao_nominal_v: { nome: 'tensão da bateria', un: 'V', le: true, risco: 'Bateria de tensão diferente da que o inversor aceita não funciona ou danifica os dois' },
  tensao_min_v: { nome: 'tensão mínima da bateria', un: 'V', le: true },
  tensao_max_v: { nome: 'tensão máxima da bateria', un: 'V', le: true, risco: 'Se passar da que o inversor aceita, danifica o inversor' },
  corrente_carga_max_a: { nome: 'corrente máxima de carga', un: 'A', le: true, risco: 'Carregar acima dela danifica a bateria' },
  corrente_descarga_max_a: { nome: 'corrente máxima de descarga', un: 'A', le: true, risco: 'Ela define o cabo e o disjuntor da bateria' },
  potencia_carga_max_kw: { nome: 'potência máxima de carga', un: 'kW', le: true },
  potencia_descarga_max_kw: { nome: 'potência máxima de descarga', un: 'kW', le: true },
  profundidade_descarga_pct: { nome: 'quanto da carga pode ser usado', un: '%', le: true },
}
/** Campos que entram no cálculo das strings e da proteção. `le` = aparece como um número só na etiqueta/ficha. */
const CRITICOS = Object.freeze({
  ...CRITICOS_BATERIA,
  potencia_wp: { nome: 'potência', un: 'W', le: true },
  voc: { nome: 'tensão em vazio (Voc)', un: 'V', le: true, risco: 'Se estiver errada, a soma das placas pode passar do limite do inversor e queimá-lo' },
  vmp: { nome: 'tensão de trabalho (Vmp)', un: 'V', le: true },
  isc: { nome: 'corrente de curto-circuito (Isc)', un: 'A', le: true, risco: 'Se estiver errada, a proteção e a entrada do inversor ficam mal dimensionadas' },
  imp: { nome: 'corrente de trabalho (Imp)', un: 'A', le: true },
  coef_temp_voc: { nome: 'variação da tensão com a temperatura', un: '%/°C', risco: 'Ela define quanto a tensão sobe no frio, o pior caso para o inversor' },
  potencia_kw: { nome: 'potência', un: 'kW', le: true },
  corrente_ac_saida: { nome: 'corrente de saída', un: 'A', le: true, risco: 'Ela define o disjuntor e o cabo da saída' },
  tensao_ac: { nome: 'tensão da rede', un: 'V', risco: 'Inversor de outra tensão não pode ser ligado na rede do cliente' },
  fases: { nome: 'número de fases', un: '' },
  tensao_max_entrada: { nome: 'tensão máxima de entrada', un: 'V', le: true, risco: 'Passar dela queima o inversor' },
  tensao_mppt_min: { nome: 'tensão mínima de trabalho', un: 'V', le: true },
  tensao_mppt_max: { nome: 'tensão máxima de trabalho', un: 'V', le: true },
  corrente_max_entrada: { nome: 'corrente máxima de entrada', un: 'A', risco: 'Passar dela sobrecarrega o inversor' },
  corrente_max_por_mppt: { nome: 'corrente máxima por entrada (MPPT)', un: 'A', risco: 'Passar dela sobrecarrega o inversor' },
  corrente_isc_max: { nome: 'corrente de curto máxima por entrada (MPPT)', un: 'A', risco: 'Passar dela pode danificar o inversor' },
  corrente_max_por_entrada: { nome: 'corrente máxima por entrada', un: 'A' },
  corrente_isc_max_entrada: { nome: 'corrente de curto máxima por entrada', un: 'A' },
  potencia_maxima_kw: { nome: 'potência máxima', un: 'kW', le: true },
  potencia_max_entrada_cc: { nome: 'potência máxima de placas', un: '', le: true, risco: 'Ela limita quantas placas o inversor aceita' },
  oversizing_max: { nome: 'limite de placas sobre a potência do inversor', un: '' },
  fusivel_serie_max: { nome: 'fusível máximo', un: 'A', le: true, risco: 'Ele define a proteção contra incêndio no arranjo' },
  tensao_max_sistema: { nome: 'tensão máxima do sistema', un: 'V', le: true },
  potencia_modulo_max_w: { nome: 'potência máxima da placa por entrada', un: 'W' },
  n_mppts: { nome: 'número de entradas independentes (MPPTs)', un: '' },
  entradas_por_mppt: { nome: 'ligações por MPPT', un: '' },
  entradas: { nome: 'número de entradas', un: '' },
  grupos_mppt: { nome: 'tabela de entradas (MPPTs)', un: '', risco: 'Ela define quantas placas cabem em cada entrada do inversor' },
})
const NOMES = { ciclos_vida: 'ciclos de vida', noct: 'temperatura de operação (NOCT)', dimensoes: 'dimensões' }
/** "380", "220/380" e "230/400" são a mesma rede; "127/220" não é. Compara a maior tensão. */
const mesmaRede = (a, b) => {
  const maior = (v) => Math.max(0, ...(String(v ?? '').match(/\d+(?:[.,]\d+)?/g) ?? []).map(num).filter((x) => x >= 100))
  const [x, y] = [maior(a), maior(b)]
  return x > 0 && y > 0 && Math.abs(x - y) / Math.max(x, y) <= 0.06
}
/** O que a pessoa relê na ficha quando só há uma fonte. */
const PARA_RELER = { modulo: ['voc', 'isc', 'potencia_wp'], inversor: ['potencia_kw', 'corrente_ac_saida', 'tensao_max_entrada'], bateria: ['capacidade_kwh', 'tensao_nominal_v', 'corrente_descarga_max_a'] }
/** Diferença que não muda projeto (arredondamento entre edições da ficha). */
const PEQUENA = 0.02
const SEGUNDA_FONTE_MIN = 2
/** Dado que muda de um modelo para o outro da mesma família: só ele prova que li a coluna certa. */
const DISTINTIVOS = { modulo: ['voc', 'vmp', 'isc', 'imp'], inversor: ['potencia_kw', 'corrente_ac_saida'], bateria: ['capacidade_kwh', 'capacidade_ah', 'corrente_descarga_max_a'] }

const num = (v) => { if (v == null || typeof v === 'boolean' || Array.isArray(v) || String(v).trim() === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null }
const nomeDe = (k) => CRITICOS[k]?.nome ?? NOMES[k] ?? String(k).replace(/_/g, ' ')
const mostra = (k, v) => `${Array.isArray(v) ? v.join('/') : num(v) !== null ? String(num(v)).replace('.', ',') : String(v)}${CRITICOS[k]?.un ? ` ${CRITICOS[k].un}` : ''}`
const lista = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`)
const unicos = (xs) => [...new Set(xs.filter(Boolean))]

/**
 * A ficha é do modelo da proposta? 'igual' | 'outro' | 'lv' | 'sem_nome'.
 * Projeto com nome genérico ("50K"): a proposta nasce com o nome da ficha, então
 * comparar os dois daria sempre "igual" — o alerta da pesquisa é que vale.
 */
function identidade(p) {
  const daFicha = String(p.fonte?.modelo_ficha ?? '').trim()
  if (!daFicha) return 'sem_nome'
  if ((p.alertas ?? []).some((a) => NOME_EM_DUVIDA.test(a))) return 'outro'
  if (versaoLVDiferente(daFicha, p.modelo)) return 'lv'
  const wp = p.tipo === 'modulo' ? num(p.especificacoes_ficha?.potencia_wp) : null
  const marca = chaveModelo(p.fabricante)
  const chave = (m) => {
    const k = p.tipo === 'modulo' ? nomeSemPotencia(m, wp) : chaveModelo(m)
    return marca.length >= 3 && k.startsWith(marca) && k.length - marca.length >= 4 ? k.slice(marca.length) : k
  }
  const alvo = chave(p.modelo)
  // "JKM460M-60HL4 / JKM460M-60HL4-V": a ficha lista as duas versões na mesma coluna.
  return alvo && [daFicha, ...daFicha.split(/\s+\/\s+/)].some((n) => chave(n) === alvo) ? 'igual' : 'outro'
}

/** Nome diferente do usado no projeto, dito pela pesquisa. */
const NOME_EM_DUVIDA = /^(a ficha chama o modelo de|o projeto chama de)/
const OUTRA_POTENCIA = /^o projeto usa (.+?) e a ficha diz (.+)$/

/** Contas que não fecham na PRÓPRIA ficha (= leitura errada), e se havia dados para conferir. */
export function contas(tipo, esp, modelo) {
  const erros = valoresSuspeitos({ tipo, modelo, especificacoes: esp })
  const lv = erros.some((x) => x.campo === 'tensao_ac' && /"LV"/.test(x.motivo))
  const incompleto = erros.some((x) => x.campo === 'grupos_mppt' && /não declara/.test(x.motivo))
  const campos = erros.filter((x) => !(x.campo === 'tensao_ac' && /"LV"/.test(x.motivo)) && !(x.campo === 'grupos_mppt' && /não declara/.test(x.motivo))).map((x) => x.campo)
  let completo
  if (tipo === 'modulo') {
    const [wp, voc, vmp, isc, imp, coef] = ['potencia_wp', 'voc', 'vmp', 'isc', 'imp', 'coef_temp_voc'].map((k) => num(esp?.[k]))
    completo = [wp, voc, vmp, isc, imp].every((x) => x !== null && x > 0) && coef !== null
    if (wp > 0 && vmp > 0 && imp > 0 && Math.abs((vmp * imp) / wp - 1) > 0.03 && !campos.includes('potencia_wp')) campos.push('potencia_wp')
    if (coef !== null && (coef < -0.45 || coef > -0.15) && !campos.includes('coef_temp_voc')) campos.push('coef_temp_voc')
  } else if (tipo === 'bateria') {
    completo = ['capacidade_kwh', 'capacidade_ah', 'tensao_nominal_v', 'corrente_descarga_max_a'].every((k) => num(esp?.[k]) > 0)
  } else {
    completo = num(esp?.potencia_kw) > 0 && num(esp?.corrente_ac_saida) > 0 && !incompleto
      && (Array.isArray(esp?.grupos_mppt) ? esp.grupos_mppt.length > 0 : num(esp?.corrente_max_por_mppt) > 0 || num(esp?.corrente_max_entrada) > 0)
  }
  return { campos: unicos(campos), completo, lv }
}

/** Alertas que este arquivo já reavalia (não repetir o texto técnico). */
const TRATADO = /^(Confira \w+: |Conferência na web|a ficha chama o modelo|o projeto chama de|o catálogo já tem|o projeto usa|Vmp × Imp|coeficiente do Voc|a leitura não trouxe|duas versões da ficha|A ficha traz correntes diferentes)|: difere \d+ %|fora da faixa|não pode ser ≥/

/**
 * @param {object} p  proposta com `especificacoes_ficha` e `ficha.versoes_consideradas`
 * @param {{ catalogo?: Array }} [ctx]  módulos do catálogo (comparação com os de mesma potência)
 * @returns {null | { nivel: string, titulo: string, acao: string, porque: string[], aprovar: string[],
 *   pergunta: null | { itens: string[], modelo: string|null }, recomenda: 'aprovar'|'rejeitar'|null }}
 *   aprovar  = campos que entram se a pessoa seguir a recomendação;
 *   pergunta = o que ler na etiqueta/ficha; "sim" aprova, "não" descarta
 */
export function vereditoDaProposta(p, { catalogo = [] } = {}) {
  if (!p || ![STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO].includes(p.status)) return null
  const r = (nivel, titulo, acao, porque, extra = {}) => ({ nivel, titulo, acao, porque: unicos(porque), aprovar: [], pergunta: null, recomenda: null, ...extra })

  if (p.status === STATUS_PROPOSTA.ESCOLHER_MODELO) {
    const temLista = (p.fonte?.opcoes?.length ?? 0) > 0 || (p.variantes?.length ?? 0) > 0
    return r(NIVEL.AMARELO, 'Preciso que você leia o modelo para mim',
      temLista ? 'Veja o modelo na etiqueta, na nota fiscal ou no pedido e escolha o mesmo na lista abaixo. Se nenhum for igual, rejeite.'
        : p.novo ? 'Veja o código do modelo na etiqueta, na nota fiscal ou no pedido e digite abaixo. Eu pesquiso o resto.'
          : 'Veja o código do modelo na etiqueta ou na nota fiscal e corrija o nome em "Abrir o cadastro". Depois eu pesquiso.',
      [temLista ? 'Achei a ficha da família, com vários modelos parecidos. Cada um tem limites elétricos próprios, então não posso adivinhar.'
        : `"${p.modelo ?? 'Sem nome'}" não traz o código completo do fabricante, e sem ele a busca pode trazer a ficha de outro equipamento.`])
  }

  const campos = (p.campos ?? []).filter((c) => c.key !== 'strings_por_mppt' && c.proposto != null && c.proposto !== '')
  const chaves = campos.map((c) => c.key)
  const tecnicos = campos.filter((c) => !['fabricante', 'modelo'].includes(c.key))

  // ── Sem dado elétrico novo, ou erro que o próprio cadastro prova ──────────
  if (p.fonte?.origem === 'correcao_interna') {
    return r(NIVEL.VERDE, 'Pode aprovar', 'É só corrigir um valor digitado errado.',
      ['O próprio cadastro prova o valor certo; não depende de ficha.', ...tecnicos.map((c) => `${primeira(nomeDe(c.key))}: de ${mostra(c.key, c.atual)} para ${mostra(c.key, c.proposto)}.`)],
      { aprovar: chaves, recomenda: 'aprovar' })
  }
  if (!tecnicos.length && campos.length) {
    const marcaNova = campos.find((c) => c.key === 'fabricante' && fabricanteAusente(c.atual))
    return marcaNova
      ? r(NIVEL.AMARELO, 'Confira só a marca', 'Veja na etiqueta ou na nota fiscal.', ['O cadastro está sem a marca. Nenhum valor elétrico muda.'],
        { aprovar: chaves, pergunta: { itens: [`marca ${marcaNova.proposto}`], modelo: null }, recomenda: 'aprovar' })
      : r(NIVEL.VERDE, 'Pode aprovar', 'Muda só o jeito de escrever o nome.', ['Nenhum valor elétrico muda. O nome fica como o fabricante escreve, que é o que a concessionária pede.'],
        { aprovar: chaves, recomenda: 'aprovar' })
  }

  const esp = p.especificacoes_ficha ?? {}
  const quem = identidade(p)
  const conta = contas(p.tipo, esp, p.modelo)
  const confronto = p.confronto_mppt?.situacao ?? null
  const mpptConferido = confronto === SITUACAO_CONFRONTO.CONFERE
  const versoesDiscordam = unicos([...(p.ficha?.versoes_consideradas ?? []).flatMap((v) => (v.divergencias ?? []).map((d) => d.campo)), ...campos.filter((c) => c.outra_versao_diz).map((c) => c.key)]).filter((k) => CRITICOS[k])
  const alertas = p.alertas ?? []
  const correntesDiferentes = alertas.some((a) => /^A ficha traz correntes diferentes/.test(a))
  const outraPotencia = alertas.map((a) => a.match(OUTRA_POTENCIA)).find(Boolean)
  const duvidaPares = campos.filter((c) => c.duvida).map((c) => c.key)

  // Conflito com o cadastro: relevante só no que entra em cálculo.
  const conflito = []; const pequenos = []
  for (const c of tecnicos) {
    if (c.situacao !== 'diverge' || !CRITICOS[c.key] || c.suspeito) continue
    const [a, b] = [num(c.atual), num(c.proposto)]
    if (c.key === 'tensao_ac' ? mesmaRede(c.atual, c.proposto) : a !== null && b !== null && a !== 0 && Math.abs(a - b) / Math.abs(a) <= PEQUENA) pequenos.push(c)
    else conflito.push(c)
  }
  const mpptEm = (c) => c.key === 'grupos_mppt' || CAMPOS_COBERTOS_POR_GRUPOS.includes(c.key)
  const naoLe = conflito.filter((c) => !CRITICOS[c.key].le && !(mpptEm(c) && mpptConferido))

  // ── Vermelho: leitura da etiqueta não resolve ─────────────────────────────
  const graves = []
  if (quem === 'lv') graves.push(`A ficha é do modelo ${p.fonte.modelo_ficha} e o equipamento é ${p.modelo}. As letras "LV" indicam outra versão, feita para outra tensão.`)
  if (outraPotencia) graves.push(`O projeto usa ${outraPotencia[1]} e esta ficha é de ${outraPotencia[2]}. São equipamentos diferentes, ou o projeto está com a potência errada.`)
  if (conta.lv) graves.push('Modelo "LV" costuma ser feito para rede 127/220 V. No Rio Grande do Norte a rede trifásica é 220/380 V: ligado errado, ele não funciona ou queima.')
  if (conta.campos.length) graves.push(`As contas da ficha não fecham (${lista(conta.campos.map(nomeDe))}). O mais provável é eu ter lido a linha ou a coluna errada.`)
  if (versoesDiscordam.length) graves.push(`Achei duas edições da ficha com valores diferentes para ${lista(versoesDiscordam.map(nomeDe))}.`)
  if (confronto === SITUACAO_CONFRONTO.DIVERGE) graves.push('O que li na ficha e o que outros sites dizem sobre as entradas do inversor (MPPTs) não batem.')
  if (correntesDiferentes && !mpptConferido) graves.push('Neste inversor cada entrada (MPPT) aceita uma corrente diferente, e não achei outra fonte para confirmar se liguei cada valor à entrada certa.')
  if (alertas.some((a) => /^Leitura incoerente/.test(a))) graves.push('O número de entradas que li não combina com a tabela de entradas.')
  if (duvidaPares.length) graves.push(`O valor de ${lista(duvidaPares.map(nomeDe))} está longe do de outras placas de mesma potência. Posso ter lido a coluna errada.`)
  for (const c of naoLe) graves.push(`A ficha e o cadastro discordam em ${nomeDe(c.key)}${c.key === 'grupos_mppt' ? '' : `: ficha ${mostra(c.key, c.proposto)}, cadastro ${mostra(c.key, c.atual)}`}.${CRITICOS[c.key].risco ? ` ${CRITICOS[c.key].risco}.` : ''}`)
  if (graves.length) {
    return r(NIVEL.VERMELHO, 'Não aprove ainda',
      quem === 'lv' ? 'Rejeite e anexe a ficha do modelo certo.'
        : outraPotencia ? `Veja a potência na etiqueta. Se for ${outraPotencia[1]}, rejeite e anexe a ficha certa. Se for ${outraPotencia[2]}, corrija a potência no projeto antes de aprovar.`
        : conta.lv ? 'Veja na etiqueta a tensão de saída. Se não aparecer 380 V, não use este inversor em rede trifásica do RN. Na dúvida, mande para o engenheiro.'
          : 'Mande para o engenheiro conferir. Se ele achar erro na leitura, rejeite.',
      graves, { recomenda: quem === 'lv' ? 'rejeitar' : null })
  }

  // ── O que entra, e as provas a favor ──────────────────────────────────────
  const fora = new Set(pequenos.map((c) => c.key))
  const aprovar = campos.filter((c) => !fora.has(c.key)).map((c) => c.key)
  const notas = pequenos.length ? [`${primeira(lista(pequenos.map((c) => nomeDe(c.key))))}: diferença pequena, que não muda o projeto. Mantenho o que está no cadastro.`] : []
  if (!aprovar.length) return r(NIVEL.VERDE, 'Pode ignorar', 'O cadastro já está bom. Rejeite para tirar da fila.', notas, { recomenda: 'rejeitar' })

  const presentes = p.novo ? [] : Object.keys(CRITICOS).filter((k) => esp[k] != null && esp[k] !== '' && !chaves.includes(k)
    && !(chaves.includes('grupos_mppt') && CAMPOS_COBERTOS_POR_GRUPOS.includes(k)))
  const iguaisAoCadastro = Math.min(Number(p.confere) || 0, presentes.length)
  const provas = []
  if (iguaisAoCadastro >= SEGUNDA_FONTE_MIN && presentes.some((k) => DISTINTIVOS[p.tipo]?.includes(k))) provas.push(`${iguaisAoCadastro} valores importantes que já estavam no cadastro são iguais aos da ficha.`)
  if (mpptConferido) provas.push(p.confronto_mppt.base === 'fabricante' ? 'O site do fabricante confirma a tabela de entradas (MPPTs).' : 'Outras lojas confirmam a tabela de entradas (MPPTs).')
  // Inversor: a tabela de MPPTs precisa de confirmação própria; outro dado igual não prova a dela.
  const mpptSoDaFicha = p.tipo === 'inversor' && campos.some(mpptEm) && !mpptConferido
  const segundaFonte = provas.length > 0 && !mpptSoDaFicha

  const pares = p.tipo === 'modulo' ? paresDe({ tipo: 'modulo', _id: p.equipamento_id ?? null }, catalogo, num(esp.potencia_wp)) : []
  const parecidos = ['voc', 'isc'].map((k) => compararComPares(k, esp[k], pares)).filter((x) => x && !x.fora)
  const favor = [
    quem === 'igual' ? 'A ficha é do mesmo modelo.' : null,
    conta.completo ? 'As contas elétricas da ficha fecham.' : null,
    ...provas,
    parecidos.length === 2 ? `Os valores são parecidos com os de outras ${parecidos[0].n} placas de ${num(esp.potencia_wp)} W.` : null,
    ...tecnicos.filter((c) => c.suspeito).map((c) => `O valor atual de ${nomeDe(c.key)} (${mostra(c.key, c.atual)}) está errado; a ficha diz ${c.key === 'grupos_mppt' ? 'outro' : mostra(c.key, c.proposto)}.`),
  ]
  // O que ainda vai faltar depois de aprovar.
  const faltam = (p.novo ? lacunasDoEquipamento(p.tipo, esp).obrigatorios : (p.lacunas?.obrigatorios ?? [])).filter((k) => !chaves.includes(k))
  if (faltam.length) notas.push(`Mesmo aprovando, ainda falta ${lista(faltam.map(nomeDe))}. ${p.tipo === 'bateria' ? 'Sem isso ela não aparece para escolher no projeto.' : 'Sem isso o projeto continua bloqueado.'}`)

  // ── Amarelo: o que ler ────────────────────────────────────────────────────
  const ler = []; const motivos = []
  let modeloConfirmado = null
  if (quem !== 'igual') {
    if (quem === 'outro') {
      modeloConfirmado = String(p.fonte.modelo_ficha).trim()
      ler.push(`modelo ${modeloConfirmado}`)
      const doProjeto = alertas.map((a) => a.match(/^o projeto chama de "(.+?)"/)).find(Boolean)?.[1]
      motivos.push(doProjeto ? `O projeto chama o equipamento só de "${doProjeto}". Achei a ficha do ${modeloConfirmado}, mas preciso saber se é esse mesmo.`
        : chaveModelo(modeloConfirmado) === chaveModelo(p.modelo) ? 'A leitura não teve certeza de qual modelo da ficha é o seu.'
          : `A ficha chama o modelo de "${modeloConfirmado}" e aqui ele está como "${p.modelo}". Pode ser o mesmo ou outra versão.`)
      if (!p.novo && chaveModelo(modeloConfirmado) !== chaveModelo(p.modelo)) motivos.push('Se a etiqueta confirmar, corrija também o nome em "Abrir o cadastro".')
    } else { ler.push(`modelo ${p.modelo}`); motivos.push('A ficha não deixou claro de qual modelo é.') }
  }
  const [mf, mp] = [chaveFabricante(p.fonte?.fabricante_ficha), chaveFabricante(p.fabricante)]
  if (fabricanteAusente(p.fabricante) && mf) { ler.push(`marca ${p.fonte.fabricante_ficha}`); motivos.push('O equipamento está sem a marca.') }
  else if (mf && mp && !mf.includes(mp) && !mp.includes(mf)) { ler.push(`marca ${p.fabricante}`); motivos.push(`A ficha traz a marca "${p.fonte.fabricante_ficha}" e aqui está "${p.fabricante}".`) }
  for (const c of conflito) {
    if (mpptEm(c) && mpptConferido) { motivos.push(`A tabela de entradas (MPPTs) do cadastro é diferente, mas ${p.confronto_mppt.base === 'fabricante' ? 'o site do fabricante' : 'outras lojas'} e a ficha concordam entre si.`); continue }
    ler.push(`${nomeDe(c.key)}: ${mostra(c.key, c.proposto)}`)
    motivos.push(`A ficha diz ${mostra(c.key, c.proposto)} de ${nomeDe(c.key)}; o cadastro diz ${mostra(c.key, c.atual)}.${CRITICOS[c.key].risco ? ` ${CRITICOS[c.key].risco}.` : ''}`)
  }
  const outros = alertas.filter((a) => !TRATADO.test(a))
  motivos.push(...outros.map((a) => `${primeira(a)}${/[.!?]$/.test(a) ? '' : '.'}`))
  if (!conta.completo) motivos.push('A ficha não trouxe todos os números, então não consegui fazer todas as contas de conferência.')
  const mexeEmCalculo = campos.some((c) => CRITICOS[c.key] && !fora.has(c.key))
  if (!segundaFonte && mexeEmCalculo) {
    motivos.push(mpptSoDaFicha ? 'Só a ficha informa a tabela de entradas (MPPTs); não achei outra fonte para confirmar. O engenheiro deve conferir essa tabela antes de assinar o projeto.'
      : 'Só tenho uma fonte para estes valores. Conferir dois ou três números mostra se li a coluna certa.')
  }
  const precisa = ler.length > 0 || conflito.length > 0 || outros.length > 0 || (mexeEmCalculo && (!segundaFonte || !conta.completo))
  if (!precisa) return r(NIVEL.VERDE, 'Pode aprovar', 'Não precisa conferir mais nada.', [...favor, ...notas], { aprovar, recomenda: 'aprovar' })

  if (ler.length < 3 && mexeEmCalculo && (!segundaFonte || !conta.completo)) {
    if (quem === 'igual' && !ler.some((x) => x.startsWith('modelo '))) ler.unshift(`modelo ${String(p.fonte.modelo_ficha).trim()}`)
    for (const k of PARA_RELER[p.tipo] ?? []) {
      if (ler.length >= 4) break
      if (num(esp[k]) !== null && !ler.some((x) => x.startsWith(`${nomeDe(k)}:`))) ler.push(`${nomeDe(k)}: ${mostra(k, esp[k])}`)
    }
  }
  if (!ler.length) ler.push(`modelo ${String(p.fonte?.modelo_ficha ?? p.modelo ?? '').trim()}`)
  return r(NIVEL.AMARELO, 'Falta uma conferência sua', p.fonte?.url
    ? 'Abra a ficha (link abaixo) ou olhe a etiqueta e veja se está escrito:' : 'Olhe a etiqueta ou a ficha que você enviou e veja se está escrito:',
  [...motivos, ...favor, ...notas], { aprovar, pergunta: { itens: unicos(ler), modelo: modeloConfirmado }, recomenda: 'aprovar' })
}

function primeira(s) { const t = String(s ?? ''); return t.charAt(0).toUpperCase() + t.slice(1) }
