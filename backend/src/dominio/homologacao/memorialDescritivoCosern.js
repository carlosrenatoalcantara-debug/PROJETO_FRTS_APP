/**
 * Memorial descritivo de geração distribuída — modelo Cosern — 2026-12-07.
 *
 * PURO. Mesma estrutura do memorial que o portal da Cosern emite (modelos
 * recebidos em 07/12: mem_2505192507 e mem_2612033906), preenchido com a
 * FOLHA DE HOMOLOGAÇÃO — o mesmo dado que vai ao portal. Nada é recalculado
 * aqui: o que a folha não tem vira lacuna, nunca valor inventado.
 *
 * A numeração (1, 2, 4.3, 5.x) é a do próprio modelo da Cosern.
 */

const br = (v, casas = 2) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null
  : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: casas }))
// Números da composição já são number; texto pt-BR ("2,25") só troca a vírgula.
const num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const juntar = (xs) => (xs.length ? xs.join(' | ') : null)

/** Valor exibido de um campo da folha (`blocos[].campos[]`). */
export function campoDaFolha(folha, chave) {
  for (const b of folha?.blocos ?? []) for (const c of b.campos ?? []) if (c.chave === chave) return c.valor ?? null
  return null
}

export const TEXTO_CERTIFICACAO = Object.freeze({
  introducao: 'De acordo com o PRODIST, Módulo 3, Seção 3.7 e Item 4.3.1: “Para o caso de sistemas que se conectam à rede por meio de inversores, o acessante deve apresentar certificados atestando que os inversores foram ensaiados e aprovados conforme normas técnicas brasileiras ou normas internacionais, ou o número de registro da concessão do Inmetro para o modelo e a tensão nominal de conexão constantes na solicitação de acesso, de forma a atender aos requisitos de segurança e qualidade”.',
  requisitos: 'Os requisitos de segurança e qualidade citados são:',
  colunas: ['Equipamento', '≤ 75 kW', '> 75 kW e ≤ 500 kW', '> 500 kW e ≤ 5 MW'],
  linhas: [
    ['Elemento de desconexão', 'Sim', 'Sim', 'Sim'],
    ['Elemento de interrupção', 'Sim', 'Sim', 'Sim'],
    ['Transformador de acoplamento', 'Não', 'Sim', 'Sim'],
    ['Proteção de sub e sobretensão', 'Sim', 'Sim', 'Sim'],
    ['Proteção de sub e sobrefrequência', 'Sim', 'Sim', 'Sim'],
    ['Proteção contra desequilíbrio de corrente', 'Não', 'Não', 'Sim'],
    ['Proteção contra desbalanço de tensão', 'Não', 'Não', 'Sim'],
    ['Sobrecorrente direcional', 'Não', 'Sim', 'Sim'],
    ['Sobrecorrente com restrição de tensão', 'Não', 'Não', 'Sim'],
    ['Relé de sincronismo', 'Sim', 'Sim', 'Sim'],
    ['Anti-ilhamento', 'Sim', 'Sim', 'Sim'],
    ['Medição', 'Sistema de medição bidirecional', 'Medidor 4 quadrantes', 'Medidor 4 quadrantes'],
  ],
  inmetro: 'No entanto, além das normas da ANEEL, deve ser observada a determinação do Inmetro para a fabricação e a importação de inversores de até 10 kW a partir de 01/03/2016 (Art. 8º da Portaria nº 357/2014, com redação dada pela Portaria nº 17/2016): “Art. 8º Determinar que a partir de 1º de março de 2016, os inversores para sistemas fotovoltaicos conectados à rede, contemplados na parte 2, do ANEXO III, deverão ser fabricados e importados somente em conformidade com os requisitos da Portaria Inmetro nº 004/2011 e devidamente registrados no Inmetro”.',
})

