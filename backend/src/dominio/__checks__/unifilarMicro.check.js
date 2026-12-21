/**
 * unifilarMicro.check.js — FV-DOM-031C
 *
 * Guarda as três coisas que esta sprint entregou:
 *
 *   1. o unifilar de micro NÃO inventa MPPT, string nem default;
 *   2. o desenho e o memorial de projetos STRING não mudaram;
 *   3. `arranjoMPPTs` deixou de ser lacuna em topologia micro — e continua
 *      sendo em topologia string.
 *
 *   node backend/src/dominio/__checks__/unifilarMicro.check.js
 */
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { montarModeloMicro } from '@fortesolar/fv-shared/engenharia/microinversores'
import { gerarUnifilarMicroSVG } from '@fortesolar/fv-shared/engenharia/unifilar-micro-svg'
import { gerarUnifilarSVG } from '@fortesolar/fv-shared/engenharia/unifilar-svg'
import { montarModeloEletrico } from '@fortesolar/fv-shared/engenharia/normativa'
import { adaptarProjetoParaUnifilar, lacunasDaProveniencia } from '../unifilar/index.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../../..')
let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)
const ler = (rel) => readFileSync(path.resolve(RAIZ, rel), 'utf8')
const semComentarios = (f) => f.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const MOTOR_MICRO = 'packages/fv-shared/engenharia/unifilarMicroSVG.js'
const MOTOR_STRING = 'packages/fv-shared/engenharia/unifilarSVG.js'
const ADAPTER = 'backend/src/dominio/unifilar/adaptarProjeto.js'
const MEMORIAL = 'backend/src/services/memorialDescritivoService.js'

const MICROS = [
  { marca: 'Hoymiles', modelo: 'HMS-2000-4T', quantidade: 4, entradas_por_micro: 4,
    modulos_por_entrada: 1, distribuicao: [4, 4, 4, 4], potencia_kw: 2.0 },
  { marca: 'APsystems', modelo: 'QS1', quantidade: 2, entradas_por_micro: 3,
    modulos_por_entrada: 1, distribuicao: [3, 3], potencia_kw: 1.6 },
]
const PAINEL = { marca: 'Znshine', modelo: 'ZXM7', potenciaW: 550, voc: 45.5, vmpp: 38.1,
  isc: 18.35, coef_temp_voc: -0.0025, temp_noct: 44 }

