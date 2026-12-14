/**
 * E7Equipamentos.jsx — Sprint 2
 *
 * Orquestra SeletorPaineis + SeletorInversores + SeletorEstrutura +
 * ConfiguradorArranjoFV (multi-MPPT, validações, quantidade real).
 *
 * Novidades Sprint 2:
 *  - Passa `areaDisponivel` e `tipoLigacao` ao ConfiguradorArranjoFV
 *  - Passa `dispatch` para o configurador propagar numPaineis real ao contexto
 *  - Aviso de área insuficiente no header
 *  - Badge de topologia: String / Micro / Híbrido / Off-Grid / Otimizador
 */

import { useState, useEffect, useRef } from 'react'
import { Sun, Zap, Layers, AlertCircle, ChevronDown, ChevronUp, Loader2, AlertTriangle } from 'lucide-react'
import { useProjetoFV } from '../../../contexts/ProjetoFVContext'
import Button from '../../ui/Button'
import Badge from '../../ui/Badge'
import SeletorPaineis from '../SeletorPaineis'
import SeletorInversores from '../SeletorInversores'
import SeletorEstrutura from '../SeletorEstrutura'
import ConfiguradorArranjoFV from '../ConfiguradorArranjoFV'
import GerenciadorArranjos from '../GerenciadorArranjos'
import ResumoTecnicoArranjo from '../ResumoTecnicoArranjo'
import SugestaoTopologiaReferencia from '../SugestaoTopologiaReferencia'
import { salvarArranjos } from '../../../services/projetoFVApi'
import { consolidarPanos, dimensoesModulo } from '../../../utils/geoEngine'
import { snapshotEquipamentoSelecao } from '../../../utils/catalogoEngenhariaAdapter'
// F-03: referencia canonica ao equipamento do SSOT — uma implementacao so.
import { referenciaDoCatalogo } from '../../../fv/catalogo'
import { validarMicroinversores } from '@fortesolar/fv-shared/fv/validacao-microinversores'
import { novoIdArranjo } from '@fortesolar/fv-shared/projeto/identidade-arranjo'
import { totalDoArranjo } from '../../../utils/sugerirStrings'
import { quantidadeDeInversores } from '../../../utils/dimensionarMicro'
import { microsDoArranjoLegado } from '../../../utils/microsDoArranjoLegado'

const TIPO_BADGE_COR = {
  string:     'azul',
  hibrido:    'verde',
  micro:      'laranja',
  'off-grid': 'cinza',
  otimizador: 'amarelo',
}