export const TEXTO_SEGURANCA = Object.freeze([
  { id: '5.1', titulo: 'Variação de tensão e frequência',
    texto: 'O sistema de geração distribuída deve perceber uma condição anormal de tensão e cessar o fornecimento à rede. As seguintes condições devem ser cumpridas com tensões eficazes medidas no ponto de conexão comum:',
    tabela: { colunas: ['Tensão no ponto de conexão comum (% em relação à V nominal)', 'Tempo máximo de desligamento'],
      linhas: [['V < 80 %', '0,4 s'], ['80 % ≤ V ≤ 110 %', 'Regime normal de operação'], ['110 % < V', '0,2 s']] } },
  { id: '5.2', titulo: 'Proteção contra ilhamento',
    texto: 'Para prevenir o ilhamento, o sistema conectado à rede irá cessar o fornecimento de energia à rede, independentemente das cargas ligadas ou outros geradores distribuídos.' },
  { id: '5.3', titulo: 'Reconexão',
    texto: 'Depois de uma “desconexão” devido a uma condição anormal da rede, o sistema de microgeração não irá retomar o fornecimento de energia à rede elétrica (reconexão) por um mínimo de 180 segundos após a retomada das condições normais de tensão e frequência da rede.' },
  { id: '5.4', titulo: 'Aterramento',
    texto: 'O sistema de geração distribuída deve estar conectado ao sistema de aterramento da unidade consumidora.' },
  { id: '5.5', titulo: 'Sinalização de segurança',
    texto: 'Será instalada no ponto de conexão, junto ao padrão de entrada, sinalização indicativa da existência na unidade consumidora de geração própria através de placa de advertência com os seguintes dizeres:',
    placa: { titulo: 'CUIDADO', linhas: ['RISCO DE CHOQUE ELÉTRICO', 'GERAÇÃO PRÓPRIA'], largura_cm: 18 } },
])

/**
 * Bloco de inversores (string) ou de microinversores: uma entrada por modelo,
 * com a proteção da folha repetida em cada uma (como o portal faz).
 */
function blocoConversores(lista, protecao) {
  if (!lista.length) {
    return { modelos: null, fabricantes: null, protecao_cc_tipo: null, protecao_cc_a: null,
      protecao_ca_tipo: null, protecao_ca_a: null, quantidade: null, potencia_kw: null }
  }
  const rep = (v) => (v ? juntar(lista.map(() => v)) : null)
  const qtd = lista.reduce((s, v) => s + (num(v.quantidade) ?? 0), 0)
  const kw = lista.reduce((s, v) => s + (num(v.quantidade) ?? 0) * (num(v.potencia_kw) ?? 0), 0)
  return {
    modelos: juntar(lista.map((v) => v.modelo ?? '—')),
    fabricantes: juntar(lista.map((v) => v.marca ?? '—')),
    protecao_cc_tipo: rep(protecao.cc_tipo), protecao_cc_a: rep(protecao.cc_a),
    protecao_ca_tipo: rep(protecao.ca_tipo), protecao_ca_a: rep(protecao.ca_a),
    quantidade: qtd || null, potencia_kw: kw ? br(kw) : null,
  }
}

const ROTULOS = {
  tipo_padrao: 'Tipo do padrão', nivel_tensao: 'Nível de tensão (V)', disjuntor_geral: 'Disjuntor geral (A)',
  fator_potencia: 'Fator de potência', ramal_mm2: 'Ramal de ligação (mm²)', potencia_disponibilizada: 'Potência disponibilizada (kW)',
  modelos_modulo: 'Modelo do(s) gerador(es)', fabricante_modulo: 'Fabricante (módulos)', area_m2: 'Área (m²)',
  quantidade_modulos: 'Quantidade de módulos', potencia_modulos: 'Potência total dos módulos (kW)',
  protecao: 'Proteções CC/CA', rt: 'Responsável técnico',
}

/**
 * @param {object} p
 * @param {object} p.folha        retorno de `montarFolha` (blocos com os valores da folha)
 * @param {object} p.composicao   equipamentos NOVOS (modulos[], inversores[])
 * @param {object} [p.composicaoExistente]  ampliação: os já instalados (entram antes, como na folha)
 * @param {string} [p.protocolo]  número da solicitação no portal, se já houver
 * @param {{nome, registro}} [p.rt]
 */
/**
 * Circuito CA (inversor/junção → quadro) pela distância informada no unifilar
 * (2026-12-15). Informativo: não entra em lacunas (o modelo Cosern não o exige).
 */
function blocoCircuitoCA(circuitoCA) {
  const q = circuitoCA?.queda
  if (!q || q.distancia_m === null || q.distancia_m === undefined) return null
  const cabo = q.secao_mm2 ?? num(circuitoCA?.cabo_mm2)
  const avaliada = q.status !== 'nao_avaliada' && Number.isFinite(Number(q.queda_pct))
  return {
    distancia_m: `${br(q.distancia_m, 1)} m`,
    cabo_mm2: cabo !== null && cabo !== undefined ? `${br(cabo)} mm²` : null,
    queda_pct: avaliada ? `${br(q.queda_pct)} %` : 'não avaliada',
    criterio: `limite de projeto ${br(q.limite_pct ?? 3)} % (NBR 5410: máx. 4 % no circuito terminal)`,
    conforme: avaliada ? q.status !== 'excede' : null,
  }
}