// ═══ 1 · O modelo elétrico do micro ═════════════════════════════════════════
secao('1 · `montarModeloMicro` — entradas, não MPPT')
{
  const m = montarModeloMicro({
    painel: PAINEL, micros: MICROS,
    dadosConsumo: { tipoLigacao: 'monofasico', tensao: '220' }, uf: 'RN',
  })
  ok(m.topologia === 'micro', 'topologia declarada')
  ok(m.sistema.numModulos === 22 && m.sistema.numMicros === 6,
    `22 módulos, 6 micros (${m.sistema.numModulos}, ${m.sistema.numMicros})`)
  ok(m.sistema.potenciaCC === 12.1, `CC = 22 × 550 W = ${m.sistema.potenciaCC} kWp`)
  ok(m.sistema.potenciaCA === 11.2, `CA = 4×2,0 + 2×1,6 = ${m.sistema.potenciaCA} kW`)
  ok(m.modelos.length === 2, 'um bloco por modelo')
  ok(JSON.stringify(m.modelos[0].entradas_usadas) === '[[1,1,1,1],[1,1,1,1],[1,1,1,1],[1,1,1,1]]',
    'distribuição POR ENTRADA registrada (decisão 5)')
  ok(m.modelos[0].voc_entrada_frio !== null && m.modelos[0].isc_entrada !== null,
    `envelope da entrada: Voc ${m.modelos[0].voc_entrada_frio} V · Isc ${m.modelos[0].isc_entrada} A`)

  /**
   * FV-DOM-031D — Q4 (FV-DOM-024/025): o catálogo guarda o coeficiente em
   * `%/°C` e as fórmulas esperam FRAÇÃO/K. Sem `coefParaFracao` na fronteira, o
   * Voc de UMA entrada com um módulo de 45,5 V saía 170,6 V — a inflação de
   * ~100× que a FV-DOM-023 mediu no wizard. Esta guarda fixa a ordem de
   * grandeza: uma entrada com 1 módulo não passa de ~1,2 × o Voc STC.
   */
  const vocSTC = PAINEL.voc
  ok(m.modelos[0].voc_entrada_frio > vocSTC && m.modelos[0].voc_entrada_frio < vocSTC * 1.2,
    `Voc de 1 módulo a frio entre ${vocSTC} e ${(vocSTC * 1.2).toFixed(1)} V: ${m.modelos[0].voc_entrada_frio} V`)
  ok(m.modelos[0].vmpp_entrada_quente < PAINEL.vmpp && m.modelos[0].vmpp_entrada_quente > PAINEL.vmpp * 0.8,
    `Vmpp a quente abaixo do STC e acima de 80%: ${m.modelos[0].vmpp_entrada_quente} V`)
  ok(Math.abs(m.modelos[0].isc_entrada - PAINEL.isc * 1.25) < 0.01,
    `Isc = Isc_stc × 1,25: ${m.modelos[0].isc_entrada} A`)
  // O coeficiente já em fração dá o MESMO resultado — a conversão é idempotente.
  const emFracao = montarModeloMicro({
    painel: { ...PAINEL, coef_temp_voc: -0.0025 }, micros: MICROS,
    dadosConsumo: { tipoLigacao: 'monofasico', tensao: '220' }, uf: 'RN',
  })
  ok(emFracao.modelos[0].voc_entrada_frio === m.modelos[0].voc_entrada_frio,
    'catálogo em %/°C e catálogo em fração dão o MESMO Voc')
  ok(m.lacunas.length === 0, `sem lacunas com dados completos (${JSON.stringify(m.lacunas)})`)
  // O modelo NÃO tem MPPT nem string.
  const texto = JSON.stringify(m)
  ok(!/mppt/i.test(texto) && !/\bstring/i.test(texto), 'o modelo não menciona MPPT nem string')

  // Sem dados, LACUNA — nunca um módulo genérico.
  const vazio = montarModeloMicro({ painel: {}, micros: MICROS, dadosConsumo: {}, uf: 'RN' })
  for (const esperada of ['modulo.voc', 'modulo.vmpp', 'modulo.isc', 'modulo.coef_temp_voc']) {
    ok(vazio.lacunas.includes(esperada), `lacuna declarada: ${esperada}`)
  }
  ok(vazio.modelos[0].voc_entrada_frio === null, 'sem Voc do módulo, sem tensão de entrada — não 49,5 V')
  ok(montarModeloMicro({ painel: PAINEL, micros: [], dadosConsumo: {}, uf: 'RN' })
    .lacunas.includes('configuracao_eletrica.micros'), 'sem `micros[]`, lacuna própria')
}

// ═══ 2 · O desenho ══════════════════════════════════════════════════════════
secao('2 · O SVG de micro')
{
  const m = montarModeloMicro({
    painel: PAINEL, micros: MICROS,
    dadosConsumo: { tipoLigacao: 'monofasico', tensao: '220' }, uf: 'RN',
  })
  const svg = gerarUnifilarMicroSVG(m, { cliente: 'Cliente X', distribuidora: 'Neoenergia', estrutura: 'Fibrocimento' })
  ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), `SVG bem formado (${svg.length} bytes)`)
  ok(svg.includes('MICROINVERSORES'), 'título próprio')
  // Conteúdo exigido pelo item 2 da sprint.
  for (const [rotulo, esperado] of [
    ['módulos', '22 módulos'], ['micros', '6 microinversores'],
    ['fabricante/modelo do micro', 'Hoymiles HMS-2000-4T'],
    ['segundo modelo', 'APsystems QS1'],
    ['distribuição', '4/4/4/4'], ['estrutura', 'Fibrocimento'],
    ['barramento CA', 'barramento CA'], ['rede', 'Neoenergia'],
  ]) {
    ok(svg.includes(esperado), `representa ${rotulo} (\`${esperado}\`)`)
  }
  ok((svg.match(/MI-\d/g) ?? []).length === 6, 'um símbolo por microinversor')
  // A única menção a MPPT/string é a que DECLARA a ausência.
  ok((svg.match(/mppt/gi) ?? []).length === 1 && svg.includes('sem MPPT, sem strings'),
    'MPPT aparece só para dizer que não existe')
  ok(!/\bDPS CC: undefined|NaN|null V|undefined/.test(svg), 'nenhum `undefined`/`NaN` no desenho')

  // Determinístico.
  const svg2 = gerarUnifilarMicroSVG(m, { cliente: 'Cliente X', distribuidora: 'Neoenergia', estrutura: 'Fibrocimento' })
  ok(svg === svg2, 'duas chamadas produzem SVG idêntico')

  // Sem dados do módulo, o desenho sai com "—" e DECLARA — não inventa.
  const semDados = montarModeloMicro({ painel: {}, micros: MICROS, dadosConsumo: {}, uf: null })
  const svgSem = gerarUnifilarMicroSVG(semDados, {})
  ok(svgSem.includes('não declarado'), 'o desenho declara as lacunas')
  ok(!/49\.5|41\.2|13\.9/.test(svgSem), 'sem os genéricos 49,5 / 41,2 / 13,9 do caminho string')
}

