/**
 * padraoEntradaCosern.js — tabela de dimensionamento do padrão de entrada
 * (2026-12-05).
 *
 * Fonte: Neoenergia Cosern, Tutorial Ligação Nova 2025, pág. 13 — "Tabela de
 * dimensionamento técnico", conforme DIS-NOR-030 (Anexo I). Valores
 * transcritos; a norma vigente prevalece.
 *
 * Regra da Forte Solar (decisão 05/12): a carga instalada e o disjuntor
 * informados na homologação são o MÁXIMO da categoria. A folha vem
 * pré-preenchida, e tudo pode ser ajustado.
 *
 * `ramal.embutido` null = fornecimento da distribuidora (sem bitola da tabela).
 */
export const FONTE_TABELA = 'Neoenergia Cosern — Tutorial Ligação Nova 2025, pág. 13 (DIS-NOR-030, Anexo I)'

export const CATEGORIAS_COSERN = Object.freeze([
  { chave: 'M2', fases: 1, tensao: '220', carga_max_kw: 10, demanda_kva: null, disjuntor_a: 40,
    ramal: { embutido: null, subterraneo_xlpe: 6 }, eletroduto: '1 1/4 pol.' },
  { chave: 'M3', fases: 1, tensao: '220', carga_max_kw: 15, demanda_kva: null, disjuntor_a: 63,
    ramal: { embutido: null, subterraneo_xlpe: 16 }, eletroduto: '1 1/4 pol.' },
  { chave: 'T6', fases: 3, tensao: '380/220', carga_max_kw: 75, demanda_kva: [0, 21], disjuntor_a: 32,
    ramal: { embutido: null, subterraneo_xlpe: 6 }, eletroduto: '1 1/4 pol.' },
  { chave: 'T7', fases: 3, tensao: '380/220', carga_max_kw: 75, demanda_kva: [21.2, 26], disjuntor_a: 40,
    ramal: { embutido: null, subterraneo_xlpe: 6 }, eletroduto: '1 1/4 pol.' },
  { chave: 'T8', fases: 3, tensao: '380/220', carga_max_kw: 75, demanda_kva: [26.1, 33], disjuntor_a: 50,
    ramal: { embutido: null, subterraneo_xlpe: 10 }, eletroduto: '1 1/4 pol.' },
  { chave: 'T9', fases: 3, tensao: '380/220', carga_max_kw: 75, demanda_kva: [33.1, 40], disjuntor_a: 63,
    ramal: { embutido: null, subterraneo_xlpe: 16 }, eletroduto: '1 1/4 pol.' },
  { chave: 'T10', fases: 3, tensao: '380/220', carga_max_kw: 75, demanda_kva: [40.1, 52], disjuntor_a: 80,
    ramal: { embutido: { xlpe: 16, pvc: 25 }, subterraneo_xlpe: 25 }, eletroduto: '2 pol.' },
  { chave: 'T11', fases: 3, tensao: '380/220', carga_max_kw: 75, demanda_kva: [52.1, 66], disjuntor_a: 100,
    ramal: { embutido: { xlpe: 25, pvc: 35 }, subterraneo_xlpe: 35 }, eletroduto: '2 pol.' },
  { chave: 'T12', fases: 3, tensao: '380/220', carga_max_kw: 75, demanda_kva: [66.1, 75], disjuntor_a: 125,
    ramal: { embutido: { xlpe: 50, pvc: 70 }, subterraneo_xlpe: 50 }, eletroduto: '2 pol.' },
])

/** Potência que o padrão disponibiliza (kW, fp = 1): mono V·I; tri √3·V·I. */
export function potenciaDisponivelKw(cat) {
  if (!cat) return null
  const kw = cat.fases === 1 ? (220 * cat.disjuntor_a) / 1000 : (Math.sqrt(3) * 380 * cat.disjuntor_a) / 1000
  return Math.round(kw * 100) / 100
}

/** Fases pelo texto da fatura ("Monofásico 220V", "trifasico"…). Bifásico: a tabela não tem. */
export function fasesDaLigacao(tipoLigacao) {
  const s = String(tipoLigacao ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (s.startsWith('mono')) return 1
  if (s.startsWith('bi')) return 2
  if (s.startsWith('tri')) return 3
  return null
}

/**
 * Categoria sugerida: a MENOR da fase cuja potência disponibilizada comporta a
 * potência CA da usina. Sem potência conhecida, a menor da fase. Bifásico ou
 * fase desconhecida → null (a Alice escolhe).
 * @returns {{ categoria: object|null, motivo: string }}
 */
export function categoriaSugerida({ fases, potenciaCaKw = null }) {
  const daFase = CATEGORIAS_COSERN.filter((c) => c.fases === fases)
  if (!daFase.length) {
    return { categoria: null, motivo: fases === 2 ? 'A tabela da Cosern não tem categoria bifásica: escolha a categoria.' : 'Tipo de ligação desconhecido: escolha a categoria.' }
  }
  const p = Number(potenciaCaKw)
  if (!Number.isFinite(p) || p <= 0) return { categoria: daFase[0], motivo: 'Potência da usina desconhecida: menor categoria da fase.' }
  const cabe = daFase.find((c) => potenciaDisponivelKw(c) >= p)
  if (cabe) return { categoria: cabe, motivo: `Menor categoria que comporta ${p.toLocaleString('pt-BR')} kW da usina.` }
  const maior = daFase[daFase.length - 1]
  return { categoria: maior, motivo: `A usina (${p.toLocaleString('pt-BR')} kW) passa do padrão ${maior.chave}: conferir aumento de carga.` }
}

/** Bitola da tabela para o tipo de ramal e a isolação. `null` = a tabela não dá (fornecimento da distribuidora). */
export function bitolaDaTabela(cat, { ramalTipo = null, isolacao = 'xlpe_hepr_cobre' } = {}) {
  if (!cat) return null
  if (ramalTipo === 'subterraneo') return isolacao === 'xlpe_hepr_cobre' ? cat.ramal.subterraneo_xlpe : null
  if (cat.ramal.embutido) return isolacao === 'pvc_cobre' ? cat.ramal.embutido.pvc : cat.ramal.embutido.xlpe
  // Aéreo/embutido com ramal da distribuidora: a tabela não fixa bitola de entrada;
  // usa-se a do cobre do ramal (coluna subterrâneo, XLPE) como referência.
  return isolacao === 'xlpe_hepr_cobre' ? cat.ramal.subterraneo_xlpe : null
}
