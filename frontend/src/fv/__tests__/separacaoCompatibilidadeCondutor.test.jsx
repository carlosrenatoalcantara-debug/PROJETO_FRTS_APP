import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  correnteMinimaCondutorCC, verificarCondutorCC, iscDeProjeto, temperaturaCaboJuntoModulo, CIRCUITO_CC, ESTADO_CONDUTOR,
} from '@fortesolar/fv-shared/engenharia/condutor-cc'
import { avaliarProtecaoString } from '@fortesolar/fv-shared/engenharia/circuitos-cc'
import { situacaoRevisao, revisoesDistintas, limitesComplementares } from '@fortesolar/fv-shared/inversores'
import { montarModeloEletrico } from '@fortesolar/fv-shared/engenharia/normativa'
import { eletricoDoInversor, lacunasEletricas } from '../catalogo'
import { arranjoParaValidacao } from '../topologia'
import { resumoDoMppt } from '../resumoValidacao'

const { analisarCompatibilidade } = await import('../../../../backend/src/services/compatibilidadeEletricaService.js')

/**
 * Compatibilidade do inversor × condutores × proteções (2026-12-19).
 * Os números do inversor de referência são FIXTURE do pedido (16 A / 19 A): a
 * ficha não foi confirmada e nada no código conhece este modelo.
 */
const MOD = { voc: 50, vmpp: 42, isc: 13.8, impp: 13, potencia_w: 550, coef_temp_voc: -0.25, fusivel_serie_max: 25 }
const REF = { tensao_max_entrada: 600, mppt_min: 80, mppt_max: 550, corrente_max_mppt: 16, corrente_isc_max_mppt: 19, potencia_ca_kw: 8 }
const CLIMA = { temperatura_min_historica_c: 14, temperatura_max_historica_c: 38 }
const analisar = ({ inv = {}, mod = {}, n = 1, serie = 10, arranjo = {}, condutor } = {}) => analisarCompatibilidade({
  dados_eletricos_modulo: { ...MOD, ...mod }, dados_eletricos_inversor: { ...REF, ...inv },
  arranjo_proposto: { quantidade_modulos_por_string: serie, quantidade_strings_paralelo: n, ...arranjo },
  dados_climaticos_regiao: CLIMA, dados_condutor: condutor,
})
const codigos = (r) => [...r.erros, ...r.warnings].map((d) => d.codigo)

