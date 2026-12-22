import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import MotivoSolicitacao from '../../componentes/MotivoSolicitacao'
import { useProjeto } from '../../providers/ProjetoProvider'
import { resolverTensaoRede, ROTULO_ORIGEM_TENSAO } from '../../../utils/tensaoRede'
import { lerDadosDaConta, MIMETYPES_CONTA } from '../../../services/contasClienteApi'
import LocalInstalacao from '../../componentes/LocalInstalacao'
import { areaMinima, localExigido, pontoConfirmado, distanciaM, TOLERANCIA_M, M2_POR_KWP } from '../../localDoProjeto'
import { resolverCoordenadas } from '../../coordenadasDoProjeto'
import { geocodificarEndereco } from '../../../services/geocodingApi'
import { consultarIrradiancia } from '../../api/agregadosFvApi'
import { eficienciaPadraoConfigurada } from '../../../services/fvPadroesApi'
import { resolverEficienciaPadrao } from '../../../utils/eficienciaPadrao'

/**
 * EtapaProjeto — identificação + DADOS TÉCNICOS do projeto — FV-UX-018.
 *
 * ── Por que esta tela passou a gravar ────────────────────────────────────────
 * A FV-OPS-001 mediu o fluxo inteiro pela API canônica e encontrou um único
 * ponto de fuga: para informar consumo, ligação, tensão, concessionária e UF o
 * usuário precisava sair da nova UX e abrir o wizard legado. Não faltava
 * domínio nem endpoint — faltava tela.
 *
 * ── O que ela usa ────────────────────────────────────────────────────────────
 * `PUT /api/projetos-fv/:id/etapa`, que já existia, com duas etapas da lista
 * fechada do servidor:
 *
 *   `fatura`      → fatura_extracao.{concessionaria, tipo_ligacao, tensao_v,
 *                   consumo_mensal_kwh, valor_kwh}   — merge por campo
 *   `localizacao` → localizacao.estado (a UF)        — SUBSTITUI o subdocumento
 *
 * Nenhum campo novo, nenhum agregado novo, nenhuma rota nova.
 *
 * 2026-12-22 — o mapa do local saiu da Necessidade e fica aberto aqui, ao lado
 * dos campos (inspiração: SolarEdge). Marcar o local é obrigatório para gerar
 * a proposta nos projetos novos (localDoProjeto.js). Ao lado, a área mínima
 * estimada (5 m²/kWp). Endereço trocado é localizado de novo ao salvar; a
 * confirmação só cai se o ponto novo ficar a mais de 300 m.
 *
 * 2026-12-22 — "Ler conta de energia deste projeto", ao lado da UC: a mesma
 * leitura de Clientes (`/api/fatura/extrair`) gravada pelo `POST /:id/conta` no
 * próprio projeto. Valor já gravado e diferente nunca é trocado sem o operador
 * escolher (409 CONTA_CONFLITO → Substituir / Manter / Cancelar).
 *
 * ── Substituição vs. merge ───────────────────────────────────────────────────
 * O handler de `fatura` grava por dot-notation, campo a campo. O de
 * `localizacao` faz `$set.localizacao = dados` — objeto inteiro. Por isso a UF
 * é enviada sobre uma CÓPIA do que o servidor devolveu: mandar só `{estado}`
 * apagaria coordenadas, geocodificação e a fundação climática (Tmin/Tmax), que
 * é exatamente o que decide a Voc_max das strings.
 *
 * ── Ausência não é zero ──────────────────────────────────────────────────────
 * O estado do formulário é sempre string. Campo em branco vira `null` (o
 * servidor grava ausência); `0` digitado chega como zero. Nenhum valor é
 * sugerido, calculado ou completado aqui — a tela coleta e exibe, nada mais.
 */

/** Valores que o schema declara para o tipo de ligação. Lista fechada. */
const LIGACOES = ['Monofásico', 'Bifásico', 'Trifásico']

const UFS = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT',
  'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
]

/**
 * Campos técnicos, com a etapa do servidor que grava cada um.
 * `tipo: 'numero'` só descreve o input — nenhuma conversão de unidade acontece.
 */