export default function E7Equipamentos() {
  const { state, dispatch, proxima, anterior } = useProjetoFV()
  const { equipamentos, dimensionamento: dim, localizacao, dadosConsumo, area, projetoId } = state
  const [erro, setErro] = useState('')

  // ── Reidratação de engenharia_eletrica do banco ────────────────────────
  const [engenhariaInicial, setEngenhariaInicial] = useState(null)
  const [carregandoProjeto, setCarregandoProjeto] = useState(false)
  const buscouRef = useRef(false)

  useEffect(() => {
    if (buscouRef.current || !projetoId) return
    buscouRef.current = true
    setCarregandoProjeto(true)
    fetch(`/api/projetos-fv/${projetoId}`)
      .then(r => r.ok ? r.json() : null)
      .then(projeto => {
        if (projeto?.engenharia_eletrica) setEngenhariaInicial(projeto.engenharia_eletrica)
        // FASE 3: hidrata arranjos + tipo_projeto (ampliação congela o arranjo existente)
        // P0-E7-UX-CLEANUP-01 (BUG-01): o Arranjo A primário vive em `equipamentos`;
        // NÃO carregar o bloco 'principal' em state.arranjos (senão o GerenciadorArranjos
        // renderiza o Arranjo A de novo E a agregação da E8 conta em dobro). Exceção:
        // 'ampliacao' usa state.arranjos como fonte (sem primário em equipamentos).
        if (Array.isArray(projeto?.arranjos) && projeto.arranjos.length) {
          const ehAmpliacao = projeto.tipo_projeto === 'ampliacao'
          const arranjosSecundarios = ehAmpliacao
            ? projeto.arranjos
            : projeto.arranjos.filter(a => a.tipo !== 'principal' && a.rotulo !== 'Arranjo A')
          dispatch({ type: 'SET_ARRANJOS', payload: arranjosSecundarios })
        }
        if (projeto?.tipo_projeto) {
          dispatch({ type: 'SET_TIPO_PROJETO', payload: { tipoProjeto: projeto.tipo_projeto, projetoOrigemId: projeto.projeto_origem_id ?? null } })
        }
      })
      .catch(() => {})
      .finally(() => setCarregandoProjeto(false))
  }, [projetoId])

  // ── Colapso dos seletores ──────────────────────────────────────────────
  const [painelExp,    setPainelExp]    = useState(true)
  const [inversorExp,  setInversorExp]  = useState(true)
  const [estruturaExp, setEstruturaExp] = useState(true)
  // P0-E7-UX-CLEANUP-01 (BUG-02): card "Sugestões Técnicas" — recolhido por padrão
  const [sugestoesAberto, setSugestoesAberto] = useState(false)
  const ehCosern = String(dadosConsumo?.concessionaria || dadosConsumo?.distribuidora || '').toUpperCase().replace(/\s+/g, '').includes('COSERN')

  function selecionarPainel(painel) {
    // S8.1: snapshot do equipamento no momento da seleção (versão congelada)
    const item = { ...painel, snapshot_equipamento: snapshotEquipamentoSelecao(painel) }
    dispatch({ type: 'SET_EQUIPAMENTO', payload: { tipo: 'painel', item } })
    setPainelExp(false)
    setErro('')
  }
  function selecionarInversor(inversor) {
    const item = { ...inversor, snapshot_equipamento: snapshotEquipamentoSelecao(inversor) }
    dispatch({ type: 'SET_EQUIPAMENTO', payload: { tipo: 'inversor', item } })
    dispatch({ type: 'SET_EQUIPAMENTO', payload: { tipo: 'quantidadeMicros', item: null } })
    setInversorExp(false)
    setErro('')
  }
  function selecionarEstrutura(estrutura) {
    dispatch({ type: 'SET_EQUIPAMENTO', payload: { tipo: 'estrutura', item: estrutura } })
    setEstruturaExp(false)
    setErro('')
  }
  // P0-E7-FINAL-UX-CONSOLIDATION-01: quantidade EXPLÍCITA do Arranjo A (nasce do
  // arranjo, não da estimativa E5). Reusa os MESMOS dispatches já usados pela
  // sugestão COSERN e pelo configurador — NÃO cria persistência nova.
  function alterarQuantidade(valor) {
    const n = Math.max(0, parseInt(valor, 10) || 0)
    dispatch({ type: 'SET_DIMENSIONAMENTO', payload: { numPaineis: n } })
    dispatch({ type: 'SET_EQUIPAMENTO', payload: { tipo: 'quantidadeModulos', item: n } })
    setErro('')
  }

  function validar() {
    if (!equipamentos.painel || !equipamentos.inversor || !equipamentos.estrutura) {
      setErro('Selecione um painel, um inversor e uma estrutura para continuar.')
      return false
    }

    // P1-03: validação física mínima de microinversores.
    // Topologia micro → cada micro tem nº finito de entradas DC. Bloqueia
    // configurações impossíveis (ex.: 20 módulos / 5 micros / 1 entrada).
    // A quantidade é deste campo; strings que não a fecham não avançam.
    const qtd = equipamentos.quantidadeModulos ?? dim.numPaineis ?? 0
    const mppts = equipamentos.arranjoMPPTs
    if (Array.isArray(mppts) && mppts.length && qtd > 0 && totalDoArranjo(mppts) !== qtd) {
      setErro(`As strings somam ${totalDoArranjo(mppts)} módulos, mas a quantidade definida é ${qtd}. Ajuste o arranjo ou a quantidade.`)
      return false
    }

    const inv = equipamentos.inversor
    if (inv?.tipo === 'micro') {
      // Capacidade do micro = entradas × módulos por entrada, DO CATÁLOGO.
      const entradas = inv._micro?.entradas
      const porEntrada = inv._micro?.modulos_por_entrada
      if (!(entradas > 0) || !(porEntrada > 0)) {
        const faltas = [!(entradas > 0) && 'nº de entradas', !(porEntrada > 0) && 'módulos por entrada'].filter(Boolean)
        setErro(`Cadastro incompleto: falta ${faltas.join(' e ')} do microinversor ${inv.marca ?? ''} ${inv.modelo ?? ''}. Corrija no catálogo (link no bloco do microinversor) e selecione-o de novo.`)
        return false
      }
      const capacidade = entradas * porEntrada
      const numModulos = qtd
      const numMicros = equipamentos.quantidadeMicros || Math.ceil(numModulos / capacidade)
      const res = validarMicroinversores({
        numModulos,
        numMicros,
        entradasPorMicro: capacidade,
        potenciaModuloW: equipamentos.painel?.potenciaW ?? null,
        potenciaMicroCA_W: inv.potenciaKW ? inv.potenciaKW * 1000 : null,
      })
      if (!res.valido) {
        setErro(`Configuração de microinversores inválida: ${res.bloqueios.join(' ')}`)
        return false
      }
    }

    return true
  }

  // ── FASE 1: monta e persiste o array de arranjos (backend shape) ───────────
  function blocoParaBackend(b, rotuloFallback, tipoFallback) {
    const painel   = b.painel   || b.paineis?.[0]   || null
    const inversor = b.inversor || b.inversores?.[0] || null
    const paineis = b.painel ? [{
      marca: painel.fabricante || painel.marca || null,
      fabricante: painel.fabricante || painel.marca || null,
      modelo: painel.modelo || null,
      potencia_w: painel.especificacoes?.potencia_wp || painel.potencia_w || painel.potenciaW || null,
      quantidade: b.quantidadeModulos ?? null,
      equipamento_id: referenciaDoCatalogo(painel),
    }] : (b.paineis || [])
    const inversores = b.inversor ? [{
      marca: inversor.fabricante || inversor.marca || null,
      fabricante: inversor.fabricante || inversor.marca || null,
      modelo: inversor.modelo || null,
      potencia_kw: inversor.especificacoes?.potencia_kw || inversor.potencia_kw || inversor.potenciaKW || null,
      quantidade: b.quantidadeInversores ?? 1,
      equipamento_id: referenciaDoCatalogo(inversor),
    }] : (b.inversores || [])
    // Micro: grava o fato canônico `configuracao_eletrica.micros[]` (o que o
    // unifilar lê). Só o bloco montado nesta tela tem esses dados; blocos
    // carregados do documento passam como estão.
    const micros = b.inversor ? microsDoArranjoLegado({
      inversor, numModulos: b.quantidadeModulos, quantidade: b.quantidadeInversores, fases: b.fases ?? null,
    }) : null
    return {
      id: b.id, rotulo: b.rotulo || rotuloFallback, tipo: b.tipo || tipoFallback,
      somente_leitura: !!b.somente_leitura, paineis, inversores,
      estrutura: b.estrutura || null,  // P2-FV-MULTIARRANJO-UX-01: estrutura por arranjo
      ...(micros ? { topologia: 'micro', configuracao_eletrica: { micros } } : {}),
    }
  }

  /**
   * Id do arranjo primário: o que já está persistido, se houver, senão um novo.
   *
   * F13: `state.arranjos` guarda os arranjos SECUNDÁRIOS da tela. O primário
   * vive em `equipamentos` e não tinha id próprio — por isso o literal. Se um
   * bloco de `state.arranjos` já carrega a identidade do primário (documento
   * salvo antes), ela é reaproveitada em vez de duplicada.
   */
  function idDoPrimario() {
    const jaPersistido = (state.arranjos || []).find((b) => b?.tipo === 'principal' && b?.id)
    return jaPersistido?.id ?? novoIdArranjo()
  }

  function montarArranjosPayload() {
    if (state.tipoProjeto === 'ampliacao') {
      // arranjos já carregados (existente congelado + ampliação editável)
      return state.arranjos.map((b, i) => blocoParaBackend(b, `Arranjo ${i + 1}`, b.tipo || 'ampliacao'))
    }
    const lista = []
    if (equipamentos.painel || equipamentos.inversor) {
      // F13: este bloco gravava o LITERAL `'arr_primario'`. Como
      // `blocoParaBackend` devolve o id que o bloco carrega, bastava um arranjo
      // já persistido com esse id voltar na lista abaixo para o documento ficar
      // com dois — foi o que aconteceu em "Sistema FV novo kWp".
      //
      // O id do bloco primário JÁ persistido é preservado (identidade é estável);
      // só quando não existe é que se gera um novo, pelo gerador canônico.
      lista.push(blocoParaBackend(
        { id: idDoPrimario(), rotulo: 'Arranjo A', tipo: 'principal',
          painel: equipamentos.painel, inversor: equipamentos.inversor,
          quantidadeModulos: equipamentos.quantidadeModulos ?? dim.numPaineis ?? null,
          quantidadeInversores: quantidadeDeInversores({ inversor: equipamentos.inversor, numModulos: equipamentos.quantidadeModulos ?? dim.numPaineis, escolhida: equipamentos.quantidadeMicros }),
          // Fases da instalação para o agrupamento dos micros — valor cru da
          // etapa de consumo; ausente ⇒ null (o motor declara a lacuna).
          fases: dadosConsumo?.tipoLigacao ?? null,
          estrutura: equipamentos.estrutura?.id || null },  // P2-FV-MULTIARRANJO-UX-01
        'Arranjo A', 'principal',
      ))
    }
    // F13: por contrato, `state.arranjos` guarda só os SECUNDÁRIOS — o primário
    // é montado acima, a partir de `equipamentos`. Se um bloco `principal`
    // aparecer aqui (documento salvo por uma versão anterior), ele já doou sua
    // identidade ao bloco primário em `idDoPrimario()`; reemiti-lo recriaria a
    // duplicata que este sprint remove.
    state.arranjos
      .filter((b) => b?.tipo !== 'principal')
      .forEach((b, i) => lista.push(blocoParaBackend(b, `Arranjo ${String.fromCharCode(66 + i)}`, 'secundario')))
    return lista
  }

  async function persistirArranjos() {
    if (!projetoId) return
    try { await salvarArranjos(projetoId, montarArranjosPayload()) }
    catch (err) { console.warn('[E7] salvar arranjos falhou:', err.message) }
  }

  function avancar() {
    if (!validar()) return
    persistirArranjos()   // fire-and-forget — não bloqueia a navegação
    proxima()
  }

  const ambosSelecionados = !!(equipamentos.painel && equipamentos.inversor)

  // ── Dados para configurador ────────────────────────────────────────────
  const areaDisponivel  = parseFloat(area?.areaDisponivel) || 0
  const tipoLigacao     = dadosConsumo?.tipoLigacao ?? 'monofasico'

  // Quantidade configurada (pode ter sido atualizada pelo configurador)
  const numPaineisReal  = equipamentos.quantidadeModulos ?? dim.numPaineis ?? 0

  // Estimativa do E5 (necessidade) — `dim.numPaineis` acompanha o campo acima
  // e não serve de referência; `numPaineisNecessidade` ninguém reescreve.
  const estimativaE5 = dim.numPaineisNecessidade ?? null
  const potenciaPainelW = Number(equipamentos.painel?.potenciaW) || 0
  const kwpConfigurado = potenciaPainelW > 0 && numPaineisReal > 0
    ? +(numPaineisReal * potenciaPainelW / 1000).toFixed(2)
    : null

  // A composição (quantidade × módulo) alimenta E8 e o resumo.
  useEffect(() => {
    if (!kwpConfigurado) return
    dispatch({ type: 'SET_DIMENSIONAMENTO', payload: { numPaineis: numPaineisReal, potenciaRealKwp: kwpConfigurado } })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numPaineisReal, kwpConfigurado])

  // Aviso de área
  const areaNecess      = numPaineisReal * 2.0
  const areaInsuficiente = areaDisponivel > 0 && areaNecess > areaDisponivel

  // S6/S6.1: capacidade real do layout — recalculada com o módulo SELECIONADO
  const capacidadeLayout = (() => {
    if (!Array.isArray(area?.panos) || area.panos.length === 0) return area?.capacidadeMaxModulos ?? 0
    try {
      const dims = dimensoesModulo(equipamentos.painel)
      return consolidarPanos(area.panos, { moduloDims: dims }).max_modulos_total
    } catch { return area?.capacidadeMaxModulos ?? 0 }
  })()
  const capacidadeExcedida = capacidadeLayout > 0 && numPaineisReal > capacidadeLayout

  return (
    <div className="space-y-8">

      {/* Cabeçalho */}
      <div>
        <h2 className="text-lg font-semibold text-brand-ink">Seleção de Equipamentos</h2>
        <p className="text-sm text-brand-muted mt-1">
          Sistema estimado em{' '}
          <strong data-testid="kwp-cabecalho">{kwpConfigurado ?? dim.potenciaKwp ?? '?'} kWp</strong>
          {' '}· {numPaineisReal > 0 ? `${numPaineisReal} módulos configurados` : `~${estimativaE5 ?? '?'} módulos estimados`}
        </p>

        {/* S6: bloqueio de capacidade do layout (precede o aviso de área bruta) */}
        {capacidadeExcedida && (
          <div className="flex items-center gap-2 mt-3 p-3 bg-red-50 border border-red-300 rounded-lg text-sm text-red-800">
            <AlertTriangle size={16} className="shrink-0" />
            <span>
              <strong>Capacidade do layout excedida:</strong> o telhado (E6) comporta {capacidadeLayout} módulos,
              mas a configuração tenta usar {numPaineisReal}. Ajuste os panos em E6 ou reduza os módulos.
            </span>
          </div>
        )}

        {/* Aviso área insuficiente (fallback por área bruta quando não há panos) */}
        {!capacidadeLayout && areaInsuficiente && (
          <div className="flex items-center gap-2 mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
            <AlertTriangle size={16} className="shrink-0" />
            Área insuficiente: {numPaineisReal} módulos precisam de ~{areaNecess.toFixed(0)} m²,
            mas apenas {areaDisponivel.toFixed(1)} m² disponível (E6).
            Reduza a quantidade de módulos ou revise a área.
          </div>
        )}
      </div>

      {/* ═══ SISTEMA FV — container único de todos os arranjos (A, B, C, D…) ═══
          P0-E7-FINAL-UX-CONSOLIDATION-01: o multiarranjo é o container principal.
          Arranjo A e secundários vivem dentro do MESMO bloco "Sistema FV". */}
      <section className="border border-emerald-200 rounded-2xl bg-emerald-50/40 p-4 space-y-6">
        <div className="flex items-center gap-2">
          <Layers size={18} className="text-emerald-700" />
          <h3 className="text-base font-bold text-brand-ink">Sistema FV</h3>
          <span className="text-[10px] text-brand-muted">Arranjos do sistema (A, B, C, D…)</span>
        </div>

      {/* ── Arranjo A (principal) — P2-FV-MULTIARRANJO-UX-01 ────────────── */}
      <section className="border border-emerald-300 rounded-xl bg-white space-y-4 p-4">
        {/* Header Arranjo A */}
        <div className="flex items-center gap-2 flex-wrap">
          <Layers size={18} className="text-emerald-600" />
          <span className="font-bold text-brand-ink">Arranjo A</span>
          <span className="text-[10px] text-emerald-700 font-bold tracking-widest bg-emerald-100 border border-emerald-200 rounded-full px-2 py-0.5">PRINCIPAL</span>
          {(equipamentos.painel || equipamentos.inversor || equipamentos.estrutura) && (
            <span className="text-[10px] text-brand-muted ml-auto">
              {[
                equipamentos.painel  && `${equipamentos.painel.marca} ${equipamentos.painel.modelo}`,
                equipamentos.inversor && `${equipamentos.inversor.marca} ${equipamentos.inversor.modelo}`,
                equipamentos.estrutura && equipamentos.estrutura.tipo,
              ].filter(Boolean).join(' · ')}
            </span>
          )}
        </div>

        {/* 1) Módulos Fotovoltaicos */}
        <section className="border border-amber-200 rounded-xl overflow-hidden bg-amber-50">
          <button
            className="w-full flex items-center justify-between px-5 py-4"
            onClick={() => setPainelExp(v => !v)}
            aria-expanded={painelExp}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <Sun size={18} className="text-amber-600" />
              <h3 className="font-semibold text-brand-ink">Módulos Fotovoltaicos</h3>
              {equipamentos.painel
                ? <span className="text-xs text-amber-700 font-medium bg-amber-100 border border-amber-200 rounded-full px-2 py-0.5">
                    ✓ {equipamentos.painel.marca} {equipamentos.painel.modelo} · {equipamentos.painel.potenciaW}W
                    {equipamentos.painel.tecnologia && ` · ${equipamentos.painel.tecnologia}`}
                    {equipamentos.painel.bifacial   && ' · Bifacial'}
                  </span>
                : <Badge cor="amarelo">selecione o módulo</Badge>}
            </div>
            {painelExp
              ? <ChevronUp size={16} className="text-brand-muted shrink-0" />
              : <ChevronDown size={16} className="text-brand-muted shrink-0" />}
          </button>
          {painelExp && (
            <div className="px-5 pb-5 border-t border-amber-100">
              <SeletorPaineis onSelecionar={selecionarPainel} selecionado={equipamentos.painel} />
            </div>
          )}
        </section>

        {/* 2) Quantidade de módulos — campo EXPLÍCITO do arranjo (não da estimativa E5) */}
        <section className="border border-amber-200 rounded-xl bg-white px-5 py-4">
          <div className="flex items-center gap-3 flex-wrap">
            <Sun size={16} className="text-amber-500" />
            <label htmlFor="qtd-modulos-a" className="font-semibold text-brand-ink text-sm">Quantidade de módulos</label>
            <input
              id="qtd-modulos-a"
              type="number"
              min={0}
              value={numPaineisReal || ''}
              onChange={e => alterarQuantidade(e.target.value)}
              placeholder={estimativaE5 ? String(estimativaE5) : '0'}
              className="w-28 px-3 py-1.5 border border-brand-line rounded-lg text-sm font-semibold text-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-forest"
            />
            <span className="text-[11px] text-brand-muted">
              estimativa E5: ~{estimativaE5 ?? '?'} un. · você define a quantidade real
            </span>
            {equipamentos.painel && numPaineisReal > 0 && (
              <span className="ml-auto text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2.5 py-0.5">
                {+(numPaineisReal * (equipamentos.painel.potenciaW || 0) / 1000).toFixed(2)} kWp CC
              </span>
            )}
          </div>
        </section>

        {/* 3) Inversores */}
        <section className="border border-blue-200 rounded-xl overflow-hidden bg-blue-50">
          <button
            className="w-full flex items-center justify-between px-5 py-4"
            onClick={() => setInversorExp(v => !v)}
            aria-expanded={inversorExp}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <Zap size={18} className="text-blue-600" />
              <h3 className="font-semibold text-brand-ink">Inversores</h3>
              <Badge cor="azul">~{dim.numInversores ?? '?'} un. (estimativa E5)</Badge>
              {equipamentos.inversor && (
                <>
                  <span className="text-xs text-blue-700 font-medium bg-blue-100 border border-blue-200 rounded-full px-2 py-0.5">
                    ✓ {equipamentos.inversor.marca} {equipamentos.inversor.modelo} · {equipamentos.inversor.potenciaKW} kW · {equipamentos.inversor.nMppts} MPPT(s)
                  </span>
                  {equipamentos.inversor.tipo && (
                    <Badge cor={TIPO_BADGE_COR[equipamentos.inversor.tipo] ?? 'cinza'}>
                      {equipamentos.inversor.tipo}
                    </Badge>
                  )}
                </>
              )}
            </div>
            {inversorExp
              ? <ChevronUp size={16} className="text-brand-muted shrink-0" />
              : <ChevronDown size={16} className="text-brand-muted shrink-0" />}
          </button>
          {inversorExp && (
            <div className="px-5 pb-5 border-t border-blue-100">
              <SeletorInversores onSelecionar={selecionarInversor} selecionado={equipamentos.inversor} />
            </div>
          )}
        </section>

        {/* 4) Configuração Elétrica — consequência direta do inversor (logo após ele) */}
        <section className="border border-violet-200 rounded-xl bg-violet-50 p-5 space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <Zap size={18} className="text-violet-600" />
            <h3 className="font-semibold text-brand-ink">Configuração Elétrica do Arranjo</h3>
            <span className="text-[10px] text-violet-500 font-bold tracking-widest bg-violet-100 border border-violet-200 rounded-full px-2 py-0.5">
              TEMPO REAL
            </span>
            {engenhariaInicial?.compatibilidade?.analisado_em && (
              <span className="text-[10px] text-brand-muted bg-brand-cream border border-brand-line rounded-full px-2 py-0.5">
                Salvo: {new Date(engenhariaInicial.compatibilidade.analisado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            )}
          </div>
          {carregandoProjeto && (
            <div className="flex items-center gap-2 text-sm text-brand-muted py-2">
              <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
              Recuperando configuração elétrica salva...
            </div>
          )}
          {!ambosSelecionados && !carregandoProjeto ? (
            <p className="text-sm text-brand-muted py-2">
              Selecione um módulo e um inversor acima para configurar as strings e
              ver a análise de compatibilidade elétrica em tempo real.
            </p>
          ) : ambosSelecionados && (
            <ConfiguradorArranjoFV
              painel={equipamentos.painel}
              inversor={equipamentos.inversor}
              numPaineis={numPaineisReal}
              uf={localizacao?.uf ?? null}
              projetoId={projetoId}
              initialValues={engenhariaInicial}
              areaDisponivel={areaDisponivel}
              tipoLigacao={tipoLigacao}
              dispatch={dispatch}
              numMicros={equipamentos.quantidadeMicros}
              onSaved={() => {}}
              onSaveAndNext={avancar}
            />
          )}
        </section>

        {/* 5) Estrutura de Fixação */}
        <section className="border border-brand-line rounded-xl overflow-hidden bg-brand-cream">
          <button
            className="w-full flex items-center justify-between px-5 py-4"
            onClick={() => setEstruturaExp(v => !v)}
            aria-expanded={estruturaExp}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <Layers size={18} className="text-brand-muted" />
              <h3 className="font-semibold text-brand-ink">Estrutura de Fixação</h3>
              {equipamentos.estrutura && (
                <span className="text-xs text-brand-ink font-medium bg-brand-subtle border border-brand-line rounded-full px-2 py-0.5">
                  ✓ {equipamentos.estrutura.tipo}
                </span>
              )}
            </div>
            {estruturaExp
              ? <ChevronUp size={16} className="text-brand-muted shrink-0" />
              : <ChevronDown size={16} className="text-brand-muted shrink-0" />}
          </button>
          {estruturaExp && (
            <div className="px-5 pb-5 border-t border-brand-line">
              <SeletorEstrutura onSelecionar={selecionarEstrutura} selecionado={equipamentos.estrutura} />
            </div>
          )}
        </section>

        {/* 6) Resumo técnico do Arranjo A (paridade com B/C/D) — Fase 7/10/11 */}
        {ambosSelecionados && (
          <ResumoTecnicoArranjo
            arranjo={{
              paineis: equipamentos.painel ? [{
                modelo: equipamentos.painel.modelo,
                potencia_w: equipamentos.painel.potenciaW,
                quantidade: equipamentos.quantidadeModulos ?? dim.numPaineis ?? 0,
              }] : [],
              inversores: equipamentos.inversor ? [{ modelo: equipamentos.inversor.modelo, quantidade: quantidadeDeInversores({ inversor: equipamentos.inversor, numModulos: numPaineisReal, escolhida: equipamentos.quantidadeMicros }) ?? 1 }] : [],
            }}
            catalogo={{
              modulos: equipamentos.painel ? [{ _id: 'A_mod', modelo: equipamentos.painel.modelo, especificacoes: {
                potencia_wp: equipamentos.painel.potenciaW, voc: equipamentos.painel.voc,
              } }] : [],
              inversores: equipamentos.inversor ? [{ _id: 'A_inv', modelo: equipamentos.inversor.modelo, especificacoes: {
                potencia_kw: equipamentos.inversor.potenciaKW, n_mppts: equipamentos.inversor.nMppts,
                entradas_por_mppt: equipamentos.inversor.entradasPorMppt, tensao_max_entrada: equipamentos.inversor.tensaoMaxV,
                ...(equipamentos.inversor.tipo === 'micro' ? {
                  tipo_topologia: 'MICRO',
                  entradas: equipamentos.inversor._micro?.entradas,
                  modulos_por_entrada: equipamentos.inversor._micro?.modulos_por_entrada,
                } : {}),
              } }] : [],
            }}
          />
        )}
      </section>

      {/* ── Arranjos Secundários (B, C, D…) — GerenciadorArranjos ──────────── */}
      <GerenciadorArranjos />
      </section>

      {/* P0-E7-UX-CLEANUP-01 (BUG-02): "Sugestões Técnicas" — card recolhido,
          só quando concessionária = COSERN, e NUNCA acima do Arranjo A. */}
      {ehCosern && (
        <div className="border border-brand-line rounded-xl bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setSugestoesAberto(v => !v)}
            className="w-full flex items-center justify-between px-5 py-3 hover:bg-brand-cream"
            aria-expanded={sugestoesAberto}
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-brand-ink">
              <Layers size={16} className="text-indigo-500" /> Sugestões Técnicas
              <span className="text-[10px] text-brand-muted font-normal">(opcional)</span>
            </span>
            {sugestoesAberto ? <ChevronUp size={16} className="text-brand-muted" /> : <ChevronDown size={16} className="text-brand-muted" />}
          </button>
          {sugestoesAberto && (
            <div className="px-5 pb-5 border-t border-brand-line pt-4">
              <SugestaoTopologiaReferencia
                concessionaria={dadosConsumo?.concessionaria || dadosConsumo?.distribuidora}
                onAplicar={(ref) => {
                  const t = ref?.topologia
                  const qtd = t?.num_modulos ?? t?.modulos_atendidos ?? null
                  if (qtd) {
                    dispatch({ type: 'SET_DIMENSIONAMENTO', payload: { numPaineis: qtd } })
                    dispatch({ type: 'SET_EQUIPAMENTO', payload: { tipo: 'quantidadeModulos', item: qtd } })
                  }
                  setErro(`Referência ${ref.classe} · ${ref.arquitetura} aplicada (${qtd} módulos sugeridos${t?.inversor?.modelo ? `, inversor ${t.inversor.modelo}` : ''}). Edite livremente — é apenas um ponto de partida.`)
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Aviso sobre preço */}
      <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-800">
        💡 O preço final dos equipamentos será calculado na etapa de orçamento
        com base no catálogo e na quantidade real de módulos configurada acima.
      </div>

      {erro && (
        <div className="flex items-center gap-2 text-sm text-red-600 p-3 bg-red-50 border border-red-200 rounded-lg">
          <AlertCircle size={16} /> {erro}
        </div>
      )}

      <div className="flex justify-between pt-4">
        <Button variante="secundario" onClick={anterior}>← Anterior</Button>
        <Button onClick={avancar}>Próxima →</Button>
      </div>
    </div>
  )
}