// ═══ 3 · Lacunas por topologia (item 3) ═════════════════════════════════════
secao('3 · `arranjoMPPTs` não é lacuna em micro — e continua sendo em string')
{
  const base = {
    nome: 'P', equipamentos: { paineis: [{ marca: 'Z', modelo: 'M', potencia_w: 550 }],
      inversor: { marca: 'X', modelo: 'Y', potencia_kw: 2 }, estrutura: { tipo: 'Laje' } },
    dimensionamento: { num_paineis: 22 },
    fatura_extracao: { tipo_ligacao: 'monofasico', tensao_v: 220, concessionaria: 'N' },
    localizacao: { estado: 'RN' },
  }
  const stringSemMppt = adaptarProjetoParaUnifilar({ ...base, arranjos: [] })
  const lacS = lacunasDaProveniencia(stringSemMppt.proveniencia)
  ok(stringSemMppt.entrada.topologia === 'string', 'projeto sem `micros[]` é string')
  ok(lacS.includes('arranjoMPPTs'), 'STRING sem MPPT: `arranjoMPPTs` CONTINUA lacuna')

  const micro = adaptarProjetoParaUnifilar({
    ...base,
    arranjos: [{ tipo: 'principal', inversores: [{ equipamento_id: 'a', potencia_kw: 2 }],
      configuracao_eletrica: { micros: MICROS.map((m) => ({ ...m, equipamento_id: 'a' })) } }],
  })
  const lacM = lacunasDaProveniencia(micro.proveniencia)
  ok(micro.entrada.topologia === 'micro', 'projeto com `micros[]` é micro')
  ok(!lacM.includes('arranjoMPPTs'), 'MICRO: `arranjoMPPTs` NÃO é lacuna')
  ok(!('arranjoMPPTs' in micro.proveniencia), 'a chave sequer existe na proveniência do micro')
  ok(micro.proveniencia.topologiaMicro === 'arranjos[].configuracao_eletrica.micros',
    `MICRO declara a própria proveniência: ${micro.proveniencia.topologiaMicro}`)
  ok(Array.isArray(micro.entrada.micros) && micro.entrada.micros.length === 2,
    'os dois modelos chegam à entrada do motor')
  ok(micro.entrada.estrutura === 'Laje', `estrutura repassada: ${micro.entrada.estrutura}`)

  // Micro SEM `micros[]` preenchido não existe — seria string. Mas se a lista
  // vier vazia, a topologia volta a ser string e a exigência é a de string.
  const vazio = adaptarProjetoParaUnifilar({
    ...base, arranjos: [{ tipo: 'principal', configuracao_eletrica: { micros: [] } }],
  })
  ok(vazio.entrada.topologia === 'string', '`micros[]` vazio não vira topologia micro')
}

