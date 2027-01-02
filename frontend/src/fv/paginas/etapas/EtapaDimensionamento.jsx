import { useEffect, useMemo, useState } from 'react'
import { useProjeto } from '../../providers/ProjetoProvider'
import { calcularDimensionamento, consultarIrradiancia } from '../../api/agregadosFvApi'
import { resolverCoordenadas, ROTULO_ORIGEM_COORDENADAS } from '../../coordenadasDoProjeto'
import { geocodificarEndereco } from '../../../services/geocodingApi'
import { eficienciaPadraoConfigurada, politicaComercialFv } from '../../../services/fvPadroesApi'
import {
  resolverEficienciaPadrao, perdasPctDaEficiencia, ROTULO_ORIGEM_EFICIENCIA, eficienciaUsada,
} from '../../../utils/eficienciaPadrao'
import { useCotacoesOpcional } from '../../providers/CotacoesProvider'
import {
  consumoDaConta, consumoAAtender, premissasDaNecessidade, premissasMudaram,
  ultimaCotacao, acrescimoSobreConta,
} from '../../necessidade'
import { lerPreliminar } from '../../topologiaPreliminar'
import GraficoHspMensal from '../../componentes/GraficoHspMensal'
import { Link, useInRouterContext } from 'react-router-dom'
import { pontoConfirmado, localExigido } from '../../localDoProjeto'
import { telhadoDoProjeto, telhadoLigado } from '../../telhado'

/**
 * EtapaDimensionamento — potência, geração e nº de módulos — FV-UX-020.
 *
 * Terceiro bloqueio da FV-OPS-001. Como nos dois anteriores, nada foi criado no
 * domínio: o motor `dimensionarFV` já existe e já é servido por
 * `POST /api/dimensionamento/calcular`; a gravação continua em `PUT /:id/etapa`.
 *
 * ── O que esta tela NÃO usa da resposta do motor ─────────────────────────────
 * `dimensionarFV` devolve, junto com o resultado técnico, um bloco financeiro
 * próprio — payback, VPL, TIR, economia e custo — calculado com defaults de
 * tarifa, custo por kWp, inflação e taxa que lhe são internos. A FV-DOM-015E
 * mediu esse bloco e o deixou onde estava, fora do fluxo canônico.
 *
 * Aqui ele é descartado por completo. O financeiro do projeto é o contrato V1,
 * e a única coisa que esta etapa lhe entrega é `geracao_anual_kwh`.
 *
 * ── Premissas de engenharia ──────────────────────────────────────────────────
 * Perdas e margem continuam ENTRADAS do usuário, sem valor sugerido: o motor tem
 * defaults internos (18 % e 10 %), e enviá-los explicitamente é o que impede que
 * uma premissa não decidida entre no projeto sem ninguém ter escolhido.
 *
 * O HSP mudou na Sprint B. Ele deixou de ser digitação obrigatória: quando o
 * projeto tem latitude e longitude, a etapa CONSULTA a fonte
 * (`GET /api/irradiancia/local` → NASA POWER) e apresenta o valor com a origem
 * declarada pelo servidor. O wizard antigo (`components/fv/etapas/E4Irradiancia`)
 * já fazia isso; a migração para a UX nova havia deixado a capacidade para trás
 * e obrigava a digitar o HSP à mão.
 *
 * O ajuste manual continua: sobrescrever o valor consultado marca a origem como
 * `manual`, e o campo nunca é bloqueado. O que a tela não faz é ESCONDER de onde
 * o número veio — `nasa-power`, `padrão` (fallback do servidor) ou `manual`.
 *
 * ── Ordem do fluxo (Sprint A) ────────────────────────────────────────────────
 * Dimensionamento passou a vir ANTES de Equipamentos. Logo, a potência do módulo
 * NÃO pode ser exigida aqui: ela ainda não foi escolhida. O motor já trata isso
 * — `pot_modulo_w` tem default de referência (550 W) e serve só para estimar a
 * QUANTIDADE MÍNIMA de módulos. A tela declara quando está usando a referência,
 * em vez de bloquear o cálculo.
 *
 * ── O que continua sem fonte ─────────────────────────────────────────────────
 * `num_strings` e `num_inversores` não são produzidos por motor algum — o
 * adapter do wizard grava `num_strings: null` desde sempre. Dependem do
 * stringing, que é MPPT, e MPPT está fora desta sprint. Ficam declarados como
 * pendentes em vez de receberem um número inventado.
 */

