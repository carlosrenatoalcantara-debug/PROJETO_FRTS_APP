import { useMemo, useState } from 'react'
import { obterCamposEditaveis } from '@fortesolar/fv-shared/ai/campos-equipamento'
import { useProjeto } from '../../providers/ProjetoProvider'
import EdicaoInversor from '../../../components/equipamentos/EdicaoInversor'
import { avisoDeFase, fasesDoInversor, ligacaoDoMicro } from '../../catalogo'
import { linkEdicaoCatalogo } from '../../../utils/linkEdicaoCatalogo'

/** Corrente em pt-BR (30,69). */
const aBr = (v) => (typeof v === 'number' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : v)
import {
  avaliar, capacidadeDoBloco, capacidadePorMicro, coerenciaComComposicao, configDaComposicao,
  correnteDoBloco, entradaDoBloco, STATUS_ENTRADA, daConfigPersistida, distribuicaoDoBloco, divergenciasDaComposicao, inteiro,
  microsNecessariosNoBloco, modulosAtribuidos, obsolescenciaDaComposicao,
  paraArranjoComMicros, planoDaComposicao, microsExistentesPorFase, politicaDaConfig, procedenciaDaCapacidade, sugestoesDeArranjo, recalcularPelaComposicao,
  reidratarDoCatalogo,
  totalDeMicros, VEREDITO,
} from '../../microinversores'

/** Nome do campo como está no cadastro: o operador procura o rótulo, não a chave. */
const ROTULO = Object.fromEntries(obterCamposEditaveis('inversor').map((c) => [c.key, c.label]))
const ROTULO_MODULO = Object.fromEntries(obterCamposEditaveis('modulo').map((c) => [c.key, c.label]))
const NOME_LACUNA = {
  clima: 'temperaturas do local',
  'modulo.vmpp': `módulo: ${ROTULO_MODULO.vmp}`,
  'modulo.impp': `módulo: ${ROTULO_MODULO.imp}`,
}
/** `modulo.voc` → "módulo: Voc (V)"; `micro.x`/`inversor.x` → rótulo do cadastro. */
function nomeDaLacuna(chave) {
  if (NOME_LACUNA[chave]) return NOME_LACUNA[chave]
  const [origem, campo] = String(chave).split('.')
  return origem === 'modulo' ? `módulo: ${ROTULO_MODULO[campo] ?? campo}` : (ROTULO[campo] ?? campo ?? chave)
}

/** Critérios da entrada CC, na ordem em que o datasheet os declara. */
const CRITERIOS_ENTRADA = [
  ['potencia_modulo', 'Potência do módulo', (c) => [
    c.valor_w, c.min_w === null && c.max_w === null ? null : `faixa ${c.min_w ?? '—'}–${c.max_w ?? '—'}`, 'W']],
  ['tensao_maxima', 'Tensão máxima (Voc no frio)', (c) => [c.valor_v, c.limite_v === null ? null : `máx. ${c.limite_v}`, 'V']],
  ['mppt_max', 'MPPT máximo (Vmpp no frio)', (c) => [c.valor_v, c.limite_v === null ? null : `máx. ${c.limite_v}`, 'V']],
  ['mppt_min', 'MPPT mínimo (Vmpp no calor)', (c) => [c.valor_v, c.limite_v === null ? null : `mín. ${c.limite_v}`, 'V']],
  ['partida_min', 'Partida mínima (Voc no calor)', (c) => [c.valor_v, c.limite_v === null ? null : `mín. ${c.limite_v}`, 'V']],
  ['partida_max', 'Partida máxima (Voc no frio)', (c) => [c.valor_v, c.limite_v === null ? null : `máx. ${c.limite_v}`, 'V']],
]
const COR_CRITERIO = {
  [STATUS_ENTRADA.OK]: 'text-emerald-700',
  [STATUS_ENTRADA.ATENCAO]: 'text-amber-700',
  [STATUS_ENTRADA.INCOMPATIVEL]: 'text-red-700',
  [STATUS_ENTRADA.NAO_AVALIADO]: 'text-brand-muted',
}
const SUFIXO_CRITERIO = {
  [STATUS_ENTRADA.OK]: '', [STATUS_ENTRADA.ATENCAO]: ' — atenção',
  [STATUS_ENTRADA.INCOMPATIVEL]: ' — INCOMPATÍVEL', [STATUS_ENTRADA.NAO_AVALIADO]: ' — não avaliado',
}

const comRotulos = (texto) => texto.replace(/`(\w+)`/g, (m, chave) => (ROTULO[chave] ? `“${ROTULO[chave]}”` : m))

/** Como cada procedência de capacidade se apresenta — Sprint E2, §2 e §10. */
const PROCEDENCIA = {
  ssot: { texto: 'do catálogo', classe: 'text-emerald-700' },
  manual: {
    texto: 'informado manualmente — o catálogo não declara',
    classe: 'text-amber-700',
  },
  ajustado: {
    texto: 'ajustado pelo operador sobre o valor do catálogo',
    classe: 'text-amber-700',
  },
}

