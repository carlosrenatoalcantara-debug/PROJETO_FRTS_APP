import AlertaCompacto from '../../../components/ui/AlertaCompacto'
import { useState } from 'react'
import { useUnifilar } from '../../providers/UnifilarProvider'
import { useContrato } from '../../providers/ContratoProvider'
import BotaoAcao from '../../componentes/BotaoAcao'
import { useParams } from 'react-router-dom'
import BotaoSafira from '../../../components/equipamentos/BotaoSafira'
import { salvarNaPastaDoCliente } from '../../utils/pastaClienteOneDrive'

/** Rótulos legíveis dos campos que o servidor nomeia em `proveniencia`/`lacunas`. */
const CAMPO = {
  painel: 'Módulo fotovoltaico',
  inversor: 'Inversor',
  arranjoMPPTs: 'Topologia por MPPT',
  dimensionamento: 'Dimensionamento',
  tipo_ligacao: 'Tipo de ligação',
  tensao: 'Tensão',
  distribuidora: 'Concessionária',
  uf: 'UF (temperatura de projeto)',
  nomeCliente: 'Cliente',
}

/** Ordem de exibição das especificações. Rótulo e unidade — nenhum cálculo. */
const ESPECIFICACOES = [
  ['potencia_cc_kwp', 'Potência CC', 'kWp'],
  ['potencia_ca_kw', 'Potência CA', 'kW'],
  ['num_paineis', 'Módulos', ''],
  ['num_strings', 'Strings', ''],
  ['num_mppts', 'MPPTs', ''],
  ['voc_max_v', 'Voc máx.', 'V'],
  ['isc_total_a', 'Icc total', 'A'],
  ['corrente_ac_a', 'Corrente AC', 'A'],
  ['cabo_dc_mm2', 'Cabo DC', 'mm²'],
  ['cabo_ac_mm2', 'Cabo AC', 'mm²'],
  ['disjuntor_ac_a', 'Disjuntor AC', 'A'],
  ['tensao_ac_v', 'Tensão AC', 'V'],
]

/** Microinversor não tem string nem MPPT; o envelope CC é o da pior ENTRADA. */
const ESPECIFICACOES_MICRO = ESPECIFICACOES
  .filter(([c]) => c !== 'num_strings' && c !== 'num_mppts' && c !== 'isc_total_a')
  .flatMap((e) => e[0] === 'num_paineis'
    ? [e, ['num_microinversores', 'Microinversores', '']]
    : e[0] === 'voc_max_v'
      ? [['voc_max_v', 'Voc máx. (por entrada)', 'V'], ['isc_entrada_max_a', 'Icc por entrada', 'A']]
      : [e])

/** Com otimizador (2026-12-22): sem MPPT a declarar; a tensão da string é a do inversor. */
const ESPECIFICACOES_OTIMIZADOR = ESPECIFICACOES.map((e) => ({
  num_mppts: ['num_otimizadores', 'Otimizadores', ''],
  voc_max_v: ['tensao_string_v', 'Tensão da string', 'V'],
  isc_total_a: ['corrente_string_a', 'Corrente da string', 'A'],
}[e[0]] ?? e))

/**
 * Distância CA (m) inversor/junção → quadro (2026-12-15). Grava no projeto e o
 * servidor recalcula a queda CA (e, se passar de 3 %, o cabo). Vazio apaga.
 */
function CampoDistanciaCA({ valorAtual, carregando, gerar }) {
  const [texto, setTexto] = useState(valorAtual == null ? '' : String(valorAtual))
  const [erroLocal, setErroLocal] = useState(null)
  const [base, setBase] = useState(valorAtual)
  if (valorAtual !== base) { setBase(valorAtual); setTexto(valorAtual == null ? '' : String(valorAtual)) }
  function aplicar() {
    const t = texto.trim().replace(',', '.')
    const d = t === '' ? null : Number(t)
    if (d !== null && !(Number.isFinite(d) && d > 0 && d <= 1000)) { setErroLocal('Informe de 0,1 a 1000 m'); return }
    setErroLocal(null)
    if (d === (valorAtual ?? null)) return
    gerar({ distancia_ca_m: d })
  }
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      Distância CA (m)
      <input aria-label="Distância CA (m)" inputMode="decimal" className="w-20 rounded border border-slate-300 px-2 py-1 text-sm"
        value={texto} disabled={carregando} placeholder="—"
        title="Comprimento do cabo CA do inversor (ou junção dos micros) até o quadro/padrão"
        onChange={(e) => setTexto(e.target.value)} onBlur={aplicar}
        onKeyDown={(e) => { if (e.key === 'Enter') aplicar() }} />
      {erroLocal && <span className="text-xs text-red-600" role="alert">{erroLocal}</span>}
    </label>
  )
}