/** Número finito ou `null`. Campo vazio nunca vira 0. */
function num(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const texto = (v) => (v === null || v === undefined ? '' : String(v))

/** Premissas do cálculo. Só a folga vem sugerida; perdas seguem a configuração da empresa. */
const PREMISSAS = [
  { chave: 'irradiancia_kwh_m2_dia', rotulo: 'HSP (kWh/m²·dia)',
    ajuda: 'Horas de sol pleno. Vem da fonte acima; pode ser ajustado.' },
  { chave: 'perdas_pct', rotulo: 'Perdas totais (%)',
    ajuda: 'Cabos, sujeira, temperatura e inversor.' },
  { chave: 'margem_pct', rotulo: 'Folga sobre o consumo (%)',
    ajuda: 'Quanto gerar além do consumo. Sugestão: 10%. 0 = nenhuma.' },
]

/** Folga que a tela já traz preenchida (decisão do usuário, 2026-12-21). */
export const FOLGA_SUGERIDA_PCT = 10

/** Rótulo humano da origem do HSP. A chave vem do servidor; aqui só se traduz. */
const ORIGEM_HSP = {
  'inpe-labren': { rotulo: 'INPE/LABREN — Atlas Brasileiro de Energia Solar 2017',
                   nota: 'médias de longo prazo, ponto da grade mais próximo' },
  'nasa-power': { rotulo: 'NASA POWER', nota: 'satélite, por latitude/longitude' },
  'padrão':     { rotulo: 'Fallback do servidor — NÃO adotado',
                  nota: 'NASA POWER indisponível; informe o HSP manualmente' },
  manual:       { rotulo: 'Ajuste manual', nota: 'informado nesta tela' },
  persistido:   { rotulo: 'Já gravado no projeto', nota: 'localizacao.irradiancia_kwh_kwp_dia' },
}

/**
 * 2026-11-30: duas fontes. INPE/LABREN é o PADRÃO (dado brasileiro, mais fiel
 * à realidade local); NASA POWER segue disponível. A escolha é gravada em
 * `localizacao.fonte_irradiancia`.
 */
export const FONTES_HSP = [
  { id: 'inpe', rotulo: 'INPE / LABREN (padrão)', desc: 'Atlas Brasileiro de Energia Solar 2017 — médias mensais, grade de ~11 km.' },
  { id: 'nasa', rotulo: 'NASA POWER', desc: 'Satélite, base global — médias mensais por coordenada.' },
]
/** Origem declarada pelo servidor → valor gravado em `fonte_irradiancia`. */
export const FONTE_GRAVADA = { 'inpe-labren': 'inpe_labren', 'nasa-power': 'nasa_power', manual: 'manual' }
const MEDIDA = new Set(['inpe-labren', 'nasa-power'])

/** Situação do local no mapa, com o caminho para marcá-lo (página Projeto). */
function StatusDoLocal({ projeto }) {
  const p = pontoConfirmado(projeto?.localizacao)
  const [cor, texto] = p?.precisao === 'exato' ? ['text-emerald-700', 'Local exato confirmado no mapa.']
    : p ? ['text-sky-700', 'Local aproximado (cidade): a proposta sai sem foto aérea.']
      : localExigido(projeto) ? ['text-amber-700', 'Local não marcado no mapa: obrigatório para gerar a proposta.']
        : ['text-slate-500', 'Local não marcado no mapa: a proposta sai sem foto aérea.']
  const noRouter = useInRouterContext()
  const destino = `/fv/projetos/${projeto?._id}/projeto`
  const rotulo = p ? 'Ver no Cadastro' : 'Marcar no Cadastro'
  return (
    <p className={`mt-2 text-xs ${cor}`} data-testid="status-local-necessidade">
      {texto}{' '}
      {noRouter ? (
        <Link to={destino} className="underline">{rotulo}</Link>
      ) : <a href={destino} className="underline">{rotulo}</a>}
    </p>
  )
}

export default function EtapaDimensionamento() {
  const { projeto, carregando, erro, acoes } = useProjeto()

  const [premissas, setPremissas] = useState(null)
  // Perdas (%) equivalentes à eficiência padrão da empresa; null = não configurada.
  const [perdasPadrao, setPerdasPadrao] = useState(null)
  useEffect(() => {
    let vivo = true
    eficienciaPadraoConfigurada().then((cfg) => {
      const r = resolverEficienciaPadrao(cfg)
      if (vivo && r.origem === 'configurado') setPerdasPadrao(perdasPctDaEficiencia(r.valor))
    })
    return () => { vivo = false }
  }, [])
  // FV-COM-001 — necessidade do cliente. A cotação mais recente guarda o
  // consumo a atender já decidido; sem ela, parte-se do consumo da conta.
  const cotacoes = useCotacoesOpcional()
  const [inflacaoConfig, setInflacaoConfig] = useState(null)
  useEffect(() => {
    let vivo = true
    politicaComercialFv().then((p) => {
      const v = num(p?.inflacao_energia_aa_pct)
      if (vivo) setInflacaoConfig(v)
    })
    return () => { vivo = false }
  }, [])
  const [consumoAlvoRasc, setConsumoAlvoRasc] = useState(null)
  const alvoPersistido = useMemo(
    () => consumoAAtender(projeto, cotacoes?.lista), [projeto, cotacoes?.lista])
  const consumoAlvo = consumoAlvoRasc ?? texto(alvoPersistido.valor)
  const consumoConta = consumoDaConta(projeto)

  const [resultado, setResultado] = useState(null)
  const [calculando, setCalculando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erroAcao, setErroAcao] = useState(null)
  const [salvo, setSalvo] = useState(false)

  /**
   * Entradas que vêm do que as etapas anteriores já persistiram, com a fonte de
   * cada uma. Nenhuma é editável aqui: alterá-las é voltar à etapa que as grava.
   */
  const entradas = useMemo(() => {
    const consumo = projeto?.fatura_extracao?.consumo_mensal_kwh ?? null
    const potModulo = projeto?.equipamentos?.paineis?.[0]?.potencia_w ?? null
    return [
      { chave: 'consumo_mensal_kwh', rotulo: 'Consumo da conta (kWh/mês)', valor: consumo,
        fonte: consumo == null ? null : 'fatura_extracao.consumo_mensal_kwh',
        etapa: 'Dados técnicos' },
      // Opcional desde a Sprint A: Equipamentos vem DEPOIS desta etapa. Sem
      // módulo escolhido, o motor usa a referência de 550 W só para estimar a
      // quantidade mínima — e a tela diz que está fazendo isso.
      { chave: 'pot_modulo_w', rotulo: 'Potência do módulo (W)', valor: potModulo,
        fonte: potModulo == null ? null : 'equipamentos.paineis[0].potencia_w',
        etapa: 'Equipamentos', opcional: true },
      { chave: 'cidade', rotulo: 'Cidade', valor: projeto?.local_resolvido?.cidade ?? null,
        fonte: projeto?.local_resolvido?.cidade ? 'localizacao.cidade' : null, etapa: 'Dados técnicos' },
      { chave: 'estado', rotulo: 'UF', valor: projeto?.local_resolvido?.estado ?? null,
        fonte: projeto?.local_resolvido?.estado ? 'localizacao.estado' : null, etapa: 'Dados técnicos' },
    ]
  }, [projeto])

  // O consumo que dimensiona é o A ATENDER (pode ser maior que a conta).
  const faltando = [
    ...(num(consumoAlvo) === null || num(consumoAlvo) <= 0
      ? [{ chave: 'consumo_alvo', rotulo: 'Consumo a atender' }] : []),
    ...entradas.filter((e) => !e.opcional && e.chave !== 'cidade' && e.chave !== 'estado'
      && e.chave !== 'consumo_mensal_kwh' && e.valor == null),
  ]

  /** HSP já persistido serve de valor inicial — é leitura, não sugestão. */
  const premissasIniciais = useMemo(() => ({
    irradiancia_kwh_m2_dia: texto(projeto?.localizacao?.irradiancia_kwh_kwp_dia),
    // Só o padrão que a EMPRESA configurou entra; sem configuração segue vazio
    // (o fallback do sistema não é imposto a quem não pediu — a tela exige a entrada).
    perdas_pct: '',
    // 2026-12-21: a empresa trabalha com 10% de folga. É sugestão: continua editável,
    // e 0 digitado vale 0.
    margem_pct: String(FOLGA_SUGERIDA_PCT),
    ...(perdasPadrao === null ? {} : { perdas_pct: String(perdasPadrao) }),
  }), [projeto, perdasPadrao])

  // ── Irradiância: consulta pela localização do projeto ──────────────────────
  // Sem coordenadas gravadas, o projeto ainda sabe onde fica: conta de energia,
  // endereço ou, no mínimo, cidade/UF. Resolve-se uma vez e grava-se a origem.
  const [coordsDerivadas, setCoordsDerivadas] = useState(null)  // { latitude, longitude, origem }
  const [localizando, setLocalizando] = useState(false)
  const [semLocal, setSemLocal] = useState(false)
  const lat = num(projeto?.localizacao?.latitude) ?? coordsDerivadas?.latitude ?? null
  const lon = num(projeto?.localizacao?.longitude) ?? coordsDerivadas?.longitude ?? null
  const temCoordenadas = lat !== null && lon !== null
  const origemCoordenadas = num(projeto?.localizacao?.latitude) !== null
    ? (projeto?.localizacao?.geocoding_origem ?? 'gravada')
    : coordsDerivadas?.origem ?? null

  useEffect(() => {
    if (!projeto || temCoordenadas || localizando || semLocal) return
    let vivo = true
    setLocalizando(true)
    resolverCoordenadas(projeto, geocodificarEndereco)
      .then(async (c) => {
        if (!vivo) return
        if (!c) { setSemLocal(true); return }
        setCoordsDerivadas(c)
        if (c.gravar) {
          // `localizacao` substitui o subdocumento: parte-se do que existe.
          try {
            await acoes.salvarEtapa('localizacao', {
              ...(projeto.localizacao ?? {}),
              latitude: c.latitude, longitude: c.longitude,
              geocoding_origem: c.origemGravar !== undefined ? c.origemGravar : c.origem,
              geocoding_confianca: c.confianca ?? null,
              geocodificado_em: new Date().toISOString(),
            })
          } catch { /* gravar é conveniência; a consulta segue com as coordenadas em memória */ }
        }
      })
      .catch(() => vivo && setSemLocal(true))
      .finally(() => vivo && setLocalizando(false))
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projeto?._id, temCoordenadas])

  const [hspFonte, setHspFonte] = useState(null)   // { valor, origem, mensagem, mensal, inclinado, ponto }
  const [consultando, setConsultando] = useState(false)
  const [erroHsp, setErroHsp] = useState(null)
  // Fonte escolhida: a gravada no projeto, senão INPE (padrão).
  const [fonteHsp, setFonteHsp] = useState(
    projeto?.localizacao?.fonte_irradiancia === 'nasa_power' ? 'nasa' : 'inpe')
  const uf = projeto?.local_resolvido?.estado ?? projeto?.localizacao?.estado ?? null

  function escolherFonteHsp(id) {
    setFonteHsp(id)
    consultarHsp(id)
  }

  async function consultarHsp(fonte = fonteHsp) {
    if (!temCoordenadas) return
    setConsultando(true); setErroHsp(null)
    try {
      const r = await consultarIrradiancia({ latitude: lat, longitude: lon, fonte, uf: fonte === 'inpe' ? uf : null })
      const valor = num(r?.hsp_dia)
      if (valor === null) throw new Error('resposta sem hsp_dia')
      // A origem é a que o SERVIDOR declarou. O cliente não a reinterpreta.
      const origem = r?.fonte ?? null
      // Pediu INPE e o servidor respondeu outra fonte (versão antiga do
      // servidor): marca a fonte REAL e diz — nunca rótulo de uma, valor de outra.
      const trocou = fonte === 'inpe' && origem === 'nasa-power'
      if (trocou) setFonteHsp('nasa')
      setHspFonte({
        valor, origem,
        mensagem: trocou ? 'O servidor ainda não oferece o INPE; o valor é da NASA POWER.' : (r?.mensagem ?? null),
        mensal: r?.hsp_mensal ?? null, inclinado: r?.inclinado_latitude?.hsp_mensal ?? null,
        inclinadoDia: num(r?.inclinado_latitude?.hsp_dia), ponto: r?.ponto ?? null,
      })

      /**
       * Só o valor MEDIDO preenche o campo. O fallback do servidor (`padrão`)
       * é exibido, mas NÃO adotado.
       *
       * Motivo medido: `irradianciaController.js:3` define
       * `HSP_PADRAO = 131.44 / 365 = 0,36`, enquanto o comentário ao lado
       * afirma 5,06 kWh/m²·dia. Um HSP de 0,36 dimensiona um sistema cerca de
       * catorze vezes maior que o necessário. Enquanto essa constante não for
       * corrigida — defeito pré-existente, fora do escopo desta sprint —
       * preencher o campo com ela seria pior que não preencher nada.
       */
      if (MEDIDA.has(origem)) {
        setPremissas((p) => ({ ...(p ?? premissasIniciais), irradiancia_kwh_m2_dia: texto(valor) }))
        setResultado(null); setSalvo(false)
      }
    } catch (e) {
      setHspFonte(null)
      setErroHsp(e.message || 'falha ao consultar a irradiância')
    } finally {
      setConsultando(false)
    }
  }

  /**
   * Consulta automática: só quando há coordenadas e o HSP ainda não veio de
   * lugar nenhum. Nunca sobrescreve valor já gravado nem digitado — quem já
   * decidiu o HSP não o perde por abrir a tela.
   */
  useEffect(() => {
    if (!temCoordenadas) return
    if (hspFonte || premissas) return
    if (num(premissasIniciais.irradiancia_kwh_m2_dia) !== null) return
    consultarHsp()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [temCoordenadas, lat, lon])

  const valores = premissas ?? premissasIniciais
  const premissasCompletas = PREMISSAS.every((p) => num(valores[p.chave]) !== null)

  const dim = projeto?.dimensionamento ?? null
  const emGrupo = !!projeto?.proposta_grupo_id

  function editar(chave, valor) {
    // Mexer no HSP consultado torna a origem `manual` — o rastro não se perde.
    if (chave === 'irradiancia_kwh_m2_dia') {
      const consultado = hspFonte?.valor
      setHspFonte(num(valor) !== null && num(valor) !== consultado
        ? { valor: num(valor), origem: 'manual', mensagem: null, base: hspFonte?.base ?? hspFonte }
        : hspFonte)
    }
    setPremissas({ ...valores, [chave]: valor })
    setResultado(null)
    setSalvo(false)
  }

  /**
   * 2026-12-01: o cálculo é AUTOMÁTICO — o motor do servidor roda sozinho
   * quando o operador muda consumo, HSP, perdas ou folga (com uma pausa, para
   * não chamar a cada tecla). Abrir a tela sem mexer em nada mostra o que já
   * está gravado. Gravar continua sendo um clique explícito.
   */
  const editado = premissas !== null || consumoAlvoRasc !== null
  const prontoParaCalcular = editado && premissasCompletas && faltando.length === 0
  const chaveCalculo = JSON.stringify([consumoAlvo, valores, entradas.map((e) => e.valor)])
  useEffect(() => {
    if (!prontoParaCalcular) return undefined
    let vivo = true
    const t = setTimeout(async () => {
      setCalculando(true)
      setErroAcao(null)
      try {
        const corpo = {}
        for (const e of entradas) if (e.valor != null) corpo[e.chave] = e.valor
        for (const p of PREMISSAS) corpo[p.chave] = num(valores[p.chave])
        corpo.consumo_mensal_kwh = num(consumoAlvo)
        const r = await calcularDimensionamento(corpo)
        if (vivo) setResultado(r)
      } catch (e) {
        if (vivo) setErroAcao(e.codigo ? `${e.message} (${e.codigo})` : e.message)
      } finally {
        if (vivo) setCalculando(false)
      }
    }, 400)
    return () => { vivo = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prontoParaCalcular, chaveCalculo])

  const [avisoGrupo, setAvisoGrupo] = useState(null)

  /**
   * 2026-12-21: salvou a necessidade, segue para Equipamentos (as opções).
   * Espera a página recarregar para a rolagem não parar no lugar errado; com
   * aviso ou erro para ler, fica onde está.
   */
  const [avancar, setAvancar] = useState(false)
  useEffect(() => {
    if (!avancar || salvando || carregando) return
    setAvancar(false)
    if (avisoGrupo || erroAcao) return
    // P1-FV-LOCAL-01: telhado ainda por informar vem antes do kit.
    const faltaTelhado = telhadoLigado(projeto) && telhadoDoProjeto(projeto).origem !== 'local'
    const alvo = document.getElementById(faltaTelhado ? 'secao-estrutura' : 'secao-equipamentos')
    if (typeof alvo?.scrollIntoView === 'function') alvo.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [avancar, salvando, carregando, avisoGrupo, erroAcao, projeto])

  async function salvar() {
    const r = resultado?.resultado
    if (!r) return
    setSalvando(true)
    setErroAcao(null)
    setAvisoGrupo(null)
    try {
      // A etapa substitui o subdocumento inteiro — parte-se do que o servidor
      // devolveu para não apagar o que este motor não produz.
      const resp = await acoes.salvarEtapa('dimensionamento', {
        ...(projeto?.dimensionamento ?? {}),
        potencia_kwp: r.potencia_kwp,
        geracao_mensal_kwh: r.geracao_mensal_kwh,
        geracao_anual_kwh: r.geracao_anual_kwh,
        num_paineis: r.qtd_modulos_estimada,
        area_total_m2: r.area_ocupacao_m2,
        ...eficienciaUsada(resultado?.input_normalizado?.perdas_pct, perdasPadrao),
        metodo: 'automatico',
        calculado_em: resultado?.metadados?.calculado_em ?? null,
      })
      // Opção congelada (orçamento aprovado) não recebe a necessidade nova.
      const congeladas = resp?.grupo?.congeladas ?? []
      if (congeladas.length > 0) {
        setAvisoGrupo(`Não aplicado em ${congeladas.join(', ')}: orçamento aprovado (congelado).`)
      } else if (resp?.grupo?.erro) {
        setAvisoGrupo(resp.grupo.erro)
      }
      // 2026-11-30: o HSP usado e a fonte dele ficam gravados no projeto.
      const hspUsado = num(resultado?.input_normalizado?.irradiancia_kwh_m2_dia ?? valores.irradiancia_kwh_m2_dia)
      const fonteGravar = FONTE_GRAVADA[hspFonte?.origem] ?? null
      if (hspUsado !== null && fonteGravar && (
        num(projeto?.localizacao?.irradiancia_kwh_kwp_dia) !== hspUsado
        || projeto?.localizacao?.fonte_irradiancia !== fonteGravar)) {
        try {
          await acoes.salvarEtapa('localizacao', {
            ...(projeto?.localizacao ?? {}),
            ...(lat !== null && lon !== null ? { latitude: lat, longitude: lon } : {}),
            irradiancia_kwh_kwp_dia: hspUsado,
            fonte_irradiancia: fonteGravar,
          })
        } catch { /* o dimensionamento já foi salvo; a fonte é rastro, não bloqueia */ }
      }
      // FV-COM-001: a necessidade vira a cotação vigente — só se mudou. É do
      // grupo: o servidor replica nas outras opções.
      if (cotacoes) {
        const premissasNovas = premissasDaNecessidade(projeto, {
          consumoAlvo,
          hsp: resultado?.input_normalizado?.irradiancia_kwh_m2_dia ?? valores.irradiancia_kwh_m2_dia,
          inflacao: inflacaoConfig,
        })
        if (premissasMudaram(premissasNovas, ultimaCotacao(cotacoes.lista))) {
          await cotacoes.acoes.criar({
            rotulo: 'Necessidade do cliente',
            // Sem topologia decidida, a cotação declara que ainda não há.
            tecnologia: lerPreliminar(projeto).tipo ?? 'a_definir',
            premissas: premissasNovas,
            necessidade_do_grupo: true,
          })
        }
      }
      setConsumoAlvoRasc(null)
      setResultado(null)
      setPremissas(null)
      setSalvo(true)
      setAvancar(true)
    } catch (e) {
      setErroAcao(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setSalvando(false)
    }
  }

  if (carregando) return <p className="p-6 text-sm text-slate-500">Carregando…</p>
  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!projeto) return <p className="p-6 text-sm text-slate-500">Projeto não encontrado.</p>

  const r = resultado?.resultado ?? null
  const normalizado = resultado?.input_normalizado ?? null
  const potModulo = entradas.find((e) => e.chave === 'pot_modulo_w')?.valor ?? null
  const local = [projeto?.local_resolvido?.cidade, projeto?.local_resolvido?.estado].filter(Boolean).join('/')

  // O quadro mostra o cálculo novo (ainda não salvo) ou, sem ele, o gravado.
  const numeros = r
    ? [['Potência necessária', r.potencia_kwp, 'kWp'], ['Geração mensal', r.geracao_mensal_kwh, 'kWh'],
      ['Geração anual', r.geracao_anual_kwh, 'kWh'], ['Módulos (mín.)', r.qtd_modulos_estimada, ''],
      ['Área ocupada', r.area_ocupacao_m2, 'm²']]
    : [['Potência necessária', dim?.potencia_kwp, 'kWp'], ['Geração mensal', dim?.geracao_mensal_kwh, 'kWh'],
      ['Geração anual', dim?.geracao_anual_kwh, 'kWh'], ['Módulos (mín.)', dim?.num_paineis, ''],
      ['Área ocupada', dim?.area_total_m2, 'm²']]
  const temNumeros = numeros.some(([, v]) => v != null)

  return (
    <section className="mx-auto max-w-[96rem] p-6">
      <div className="rounded border border-slate-300 bg-white p-4" data-testid="quadro-necessidade">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Necessidade do cliente</h2>
          {emGrupo && (
            <span className="rounded bg-sky-50 px-2 py-0.5 text-xs text-sky-800" data-testid="necessidade-do-grupo">
              vale para todas as opções
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Conta do cliente + sol do local = quanto o sistema precisa gerar.
          {emGrupo && ' Mesmo cliente, telhado e clima em todas as opções; o que muda entre elas é o kit.'}
        </p>

        {/* ── Consumo ─────────────────────────────────────────────────────── */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="text-sm">
            <p className="text-slate-500">Consumo da conta</p>
            <p className="mt-1 text-lg font-semibold text-slate-900" data-testid="consumo-conta">
              {consumoConta === null ? '—' : `${consumoConta} kWh/mês`}
            </p>
            {consumoConta === null && (
              <p className="text-xs text-amber-700">A conta não trouxe o consumo. Informe ao lado.</p>
            )}
          </div>
          <label className="text-sm">
            <span className="text-slate-500">Consumo a atender (kWh/mês)</span>
            <input
              aria-label="Consumo a atender" type="number" min="0" step="any"
              value={consumoAlvo}
              onChange={(e) => { setConsumoAlvoRasc(e.target.value); setResultado(null); setSalvo(false) }}
              className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-lg font-semibold"
            />
            {(() => {
              const pct = acrescimoSobreConta(consumoAlvo, consumoConta)
              if (pct === null || pct === 0) {
                return <span className="mt-1 block text-xs text-slate-500">Igual ao da conta.</span>
              }
              return (
                <span className="mt-1 block text-xs text-sky-800" data-testid="acrescimo-consumo">
                  {pct > 0 ? `+${pct}%` : `${pct}%`} em relação à conta.
                </span>
              )
            })()}
          </label>
        </div>

        {/* ── Sol do local ────────────────────────────────────────────────── */}
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium text-slate-800">
              Sol do local{local ? ` · ${local}` : ''}
            </p>
            {temCoordenadas && (
              <button type="button" onClick={() => consultarHsp()} disabled={consultando}
                className="text-xs text-sky-800 underline disabled:opacity-50">
                {consultando ? 'Consultando…' : 'Consultar novamente'}
              </button>
            )}
          </div>
          <div role="radiogroup" aria-label="Fonte da irradiância" className="mt-2 flex flex-wrap gap-2">
            {FONTES_HSP.map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={fonteHsp === f.id}
                title={f.desc}
                disabled={consultando || !temCoordenadas}
                onClick={() => escolherFonteHsp(f.id)}
                className={`rounded-full border px-3 py-1 text-xs disabled:opacity-50 ${fonteHsp === f.id
                  ? 'border-amber-500 bg-amber-50 text-slate-900' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                {f.rotulo}
              </button>
            ))}
          </div>
          {!temCoordenadas && localizando ? (
            <p className="mt-2 text-xs text-slate-500">Localizando pelo endereço / cidade do projeto…</p>
          ) : !temCoordenadas ? (
            <p className="mt-2 text-xs text-amber-700">
              Sem localização do projeto: informe o HSP abaixo, ou cidade e UF no Cadastro.
            </p>
          ) : consultando ? (
            <p className="mt-2 text-xs text-slate-500">Consultando a fonte…</p>
          ) : erroHsp ? (
            <div className="mt-2 text-xs text-red-700">
              <p>Não foi possível consultar: {erroHsp}. O HSP continua editável abaixo.</p>
              {fonteHsp === 'inpe' && (
                <button type="button" onClick={() => escolherFonteHsp('nasa')}
                  className="mt-1 rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50">
                  Usar NASA POWER
                </button>
              )}
            </div>
          ) : hspFonte ? (
            <p className="mt-2 text-xs text-slate-600">
              <span className="font-medium text-slate-900">{hspFonte.valor} kWh/m²·dia</span>
              {' · '}{ORIGEM_HSP[hspFonte.origem]?.rotulo ?? hspFonte.origem ?? '—'}
              {hspFonte.ponto && (
                <span data-testid="ponto-atlas">
                  {' · ponto do Atlas a '}{hspFonte.ponto.distancia_km} km ({hspFonte.ponto.uf})
                </span>
              )}
              {hspFonte.inclinadoDia != null && ` · inclinado na latitude: ${hspFonte.inclinadoDia}`}
              {hspFonte.mensagem && <span className="block text-amber-700">{hspFonte.mensagem}</span>}
              {hspFonte.origem === 'padrão' && (
                <span className="block text-amber-700">
                  Valor genérico do servidor, não do local — não foi usado. Informe o HSP.
                </span>
              )}
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              {num(premissasIniciais.irradiancia_kwh_m2_dia) !== null
                ? 'HSP gravado no projeto. Escolha a fonte para consultar de novo.'
                : 'HSP ainda não consultado.'}
            </p>
          )}
          {temCoordenadas && origemCoordenadas && (
            <p className="mt-0.5 text-[11px] text-slate-400" data-testid="origem-coordenadas">
              Local: {ROTULO_ORIGEM_COORDENADAS[origemCoordenadas] ?? origemCoordenadas}
              {' '}({lat.toFixed(4)}, {lon.toFixed(4)}).
            </p>
          )}
          {/* 2026-12-22: o mapa foi para a página Projeto; aqui só a situação. */}
          <StatusDoLocal projeto={projeto} />
          {!consultando && !erroHsp && (hspFonte?.mensal || hspFonte?.base?.mensal) && (
            <GraficoHspMensal
              mensal={hspFonte.mensal ?? hspFonte.base.mensal}
              inclinado={hspFonte.mensal ? hspFonte.inclinado : (hspFonte.base?.inclinado ?? null)} />
          )}
        </div>

        {/* ── Premissas ───────────────────────────────────────────────────── */}
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
          {PREMISSAS.map((p) => (
            <label key={p.chave} className="text-sm">
              <span className="text-slate-600">{p.rotulo}</span>
              <input
                aria-label={p.rotulo}
                type="number" min="0" step="any"
                value={valores[p.chave]}
                onChange={(e) => editar(p.chave, e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 px-2 py-1"
              />
              {p.ajuda && <span className="mt-1 block text-[11px] text-slate-500">{p.ajuda}</span>}
              {p.chave === 'perdas_pct' && perdasPadrao !== null && valores.perdas_pct === String(perdasPadrao) && (
                <span className="mt-1 block text-[11px] text-slate-500">
                  Valor inicial: {ROTULO_ORIGEM_EFICIENCIA.configurado} — eficiência de{' '}
                  {+(100 - perdasPadrao).toFixed(2)}%.
                </span>
              )}
            </label>
          ))}
        </div>
        {faltando.length > 0 && (
          <p className="mt-2 text-xs text-amber-700">
            Faltam entradas obrigatórias: {faltando.map((f) => f.rotulo).join(', ')}.
          </p>
        )}

        {/* ── Resultado ───────────────────────────────────────────────────── */}
        <div className="mt-4 border-t border-slate-100 pt-3">
          <p className="text-xs font-medium text-slate-500" data-testid="estado-necessidade">
            {calculando ? 'Calculando…'
              : r ? 'Calculado agora — salve para gravar'
                : temNumeros ? 'Gravado no projeto'
                  : editado && !premissasCompletas ? 'Preencha HSP, perdas e folga para calcular.'
                    : 'Ajuste qualquer valor acima e o cálculo sai sozinho.'}
          </p>
          {temNumeros && (
            <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {numeros.map(([k, v, u]) => (
                <div key={k}>
                  <dt className="text-[11px] text-slate-500">{k}</dt>
                  <dd className={`text-sm font-semibold ${r ? 'text-sky-900' : 'text-slate-900'}`}>
                    {v == null ? '—' : `${v} ${u}`.trim()}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <p className="mt-2 text-[11px] text-slate-500">
            Potência do módulo: {potModulo != null
              ? `${potModulo} W (placa da opção) — só estima a quantidade mínima.`
              : '550 W de referência, ainda não escolhido — só estima a quantidade mínima.'}
            {!r && dim?.performance_ratio != null && (
              <> Eficiência: {+(dim.performance_ratio * 100).toFixed(2)}%
                {dim.performance_ratio_origem
                  ? ` (${ROTULO_ORIGEM_EFICIENCIA[dim.performance_ratio_origem] ?? dim.performance_ratio_origem})` : ''}.</>
            )}
          </p>
          {normalizado && (
            <p className="mt-1 text-[11px] text-slate-500">
              Calculado com HSP {normalizado.irradiancia_kwh_m2_dia}, perdas{' '}
              {normalizado.perdas_pct}%, folga {normalizado.margem_pct}% e módulo de{' '}
              {normalizado.pot_modulo_w} W. Motor v{resultado?.metadados?.versao_motor}.
              {' '}O financeiro deste motor não é usado: o do projeto é o contrato V1.
            </p>
          )}
          {r && (
            <button
              type="button" onClick={salvar} disabled={salvando}
              className="mt-3 rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:bg-slate-400"
            >
              {salvando ? 'Salvando…' : emGrupo ? 'Salvar necessidade (todas as opções)' : 'Salvar necessidade'}
            </button>
          )}
          {erroAcao && <p role="alert" className="mt-2 text-sm text-red-600">{erroAcao}</p>}
          {salvo && (
            <p className="mt-2 text-sm text-emerald-700">
              Necessidade salva{emGrupo ? ' — vale para todas as opções' : ''}.
            </p>
          )}
          {avisoGrupo && <p className="mt-1 text-xs text-amber-700" data-testid="aviso-grupo">{avisoGrupo}</p>}
        </div>
      </div>
    </section>
  )
}