/**
 * EtapaMicroinversores — topologia de micro — FV-DOM-031.
 *
 * Irmã da `EtapaMppt`, não uma variação dela. O micro não tem MPPT nem string
 * (decisão 5): tem entradas, e cada entrada recebe módulos. Forçar os dois
 * modelos na mesma tela foi exatamente o defeito que a auditoria encontrou —
 * um Hoymiles de 4 entradas aparecia como "4 MPPTs" pedindo módulos em série.
 *
 * ── O que esta tela decide e o que ela não decide ────────────────────────────
 * O operador informa quantos módulos vão para cada MODELO de micro. Quantidade
 * de micros vem da composição (FV-UX-029, decisão 8); envelope vem do catálogo.
 * A distribuição entre as unidades de um mesmo modelo é determinística — encher
 * e sobrar no último — e é mostrada, não escondida.
 *
 * Nenhuma fórmula elétrica vive aqui: o veredito é de
 * `@fortesolar/fv-shared/engenharia/microinversores`, via `avaliar()`.
 *
 * ── Reprovar é resultado válido (decisão 6) ──────────────────────────────────
 * Configuração fora dos limites do fabricante (tensão, MPPT, partida, corrente,
 * entradas) NÃO é ajustada em silêncio. É reprovada, com o valor e o limite. Salvar continua permitido — o projeto é do projetista; o que não se
 * faz é fingir que passou.
 *
 * ── Sprint E — o nível acima do micro ────────────────────────────────────────
 * Micro 1..N deixaram de ser uma caixa genérica: cada unidade é identificada, e
 * acima delas aparecem os ARRANJOS (ramais CA) e as FASES. Nada disso é decidido
 * aqui — `planoDoBloco` delega ao motor canônico, que aplica a regra do
 * fabricante do modelo selecionado e reparte os ramais entre L1/L2/L3.
 *
 * Sem regra declarada (nem no catálogo, nem na tabela do fabricante) NÃO há
 * arranjos: a lacuna é dita e a tela para ali. Uma distribuição de aparência
 * válida sobre um limite inventado seria pior do que a ausência dela.
 */