/** Texto da queda CA declarada pelo servidor (sem recálculo). */
function textoQuedaCA(q) {
  if (!q) return null
  if (q.status === 'nao_avaliada') return { cor: 'slate', texto: `Queda de tensão CA não avaliada — ${q.motivo ?? 'informe a distância CA'}.` }
  const pct = String(q.queda_pct).replace('.', ',')
  const lim = `limite de projeto ${q.limite_pct}%; NBR 5410: máx. 4% no circuito terminal`
  if (q.status === 'ok') return { cor: 'emerald', texto: `Queda de tensão CA: ${pct}% em ${q.distancia_m} m (${lim}).` }
  if (q.status === 'redimensionado') return { cor: 'amber', texto: `Queda de tensão CA: ${String(q.queda_criterio_corrente_pct).replace('.', ',')}% com ${q.secao_criterio_corrente_mm2} mm² em ${q.distancia_m} m — cabo CA aumentado para ${q.secao_mm2} mm² (queda ${pct}%; ${lim}).` }
  return { cor: 'red', texto: `Queda de tensão CA de ${pct}% em ${q.distancia_m} m (cabo ${q.secao_mm2} mm²) excede o limite de ${q.limite_pct}% mesmo com a maior seção da tabela — revise o trajeto ou a posição do quadro.` }
}

/**
 * EtapaUnifilar — FV-UX-016.
 *
 * Apresenta o unifilar produzido pelo motor canônico (FV-DOM-007B). Este
 * componente NÃO calcula Voc, temperatura, condutor, proteção, MPPT, string,
 * fase, BESS nem topologia, e não remonta o SVG: tudo vem pronto do servidor.
 *
 * A tela faz três coisas que o wizard não fazia:
 *
 *  1. distingue o desenho ATUAL do SNAPSHOT congelado, sem fundi-los (M-2);
 *  2. mostra as LACUNAS que o servidor declarou, em vez de exibir um default
 *     como se fosse dado do projeto;
 *  3. mostra de qual campo do projeto cada informação veio (proveniência, M-3).
 */