describe('1 · compatibilidade com o inversor', () => {
  it('referência: 1 string, Impp 13 A e Isc 13,8 A cabem em 16/19 A — 17,25 A não entra na conta', () => {
    const r = analisar()
    expect(r.compativel).toBe(true)
    expect(codigos(r)).toEqual([])
    expect(r.avaliacao_corrente.operacao).toMatchObject({ status: 'ok', impp_total: 13, limite_a: 16 })
    expect(r.avaliacao_corrente.curto_circuito).toMatchObject({ status: 'ok', isc_operacao: 13.8, limite_a: 19 })
    expect(JSON.stringify([r.erros, r.warnings, r.nao_avaliados])).not.toContain('17.25')
    expect(r.grupos.condutores.status).toBe('nao_avaliado')
  })
  it('1,25 × Isc nunca vira alerta, em qualquer limite entre Impp e 1,25 × Isc', () => {
    for (let lim = 13; lim <= 17.2; lim += 0.2) {
      const r = analisar({ inv: { corrente_max_mppt: lim } })
      expect(r.avaliacao_corrente.operacao.status, String(lim)).toBe('ok')
      expect(codigos(r)).toEqual([])
    }
  })
  it('módulos em série não somam corrente; strings em paralelo somam', () => {
    expect(analisar({ serie: 5 }).calculos.isc_operacao).toBe(analisar({ serie: 11 }).calculos.isc_operacao)
    expect(analisar({ n: 2 }).calculos.isc_operacao).toBe(27.6)
  })
  it('limites de operação e de curto são independentes', () => {
    const op = analisar({ n: 2, inv: { corrente_max_mppt: 25, corrente_isc_max_mppt: 32 } })
    expect(op.compativel).toBe(true)
    expect(codigos(op)).toEqual(['CORRENTE_IMPP_ELEVADA'])
    const cc = analisar({ n: 2, inv: { corrente_max_mppt: 30, corrente_isc_max_mppt: 27 } })
    expect(cc.compativel).toBe(false)
    expect(codigos(cc)).toEqual(['CORRENTE_ISC_EXCEDIDA'])
  })
  it('fabricantes com limites diferentes: só o limite muda o veredito', () => {
    for (const [curto, ok] of [[19, true], [16.9, true], [13.8, true], [13.7, false], [12, false]]) {
      expect(analisar({ inv: { corrente_isc_max_mppt: curto } }).compativel, String(curto)).toBe(ok)
    }
  })
  it('máximo de strings em paralelo declarado reprova; número de entradas só avisa', () => {
    const inv = { corrente_max_mppt: 60, corrente_isc_max_mppt: 80, potencia_ca_kw: 20 }
    expect(codigos(analisar({ n: 3, inv: { ...inv, strings_max_mppt: 2 } }))).toContain('STRINGS_PARALELO_EXCEDIDAS')
    const r = analisar({ n: 3, inv: { ...inv, entradas_mppt: 2 } })
    expect(r.compativel).toBe(true)
    expect(codigos(r)).toEqual(['STRINGS_ACIMA_DAS_ENTRADAS'])
  })
  it('entrada física: soma só as strings do mesmo conector', () => {
    const inv = { corrente_max_mppt: 32, corrente_isc_max_mppt: 40, corrente_max_por_entrada: 16, corrente_isc_max_entrada: 20 }
    expect(codigos(analisar({ n: 2, inv, arranjo: { strings_por_entrada: [1, 1] } }))).toEqual([])
    expect(codigos(analisar({ n: 2, inv, arranjo: { strings_por_entrada: [2] } })))
      .toEqual(['CORRENTE_ISC_ENTRADA_EXCEDIDA', 'CORRENTE_IMPP_ENTRADA_ELEVADA'])
    const sem = analisar({ n: 2, inv: { corrente_max_mppt: 32, corrente_isc_max_mppt: 40 }, arranjo: { strings_por_entrada: [2] } })
    expect(sem.compativel).toBe(true)
    expect(sem.nao_avaliados.find((x) => x.criterio === 'entrada_fisica').faltando).toContain('corrente_isc_max_entrada')
  })
  it('corrente total compara Impp, não Isc, e não reprova', () => {
    const t = { total_strings_arranjo: 4, total_modulos_arranjo: 16 }
    expect(codigos(analisar({ inv: { corrente_max_entrada: 54 }, arranjo: t }))).toEqual([])   // Isc 55,2 · Impp 52
    const r = analisar({ inv: { corrente_max_entrada: 50 }, arranjo: t })
    expect(r.compativel).toBe(true)
    expect(codigos(r)).toEqual(['CORRENTE_ENTRADA_TOTAL_EXCEDIDA'])
  })
  it('potência CC acima da ficha é atenção', () => {
    expect(codigos(analisar({ inv: { potencia_max_entrada_kwp: 5 } }))).toEqual(['POTENCIA_CC_ACIMA_DA_FICHA'])
  })
  it('tensão acima do máximo continua reprovando', () => {
    const r = analisar({ serie: 13 })
    expect(r.compativel).toBe(false)
    expect(codigos(r)).toContain('SOBRETENSAO_VOC')
  })
})

