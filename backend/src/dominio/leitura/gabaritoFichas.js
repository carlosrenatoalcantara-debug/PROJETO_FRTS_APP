/**
 * gabaritoFichas.js — 2027-01-01
 *
 * Fichas reais (página de suporte da distribuidora Fotus) com os valores
 * conferidos um a um no PDF, sem passar pela Safira. Servem de prova: o app lê
 * o mesmo PDF e a resposta é comparada com esta.
 *
 * Só entram valores que a ficha escreve sem ambiguidade. Lista = qualquer um
 * serve: `corrente_ac_saida` no catálogo é "nominal ou máxima" (o dicionário não
 * separa as duas), então a ficha que traz ambas aceita as duas.
 */
const FOTUS = 'https://fotus.com.br/wp-content/uploads/'
const arq = (nome) => ({ arquivo: nome })
const mod = (fabricante, modelo, nome, [potencia_wp, voc, vmp, isc, imp], [coef_temp_voc, coef_temp_pmax, coef_temp_isc], fusivel_serie_max = null) => ({
  tipo: 'modulo', fabricante, modelo, ...arq(nome), potencia_wp,
  valores: { potencia_wp, voc, vmp, isc, imp, coef_temp_voc, coef_temp_pmax, coef_temp_isc, ...(fusivel_serie_max ? { fusivel_serie_max } : {}) },
})
const inv = (fabricante, modelo, nome, [potencia_kw, corrente_ac_saida, fases], [tensao_max_entrada, tensao_mppt_min, tensao_mppt_max], [n_mppts, corrente_max_por_mppt, corrente_isc_max]) => ({
  tipo: 'inversor', fabricante, modelo, ...arq(nome), potencia_wp: null,
  valores: { potencia_kw, corrente_ac_saida, fases, tensao_max_entrada, tensao_mppt_min, tensao_mppt_max, n_mppts, corrente_max_por_mppt, corrente_isc_max },
})
const bat = (fabricante, modelo, nome, valores) => ({ tipo: 'bateria', fabricante, modelo, ...arq(nome), potencia_wp: null, valores })