const CAMPOS = [
  // Local da instalação — de CADA projeto (2026-12-08): o cliente pode ter
  // várias usinas, cada uma com sua UC e seu endereço.
  { chave: 'numero_cliente', etapa: 'fatura', rotulo: 'UC (nº da unidade consumidora)', tipo: 'texto', grupo: 'local' },
  { chave: 'endereco_completo', etapa: 'localizacao', rotulo: 'Endereço da instalação (rua e número)', tipo: 'texto', grupo: 'local', largo: true },
  { chave: 'cep', etapa: 'localizacao', rotulo: 'CEP', tipo: 'texto', grupo: 'local' },
  { chave: 'cidade', etapa: 'localizacao', rotulo: 'Cidade', tipo: 'texto', grupo: 'local' },
  { chave: 'estado', etapa: 'localizacao', rotulo: 'UF', tipo: 'opcoes', opcoes: UFS,
    ajuda: 'Decide Tmin/Tmax de projeto — entra no dimensionamento elétrico das strings.' },
  { chave: 'consumo_mensal_kwh', etapa: 'fatura', rotulo: 'Consumo (kWh/mês)', tipo: 'numero' },
  { chave: 'valor_kwh', etapa: 'fatura', rotulo: 'Tarifa da fatura (R$/kWh)', tipo: 'numero',
    ajuda: 'Tarifa lida na fatura. A tarifa usada no cálculo financeiro é a premissa da Cotação.' },
  { chave: 'tipo_ligacao', etapa: 'fatura', rotulo: 'Tipo de ligação', tipo: 'opcoes', opcoes: LIGACOES },
  { chave: 'tensao_v', etapa: 'fatura', rotulo: 'Tensão (V)', tipo: 'numero' },
  { chave: 'concessionaria', etapa: 'fatura', rotulo: 'Concessionária', tipo: 'texto' },
]

/** Documento → texto do input. `null`/ausente vira '', e `0` continua "0". */
const texto = (v) => (v === null || v === undefined ? '' : String(v))

/**
 * A fatura grava o tipo de ligação como foi lido ("Trifásico 380V"); o select só
 * tem a lista fechada do schema. Sem casar, o select aparecia vazio apesar de o
 * dado existir. Só ESCOLHE a opção que o texto já diz — o gravado não muda até o
 * operador editar, e o que não casa com nenhuma opção continua em branco.
 */
export function ligacaoDaOpcao(valor) {
  const s = texto(valor).trim()
  if (s === '') return ''
  if (LIGACOES.includes(s)) return s
  const n = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const achadas = LIGACOES.filter((l) => n.includes(l.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().slice(0, 4)))
  return achadas.length === 1 ? achadas[0] : ''
}

/** Valores persistidos, na forma que o formulário edita. */
function persistidos(projeto) {
  const fatura = projeto?.fatura_extracao ?? {}
  return {
    consumo_mensal_kwh: texto(fatura.consumo_mensal_kwh),
    valor_kwh: texto(fatura.valor_kwh),
    tipo_ligacao: ligacaoDaOpcao(fatura.tipo_ligacao),
    tensao_v: texto(fatura.tensao_v),
    concessionaria: texto(fatura.concessionaria),
    estado: texto(projeto?.localizacao?.estado),
    numero_cliente: texto(fatura.numero_cliente),
    endereco_completo: texto(projeto?.localizacao?.endereco_completo),
    cep: texto(projeto?.localizacao?.cep),
    cidade: texto(projeto?.localizacao?.cidade),
  }
}

/**
 * Texto do input → valor a enviar.
 * Vazio é AUSÊNCIA (`null`), não zero. Número inválido também é ausência: o
 * campo fica vazio na próxima leitura em vez de gravar NaN.
 */