describe('2 · condutores por trecho (Tabela 5)', () => {
  const I = (p) => correnteMinimaCondutorCC({ isc: 10, protegido: false, ...p })
  it('série, subarranjo e arranjo sem proteção', () => {
    expect(I({ circuito: CIRCUITO_CC.SERIE, stringsParalelo: 1 }).corrente_a).toBe(15)
    expect(I({ circuito: CIRCUITO_CC.SERIE, stringsParalelo: 3 }).corrente_a).toBe(30)
    expect(I({ circuito: CIRCUITO_CC.SERIE, stringsParalelo: 3, protecaoJusanteA: 20 }).corrente_a).toBe(50)
    expect(I({ circuito: CIRCUITO_CC.ARRANJO, stringsParalelo: 3 }).corrente_a).toBe(37.5)
    expect(I({ circuito: CIRCUITO_CC.SUBARRANJO, stringsParalelo: 2, stringsOutrosSubarranjos: 1 }).corrente_a).toBe(25)
    expect(I({ circuito: CIRCUITO_CC.SUBARRANJO, stringsParalelo: 2, stringsOutrosSubarranjos: 4, protecaoJusanteA: 10 }).corrente_a).toBe(60)
  })
  it('com proteção vale a corrente nominal dela, em qualquer trecho', () => {
    for (const circuito of Object.values(CIRCUITO_CC)) {
      expect(I({ circuito, protegido: true, correnteProtecaoA: 20, stringsParalelo: 4 }).corrente_a).toBe(20)
      expect(I({ circuito, protegido: true }).faltando).toEqual(['corrente nominal da proteção'])
    }
  })
  it('corrente inicial, bifacial e retorno só entram quando informados', () => {
    expect(iscDeProjeto({ isc: 10 })).toEqual({ isc_a: 10, origem: 'stc' })
    expect(iscDeProjeto({ isc: 10, ganhoBifacialPct: 10 }).isc_a).toBe(11)
    expect(iscDeProjeto({ isc: 10, iscInicial: 12, ganhoBifacialPct: 10 })).toEqual({ isc_a: 12, origem: 'corrente_inicial' })
    expect(I({ circuito: CIRCUITO_CC.SERIE, correnteRetornoA: 2 }).corrente_a).toBe(17)
  })
  it('entrada inválida vira pendência, nunca NaN', () => {
    for (const p of [{ isc: null }, { isc: 'abc' }, { isc: 0 }, { stringsParalelo: 0 }, { stringsParalelo: 1.5 }, { protegido: null }, { circuito: 'x' }]) {
      const r = I({ circuito: CIRCUITO_CC.SERIE, ...p })
      expect(r.corrente_a).toBeNull()
      expect(r.faltando.length).toBeGreaterThan(0)
    }
  })
  it('temperatura junto ao módulo: no mínimo Tamb + 40 °C', () => {
    expect(temperaturaCaboJuntoModulo(38, 68)).toBe(78)
    expect(temperaturaCaboJuntoModulo(38, 85)).toBe(85)
  })
  const CABO = { tipo_cabo: 'solar', secao_mm2: 4, iz_referencia_a: 44, metodo_instalacao: 'sobre superfície',
    fator_temperatura: 0.82, fator_agrupamento: 1, queda_pct: 1, queda_limite_pct: 3 }
  it('sem dados do cabo: pendente; completo: adequado ou insuficiente — nada disso muda a compatibilidade', () => {
    const p = analisar()
    expect(p.grupos.condutores.estado).toBe(ESTADO_CONDUTOR.PENDENTE)
    expect(p.grupos.condutores.mensagem).toMatch(/^Dimensionamento de cabos pendente/)
    expect(p.grupos.condutores.impede_salvar).toBe(false)
    expect(analisar({ condutor: CABO }).grupos.condutores.estado).toBe(ESTADO_CONDUTOR.ADEQUADO)
    const ruim = analisar({ condutor: { ...CABO, iz_referencia_a: 20 } })
    expect(ruim.grupos.condutores.estado).toBe(ESTADO_CONDUTOR.INSUFICIENTE)
    expect(ruim.compativel).toBe(true)
    for (const k of Object.keys(CABO)) {
      expect(analisar({ condutor: { ...CABO, [k]: null } }).grupos.condutores.estado, k).toBe(ESTADO_CONDUTOR.PENDENTE)
    }
    expect(verificarCondutorCC({}).estado).toBe(ESTADO_CONDUTOR.PENDENTE)
  })
  it('o cabo comum só existe quando as strings se juntam antes do inversor', () => {
    const t = (e) => analisar({ n: 2, arranjo: { strings_por_entrada: e } }).grupos.condutores.trechos.map((x) => x.circuito)
    expect(t([1, 1])).toEqual(['serie'])
    expect(t([2])).toEqual(['serie', 'arranjo'])
  })
  it('modelo do unifilar usa o mesmo critério', () => {
    const base = { painel: { ...MOD, potenciaW: 550, coef_temp_voc: -0.0025 }, inversor: { potenciaKW: 8, nMppts: 2 }, dadosConsumo: { tipoLigacao: 'monofasico' }, uf: 'RN' }
    const m = montarModeloEletrico({ ...base, arranjoMPPTs: [{ numStrings: 1, modulosPorString: 10 }] })
    expect(m.cabos.dc.corrente_minima_a).toBe(20.7)
    expect(m.cabos.dc.secao).toBe('4')
  })
})