const LISTA = [
  // ── Módulos: [Wp, Voc, Vmp, Isc, Imp] em STC · [Voc, Pmax, Isc] em %/°C · fusível ──
  mod('ZNShine', 'ZXMR-UHLD132-585W', '2025/12/znshine-datasheet-560w-585w-zxmr-uhld132-n-type-860006053-860006044.pdf', [585, 47.4, 39.5, 15.65, 14.82], [-0.23, -0.28, 0.045], 25),
  mod('ZNShine', 'ZXM6-NHLD144-440W', '2025/12/znshine-datasheet-440w-zxm6-nhld144-860001106.pdf', [440, 49.5, 41, 11.25, 10.74], [-0.29, -0.36, 0.05], 20),
  mod('ZNShine', 'ZXM6-NH144-430W', '2025/12/znshine-datasheet-430w-zxm6-nh144-860001105.pdf', [430, 49.4, 40.7, 11.15, 10.57], [-0.29, -0.36, 0.05], 20),
  mod('Leapton', 'LP166*166-M-72-MB-450W', '2025/12/leapton-datasheet-lp166-m-72-mb-450w-bifacial-860006005.pdf', [450, 49.6, 41.4, 11.58, 10.87], [-0.28, -0.36, 0.05], 20),
  mod('Pulling Energy', 'PU600DNM101', '2025/12/pulling-energy-datasheet-pu600dnm101-n-type-bifacial-860006035-1.pdf', [600, 52.16, 43.68, 14.3, 13.74], [-0.25, -0.30, 0.046], 25),
  mod('Pulling Energy', 'PU620SNM102', '2025/12/pulling-energy-datasheet-pu620snm102-n-type-860006046-1.pdf', [620, 52.09, 43.48, 15.09, 14.26], [-0.25, -0.30, 0.046], 25),
  mod('Hanersun', 'HN18N-72H585W', '2025/12/hanersun-datasheet-n18n-72h570590w-860006041-860006049.pdf', [585, 51.6, 43.4, 14.29, 13.48], [-0.26, -0.31, 0.046], 30),
  mod('Trina', 'TSM-405DE09', '2025/12/trina-datasheet-tsm-de09-405w-860006009.pdf', [405, 41.4, 34.4, 12.34, 11.77], [-0.25, -0.34, 0.04], 20),
  mod('Trina', 'TSM-575DE19R', '2025/12/trina-datasheet-tsm-de19r-575w-mono-860006025.pdf', [575, 46.1, 38.8, 16, 14.83], [-0.25, -0.34, 0.04], 30),
  mod('Sunova', 'SS-585-72MDH(T)', '2025/12/sunova-datasheet-ss-565w585w-72mdht-n-type-860006040-1.pdf', [585, 52.09, 44.61, 13.68, 13.12], [-0.28, -0.30, 0.04], 25),
  mod('Astronergy', 'CHSM72N(DG)/F-BH-575W', '2025/12/astronergy-datasheet-chsm72ndgf-bh-575w-n-type-bifacial-860006082.pdf', [575, 51.1, 42.94, 14.19, 13.39], [-0.25, -0.29, 0.043], 30),
  mod('BYD', 'BYD450MGTK-36', '2025/12/byd-datasheet-mgtk-36-166m-425w455w-860006007.pdf', [450, 49.59, 41.58, 11.64, 10.84], [-0.285, -0.352, 0.051], 20),
  mod('Era Solar', 'ERA-HJT-66HD-710M', '2025/12/era-solar-datasheet-era-66hd-700w730w-860006099.pdf', [710, 49.95, 41.96, 17.99, 16.93], [-0.22, -0.24, 0.04], 30),
  mod('Tsun', 'TS590S8D-132NT', '2025/12/tsun-datasheet-ts565w590ws8d-132nt-n-type-860006052.pdf', [590, 48.58, 40.84, 15.31, 14.45], [-0.26, -0.30, 0.046], 30),
  // ── Inversores: [kW, A na saída, fases] · [V máx, MPPT mín, MPPT máx] · [MPPTs, A por MPPT, A de curto por MPPT] ──
  inv('Deye', 'SUN-10K-G02P1-EU-CM2', '2025/12/deye-datasheet-sun-10k-g02p1-eu-cm2-1.pdf', [10, [45.5, 43.5, 50, 47.9], 1], [550, 70, 500], [2, 26, 39]),
  inv('Deye', 'SUN-20K-G04P3-EU-CM2-LV', '2025/12/deye-datasheet-sun-20k-g04p3-eu-cm2-lv.pdf', [20, [52.5, 50.2], 3], [800, 200, 700], [2, 40, 60]),
  inv('Deye', 'SUN-3K-G05P1-EU-CM1', '2025/12/deye-datasheet-sun-3k-g05p1-eu-cm1.pdf', [3, [13.7, 13.1, 15, 14.4], 1], [550, 40, 500], [1, 20, 30]),
  inv('Deye', 'SUN-75K-G04P3-EU-AM4', '2025/12/deye-datasheet-sun-75k-g04p3-eu-am4.pdf', [75, [113.6, 108.7, 125, 119.6], 3], [1100, 200, 1000], [4, 40, 60]),
  inv('Leapton', 'S1X-5K1P-Y', '2025/12/leapton-datasheet-s1x-73k-1p-y-1.pdf', [5, [21.8, 24], 1], [600, 40, 560], [2, 20, 30]),
  inv('Sungrow', 'SG8.0RS-L2', '2025/12/sungrow-datasheet-sg75-10rs-l2.pdf', [8, [36.4, 40], 1], [600, 40, 560], [3, 20, 25]),
  inv('Auxsol', 'ASN-7SL', '2025/12/auxsol-datasheet-asn-7-8k-sl-2.pdf', [7, [31.8, 34], 1], [600, 80, 550], [2, 16, 20]),
  inv('GoodWe', 'GW6000-ES-BR20', '2025/12/goodwe-datasheet-gw6000-es-br20-220v-afci-1.pdf', [6, 27.3, 1], [600, 60, 550], [2, 16, 23]),
  inv('Solis', 'S6-EH1P6K-L-PLUS', '2025/12/solis-datasheet-s6-eh1p-l-plus5-8k.pdf', [6, [27.3, 26.1], 1], [500, 90, 435], [2, 16, 20]),
  inv('Sofar', 'SOFAR 5KTLM-G3', '2025/12/sofar-datasheet-3k6ktlm-g3-1.pdf', [5, 25, 1], [600, 80, 550], [2, 15, 22.5]),
  // ── Baterias (2027-01-01): só medem a leitura; não liberam aprovação automática ──
  bat('Dyness', 'DL5.0C', '2025/12/dyness-datasheet-bateria-de-litio-dl50c-950001009-1.pdf',
    { capacidade_kwh: 5.12, capacidade_util_kwh: 4.608, capacidade_ah: 100, tensao_nominal_v: 51.2, tensao_min_v: 44.8, tensao_max_v: 57.6, corrente_carga_max_a: 75, corrente_descarga_max_a: 100, profundidade_descarga_pct: 90, ciclos_vida: 6000 }),
  bat('Dyness', 'Powerbox G2', '2025/12/dyness-datasheet-bateria-de-litio-powerbox-g2-950001010-1.pdf',
    { capacidade_kwh: 10.24, capacidade_util_kwh: 9.728, capacidade_ah: 200, tensao_nominal_v: 51.2, tensao_min_v: 44.8, tensao_max_v: 57.6, corrente_descarga_max_a: 200, profundidade_descarga_pct: 95, ciclos_vida: 8000 }),
  bat('Enolt', 'W5-E6', '2025/12/enolt-datasheet-bateria-de-litio-w5-e6-950001011-1.pdf',
    { capacidade_kwh: 5.12, capacidade_ah: 100, tensao_nominal_v: 51.2, tensao_min_v: 44.8, tensao_max_v: 57.6, corrente_carga_max_a: 100, corrente_descarga_max_a: 100, ciclos_vida: 6000 }),
  bat('Enolt', 'R5-5A', '2025/12/enolt-datasheet-bateria-de-litio-r5-5a-950001012-1.pdf',
    { capacidade_kwh: 5.12, capacidade_ah: 100, tensao_nominal_v: 51.2, tensao_min_v: 46.4, tensao_max_v: 57.6, corrente_carga_max_a: 75, corrente_descarga_max_a: 100, ciclos_vida: 6000 }),
  bat('GoodWe', 'LX A5.0-30', '2025/12/goodwe-datasheet-bateria-de-litio-lynx-a-950001006-e-950001005-1.pdf',
    { capacidade_kwh: 5.12, capacidade_util_kwh: 5, tensao_min_v: 43.2, tensao_max_v: 58.24, corrente_carga_max_a: 90, corrente_descarga_max_a: 150 }),
  bat('Deye', 'BOS-W40', '2025/12/deye-datasheet-bateria-de-litio-hv-bos-w-512v-100a-950001002.pdf',
    { capacidade_kwh: 40.96, capacidade_util_kwh: 36.86, capacidade_ah: 100, tensao_nominal_v: 409.6, tensao_min_v: 352, tensao_max_v: 467.2, corrente_carga_max_a: 100, corrente_descarga_max_a: 100, profundidade_descarga_pct: 90 }),
]

export const GABARITO = Object.freeze(LISTA.map(({ arquivo, ...x }) => Object.freeze({ ...x, url: FOTUS + arquivo })))

/** Amostra para conhecer o custo antes de ler tudo: duas placas, dois inversores e uma bateria. */
export const AMOSTRA = Object.freeze(['HN18N-72H585W', 'PU600DNM101', 'SUN-75K-G04P3-EU-AM4', 'SG8.0RS-L2', 'DL5.0C'])