export default function EtapaMicroinversores({ catalogoInversores, arranjoPrincipal, totalModulos, potenciaModuloW, fases = null, iscModuloA = null, imppModuloA = null, moduloEletrico = null, clima = null, aoAtualizarCatalogo = null }) {
  const { projeto, acoes } = useProjeto()

  const [config, setConfig] = useState(null)
  // Arranjos escolhidos na tela; `null` = os da topologia salva, ou os recomendados.
  const [politicaEscolhida, setPolitica] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [erroSalvar, setErroSalvar] = useState(null)
  const [salvo, setSalvo] = useState(false)
  // Equipamento com o cadastro aberto para correção, nesta mesma página.
  const [corrigindo, setCorrigindo] = useState(null)

  const persistida = useMemo(
    () => daConfigPersistida(arranjoPrincipal?.configuracao_eletrica?.micros, catalogoInversores),
    [arranjoPrincipal, catalogoInversores])

  const inicial = useMemo(
    () => configDaComposicao(arranjoPrincipal?.inversores, catalogoInversores, totalModulos),
    [arranjoPrincipal, catalogoInversores, totalModulos])

  /**
   * `config === null` significa "o operador ainda não editou" — a tela mostra o
   * que veio do projeto. NÃO há efeito que copie o inicial para o estado: a
   * primeira versão fazia isso e travava uma lista VAZIA quando o catálogo ainda
   * não tinha chegado, porque o efeito só rodava uma vez. Derivar em vez de
   * copiar elimina a janela inteira.
   */
  const editado = useMemo(() => config && reidratarDoCatalogo(config, catalogoInversores), [config, catalogoInversores])
  const atual = editado ?? persistida ?? inicial
  const politica = politicaEscolhida ?? politicaDaConfig(persistida, fases)
  // Ampliação: micros do sistema EXISTENTE já ocupam fases — o novo equilibra o TOTAL.
  const cargaExistente = useMemo(() => microsExistentesPorFase(projeto?.arranjos), [projeto])
  const alterado = config !== null || politicaEscolhida !== null

  const veredito = useMemo(
    () => avaliar(atual, potenciaModuloW, totalModulos),
    [atual, potenciaModuloW, totalModulos])

  function mudar(i, campo, valor) {
    // `atual` é o estado editado OU o do projeto — a primeira edição copia.
    const copia = atual.map((b) => ({ ...b }))
    copia[i][campo] = inteiro(valor)
    setConfig(copia)
    setSalvo(false)
  }

  async function salvar() {
    setSalvando(true)
    setErroSalvar(null)
    try {
      const outros = (projeto?.arranjos ?? []).filter((a) => a !== arranjoPrincipal)
      const lista = [...outros, paraArranjoComMicros(arranjoPrincipal, atual, fases, politica, cargaExistente)]
      await acoes.salvarEtapa('arranjos', { lista })
      setConfig(null)
      setPolitica(null)
      setSalvo(true)
    } catch (e) {
      setErroSalvar(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setSalvando(false)
    }
  }

  // Sprint E2 — um plano para a composição inteira, e a obsolescência medida
  // contra ele. Calculados uma vez por render, não por bloco.
  const composicao = useMemo(() => planoDaComposicao(atual, fases, politica, cargaExistente), [atual, fases, politica, cargaExistente])
  const obsolescencias = useMemo(() => obsolescenciaDaComposicao(atual, fases, politica, cargaExistente), [atual, fases, politica, cargaExistente])
  const sugestoes = useMemo(() => sugestoesDeArranjo(atual, fases, cargaExistente), [atual, fases, cargaExistente])
  // Todos os modelos: um fase-neutro não pode esconder outro que pede adequação.
  const tipoLigacao = projeto?.fatura_extracao?.tipo_ligacao
  const equipamentos = atual
    .map((b) => (catalogoInversores ?? []).find((e) => String(e._id) === String(b.equipamento_id)))
    .filter(Boolean)
  const ligacaoNormal = equipamentos.map((e) => ligacaoDoMicro(tipoLigacao, e)).find(Boolean) ?? null
  const avisoFase = equipamentos.filter((e) => !ligacaoDoMicro(tipoLigacao, e))
    .map((e) => avisoDeFase(tipoLigacao, fasesDoInversor(e))).find(Boolean) ?? null

  // Uma avaliação elétrica por bloco: a mesma que a tela mostra decide a conclusão.
  const avaliacoes = atual.map((b, i) => {
    const plano = composicao.por_modelo[i] ?? null
    return {
      entrada: entradaDoBloco(b, catalogoInversores, moduloEletrico, clima),
      corrente: plano ? correnteDoBloco(b, { isc: iscModuloA, impp: imppModuloA }, plano) : null,
    }
  })
  const reprovado = avaliacoes.some((a) => a.entrada.status === STATUS_ENTRADA.INCOMPATIVEL
    || a.corrente?.entrada?.veredito === VEREDITO.EXCEDIDA)
  const semDado = [...new Set(avaliacoes.flatMap((a, i) => [
    ...a.entrada.lacunas, ...(a.corrente?.entrada?.lacunas ?? []),
    ...(veredito.por_modelo[i]?.lacunas ?? []).map((k) => `micro.${k}`),
  ]).map(nomeDaLacuna))]

  const coerencia = coerenciaComComposicao(atual, arranjoPrincipal?.inversores)
  const atribuidos = modulosAtribuidos(atual)
  const faltam = totalModulos === null ? null : totalModulos - atribuidos

  // A topologia SALVA prevalece na tela; se a composição mudou depois, isso é
  // dito no topo e o recálculo é um clique — nunca uma troca silenciosa.
  const divergencias = persistida && !alterado
    ? divergenciasDaComposicao(persistida, arranjoPrincipal?.inversores, totalModulos) : []

  function recalcular() {
    setConfig(recalcularPelaComposicao(
      atual, arranjoPrincipal?.inversores, catalogoInversores, totalModulos))
    setSalvo(false)
  }

  // Abre o cadastro DESTE modelo aqui mesmo: corrigir não pode custar as edições
  // não salvas, e aba nova pode ser bloqueada pelo navegador. Ctrl+clique usa o link.
  const linkCadastro = (bloco) => {
    const equipamento = (catalogoInversores ?? []).find((e) => String(e._id) === String(bloco?.equipamento_id)) ?? null
    return (
      <a
        href={linkEdicaoCatalogo({ tipo: 'micro', id: bloco?.equipamento_id }) ?? '/equipamentos/inversores'}
        target="_blank" rel="noopener noreferrer"
        onClick={(e) => {
          if (!equipamento || !aoAtualizarCatalogo || e.ctrlKey || e.metaKey || e.shiftKey) return
          e.preventDefault()
          setCorrigindo(equipamento)
        }}
        className="underline hover:text-brand-ink"
      >
        Corrigir no cadastro
      </a>
    )
  }

  const campo = (valor, aoMudar, rotulo, editavel = true) => (
    <input
      aria-label={rotulo} type="number" min="1" step="1" readOnly={!editavel}
      value={valor === null || valor === undefined ? '' : String(valor)}
      onChange={(e) => aoMudar(e.target.value)}
      className={`w-20 rounded border px-2 py-1 text-sm ${
        editavel ? 'border-brand-line' : 'border-brand-line bg-brand-cream text-brand-muted'}`}
    />
  )

  return (
    <section className="mx-auto max-w-3xl p-6">
      <h2 className="text-lg font-semibold text-brand-ink">Topologia — microinversores</h2>
      <p className="mt-1 text-sm text-brand-muted">
        Microinversor não tem MPPT nem string: tem entradas, e cada entrada
        recebe módulos. Informe quantos módulos vão para cada modelo.
      </p>

      {atual.length === 0 && (
        <p className="mt-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Nenhum microinversor na composição. Selecione-os na etapa Equipamentos.
        </p>
      )}

      {divergencias.length > 0 && inicial.length > 0 && (
        <div role="alert" aria-label="Topologia desatualizada"
          className="mt-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800"
        >
          <p>A topologia salva não corresponde mais à composição: {divergencias.join('; ')}.</p>
          <button
            type="button" onClick={recalcular}
            className="mt-2 rounded bg-amber-700 px-3 py-1 text-xs font-medium text-white hover:bg-amber-800"
          >
            Recalcular pela composição
          </button>
          <span className="ml-2 text-xs">Nada é gravado até salvar.</span>
        </div>
      )}

      {/* ── Um bloco por MODELO ───────────────────────────────────────────── */}
      {atual.map((b, i) => {
        const distribuicao = distribuicaoDoBloco(b)
        const capacidade = capacidadeDoBloco(b)
        const porMicro = capacidadePorMicro(b)
        const necessarios = microsNecessariosNoBloco(b)
        const r = veredito.por_modelo[i] ?? null
        // Sprint E2 — o plano é o da COMPOSIÇÃO: as fases de um modelo dependem
        // dos arranjos dos outros. Ver `planejarComposicaoMicro`.
        const plano = composicao.por_modelo[i] ?? null
        const obsoleto = obsolescencias[i] ?? { obsoleto: false, motivos: [] }
        const corrente = avaliacoes[i].corrente
        const entrada = avaliacoes[i].entrada
        const proc = procedenciaDaCapacidade(b)
        return (
          <article key={b.equipamento_id ?? i} className="mt-4 rounded border border-brand-line bg-white p-4">
            <header className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-brand-ink">
                {[b.marca, b.modelo].filter(Boolean).join(' ') || '—'}
              </h3>
              <span className="text-xs text-brand-muted">
                {b._potencia_kw === null ? 'potência não declarada' : `${b._potencia_kw} kW CA`}
                {b._oversizing_max === null ? '' : ` · CC/CA máx. ${b._oversizing_max}×`}
              </span>
            </header>

            <div className="mt-3 flex flex-wrap items-end gap-4 text-sm">
              <label>
                <span className="block text-brand-muted">Microinversores</span>
                {campo(b.quantidade, (v) => mudar(i, 'quantidade', v), `Quantidade de microinversores ${i + 1}`)}
              </label>
              <label>
                <span className="block text-brand-muted">Entradas por micro</span>
                {campo(b.entradas_por_micro, (v) => mudar(i, 'entradas_por_micro', v), `Entradas por micro ${i + 1}`)}
              </label>
              <label>
                <span className="block text-brand-muted">Módulos por entrada</span>
                {campo(b.modulos_por_entrada, (v) => mudar(i, 'modulos_por_entrada', v), `Módulos por entrada ${i + 1}`)}
              </label>
              <label>
                <span className="block text-brand-muted">Módulos neste modelo</span>
                {campo(b.modulos, (v) => mudar(i, 'modulos', v), `Módulos do modelo ${i + 1}`)}
              </label>
            </div>

            {/* ── Cadastro inconsistente (Sprint E3, §3 e §9) ───────────────── */}
            {(b._conflitos ?? []).filter((c) => c.tipo !== 'so_em_specs_canonicas').length > 0 && (
              <div
                role="alert" aria-label={`Cadastro inconsistente ${i + 1}`}
                className="mt-2 rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                <p className="font-medium">Cadastro inconsistente — revisão necessária.</p>
                {b._conflitos
                  .filter((c) => c.tipo !== 'so_em_specs_canonicas')
                  .map((c) => <p key={c.campo + c.tipo} className="mt-1">{c.mensagem}</p>)}
                <p className="mt-1">
                  Enquanto o conflito existir, nenhum dos valores é usado no cálculo —
                  escolher um deles em silêncio esconderia o problema.
                </p>
                <p className="mt-1">{linkCadastro(b)}</p>
              </div>
            )}
            {(b._conflitos ?? []).filter((c) => c.tipo === 'so_em_specs_canonicas').length > 0 && (
              <div
                aria-label={`Dado fora do alcance ${i + 1}`}
                className="mt-2 rounded border border-brand-line bg-brand-cream px-3 py-2 text-xs text-brand-muted"
              >
                {b._conflitos
                  .filter((c) => c.tipo === 'so_em_specs_canonicas')
                  .map((c) => <p key={c.campo}>{c.mensagem}</p>)}
              </div>
            )}

            {/* ── Procedência da capacidade (Sprint E2, §2) ─────────────────── */}
            <p
              aria-label={`Procedência da capacidade ${i + 1}`}
              className={`mt-2 text-xs ${proc === null ? 'text-amber-700' : PROCEDENCIA[proc].classe}`}
            >
              {proc === null
                ? 'Capacidade não determinada — faltam entradas / módulos por entrada. '
                  + 'Nenhuma capacidade é assumida e a distribuição automática não roda.'
                : proc === 'ssot'
                  ? `Capacidade ${porMicro} módulo(s) por micro — calculada pelo SSOT.`
                  : `Capacidade ${porMicro} módulo(s) por micro — ${PROCEDENCIA[proc].texto}.`}
              {/* Lacuna do catálogo tem ação: o conserto definitivo é no cadastro. */}
              {(proc === null || proc === 'manual') && <> {linkCadastro(b)}</>}
            </p>

            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-brand-muted sm:grid-cols-3">
              <div><dt className="inline text-brand-muted">Capacidade total: </dt>
                <dd className="inline">{capacidade === null ? '—' : `${capacidade} módulos`}</dd></div>
              <div><dt className="inline text-brand-muted">Micros necessários: </dt>
                <dd className="inline">{necessarios === null ? '—' : necessarios}</dd></div>
              <div><dt className="inline text-brand-muted">CC/CA no mais carregado: </dt>
                <dd className="inline">
                  {r?.resumo?.oversizing_mais_carregado === null || r?.resumo?.oversizing_mais_carregado === undefined
                    ? '—' : `${r.resumo.oversizing_mais_carregado.toFixed(2)}×`}
                </dd></div>
            </dl>

            {necessarios !== null && inteiro(b.quantidade) !== necessarios && (
              <p className="mt-2 text-xs text-brand-muted">
                <button
                  type="button" onClick={() => mudar(i, 'quantidade', necessarios)}
                  className="rounded border border-brand-line px-2 py-1 hover:bg-brand-cream"
                >
                  Usar {necessarios} microinversor(es)
                </button>
                <span className="ml-2 text-brand-muted">
                  é o que os {b.modulos ?? '—'} módulo(s) ocupam nesta capacidade.
                </span>
              </p>
            )}

            {/* Módulos da composição ainda sem micro: ação explícita, nunca
                preenchimento silencioso. Só é oferecida com capacidade definida
                e limitada ao que cabe neste modelo. */}
            {(() => {
              const cabem = capacidade === null || faltam === null || faltam <= 0
                ? 0 : Math.min(faltam, capacidade - (inteiro(b.modulos) ?? 0))
              if (cabem <= 0) return null
              return (
                <p className="mt-2 text-xs text-brand-muted">
                  <button
                    type="button"
                    onClick={() => mudar(i, 'modulos', (inteiro(b.modulos) ?? 0) + cabem)}
                    className="rounded border border-brand-line px-2 py-1 hover:bg-brand-cream"
                  >
                    Atribuir {cabem} módulo(s) a este modelo
                  </button>
                  <span className="ml-2 text-brand-muted">
                    {cabem === faltam
                      ? 'são os módulos da composição ainda sem microinversor.'
                      : `cabem ${cabem} dos ${faltam} ainda sem microinversor.`}
                  </span>
                </p>
              )
            })()}

            {/* ── Micro 1..N — identificação explícita (Sprint E, §3) ──────── */}
            {distribuicao && plano && (
              <div className="mt-3">
                <p className="text-xs font-medium text-brand-muted">Microinversores</p>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {distribuicao.map((mods, k) => {
                    const entradas = plano.entradas_por_micro_usadas?.[k] ?? null
                    const arranjoDoMicro = (plano.arranjos ?? []).find((a) => a.micros.includes(k + 1)) ?? null
                    return (
                      <li
                        key={k}
                        aria-label={`Micro ${k + 1}`}
                        className="rounded border border-brand-line bg-brand-cream px-2 py-1 text-xs text-brand-ink"
                      >
                        <span className="font-medium">Micro {k + 1}</span>
                        <span className="text-brand-muted"> · {mods} módulo(s)</span>
                        {entradas && <span className="text-brand-muted"> · entradas {entradas.join('/')}</span>}
                        {arranjoDoMicro && (
                          <span className="text-brand-muted">
                            {' '}· Arranjo {arranjoDoMicro.indice}
                            {arranjoDoMicro.fase ? ` · ${arranjoDoMicro.fase}` : ''}
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {/* ── Arranjos (ramais CA) e a regra que os formou ─────────────── */}
            <div className="mt-3">
              <p className="text-xs font-medium text-brand-muted">Arranjos</p>
              {!plano || plano.arranjos === null ? (
                <p className="mt-1 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Regra de arranjo não declarada no SSOT — limite de microinversores por ramal ausente
                  {b._fabricante ? ` para ${b._fabricante}` : ''} — nem no catálogo deste
                  modelo, nem como regra de fabricante. Nenhum agrupamento foi proposto:
                  a regra de outro fabricante não se aplica aqui. {linkCadastro(b)}.
                </p>
              ) : (
                <>
                  <ul className="mt-1 flex flex-wrap gap-2">
                    {plano.arranjos.map((a) => (
                      <li
                        key={a.indice}
                        aria-label={`Arranjo ${a.indice}`}
                        className="rounded border border-brand-line bg-white px-2 py-1 text-xs text-brand-ink"
                      >
                        <span className="font-medium">Arranjo {a.indice}</span>
                        <span className="text-brand-muted">
                          {' '}· {a.micros.length} micro(s) ({a.micros.map((n) => `Micro ${n}`).join(', ')})
                        </span>
                        {a.modulos !== null && <span className="text-brand-muted"> · {a.modulos} módulo(s)</span>}
                        {a.fase && <span className="font-medium text-brand-ink"> · {a.fase}</span>}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-brand-muted">
                    Máximo de {plano.regra.max_por_cabo_tronco} microinversor(es) por
                    arranjo — {plano.regra.fonte === 'catalogo'
                      ? 'declarado no catálogo deste modelo'
                      : `regra do fabricante ${plano.regra.fabricante}`}.
                    {plano.regra.procedencia ? ` ${plano.regra.procedencia}` : ''}
                  </p>
                </>
              )}
            </div>

            {/* ── Módulo × entrada: o que o datasheet do micro limita ─────────── */}
            <div className="mt-3" aria-label={`Entrada CC ${i + 1}`}>
              <p className="text-xs font-medium text-brand-muted">Entrada CC — módulo × micro</p>
              <dl className="mt-1 space-y-1 text-xs">
                {CRITERIOS_ENTRADA.map(([chave, titulo, partes]) => {
                  const c = entrada.criterios[chave]
                  const [valor, limite, un] = partes(c)
                  return (
                    <div key={chave}>
                      <dt className="inline text-brand-muted">{titulo}: </dt>
                      <dd className={`inline ${COR_CRITERIO[c.status]}`}>
                        {valor === null || valor === undefined ? 'sem valor' : `${valor} ${un}`}
                        {limite === null ? ' · limite não cadastrado' : ` · ${limite} ${un}`}
                        {SUFIXO_CRITERIO[c.status]}
                      </dd>
                    </div>
                  )
                })}
              </dl>
            </div>

            {/* ── Corrente (Sprint E2, §3) — motor separado, veredito próprio ── */}
            <div className="mt-3" aria-label={`Corrente ${i + 1}`}>
              <p className="text-xs font-medium text-brand-muted">Corrente</p>
              {!corrente ? (
                <p className="mt-1 text-xs text-brand-muted">
                  Sem plano de arranjos, não há corrente de ramal a informar.
                </p>
              ) : (
                <dl className="mt-1 space-y-1 text-xs">
                  {/* Operação e curto-circuito são critérios DIFERENTES, com
                      pesos diferentes: um adverte, o outro impede. */}
                  <div aria-label={`Corrente de operação ${i + 1}`}>
                    <dt className="inline text-brand-muted">Corrente de operação (Impp): </dt>
                    <dd className={`inline ${
                      corrente.entrada.operacao.status === VEREDITO.ATENCAO ? 'text-amber-700'
                        : corrente.entrada.operacao.status === VEREDITO.OK ? 'text-emerald-700'
                          : 'text-brand-muted'}`}
                    >
                      {corrente.entrada.operacao.corrente_a === null
                        ? 'não avaliada'
                        : `${aBr(corrente.entrada.operacao.corrente_a)} A`}
                      {corrente.entrada.operacao.limite_a === null
                        ? ' · limite de trabalho não cadastrado'
                        : ` · limite de trabalho ${corrente.entrada.operacao.limite_a} A`}
                      {corrente.entrada.operacao.motivo ? ` — ${corrente.entrada.operacao.motivo}` : ''}
                    </dd>
                  </div>
                  <div aria-label={`Corrente de curto-circuito ${i + 1}`}>
                    <dt className="inline text-brand-muted">Corrente de curto-circuito (Isc): </dt>
                    <dd className={`inline ${
                      corrente.entrada.curto_circuito.status === VEREDITO.EXCEDIDA ? 'text-red-700'
                        : corrente.entrada.curto_circuito.status === VEREDITO.OK ? 'text-emerald-700'
                          : 'text-brand-muted'}`}
                    >
                      {corrente.entrada.curto_circuito.corrente_a === null
                        ? 'não avaliada'
                        : `${aBr(corrente.entrada.curto_circuito.corrente_a)} A`}
                      {corrente.entrada.curto_circuito.limite_a === null
                        ? ' · limite de curto não cadastrado'
                        : ` · limite ${corrente.entrada.curto_circuito.limite_a} A`}
                      {corrente.entrada.curto_circuito.motivo ? ` — ${corrente.entrada.curto_circuito.motivo}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-brand-muted">Corrente de projeto (NBR 16690 §5.2): </dt>
                    <dd className="inline text-brand-muted">
                      {corrente.entrada.projeto_normativa.corrente_a === null
                        ? 'não calculada'
                        : `${aBr(corrente.entrada.projeto_normativa.corrente_a)} A = Isc × ` +
                          `${corrente.entrada.projeto_normativa.fator}`}
                      {corrente.entrada.projeto_normativa.acima_do_trabalho
                        ? ' · acima da corrente de trabalho — dimensiona cabo e proteção, '
                          + 'não decide compatibilidade'
                        : ''}
                    </dd>
                  </div>
                  {/* Com divisão entre fases, saída e ramais aparecem só no quadro Fases. */}
                  {sugestoes.length === 0 && (<>
                    <div>
                      <dt className="inline text-brand-muted">Saída CA de cada micro: </dt>
                      <dd className="inline text-brand-ink">
                        {corrente.micro.corrente_a === null
                          ? `não avaliada — ${corrente.micro.motivo}`
                          : `${aBr(corrente.micro.corrente_a)} A`}
                      </dd>
                    </div>
                    {(corrente.ramais ?? []).map((ra) => (
                      <div key={ra.arranjo}>
                        <dt className="inline text-brand-muted">Ramal do arranjo {ra.arranjo}: </dt>
                        <dd className="inline text-amber-700">
                          {ra.corrente_a === null
                            ? 'não avaliada — limite do ramal não cadastrado'
                            : `${aBr(ra.corrente_a)} A (${ra.micros} micros) — ` +
                              'não avaliada: limite do ramal não cadastrado'}
                        </dd>
                      </div>
                    ))}
                  </>)}
                </dl>
              )}
            </div>

            {obsoleto.obsoleto && (
              <p role="alert" className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                O agrupamento salvo não descreve mais esta configuração: {obsoleto.motivos.join('; ')}.
                A tela mostra o plano recalculado — salve para substituir o que está gravado.
              </p>
            )}

            {(plano?.avisos ?? []).map((m) => (
              <p key={m} className="mt-2 text-xs text-brand-muted">{m}</p>
            ))}

            {r?.lacunas?.length > 0 && (
              <p className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                O catálogo não declara: {r.lacunas.map((k) => ROTULO[k] ?? k).join(', ')}. Nenhum valor foi assumido. {linkCadastro(b)}.
              </p>
            )}
            {r?.bloqueios?.map((m) => (
              <p key={m} role="alert" className="mt-2 rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
                {m}
              </p>
            ))}
            {r?.avisos?.map((m) => (
              <p key={m} className="mt-2 rounded border border-brand-line bg-brand-cream px-3 py-2 text-xs text-brand-muted">
                {comRotulos(m)}
              </p>
            ))}
          </article>
        )
      })}

      {/* ── Fases da COMPOSIÇÃO (Sprint E2, §5 e §6) ──────────────────────── */}
      {atual.length > 0 && (
        <section className="mt-6 rounded border border-brand-line bg-white p-4" aria-label="Fases da composição">
          <h3 className="text-sm font-semibold text-brand-ink">Fases</h3>
          <p className="mt-1 text-xs text-brand-muted">
            O balanceamento olha os arranjos de <strong>todos</strong> os modelos de uma vez.
            Repartir cada modelo em separado empilharia todos em L1 e cada um se
            declararia equilibrado.
          </p>

          {ligacaoNormal && <p className="mt-2 text-xs text-brand-muted">{ligacaoNormal}</p>}
          {avisoFase && (
            <p className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              ⚠ {avisoFase}
            </p>
          )}

          {!composicao.fases ? (
            <p className="mt-2 text-xs text-amber-700">
              Fases da instalação não informadas — etapa Projeto.
            </p>
          ) : composicao.fases.fases === null && composicao.fases.n > 1 ? (
            <p className="mt-2 text-xs text-amber-700">
              Instalação com {composicao.fases.n} fases vivas ({composicao.fases.rotulo}): ainda sem
              divisão entre elas, porque nenhum modelo tem limite de microinversores por ramal
              declarado.
            </p>
          ) : composicao.fases.fases === null ? (
            <p className="mt-2 text-xs text-brand-muted">
              {composicao.fases.rotulo}: uma única fase viva. Não há balanceamento a
              definir e nenhum foi fabricado.
            </p>
          ) : (
            <>
              <ul className="mt-2 flex flex-wrap gap-2">
                {composicao.fases.fases.map((f) => (
                  <li
                    key={f}
                    aria-label={`Fase ${f}`}
                    className={`rounded border px-2 py-1 text-xs ${
                      composicao.fases.por_fase[f] === 0
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : 'border-brand-line bg-white text-brand-ink'}`}
                  >
                    <span className="font-medium">{f}</span>
                    <span> · {composicao.fases.por_fase[f]} micro(s)</span>
                  </li>
                ))}
              </ul>
              <p className={`mt-2 text-xs ${composicao.fases.equilibrado ? 'text-emerald-700' : 'text-amber-700'}`}>
                {composicao.fases.equilibrado
                  ? `${composicao.fases.rotulo}: fases equilibradas.`
                  : `${composicao.fases.rotulo}: diferença de ${composicao.fases.desequilibrio} microinversor(es) entre a fase mais e a menos carregada.`}
              </p>
              {composicao.fases.fases_sem_arranjo?.length > 0 && (
                <p role="alert" aria-label="Fase sem arranjo"
                  className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {composicao.fases.fases_sem_arranjo.join(' e ')} sem nenhum
                  microinversor. São {composicao.total_arranjos} arranjo(s) para{' '}
                  {composicao.fases.n} fases, pela política <strong>{composicao.politica.rotulo}</strong>:
                  {' '}{composicao.politica.descricao}
                </p>
              )}
            </>
          )}

          {/* ── Sugestões: a escolha é do projetista e só grava ao salvar ── */}
          {sugestoes.length > 0 && (
            <fieldset className="mt-3" aria-label="Arranjos sugeridos">
              <legend className="text-xs font-medium text-brand-muted">Arranjos sugeridos</legend>
              {sugestoes.map((o, i) => (
                <label
                  key={o.politica.id}
                  className={`mt-2 flex gap-2 rounded border px-3 py-2 text-xs text-brand-ink ${
                    o.limite_declarado && o.politica.id === politica ? 'border-slate-900' : 'border-brand-line'}`}
                >
                  {o.limite_declarado && (
                    <input
                      type="radio" name="arranjos-sugeridos" className="mt-0.5"
                      aria-label={`Opção ${i + 1}: ${o.politica.rotulo}`}
                      checked={sugestoes.length === 1 || o.politica.id === politica}
                      onChange={() => { setPolitica(o.politica.id); setSalvo(false) }}
                    />
                  )}
                  <span>
                    <span className="font-medium">
                      Opção {i + 1}{i === 0 && o.limite_declarado ? ' (recomendada)' : ''} — {o.politica.rotulo}
                    </span>
                    {o.ramais.map((r, k) => (
                      <span key={k} className="block">
                        {r.fase}: {r.micros} {r.micros === 1 ? 'micro' : 'micros'}
                        {atual.length > 1 && r.rotulo ? ` ${r.rotulo}` : ''}
                        {r.corrente_a === null
                          ? ' · corrente de saída não cadastrada'
                          : ` · ${aBr(r.corrente_a)} A · ${r.cabo_mm2 === null ? 'cabo acima da tabela' : `cabo ${r.cabo_mm2} mm² · disjuntor ${r.disjuntor_a} A`}`}
                      </span>
                    ))}
                    {o.juncao && (
                      <span className="block text-brand-muted" data-testid="juncao-ramais">
                        Junção dos {o.ramais.length} ramais → circuito único até o quadro
                        {composicao?.fases?.n === 1 ? '' : ' (fase mais carregada)'}: {aBr(o.juncao.corrente_a)} A
                        {o.juncao.cabo_mm2 === null ? ' · cabo acima da tabela'
                          : ` · cabo ${o.juncao.cabo_mm2} mm²${o.juncao.disjuntor_a ? ` · disjuntor ${o.juncao.disjuntor_a} A` : ''}`}
                      </span>
                    )}
                    {o.fases?.fases_sem_arranjo?.length > 0 && (
                      <span className="block text-amber-700">{o.fases.fases_sem_arranjo.join(' e ')} sem micro</span>
                    )}
                  </span>
                </label>
              ))}
              <p className="mt-1 text-xs text-brand-muted">
                Cabo e disjuntor mínimos por aquecimento e coordenação (NBR 5410, eletroduto aparente B1: corrente + 5 % ≤ disjuntor ≤ cabo); confira queda de tensão e agrupamento.
              </p>
              {!sugestoes[0].limite_declarado && (
                <p className="mt-1 text-xs text-amber-700">
                  Referência: falta o máximo de micros por arranjo no cadastro para confirmar e aplicar.
                  {' '}{linkCadastro(atual.find((b) => !b._max_por_cabo_tronco) ?? atual[0])}.
                </p>
              )}
            </fieldset>
          )}

          {!composicao.homogenea && (
            <p className="mt-2 rounded border border-brand-line bg-brand-cream px-3 py-2 text-xs text-brand-muted">
              Composição com modelos diferentes: capacidade e regra de arranjo são
              avaliadas por modelo, nunca uniformizadas.
            </p>
          )}
          {composicao.avisos.map((m) => (
            <p key={m} className="mt-2 text-xs text-brand-muted">{m}</p>
          ))}
        </section>
      )}

      {/* ── Fechamento com a composição ───────────────────────────────────── */}
      <dl className="mt-6 divide-y divide-brand-line rounded border border-brand-line bg-white text-sm">
        {[
          ['Microinversores', `${totalDeMicros(atual)} un.`],
          ['Módulos atribuídos', `${atribuidos} de ${totalModulos === null ? '—' : totalModulos}`],
          ['Potência CA', veredito.resumo.potencia_ca_kw ? `${veredito.resumo.potencia_ca_kw} kW` : '—'],
        ].map(([k, v]) => (
          <div key={k} className="flex gap-2 px-4 py-2">
            <dt className="w-52 shrink-0 text-brand-muted">{k}</dt>
            <dd className="text-brand-ink">{v}</dd>
          </div>
        ))}
      </dl>

      {faltam !== null && faltam !== 0 && (
        <p className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {faltam > 0
            ? `${faltam} módulo(s) ainda não atribuído(s) a nenhum microinversor.`
            : `${-faltam} módulo(s) a mais do que a composição tem.`}
        </p>
      )}

      {coerencia.map((c) => (
        <p key={c.rotulo} className="mt-3 rounded border border-brand-line bg-brand-cream px-3 py-2 text-xs text-brand-muted">
          {c.rotulo}: a topologia usa {c.naTopologia} microinversor(es) e a
          composição tem {c.previsto}. A composição é a fonte da opção — ajuste
          uma das duas na etapa Equipamentos ou aqui.
        </p>
      ))}

      {veredito.bloqueios.map((m) => (
        <p key={m} role="alert" className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
          {m}
        </p>
      ))}

      {veredito.valido && atual.length > 0 && (
        <p
          role={reprovado ? 'alert' : undefined}
          className={`mt-3 text-xs ${reprovado ? 'text-red-700' : semDado.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}
        >
          {reprovado
            ? 'Módulo incompatível com a entrada do micro — veja os itens em vermelho.'
            : semDado.length > 0
              ? `Nenhuma reprovação, mas não é aprovação elétrica: falta ${semDado.join(', ')}.`
              : 'Entradas compatíveis com os limites declarados pelo fabricante.'}
        </p>
      )}
      {corrigindo && (
        <EdicaoInversor
          inversor={corrigindo} onClose={() => setCorrigindo(null)}
          onSalvar={() => { setCorrigindo(null); aoAtualizarCatalogo() }}
        />
      )}

      {erroSalvar && <p role="alert" className="mt-3 text-xs text-red-600">{erroSalvar}</p>}
      {salvo && !alterado && <p className="mt-3 text-xs text-emerald-700">Topologia salva.</p>}

      <div className="mt-4 flex items-center gap-2">
        <button
          type="button" onClick={salvar} disabled={salvando || atual.length === 0}
          className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-forest disabled:bg-brand-muted"
        >
          {salvando ? 'Salvando…' : 'Salvar topologia'}
        </button>
        {alterado && !salvando && (
          <button
            type="button" onClick={() => { setConfig(null); setPolitica(null); setErroSalvar(null) }}
            className="rounded border border-brand-line px-3 py-1.5 text-sm text-brand-ink hover:bg-brand-cream"
          >
            Descartar alterações
          </button>
        )}
      </div>
      {!veredito.valido && atual.length > 0 && (
        <p className="mt-2 text-xs text-brand-muted">
          Salvar é permitido mesmo com reprovação — o registro é do projetista.
          O que não acontece é a reprovação sumir.
        </p>
      )}
    </section>
  )
}