export function montarMemorialCosern({ folha, composicao = null, composicaoExistente = null, protocolo = null, rt = null, circuitoCA = null } = {}) {
  const f = (k) => campoDaFolha(folha, k)
  const lacunas = []
  const exigir = (chave, valor) => { if (valor === null || valor === undefined || valor === '') lacunas.push(ROTULOS[chave] ?? chave); return valor ?? null }

  // 1 · Unidade consumidora (bloco "Dados da unidade consumidora" + análise de acesso).
  const fases = f('tipo_conexao')
  const tensao = f('tensao_atendimento')
  const disj = f('disjuntor_entrada_a')
  const ramal = f('ramal_bitola_mm2')
  const uc = {
    tipo_padrao: exigir('tipo_padrao', fases),
    // Modelo Cosern: monofásica "220V"; trifásica "380/220V" (o código do portal é o mesmo para as duas).
    nivel_tensao: exigir('nivel_tensao', /mono/i.test(fases ?? '') ? '220V' : tensao),
    disjuntor_geral: exigir('disjuntor_geral', disj ? `${disj} A` : null),
    fator_potencia: exigir('fator_potencia', f('fator_potencia')),
    ramal_mm2: exigir('ramal_mm2', ramal ? `${ramal} mm²` : null),
    potencia_disponibilizada: exigir('potencia_disponibilizada', f('an_potencia_disponibilizada')),
  }

  // 2 · Geração: existente (ampliação) primeiro, depois o novo — a mesma ordem da folha.
  // Memorial = instalação final: equipamento existente desinstalado não entra.
  const fica = (x) => x?.situacao !== 'desinstalado'
  const modulos = [...(composicaoExistente?.modulos ?? []).filter(fica), ...(composicao?.modulos ?? [])]
  const inversores = [...(composicaoExistente?.inversores ?? []).filter(fica), ...(composicao?.inversores ?? [])]
  const nMod = modulos.reduce((s, m) => s + (num(m.quantidade) ?? 0), 0)
  const kwp = modulos.reduce((s, m) => s + (num(m.quantidade) ?? 0) * (num(m.potencia_w) ?? 0), 0) / 1000
  const area = f('area_modulos_m2')
  const gerador = {
    modelos: exigir('modelos_modulo', juntar(modulos.map((m) => [m.modelo, num(m.potencia_w) ? `${br(m.potencia_w, 0)}W` : null].filter(Boolean).join(' - ')))),
    fabricantes: exigir('fabricante_modulo', juntar(modulos.map((m) => m.marca ?? '—'))),
    area_m2: exigir('area_m2', area ? `${area} m²` : null),
    quantidade: exigir('quantidade_modulos', nMod || null),
    potencia_kw: exigir('potencia_modulos', kwp ? `${br(kwp)} kW` : null),
  }
  const protecao = {
    cc_tipo: f('protecao_cc_tipo'), cc_a: f('protecao_cc_a'),
    ca_tipo: f('protecao_ca_tipo'), ca_a: f('protecao_ca_a'),
  }
  const ehMicro = (v) => String(v?.tipo ?? '').toLowerCase() === 'micro'
  const string = inversores.filter((v) => !ehMicro(v))
  const micros = inversores.filter(ehMicro)
  if (inversores.length && Object.values(protecao).some((x) => !x)) lacunas.push(ROTULOS.protecao)

  const responsavel = rt?.nome ? { nome: rt.nome, registro: rt.registro ?? null } : null
  if (!responsavel) lacunas.push(ROTULOS.rt)

  return {
    modelo: 'cosern_memorial_gd',
    titulo: 'MEMORIAL DESCRITIVO DE GERAÇÃO DISTRIBUÍDA',
    cabecalho: ['COMPANHIA ENERGÉTICA DO RIO GRANDE DO NORTE', 'SUPERINTENDÊNCIA TÉCNICA',
      'DEPARTAMENTO DE PROGRAMAÇÃO E PROCESSOS DE REDE', 'UNIDADE DE PLANEJAMENTO E PROCESSOS DE REDE'],
    numero_solicitacao: protocolo || null,
    uc,
    geracao: {
      instrucao: 'Preencha as tabelas abaixo respeitando a correspondência entre os módulos e os inversores. Por exemplo: se a usina for composta por duas strings, uma conectada a um inversor A e outra a um inversor B, preencha as tabelas fazendo a associação com os números das linhas.',
      gerador,
      inversores: blocoConversores(string, protecao),
      micros: blocoConversores(micros, protecao),
      circuito_ca: blocoCircuitoCA(circuitoCA),
    },
    certificacao: TEXTO_CERTIFICACAO,
    seguranca: TEXTO_SEGURANCA,
    responsavel_tecnico: responsavel,
    lacunas,
    completo: lacunas.length === 0,
  }
}