describe('3 · proteções', () => {
  it('dispensada, exigida, pendente por falta de dado e conferência da instalada', () => {
    expect(avaliarProtecaoString({ isc: 13.8, strings: 1 })).toMatchObject({ exigida: false, status: 'ok' })
    expect(avaliarProtecaoString({ isc: 13.8, strings: 3, fusivelSerieMax: 25 })).toMatchObject({ exigida: true, corrente_indicada_a: 25, status: 'nao_avaliado' })
    expect(avaliarProtecaoString({ isc: 13.8, strings: 3 }).faltando).toEqual(['fusível série máximo do módulo'])
    expect(avaliarProtecaoString({ isc: 13.8, strings: 3, fusivelSerieMax: 25, protecaoInstaladaA: 25 }).status).toBe('ok')
    expect(avaliarProtecaoString({ isc: 13.8, strings: 3, fusivelSerieMax: 25, protecaoInstaladaA: 15 }).status).toBe('atencao')
  })
  it('a proteção não decide a compatibilidade', () => {
    expect(analisar({ n: 3, mod: { fusivel_serie_max: null }, inv: { corrente_max_mppt: 50, corrente_isc_max_mppt: 60, potencia_ca_kw: 20 } }).compativel).toBe(true)
  })
})

describe('4 · catálogo: lacunas e revisões', () => {
  it('limite ausente → não avaliado, com o campo que falta', () => {
    const r = analisar({ inv: { corrente_max_mppt: null, corrente_isc_max_mppt: null } })
    expect(r.compativel).toBe(true)
    expect(r.status).toBe('ok_parcial')
    expect(r.nao_avaliados.map((x) => x.faltando)).toEqual(expect.arrayContaining(['corrente_max_por_mppt', 'corrente_isc_max']))
  })
  it('limite do MPPT em aberto: usa o do MPPT conhecido, com aviso', () => {
    const r = analisar({ inv: { isc_max_herdada: true } })
    expect(r.avaliacao_corrente.curto_circuito).toMatchObject({ status: 'ok', herdado: true })
    expect(r.avaliacao_corrente.curto_circuito.aviso).toMatch(/outro MPPT/)
    const resumo = resumoDoMppt(r)
    expect(resumo.rotulo).toMatch(/com atenção/)
    const linha = resumo.linhas.find((l) => l.rotulo === 'Corrente de curto-circuito')
    expect(linha.ok).toBeNull()
    expect(linha.texto).toMatch(/⚠/)
    // Acima do valor usado: recusa, como o unifilar.
    const acima = analisar({ inv: { isc_max_herdada: true, corrente_isc_max_mppt: 10 } })
    expect(acima.compativel).toBe(false)
    expect(acima.erros.find((e) => e.codigo === 'CORRENTE_ISC_EXCEDIDA').mensagem).toMatch(/outro MPPT/)
  })
  it('revisões com limites diferentes: sem saber qual, nada é avaliado nem inferido', () => {
    const esp = { potencia_kw: 8, tensao_max_entrada: 600, tensao_mppt_min: 80, tensao_mppt_max: 550,
      corrente_max_por_mppt: 12, corrente_isc_max: 12, limites_dependem_revisao: 'sim' }
    const inv = eletricoDoInversor({ _id: 'x', tipo: 'inversor', especificacoes: esp })
    const r = analisar({ inv })
    expect(r.compativel).toBe(true)
    expect(r.avaliacao_corrente.curto_circuito.status).toBe('nao_avaliado')
    expect(r.nao_avaliados.map((x) => x.faltando)).toContain('revisao_fabricacao')
    expect(r.limites.corrente_isc_max_mppt).toBeNull()
    const com = eletricoDoInversor({ _id: 'x', tipo: 'inversor', especificacoes: { ...esp, revisao_fabricacao: 'a partir de 02/2023' } })
    expect(analisar({ inv: com }).compativel).toBe(false)
  })
  it('cadastros de revisões diferentes não são o mesmo produto', () => {
    expect(revisoesDistintas({ revisao_fabricacao: 'até 01/2023' }, { revisao_fabricacao: 'a partir de 02/2023' })).toBe(true)
    expect(revisoesDistintas({ limites_dependem_revisao: 'sim' }, { revisao_fabricacao: 'B' })).toBe(true)
    expect(revisoesDistintas({}, {})).toBe(false)
    expect(situacaoRevisao({}).pendente).toBe(false)
  })
  it('potência de entrada gravada em W não entra como kWp', () => {
    expect(limitesComplementares({ potencia_max_entrada_cc: 12000, potencia_kw: 8 }).potencia_max_entrada_kwp).toBeNull()
    expect(limitesComplementares({ potencia_max_entrada_cc: 12, potencia_kw: 8 }).potencia_max_entrada_kwp).toBe(12)
  })
  it('nenhum limite novo vira lacuna que impeça validar', () => {
    const inv = eletricoDoInversor({ _id: 'x', tipo: 'inversor', especificacoes: { potencia_kw: 8, tensao_max_entrada: 600, tensao_mppt_min: 80, tensao_mppt_max: 550 } })
    expect(lacunasEletricas({}, inv)).toEqual([])
  })
  it('a topologia informa as strings de cada entrada', () => {
    const s = (m) => ({ modulos: String(m) })
    expect(arranjoParaValidacao({ entradas: [{ strings: [s(10), s(10)] }, { strings: [s(9)] }, { strings: [] }] }))
      .toMatchObject({ quantidade_strings_paralelo: 3, strings_por_entrada: [2, 1] })
  })
})