export default function EtapaUnifilar() {
  const {
    svg, origem, proveniencia, lacunas, especificacoes, impedimento,
    snapshot, temSnapshot, carregando, erro, gerar,
  } = useUnifilar()
  const { id: projetoId } = useParams()
  // A liberação da fase é decisão do servidor — nenhum booleano local de
  // "congelado" é construído aqui (FV-UX-004 / FV-UX-011).
  // FV-DOM-031C: o servidor DECLARA a topologia em `especificacoes.topologia`.
  // A tela não a deduz — só a lê para escolher o texto certo.
  const topologiaMicro = especificacoes?.topologia === 'micro'
  const topologiaOtimizador = especificacoes?.topologia === 'otimizador'
  const { liberadaPara, motivoDe } = useContrato()
  const liberada = liberadaPara('engenharia')
  const motivo = motivoDe('engenharia')

  const [exibindo, setExibindo] = useState('atual')
  const [detalhes, setDetalhes] = useState(false)

  const mostrandoSnapshot = exibindo === 'snapshot' && temSnapshot
  const svgExibido = mostrandoSnapshot ? snapshot.svg : svg
  const [salvoEm, setSalvoEm] = useState(null)
  const [erroSalvar, setErroSalvar] = useState(null)
  async function salvarNaPasta() {
    setErroSalvar(null)
    try {
      const nome = mostrandoSnapshot ? 'Unifilar (congelado).svg' : 'Unifilar.svg'
      setSalvoEm(await salvarNaPastaDoCliente(projetoId, nome, new Blob([svgExibido], { type: 'image/svg+xml' })))
    } catch (e) { if (e?.name !== 'AbortError') setErroSalvar(e.message) }
  }

  return (
    <section className="mx-auto max-w-5xl p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Diagrama Unifilar</h2>
          <p className="text-sm text-slate-500">
            Gerado pelo motor canônico a partir dos dados do projeto.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {especificacoes?.protecao_cc && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              Proteção CC
              <select aria-label="Proteção CC" className="rounded border border-slate-300 px-2 py-1 text-sm"
                value={especificacoes.protecao_cc} disabled={carregando}
                onChange={(e) => gerar({ protecao_cc: e.target.value })}>
                <option value="integrada">Integrada ao inversor</option>
                <option value="string_box">String box</option>
              </select>
            </label>
          )}
          {especificacoes && !impedimento && (
            <CampoDistanciaCA valorAtual={especificacoes.queda_ca?.distancia_m ?? null} carregando={carregando} gerar={gerar} />
          )}
          <BotaoSafira projetoId={projetoId} />
          <BotaoAcao onAcao={gerar}>Regerar</BotaoAcao>
          {svgExibido && <BotaoAcao onAcao={salvarNaPasta} variante="secundario">Salvar na pasta do cliente</BotaoAcao>}
        </div>
      </header>

      {salvoEm && <p className="mt-2 text-sm text-emerald-700" role="status">Salvo em {salvoEm}</p>}
      {erroSalvar && <p className="mt-2 text-sm text-red-600" role="alert">{erroSalvar}</p>}

      {/* ── Fonte exibida: atual × snapshot ─────────────────────────────────── */}
      {temSnapshot && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-white p-3">
          <span className="text-sm text-slate-600">Exibindo:</span>
          {[
            ['atual', 'Dados atuais'],
            ['snapshot', 'Snapshot congelado'],
          ].map(([chave, rotulo]) => (
            <button
              key={chave}
              type="button"
              onClick={() => setExibindo(chave)}
              className={`rounded px-3 py-1 text-sm ${
                exibindo === chave
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-300 text-slate-700 hover:bg-slate-50'}`}
            >
              {rotulo}
            </button>
          ))}
          <span className="text-xs text-slate-500">
            {mostrandoSnapshot
              ? `Congelado em ${snapshot.criado_em ? new Date(snapshot.criado_em).toLocaleDateString('pt-BR') : '—'}${snapshot.versao ? ` · versão ${snapshot.versao}` : ''}`
              : 'O snapshot pode divergir dos dados atuais — são fatos diferentes.'}
          </span>
        </div>
      )}

      {/* ── Estado da fase, segundo o servidor ──────────────────────────────── */}
      {liberada === false && (
        <AlertaCompacto className="mt-3" abertoInicial resumo="Gate: fase bloqueada — motivo abaixo">
          Engenharia ainda não liberada pelo Gate{motivo ? `: ${motivo}` : '.'} O diagrama abaixo
          reflete os dados atuais e não substitui o desenho contratado.
        </AlertaCompacto>
      )}

      {/* ── Lacunas declaradas pelo servidor ────────────────────────────────── */}
      {/* Com impedimento não houve desenho, então "o motor usou valores padrão"
          descreveria algo que não aconteceu. O motivo técnico já cobre o caso. */}
      {!mostrandoSnapshot && !impedimento && lacunas.length > 0 && (
        <AlertaCompacto className="mt-3" resumo={`${lacunas.length} dado(s) ausente(s) no projeto`}>
          <p className="text-xs text-amber-800">
            {/* FV-DOM-031C: a frase depende de qual motor desenhou. O de string
                cai em valores padrão; o de microinversores não assume nada e
                deixa o campo em branco. Dizer "usou valores padrão" num projeto
                micro seria descrever um comportamento que não aconteceu. */}
            {topologiaMicro || topologiaOtimizador
              ? 'O motor deixou estes campos em branco — nenhum valor foi assumido. Preencha-os antes de usar o diagrama para homologação.'
              : 'O motor usou valores padrão para desenhar. Os itens abaixo NÃO descrevem este projeto — preencha-os antes de usar o diagrama para homologação.'}
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {lacunas.map((c) => (
              <li key={c} className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">
                {CAMPO[c] ?? c}
              </li>
            ))}
          </ul>
        </AlertaCompacto>
      )}

      {erro && (
        <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {erro}
        </p>
      )}

      {/* ── Especificações (números do servidor, sem recálculo) ─────────────── */}
      {!mostrandoSnapshot && especificacoes && (
        <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded border border-slate-200 bg-slate-200 sm:grid-cols-4">
          {(topologiaMicro ? ESPECIFICACOES_MICRO : topologiaOtimizador ? ESPECIFICACOES_OTIMIZADOR : ESPECIFICACOES).map(([chave, rotulo, unidade]) => (
            <div key={chave} className="bg-white p-3">
              <p className="text-xs text-slate-500">{rotulo}</p>
              <p className="text-sm font-semibold text-slate-900">
                {especificacoes[chave] ?? '—'}{unidade && ` ${unidade}`}
              </p>
            </div>
          ))}
          {especificacoes.dps && (
            <div className="bg-white p-3 sm:col-span-2">
              <p className="text-xs text-slate-500">DPS DC</p>
              <p className="text-sm font-semibold text-slate-900">
                {especificacoes.dps.modelo} · {especificacoes.dps.nivel}
              </p>
            </div>
          )}
          <div className="bg-white p-3 sm:col-span-2">
            <p className="text-xs text-slate-500">Fases</p>
            <p className="text-sm font-semibold text-slate-900">
              {especificacoes.fases ? `${especificacoes.fases}Ø` : '—'}
            </p>
          </div>
        </div>
      )}

      {!mostrandoSnapshot && textoQuedaCA(especificacoes?.queda_ca) && (() => {
        const q = textoQuedaCA(especificacoes.queda_ca)
        const cls = { slate: 'border-slate-200 bg-slate-50 text-slate-700', emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
          amber: 'border-amber-200 bg-amber-50 text-amber-900', red: 'border-red-200 bg-red-50 text-red-800' }[q.cor]
        return <p className={`mt-4 rounded border p-3 text-sm ${cls}`} role="status">{q.texto}</p>
      })()}

      {!mostrandoSnapshot && especificacoes?.queda_cc && especificacoes.queda_cc.status !== 'nao_avaliada' && (
        <p className={`mt-2 rounded border p-3 text-sm ${especificacoes.queda_cc.status === 'ok'
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'}`} role="status">
          Queda de tensão CC (pior string, {especificacoes.queda_cc.metros_por_modulo_por_cor} m por módulo por cor): {String(especificacoes.queda_cc.queda_pct).replace('.', ',')}%
          {especificacoes.queda_cc.status === 'ok' ? ` (limite de projeto ${especificacoes.queda_cc.limite_pct}%).` : ` — acima do limite de ${especificacoes.queda_cc.limite_pct}%: aumente o cabo solar.`}
        </p>
      )}

      {/* Dados de referência usados sem bloquear (ex.: NOCT ausente). */}
      {!mostrandoSnapshot && especificacoes?.avisos?.length > 0 && (
        <AlertaCompacto className="mt-3" resumo={`${especificacoes.avisos.length} aviso(s) de dados de referência`}>
        <ul className="flex flex-col gap-1">
          {especificacoes.avisos.map((a, i) => (
            <li key={i} className="text-xs text-amber-900">
              ⚠ {a.mensagem}
              {a.link_edicao && <> <a href={a.link_edicao} target="_blank" rel="noreferrer"
                className="font-semibold underline">Editar a ficha</a></>}
            </li>
          ))}
          <li><BotaoSafira className="mt-1" ids={especificacoes.avisos.map((a) => a.equipamento_id)} /></li>
        </ul>
        </AlertaCompacto>
      )}

      {/* ── Diagrama ────────────────────────────────────────────────────────── */}
      {carregando && !svgExibido && (
        <p className="mt-6 text-sm text-slate-500">Gerando diagrama…</p>
      )}

      {/* ── Recusa do domínio (FV-DOM-056) ──────────────────────────────────
          Antes desta sprint, um projeto sem topologia válida recebia um desenho
          feito com o número ESTIMADO de módulos — plausível e eletricamente
          impossível. Agora o servidor recusa, e o motivo técnico ocupa o lugar
          do diagrama em vez de um vazio genérico. */}
      {!mostrandoSnapshot && impedimento && (
        <div className="mt-6 rounded border-2 border-red-300 bg-red-50 p-5">
          <p className="text-sm font-semibold text-red-900">
            O diagrama não pode ser gerado
          </p>
          <p className="mt-2 text-sm text-red-800">{impedimento.motivo}</p>
          {impedimento.detalhe?.diagnosticos?.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1">
              {impedimento.detalhe.diagnosticos.map((d, i) => (
                <li key={i} className="text-xs text-red-800">⛔ {d}</li>
              ))}
            </ul>
          )}
          {impedimento.detalhe?.faltando?.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {impedimento.detalhe.faltando.map((f, i) => (
                <li key={i} className="rounded bg-red-100 p-2 text-xs text-red-900">
                  <span className="font-semibold">{f.rotulo ?? (f.equipamento === 'modulo' ? 'Módulo' : 'Inversor')}</span>
                  {' '}— falta: {(f.campos_rotulos ?? f.campos ?? []).join(', ')}.
                  {f.link_edicao
                    ? <> <a href={f.link_edicao} target="_blank" rel="noreferrer"
                        className="font-semibold underline">Editar a ficha</a></>
                    : ' Equipamento fora do catálogo — cadastre-o para completar a ficha.'}
                </li>
              ))}
              <li><BotaoSafira ids={impedimento.detalhe.faltando.map((f) => f.equipamento_id)} /></li>
            </ul>
          )}
          {impedimento.detalhe?.campo && (
            <p className="mt-3 text-xs text-red-700">
              Preencha em <code className="rounded bg-red-100 px-1">{impedimento.detalhe.campo}</code>
              {' '}— etapa Topologia MPPT.
            </p>
          )}
          {impedimento.detalhe?.modulos_na_topologia !== undefined && (
            <p className="mt-3 text-xs text-red-700">
              {impedimento.detalhe.modulos_na_topologia} módulo(s) na topologia ·
              {' '}{impedimento.detalhe.modulos_na_composicao} na composição.
            </p>
          )}
          <p className="mt-3 text-xs text-red-700">
            Nenhum desenho alternativo é produzido: um diagrama que não corresponde
            à topologia validada não pode virar documento de homologação.
          </p>
        </div>
      )}

      {!carregando && !svgExibido && !erro && !impedimento && (
        <div className="mt-6 rounded border-2 border-dashed border-slate-300 p-10 text-center">
          <p className="text-sm text-slate-600">Nenhum diagrama disponível.</p>
          <p className="mt-1 text-xs text-slate-500">
            Use “Regerar” para solicitar o desenho ao servidor.
          </p>
        </div>
      )}

      {svgExibido && (
        <figure className="mt-6">
          <div
            className="overflow-auto rounded border border-slate-200 bg-slate-50 p-4"
            // O SVG vem do domínio, não de entrada de usuário. Renderizar como
            // marcação é o que permite o clique nos ativos (gêmeo digital).
            dangerouslySetInnerHTML={{ __html: svgExibido }}
          />
          <figcaption className="mt-2 text-xs text-slate-500">
            {mostrandoSnapshot
              ? 'Snapshot congelado — não reflete alterações posteriores do projeto.'
              : `Origem: ${origem ?? '—'} · desenhado com os dados atuais do projeto.`}
          </figcaption>
        </figure>
      )}

      {/* ── Proveniência ────────────────────────────────────────────────────── */}
      {!mostrandoSnapshot && proveniencia && (
        <div className="mt-6">
          <button
            type="button"
            onClick={() => setDetalhes((v) => !v)}
            className="text-sm text-slate-600 underline hover:text-slate-900"
          >
            {detalhes ? 'Ocultar' : 'Ver'} de onde veio cada dado
          </button>
          {detalhes && (
            <table className="mt-3 w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2">Dado</th>
                  <th className="py-2">Campo de origem</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(proveniencia).map(([campo, fonte]) => (
                  <tr key={campo} className="border-b border-slate-100">
                    <td className="py-2 text-slate-700">{CAMPO[campo] ?? campo}</td>
                    <td className="py-2 font-mono text-xs text-slate-600">
                      {fonte ?? <span className="text-amber-700">ausente — valor padrão do motor</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  )
}