function paraEnvio(campo, valor) {
  const s = String(valor ?? '').trim()
  if (s === '') return null
  if (campo.tipo !== 'numero') return s
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

const CAMPOS_ENDERECO = ['endereco_completo', 'cep', 'cidade', 'estado']
const semCoordenadas = (o) => (o ? { ...o, latitude: null, longitude: null } : o)

/**
 * Coordenadas para o endereço novo. Ponto confirmado a até 300 m do endereço
 * novo continua valendo (correção de digitação) — as coordenadas ficam nele.
 * Mais longe, vão as do endereço novo e o servidor derruba a confirmação.
 * Sem achar o endereço, nada muda (o operador confere no mapa).
 */
export async function coordenadasDoEnderecoNovo(projeto, dadosLoc, geocodificar = geocodificarEndereco) {
  const c = await resolverCoordenadas(
    { ...projeto, localizacao: semCoordenadas(dadosLoc), fatura_extracao: semCoordenadas(projeto?.fatura_extracao) },
    geocodificar)
  if (!c) return null
  const p = pontoConfirmado(projeto?.localizacao)
  if (p) {
    const d = distanciaM(p.latitude, p.longitude, c.latitude, c.longitude)
    if (d !== null && d <= TOLERANCIA_M) return null
  }
  return {
    latitude: c.latitude, longitude: c.longitude, geocoding_origem: c.origem,
    geocoding_confianca: c.confianca ?? null, geocodificado_em: new Date().toISOString(),
  }
}

/** Área mínima estimada (5 m²/kWp), ao lado do mapa. Só mostra; não grava. */
function AreaMinima({ projeto, lat, lon }) {
  const [hspConsultado, setHspConsultado] = useState(null)
  const [eficiencia, setEficiencia] = useState(null)   // { valor, origem }
  const hspGravado = Number(projeto?.localizacao?.irradiancia_kwh_kwp_dia) || null
  const uf = projeto?.local_resolvido?.estado ?? projeto?.localizacao?.estado ?? null

  useEffect(() => {
    let vivo = true
    eficienciaPadraoConfigurada().then((cfg) => { if (vivo) setEficiencia(resolverEficienciaPadrao(cfg)) })
      .catch(() => { if (vivo) setEficiencia(resolverEficienciaPadrao(null)) })
    return () => { vivo = false }
  }, [])
  useEffect(() => {
    if (hspGravado || lat === null || lon === null) return undefined
    let vivo = true
    consultarIrradiancia({ latitude: lat, longitude: lon, fonte: 'inpe', uf })
      .then((r) => {
        const v = Number(r?.hsp_dia)
        if (vivo && ['inpe-labren', 'nasa-power'].includes(r?.fonte) && v > 0) setHspConsultado({ valor: v, fonte: r.fonte })
      })
      .catch(() => {})
    return () => { vivo = false }
  }, [hspGravado, lat, lon, uf])

  const hsp = hspGravado ?? hspConsultado?.valor ?? null
  const r = areaMinima({
    potenciaKwp: projeto?.dimensionamento?.potencia_kwp,
    consumo: projeto?.fatura_extracao?.consumo_mensal_kwh,
    hsp, eficiencia: eficiencia?.valor,
  })
  return (
    <div className="rounded border border-slate-300 bg-white px-3 py-2 text-xs" data-testid="area-minima">
      <h4 className="text-sm font-semibold text-slate-900">Área mínima estimada</h4>
      {r.falta ? (
        <p className="mt-1 text-slate-500">Falta {r.falta.join(', ')} para estimar.</p>
      ) : (
        <>
          <p className="mt-1">
            <span className="text-lg font-semibold text-slate-900">≈ {r.area_m2} m²</span>
            <span className="text-slate-600"> para ≈ {r.kwp} kWp</span>
          </p>
          <p className="mt-0.5 text-slate-500">
            {r.origem === 'necessidade'
              ? `Potência calculada na Necessidade × ${M2_POR_KWP} m²/kWp.`
              : `Estimativa: consumo ÷ (HSP ${hsp} × 30 × eficiência ${eficiencia.valor}${eficiencia.origem === 'configurado' ? '' : ', padrão do sistema'}) × ${M2_POR_KWP} m²/kWp.`}
            {' '}Só módulos, sem corredores: confira no local.
          </p>
        </>
      )}
    </div>
  )
}

export default function EtapaProjeto() {
  const { projeto, carregando, erro, acoes } = useProjeto()

  const original = useMemo(() => persistidos(projeto), [projeto])
  const [rascunho, setRascunho] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [erroSalvar, setErroSalvar] = useState(null)
  const [salvo, setSalvo] = useState(false)
  // Conta de energia DESTE projeto (2026-12-22): mesma leitura de Clientes.
  const arquivoConta = useRef(null)
  const [lendoConta, setLendoConta] = useState(false)
  const [conta, setConta] = useState(null)        // { dados, nome, conflitos } aguardando decisão
  const [msgConta, setMsgConta] = useState(null)  // { tipo: 'ok'|'erro', texto, avisos? }

  // Sem coordenadas, o projeto ainda sabe onde fica (conta, endereço, cidade):
  // localiza uma vez e grava — o mapa abre ali.
  const [localizando, setLocalizando] = useState(false)
  const [semLocal, setSemLocal] = useState(false)
  const latDe = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
  const lat = latDe(projeto?.localizacao?.latitude)
  const lon = latDe(projeto?.localizacao?.longitude)
  const latGravada = lat !== null && lon !== null
  useEffect(() => {
    if (!projeto || latGravada || localizando || semLocal) return undefined
    let vivo = true
    setLocalizando(true)
    resolverCoordenadas(projeto, geocodificarEndereco)
      .then(async (c) => {
        if (!vivo) return
        if (!c) { setSemLocal(true); return }
        await acoes.salvarEtapa('localizacao', {
          ...(projeto.localizacao ?? {}),
          latitude: c.latitude, longitude: c.longitude,
          geocoding_origem: c.origemGravar !== undefined ? c.origemGravar : c.origem,
          geocoding_confianca: c.confianca ?? null,
          geocodificado_em: new Date().toISOString(),
        })
      })
      .catch(() => vivo && setSemLocal(true))
      .finally(() => vivo && setLocalizando(false))
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projeto?._id, latGravada, semLocal])

  // O operador mexeu na tensão (inclusive apagou)? Então a derivação não volta.
  const [tensaoTocada, setTensaoTocada] = useState(false)
  const base = rascunho ?? original

  // Tensão derivada (regra da rede): PREENCHE o campo vazio como rascunho, com a
  // origem declarada embaixo. Só é gravada quando o operador salva.
  const sugestaoTensao = resolverTensaoRede({
    // Não editado: usa o texto gravado ("Trifásico 380V" carrega a tensão); o select
    // mostra só a opção normalizada.
    tipoLigacao: base.tipo_ligacao === original.tipo_ligacao
      ? (projeto?.fatura_extracao?.tipo_ligacao ?? base.tipo_ligacao)
      : base.tipo_ligacao,
    concessionaria: base.concessionaria,
    uf: base.estado,
  })
  const tensaoDerivada = !base.tensao_v && !tensaoTocada && sugestaoTensao.valor ? sugestaoTensao.valor : null
  const valores = tensaoDerivada ? { ...base, tensao_v: tensaoDerivada } : base
  const alterados = CAMPOS.filter((c) => valores[c.chave] !== original[c.chave])

  function editar(chave, valor) {
    if (chave === 'tensao_v') setTensaoTocada(true)
    setRascunho({ ...valores, [chave]: valor })
    setSalvo(false)
  }

  async function salvar(ev) {
    ev.preventDefault()
    if (alterados.length === 0) return
    setSalvando(true)
    setErroSalvar(null)
    try {
      // Só os campos alterados, agrupados pela etapa que os grava.
      const dadosFatura = {}
      for (const c of alterados.filter((c) => c.etapa === 'fatura')) {
        dadosFatura[c.chave] = paraEnvio(c, valores[c.chave])
      }
      if (Object.keys(dadosFatura).length > 0) {
        await acoes.salvarEtapa('fatura', dadosFatura)
      }

      const locAlterados = alterados.filter((c) => c.etapa === 'localizacao')
      if (locAlterados.length > 0) {
        // `localizacao` é substituída inteira pelo servidor — vai sobre a cópia
        // do que ele devolveu, não sobre um objeto montado do zero.
        const dadosLoc = { ...(projeto?.localizacao ?? {}) }
        for (const c of locAlterados) dadosLoc[c.chave] = paraEnvio(c, valores[c.chave])
        // Endereço trocado: localiza de novo (falha na busca não impede salvar).
        if (locAlterados.some((c) => CAMPOS_ENDERECO.includes(c.chave))) {
          const novas = await coordenadasDoEnderecoNovo(projeto, dadosLoc).catch(() => null)
          if (novas) Object.assign(dadosLoc, novas)
          setSemLocal(false)
        }
        await acoes.salvarEtapa('localizacao', dadosLoc)
      }

      setRascunho(null)
      setSalvo(true)
    } catch (e) {
      setErroSalvar(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setSalvando(false)
    }
  }

  async function gravarConta(dados, nome, conflitos) {
    const r = await acoes.anexarConta({ dados, arquivo_nome: nome, conflitos })
    setConta(null)
    setRascunho(null)
    const n = r?.aplicados?.length ?? 0
    const mantidos = r?.mantidos?.length ?? 0
    setMsgConta({
      tipo: 'ok',
      texto: n === 0 ? 'Conta lida: nada novo para preencher.'
        : `Conta lida: ${n} campo(s) preenchido(s) neste projeto.${mantidos ? ` ${mantidos} mantido(s) como estavam.` : ''}`,
      avisos: r?.avisos ?? [],
    })
  }

  async function lerConta(arquivo) {
    if (!arquivo) return
    setMsgConta(null); setConta(null)
    if (!MIMETYPES_CONTA.includes(arquivo.type)) {
      setMsgConta({ tipo: 'erro', texto: 'Envie a conta em PDF ou imagem (JPG, PNG, WEBP).' })
      return
    }
    setLendoConta(true)
    try {
      const lida = await lerDadosDaConta(arquivo)
      const dados = lida?.dados ?? lida ?? {}
      try {
        await gravarConta(dados, arquivo.name, 'perguntar')
      } catch (e) {
        if (e.codigo !== 'CONTA_CONFLITO') throw e
        // Valores diferentes dos já gravados: nada foi gravado, o operador decide.
        setConta({ dados, nome: arquivo.name, conflitos: e.conflitos ?? [] })
      }
    } catch (e) {
      setMsgConta({ tipo: 'erro', texto: `Não foi possível ler a conta: ${e.codigo ? `${e.message} (${e.codigo})` : e.message}` })
    } finally {
      setLendoConta(false)
    }
  }

  async function decidirConta(modo) {
    if (!conta) return
    setLendoConta(true)
    try {
      await gravarConta(conta.dados, conta.nome, modo)
    } catch (e) {
      setMsgConta({ tipo: 'erro', texto: e.codigo ? `${e.message} (${e.codigo})` : e.message })
    } finally {
      setLendoConta(false)
    }
  }

  if (carregando) return <p className="p-6 text-sm text-slate-500">Carregando…</p>
  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!projeto) return <p className="p-6 text-sm text-slate-500">Projeto não encontrado.</p>

  // Cliente e Cidade/UF não se repetem aqui: o nome está em "Dados do
  // cliente" e o local da instalação nos campos editáveis logo abaixo.
  const identificacao = [
    ['Nome', projeto.nome],
    ['Tipo', projeto.tipo_projeto ?? '—'],
    ['Instalação (topologia)', projeto.instalacao_ref ? 'vinculada' : 'não vinculada'],
  ]

  const cliente = projeto.clienteId && typeof projeto.clienteId === 'object' ? projeto.clienteId : null
  const dadosCliente = cliente ? [
    ['Nome', cliente.nome, true],
    ['CPF / CNPJ', cliente.cpf_cnpj],
    ['Telefone', cliente.telefone],
    ['E-mail', cliente.email, true],
  ] : []

  // Projetos importados do SolarMarket têm `distribuidora` na raiz, e o adapter
  // do unifilar dá precedência a ela. Editar a concessionária da fatura nesses
  // projetos não muda o diagrama — a tela avisa em vez de fingir que mudou.
  const distribuidoraRaiz = projeto.distribuidora ?? null

  return (
    <section className="mx-auto max-w-6xl p-6">
      {/* Dados PESSOAIS do cliente (nome, CPF/CNPJ, contato). O endereço de
          cadastro não aparece: o endereço e a UC que valem são os da
          instalação, no projeto abaixo — evita confusão (2026-12-08). */}
      {cliente && (
        <div className="rounded border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2">
            <h3 className="text-sm font-semibold text-slate-900">Dados do cliente</h3>
            {cliente._id && (
              <Link to={`/clientes/${cliente._id}`} className="text-xs font-medium text-orange-700 underline">
                Abrir / editar cadastro do cliente
              </Link>
            )}
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 px-4 py-3 text-sm sm:grid-cols-2">
            {dadosCliente.map(([k, v, largo]) => (
              <div key={k} className={largo ? 'sm:col-span-2' : ''}>
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">{k}</dt>
                <dd className={v ? 'font-medium text-slate-900' : 'text-amber-700'}>{v || 'não informado'}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="mt-6 rounded border border-slate-300 bg-white">
        <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900">Projeto</h2>
        <dl className="divide-y divide-slate-200 text-sm">
          {identificacao.map(([k, v]) => (
            <div key={k} className="flex gap-2 px-4 py-2">
              <dt className="w-48 shrink-0 text-slate-500">{k}</dt>
              <dd className="text-slate-900">{v || '—'}</dd>
            </div>
          ))}
        </dl>
      <form onSubmit={salvar} className="border-t border-slate-200 p-4">
        <input
          ref={arquivoConta} type="file" accept={MIMETYPES_CONTA.join(',')} className="hidden"
          aria-label="Conta de energia deste projeto" data-testid="arquivo-conta"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; lerConta(f) }}
        />
        <h3 className="text-sm font-semibold text-slate-900">Local da instalação e dados técnicos</h3>
        <p className="mt-1 text-xs text-slate-500">
          Campo em branco significa não informado — nenhum valor é assumido.
          UC e endereço são os da instalação deste projeto (podem diferir do cadastro do cliente).
        </p>

        <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div className="grid content-start gap-3 sm:grid-cols-2">
          {CAMPOS.map((campo) => (
            <label key={campo.chave} className={`text-sm ${campo.largo ? 'sm:col-span-2' : ''}`}>
              <span className="text-slate-600">{campo.rotulo}</span>
              {campo.tipo === 'opcoes' ? (
                <select
                  aria-label={campo.rotulo}
                  value={valores[campo.chave]}
                  onChange={(e) => editar(campo.chave, e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1"
                >
                  <option value="">não informado</option>
                  {campo.opcoes.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input
                  aria-label={campo.rotulo}
                  type={campo.tipo === 'numero' ? 'number' : 'text'}
                  {...(campo.tipo === 'numero' ? { min: '0', step: 'any' } : {})}
                  value={valores[campo.chave]}
                  onChange={(e) => editar(campo.chave, e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1"
                />
              )}
              {campo.chave === 'numero_cliente' && (
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={lendoConta || alterados.length > 0 || Boolean(conta)}
                    onClick={(e) => { e.preventDefault(); arquivoConta.current?.click() }}
                    className="rounded border border-orange-300 px-2 py-0.5 font-medium text-orange-700 hover:bg-orange-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
                  >
                    {lendoConta ? 'Lendo a conta…' : 'Ler conta de energia deste projeto'}
                  </button>
                  {alterados.length > 0 && !lendoConta && (
                    <span className="text-slate-500">Salve ou descarte as alterações antes de ler a conta.</span>
                  )}
                </span>
              )}
              {campo.ajuda && (
                <span className="mt-1 block text-xs text-slate-500">{campo.ajuda}</span>
              )}
              {campo.chave === 'tensao_v' && tensaoDerivada && (
                <span className="mt-1 block text-xs text-amber-700" data-testid="tensao-derivada">
                  Preenchida: {ROTULO_ORIGEM_TENSAO[sugestaoTensao.origem]}. Salve para gravar.
                </span>
              )}
              {campo.chave === 'tensao_v' && sugestaoTensao.valor && !valores.tensao_v && (
                <span className="mt-1 block text-xs text-amber-700">
                  Sugestão {sugestaoTensao.valor} V — {ROTULO_ORIGEM_TENSAO[sugestaoTensao.origem]}.{' '}
                  <button
                    type="button" className="underline"
                    onClick={() => editar('tensao_v', sugestaoTensao.valor)}
                  >
                    Usar {sugestaoTensao.valor} V
                  </button>
                </span>
              )}
              {campo.chave === 'tensao_v' && !sugestaoTensao.valor && !valores.tensao_v && (
                <span className="mt-1 block text-xs text-slate-500">
                  Não informada e sem regra para derivar — nenhum valor é assumido.
                </span>
              )}
            </label>
          ))}
        </div>

        {/* 2026-12-22: o local no mapa, aberto ao lado dos dados (SolarEdge). */}
        <div className="space-y-3">
          <LocalInstalacao
            key={projeto._id}
            projetoId={projeto._id}
            localizacao={projeto.localizacao} latitude={lat} longitude={lon}
            origem={projeto.localizacao?.geocoding_origem ?? null}
            endereco={projeto.localizacao?.endereco_completo ?? projeto.fatura_extracao?.endereco ?? null}
            obrigatorio={localExigido(projeto)}
            salvar={(dados) => acoes.salvarEtapa('localizacao', dados)} />
          {!latGravada && localizando && <p className="text-xs text-slate-500">Localizando o endereço…</p>}
          <AreaMinima projeto={projeto} lat={lat} lon={lon} />
        </div>
        </div>

        {conta && (
          <div role="alertdialog" aria-label="Conta diverge do projeto" className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-xs">
            <p className="font-medium text-amber-900">
              A conta traz valores diferentes dos que este projeto já tem. Nada foi gravado ainda.
            </p>
            <ul className="mt-2 space-y-1">
              {conta.conflitos.map((c) => (
                <li key={c.campo} className="text-slate-800">
                  <strong>{c.rotulo}</strong>: no projeto “{Array.isArray(c.atual) ? `${c.atual.length} meses` : String(c.atual)}”
                  {' → '}na conta “{Array.isArray(c.lido) ? `${c.lido.length} meses` : String(c.lido)}”
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={lendoConta} onClick={() => decidirConta('substituir')}
                className="rounded bg-amber-700 px-2 py-1 font-medium text-white hover:bg-amber-800 disabled:bg-slate-400">
                Substituir pelos da conta
              </button>
              <button type="button" disabled={lendoConta} onClick={() => decidirConta('manter')}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-700 hover:bg-slate-50">
                Manter os do projeto (preencher só o vazio)
              </button>
              <button type="button" disabled={lendoConta} onClick={() => setConta(null)}
                className="rounded px-2 py-1 text-slate-600 underline">
                Cancelar
              </button>
            </div>
          </div>
        )}
        {msgConta && (
          <div role={msgConta.tipo === 'erro' ? 'alert' : 'status'} className={`mt-3 text-xs ${msgConta.tipo === 'erro' ? 'text-red-600' : 'text-emerald-700'}`}>
            {msgConta.texto}
            {(msgConta.avisos ?? []).map((a) => <span key={a} className="block text-amber-700">{a}</span>)}
          </div>
        )}

        {distribuidoraRaiz && (
          <p className="mt-3 text-xs text-amber-700">
            Este projeto tem a distribuidora “{distribuidoraRaiz}” gravada na importação,
            e ela tem precedência sobre a concessionária da fatura no unifilar.
          </p>
        )}

        {erroSalvar && <p role="alert" className="mt-3 text-xs text-red-600">{erroSalvar}</p>}
        {salvo && alterados.length === 0 && (
          <p className="mt-3 text-xs text-emerald-700">Dados técnicos salvos.</p>
        )}

        <div className="mt-4 flex items-center gap-2">
          <button
            type="submit"
            disabled={salvando || alterados.length === 0}
            className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:bg-slate-400"
          >
            {salvando ? 'Salvando…' : 'Salvar dados técnicos'}
          </button>
          {alterados.length > 0 && !salvando && (
            <button
              type="button"
              onClick={() => { setRascunho(null); setErroSalvar(null) }}
              className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              Descartar alterações
            </button>
          )}
          {alterados.length > 0 && (
            <span className="text-xs text-slate-500">
              {alterados.length} campo(s) alterado(s)
            </span>
          )}
        </div>
      </form>
      </div>

      {/* Motivo da solicitação: o comercial escolhe aqui; a homologação só lê. */}
      <MotivoSolicitacao projeto={projeto} salvarEtapa={acoes.salvarEtapa} />
    </section>
  )
}