describe('5 · referências e generalidade', () => {
  const ler = (r) => { const rel = '../../../../' + r; return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8') }
  const ARQ = ['packages/fv-shared/engenharia/dimensionamentoCondutorCC.js', 'packages/fv-shared/engenharia/avaliacaoCircuitosCC.js',
    'packages/fv-shared/engenharia/classificacaoCorrenteCC.js', 'packages/fv-shared/engenharia/engenhariaNormativa.js',
    'packages/fv-shared/engenharia/correnteMicro.js', 'packages/fv-shared/equipamentos/inversores/revisaoLimites.js',
    'backend/src/services/compatibilidadeEletricaService.js', 'frontend/src/fv/paginas/etapas/EtapaMppt.jsx',
    'frontend/src/fv/paginas/etapas/EtapaMicroinversores.jsx', 'frontend/src/components/fv/ConfiguradorArranjoFV.jsx']
  it('a citação errada saiu do código', () => {
    for (const a of ARQ) expect(ler(a), a).not.toMatch(/16690 §5\.[12]/)
  })
  it('nenhuma regra por fabricante ou modelo nos módulos novos', () => {
    for (const a of [ARQ[0], ARQ[1], ARQ[5]]) expect(ler(a), a).not.toMatch(/kehua|deye|growatt|sungrow|spi8000/i)
  })
})