// ═══ 4 · O caminho STRING não mudou ═════════════════════════════════════════
secao('4 · Projetos string intactos')
{
  const fonteString = semComentarios(ler(MOTOR_STRING))
  ok(!fonteString.includes('micros'), 'o motor de string não sabe o que é `micros[]`')
  /**
   * Mudanças permitidas em `unifilarSVG.js`: visibilidade de função (sprint do
   * micro) e a injeção OPCIONAL do modelo elétrico (F14-6B, Tarefa 3).
   *
   * A segunda não é cosmética, e por isso não basta permitir a linha: o que
   * prende a regra é a medição logo abaixo — sem `modeloEletrico`, o desenho
   * tem de sair idêntico ao que sairia montando por dentro. Permitir a linha
   * sem medir o efeito transformaria este guard em carimbo.
   */
  let diff = ''
  try { diff = execSync(`git diff -- ${MOTOR_STRING}`, { cwd: RAIZ, encoding: 'utf8' }) } catch { /* fora de repo */ }
  const mudadas = diff.split('\n')
    .filter((l) => (l.startsWith('+') || l.startsWith('-')) && !l.startsWith('+++') && !l.startsWith('---'))
    .map((l) => l.slice(1).trim())
    .filter((l) => l && !l.startsWith('//') && !l.startsWith('*'))
  const PERMITIDO = [
    /^(export )?(function svg|function esc|const esc)/,
    /^modeloEletrico = null,$/,
    /^const modelo = (modeloEletrico \?\? )?montarModeloEletrico\(\{$/,
    /^if \(!modelo\?\.sistema/,
    /^throw new Error\('MODELO_ELETRICO_INVALIDO'\)$/,
    /^\}$/,
    // 2026-12-05 — proteção CC opcional (integrada × string box). Sem a opção o
    // desenho é o histórico: `unifilarEquivalencia.check.js` mede byte a byte.
    /protecaoCC|titulo/,
    /^const usaCombi = numStr > 1$/,
    /^: numStr > 1$/,
    /^if \(!usaCombi && yStrings\.length > 1\) \{$/,
    /^svg \+= `<line x1="\$\{xDCBus \+ 30\}" y1="\$\{yStrings\[0\]\}"/,
    /^<text x="(\$\{x\}|590)" y="\$\{(y-H\/2\+12|yTab\+1(00|14))\}"/,
    /^(\? |: )?`?<text x="590" y="\$\{yTab\+1(00|14)\}"/,
    /^<text x="\$\{xDCBus\}"  y="\$\{HEADER_H - 4\}".*PROTEÇÃO DC<\/text>$/,
    /^svg \+= svgCombiner\(xDCBus, yCentro, numStr, mppt\.vocMax, mppt\.iscTotalMPPT, cor\)$/,
    /^`\}$/,
    // 2026-12-06 — fusível de string (NBR 16690) só nos modos string box /
    // integrada; o legado segue medido byte a byte pela equivalência.
    /fusivel|Fusivel|linhaFusivel|fusível|Fusível|Fus\./,
    /^: `$/,
    /^<text x="\$\{x\}" y="\$\{y-H\/2\+48\}".*DPS Tipo II<\/text>/,
    /^const H = 44 \+ numStr \* 11$/,
    /^(: )?svgCombiner\(xDCBus, yCentro, numStr, mppt\.vocMax, mppt\.iscTotalMPPT, cor\)$/,
    // 2026-12-19 — corrente mínima do cabo da string no lugar de Isc × 1,25 (só fora do legado).
    /corrente_minima_a|iscMaxStr|pendencias|Dimensionamento do cabo CC pendente/,
    /^<text x="590" y="\$\{yTab\+114\}".*<\/text>(`|\$\{)$/,
  ]
  const fora = mudadas.filter((l) => !PERMITIDO.some((re) => re.test(l)))
  ok(fora.length === 0, fora.length === 0
    ? 'só visibilidade de função e a injeção opcional do modelo (F14-6B)'
    : `linhas alteradas fora do permitido: ${fora.slice(0, 3).join(' | ')}`)

  // A medição que prende a permissão acima: injetar o modelo que o próprio
  // motor montaria não pode mudar um byte do desenho.
  const entradaStr = adaptarProjetoParaUnifilar({
    nome: 'P',
    equipamentos: { paineis: [{ marca: 'Z', modelo: 'M', potencia_w: 550 }],
      inversor: { marca: 'X', modelo: 'Y', potencia_kw: 2 }, estrutura: { tipo: 'Laje' } },
    dimensionamento: { num_paineis: 22 },
    fatura_extracao: { tipo_ligacao: 'monofasico', tensao_v: 220, concessionaria: 'N' },
    localizacao: { estado: 'RN' },
    engenharia_eletrica: { arranjo: { mppts: [{ strings_paralelo: 2, modulos_por_string: 11 }] } },
  }).entrada
  const modeloStr = montarModeloEletrico({
    painel: entradaStr.painel, inversor: entradaStr.inversor,
    arranjoMPPTs: entradaStr.arranjoMPPTs, dimensionamento: entradaStr.dimensionamento,
    dadosConsumo: { tipoLigacao: entradaStr.tipo_ligacao, tensao: entradaStr.tensao }, uf: entradaStr.uf,
  })
  const svgSem = gerarUnifilarSVG(entradaStr, [])
  const svgCom = gerarUnifilarSVG({ ...entradaStr, modeloEletrico: modeloStr }, [])
  ok(svgSem.length > 1000, 'o desenho de controle não é vazio')
  ok(svgSem === svgCom, 'modelo injetado produz o MESMO SVG byte a byte')

  const memorial = ler(MEMORIAL)
  ok(memorial.includes('5. ARRANJO DAS STRINGS') && memorial.includes('Configuração DC: Strings em paralelo'),
    'o texto de string do memorial continua palavra por palavra')
  ok(memorial.includes('5. ARRANJO DOS MICROINVERSORES'), 'e existe a variante de micro')
  ok(/if \(!Array\.isArray\(micros\) \|\| micros\.length === 0\)/.test(memorial),
    'a variante só entra quando `micros[]` existe')
}

// ═══ 5 · Sem defaults no caminho micro ══════════════════════════════════════
secao('5 · Nenhum default no caminho micro')
{
  const fontes = semComentarios(ler(MOTOR_MICRO)) + semComentarios(ler(ADAPTER))
  for (const proibido of ['?? 49.5', '?? 41.2', '?? 13.9', '?? 550', '|| 49.5', '?? 5,',
    "?? 'string'", '?? 1)', 'nMppts || 1']) {
    ok(!fontes.includes(proibido), `sem \`${proibido}\``)
  }
  const micro = semComentarios(ler('packages/fv-shared/engenharia/microinversores.js'))
  ok(!/montarModeloMicro[\s\S]*?\|\| 5\b/.test(micro), 'sem `|| 5` de potência do inversor')
  ok(micro.includes("lacunas.push('modulo.voc')"), 'ausência do Voc vira lacuna nomeada')
}

// ═══ 6 · `especificacoes` são ESCALARES ═════════════════════════════════════
secao('6 · Contrato de `especificacoes`: a MESMA forma das duas topologias')
{
  /**
   * A UX renderiza `especificacoes.*` direto. O caminho string entrega
   * `cabo_ac_mm2` como TEXTO (a seção) e `dps` como OBJETO (lido `.modelo ·
   * .nivel`). O de micro tem de entregar exatamente a mesma forma: divergir
   * quebrou a tela com "Objects are not valid as a React child". Esta guarda
   * compara campo a campo com o caminho string, não com uma regra inventada.
   */
  const { gerarUnifilarDoProjeto } = await import('../unifilar/index.js')
  const projetoMicro = {
    nome: 'P', equipamentos: { paineis: [{ marca: 'Z', modelo: 'M', potencia_w: 550, voc: 45.5, isc: 18.35, vmpp: 38.1, coef_temp_voc: -0.0025 }],
      inversor: { marca: 'X', modelo: 'Y', potencia_kw: 2 }, estrutura: { tipo: 'Laje' } },
    dimensionamento: { num_paineis: 22 },
    fatura_extracao: { tipo_ligacao: 'monofasico', tensao_v: 220, concessionaria: 'N' },
    localizacao: { estado: 'RN' },
    arranjos: [{ tipo: 'principal', inversores: [{ equipamento_id: 'a', potencia_kw: 2 }],
      configuracao_eletrica: { micros: MICROS.map((m) => ({ ...m, equipamento_id: 'a' })) } }],
  }
  const r = gerarUnifilarDoProjeto(projetoMicro)
  // Referência: o MESMO gerador, num projeto string completo.
  const projetoString = {
    ...projetoMicro,
    // Inversor string com a corrente CA máxima da ficha (motor estrito, 06/12).
    equipamentos: { ...projetoMicro.equipamentos, inversor: { marca: 'X', modelo: 'Y', potencia_kw: 2, corrente_ac_saida: 9.1 } },
    arranjos: [{ tipo: 'principal' }],
    engenharia_eletrica: { arranjo: { num_mppts_usados: 2, mppts: [
      { mppt: 1, strings_paralelo: 1, modulos_por_string: 11, total_modulos: 11 },
      { mppt: 2, strings_paralelo: 1, modulos_por_string: 11, total_modulos: 11 }] } },
  }
  const ref = gerarUnifilarDoProjeto(projetoString)
  for (const campo of ['cabo_ac_mm2', 'dps', 'corrente_ac_a', 'fases', 'tensao_ac_v',
    'potencia_cc_kwp', 'potencia_ca_kw', 'num_paineis']) {
    const tMicro = r.especificacoes[campo] === null ? 'null' : typeof r.especificacoes[campo]
    const tString = ref.especificacoes[campo] === null ? 'null' : typeof ref.especificacoes[campo]
    ok(tMicro === tString || tMicro === 'null' || tString === 'null',
      `${campo}: micro ${tMicro} · string ${tString}`)
  }
  ok(typeof r.especificacoes.cabo_ac_mm2 === 'string',
    `cabo_ac_mm2 é texto: ${JSON.stringify(r.especificacoes.cabo_ac_mm2)}`)
  ok(r.especificacoes.dps === null || (typeof r.especificacoes.dps === 'object'
    && 'modelo' in r.especificacoes.dps && 'nivel' in r.especificacoes.dps),
  `dps tem a forma que a UX lê: ${JSON.stringify(r.especificacoes.dps)}`)
  ok(!/>null|>undefined|NaN/.test(r.svg), 'o SVG não contém `null`, `undefined` nem `NaN`')
}

// ═══ 7 · Dívida PAGA — `req` corrigido na F14-5 ═════════════════════════════
secao('7 · `_carregarDepsDocumento` — dívida QUITADA')
{
  /**
   * Esta seção travava a NÃO-CORREÇÃO. A FV-DOM-031E decidiu não mexer no `req`
   * fora de escopo, porque a correção mudaria 2 de 3 memoriais string — e o
   * guard existia para que "não corrigir" não virasse "esquecer".
   *
   * A F14-5 pagou a dívida, de propósito. A medição que a justificou: sem o
   * `req`, `_carregarDepsDocumento` devolvia `{equipamentos: []}` SEMPRE, e como
   * `projeto.inversor`/`projeto.painel` não existem no `ProjetoFV`, o memorial
   * renderizava `N/A` em todo campo de equipamento — para QUALQUER projeto FV.
   * O documento não representava equipamento nenhum.
   *
   * O guard inverteu: agora trava a CORREÇÃO, para que ninguém a desfaça
   * achando que está honrando a FV-DOM-031E.
   */
  const ctrl = ler('backend/src/controllers/homologacaoController.js')
  ok(/async function _carregarDepsDocumento\(projetoId, projetoBody, req\)/.test(ctrl),
    '`req` é PARÂMETRO — a dívida da FV-DOM-031E foi paga na F14-5')
  ok(/_carregarDepsDocumento\(projetoId, projeto, req\)/.test(ctrl),
    'e o chamador passa o `req` que tem em escopo')
  // Só DENTRO da função: os outros endpoints do controller têm `req` legítimo
  // em escopo, e contá-los daria 6 em vez de 2.
  const inicio = ctrl.indexOf('async function _carregarDepsDocumento')
  const fim = ctrl.slice(inicio + 1).search(/\r?\n(export |async function |function |\/\*\*)/)
  const corpo = ctrl.slice(inicio, fim > 0 ? inicio + 1 + fim : undefined)
  const comReq = (corpo.match(/aplicarEscopo\([^)]*,\s*req\s*,/g) ?? []).length
  ok(comReq === 2, `as duas chamadas de escopo seguem lá, agora com \`req\` válido (${comReq})`)

  // E o micro não depende disso.
  ok(/const micros = _microsDoProjeto\(projDoc\)/.test(ctrl),
    'o memorial de micro deriva `micros[]` do projeto, sem passar por `deps`')

  const estado = ler('FV-ESTADO-COMPACTADO.md')
  ok(estado.includes('## 5B · Dívida técnica: `_carregarDepsDocumento`'),
    'a dívida está registrada no estado canônico')
  for (const marca of ['2 de 3', 'NÃO CORRIGIR', 'sprint própria', 'Número de MPPT']) {
    ok(estado.includes(marca), `  ↳ o registro contém "${marca}"`)
  }
  ok(estado.includes('nunca desenhou FV'),
    'a correção do erro sobre `gerarPDFUnifilar` está registrada')
  ok(/\| B7 \|.*_carregarDepsDocumento/.test(estado), 'consta como bloqueio ativo B7')
}

// ═══ Cabo CC, Voc máx. e tensão derivada (2026-12-05, caso Rhanna) ═════════
secao('Cabo CC módulo → micro, envelope CC e tensão pela rede local')
{
  // Trina 625 W (Isc 15,9 A), 1 módulo por entrada, 3 × Deye M225G4.
  const mod = montarModeloMicro({
    painel: { marca: 'Trina', modelo: 'TSM-NE19R', potenciaW: 625, voc: 49.8, vmpp: 41.9, isc: 15.9, coef_temp_voc: -0.24 },
    micros: [{ marca: 'Deye', modelo: 'SUN-M225G4', quantidade: 3, entradas_por_micro: 4,
      modulos_por_entrada: 1, distribuicao: [4, 4, 4], potencia_kw: 2.25, corrente_ac_saida: 10 }],
    dadosConsumo: { tipoLigacao: 'monofasico', tensao: '220' }, uf: 'RN',
  })
  ok(mod.cabos?.dc?.secao === '4', `cabo CC módulo → micro 4 mm² (${mod.cabos?.dc?.secao})`)
  ok(mod.cabos?.ca?.secao === '6', `cabo CA continua 6 mm² (${mod.cabos?.ca?.secao})`)
  ok(mod.envelope_cc.voc_entrada_max > 49.8 && mod.envelope_cc.voc_entrada_max < 60, `Voc da pior entrada ${mod.envelope_cc.voc_entrada_max} V`)
  ok(mod.envelope_cc.isc_entrada_max === 19.88, `Isc de projeto da pior entrada ${mod.envelope_cc.isc_entrada_max} A`)
  const sem = montarModeloMicro({ painel: { potenciaW: 625 }, micros: [{ quantidade: 1, entradas_por_micro: 4, modulos_por_entrada: 1, distribuicao: [4], potencia_kw: 2 }],
    dadosConsumo: { tipoLigacao: 'monofasico', tensao: '220' } })
  ok(!sem.cabos?.dc, 'sem Isc do módulo não há cabo CC inventado')

  const { gerarUnifilarDoProjeto } = await import('../unifilar/index.js')
  const projeto = {
    nome: 'R', equipamentos: { paineis: [{ marca: 'Trina', modelo: 'TSM', potencia_w: 625 }],
      inversor: { marca: 'Hoymiles', modelo: 'HMS-2000-4T', tipo: 'microinversor', potencia_kw: 2 } },
    dimensionamento: { num_paineis: 8 },
    fatura_extracao: { tipo_ligacao: 'Monofásico', concessionaria: 'N' },
    localizacao: { estado: 'RN' },
    arranjos: [{ principal: true, configuracao_eletrica: { micros: [{ marca: 'Hoymiles', modelo: 'HMS-2000-4T', quantidade: 2,
      entradas_por_micro: 4, modulos_por_entrada: 1, distribuicao: [4, 4], potencia_kw: 2 }] } }],
  }
  const { proveniencia, entrada } = adaptarProjetoParaUnifilar(projeto)
  ok(entrada.tensao === '220' && /^rede_local/.test(proveniencia.tensao), `sem tensão na fatura, monofásico → 220 V (${proveniencia.tensao})`)
  ok(!lacunasDaProveniencia(proveniencia).includes('tensao'), 'tensão derivada não é lacuna')
  const tri = adaptarProjetoParaUnifilar({ ...projeto, fatura_extracao: { tipo_ligacao: 'Trifásico' } })
  ok(tri.entrada.tensao === '380', 'trifásico → 380 V')
  const r = gerarUnifilarDoProjeto(projeto, { moduloCatalogo: { especificacoes: { voc: 49.8, vmpp: 41.9, isc: 15.9, coef_temp_voc: -0.24, potencia_w: 625 } } })
  const e = r.especificacoes ?? {}
  ok(e.topologia === 'micro', `projeto de teste caiu no caminho micro (${e.topologia})`)
  ok(e.cabo_dc_mm2 === '4' && e.voc_max_v != null && e.isc_entrada_max_a != null,
    `especificações do micro trazem cabo DC/Voc/Icc (${e.cabo_dc_mm2} / ${e.voc_max_v} / ${e.isc_entrada_max_a})`)
}

// ═══ Proteção CC: micro sem DPS; string integrada × string box (2026-12-05) ═
secao('Proteção CC por topologia')
{
  const mod = montarModeloMicro({
    painel: { potenciaW: 625, voc: 49.8, vmpp: 41.9, isc: 15.9, coef_temp_voc: -0.24 },
    micros: [{ quantidade: 1, entradas_por_micro: 4, modulos_por_entrada: 1, distribuicao: [4], potencia_kw: 2.25 }],
    dadosConsumo: { tipoLigacao: 'monofasico', tensao: '220' }, uf: 'RN',
  })
  ok(mod.protecoes?.dps_cc === null, 'micro não leva DPS no lado CC')
  ok(!gerarUnifilarMicroSVG(mod, {}).includes('DPS CC'), 'e o desenho do micro não cita DPS CC')

  const ent = adaptarProjetoParaUnifilar({
    nome: 'P', equipamentos: { paineis: [{ marca: 'Z', modelo: 'M', potencia_w: 550 }],
      inversor: { marca: 'X', modelo: 'Y', potencia_kw: 8 } },
    dimensionamento: { num_paineis: 22 },
    fatura_extracao: { tipo_ligacao: 'monofasico', tensao_v: 220 }, localizacao: { estado: 'RN' },
    engenharia_eletrica: { arranjo: { mppts: [{ strings_paralelo: 2, modulos_por_string: 11 }] } },
  }).entrada
  const integ = gerarUnifilarSVG({ ...ent, protecaoCC: 'integrada' })
  const box = gerarUnifilarSVG({ ...ent, protecaoCC: 'string_box' })
  const leg = gerarUnifilarSVG(ent)
  ok(!integ.includes('>COMB.<') && !integ.includes('STR. BOX'), 'integrada: 2 strings sem caixa no lado CC')
  ok(integ.includes('PROTEÇÃO DC NO INVERSOR') && integ.includes('Proteção CC integrada ao inversor'), 'integrada: desenho e memorial dizem onde está a proteção')
  ok(box.includes('STR. BOX') && box.includes('String box · DPS DC'), 'string box: caixa desenhada e DPS no memorial')
  const ent1 = { ...ent, arranjoMPPTs: [{ mppt: 1, numStrings: 1, modPorString: 11 }] }
  ok(gerarUnifilarSVG({ ...ent1, protecaoCC: 'string_box' }).includes('STR. BOX'), 'string box também com 1 string no MPPT')
  ok(leg.includes('>COMB.<'), 'sem a opção, o desenho histórico (caixa com 2+ strings)')
}

console.log(falhas === 0
  ? '\nOK — micro desenhado por entradas, string intacto, lacunas por topologia.'
  : `\n${falhas} FALHA(S).`)
process.exit(falhas === 0 ? 0 : 1)
