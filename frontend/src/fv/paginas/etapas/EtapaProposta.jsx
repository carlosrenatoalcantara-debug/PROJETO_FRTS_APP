import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useProjeto } from '../../providers/ProjetoProvider'
import {
  aceitarOpcao, criarOpcao, listarOpcoes, enviarProposta, obterEnvioDaProposta,
  baixarPdfDaProposta, baixarPdfDoGrupo, registrarCanalDaProposta, cancelarAceite,
} from '../../api/agregadosFvApi'
import KitDaOpcao from '../../componentes/KitDaOpcao'
import { avisarMudancaDeAceite } from '../../eventosAceite'

/**
 * EtapaProposta — opções concorrentes da mesma proposta — FV-DOM-032.
 *
 * ── Por que cada opção é um projeto ─────────────────────────────────────────
 * A auditoria da sprint mediu o impedimento: duas opções não cabem num
 * `ProjetoFV` só. Oito campos são únicos no documento — dimensionamento,
 * engenharia_eletrica, unifilar, homologacao entre eles — e os agregados travam
 * por projeto (`unico_aprovado_por_projeto`, `unico_baseline_por_projeto`).
 * Cada opção é, portanto, um ProjetoFV completo, ligado às irmãs por
 * `proposta_grupo_id`. Pares, não pai e filho.
 *
 * ── O que esta tela decide e o que ela não decide ───────────────────────────
 * Ela cria opções e registra o ACEITE — que é ato separado da aprovação do
 * orçamento (regra 3). Não compara preços, não recomenda, não arquiva as
 * perdedoras: elas continuam consultáveis, com Baseline intacta (regras 6 e 7),
 * bloqueadas apenas no Gate (regras 5 e 9).
 *
 * ── Proposta + Aprovação numa página (2026-12-01) ───────────────────────────
 * No topo, a SITUAÇÃO da proposta (orçamento → envio → leitura → aceite →
 * aprovação), lida do servidor. Depois, o envio: o link é o envio; WhatsApp,
 * e-mail, link copiado, impresso e em mãos registram POR ONDE ele chegou ao
 * cliente. Embaixo, as opções com o resumo do kit. A aprovação do orçamento
 * desta opção entra por `secaoAprovacao`, da página composta.
 *
 * Quem valida o aceite é o servidor — inclusive a unicidade, que tem índice
 * próprio no banco. Aqui a interface só espelha.
 */
const CANAIS = [
  ['whatsapp', 'WhatsApp'],
  ['email', 'E-mail'],
  ['link', 'Copiar link'],
  ['impresso', 'Impresso'],
  ['pessoalmente', 'Em mãos'],
]
const ROTULO_CANAL = {
  whatsapp: 'WhatsApp', email: 'E-mail', link: 'Link copiado', impresso: 'Impresso', pessoalmente: 'Em mãos',
}
const ESTADO_ORC = { RASCUNHO: 'rascunho', EMITIDO: 'emitido', APROVADO: 'aprovado' }

const dataCurta = (d) => (d
  ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : '')

/** wa.me com DDI 55 quando o número veio só com DDD. */
function linkWhatsApp(telefone, texto) {
  const n = String(telefone ?? '').replace(/\D/g, '')
  const numero = n.length === 10 || n.length === 11 ? `55${n}` : n
  return `https://wa.me/${numero.length >= 12 ? numero : ''}?text=${encodeURIComponent(texto)}`
}

/** Situação da proposta, do orçamento à aprovação — só o que o servidor respondeu. */
export function passosDaSituacao({ opcoes = [], envio = null, aceita = null, atualId = null }) {
  const comOrc = opcoes.filter((o) => o.orcamento).length
  const canais = envio?.canais ?? []
  const vis = envio?.ultimo?.visualizacoes ?? 0
  const ref = aceita ?? opcoes.find((o) => String(o._id) === String(atualId)) ?? null
  const estadoRef = ref?.orcamento?.estado ?? null
  return [
    {
      rotulo: 'Orçamento salvo',
      feito: opcoes.length > 0 && comOrc === opcoes.length,
      detalhe: `${comOrc} de ${opcoes.length} ${opcoes.length === 1 ? 'opção' : 'opções'}`,
    },
    {
      rotulo: 'Enviada ao cliente',
      feito: !!envio?.enviada,
      detalhe: !envio?.enviada ? 'ainda não'
        : canais.length
          ? canais.slice(0, 4).map((c) => `${ROTULO_CANAL[c.canal] ?? c.canal} ${dataCurta(c.em)}`).join(' · ')
          : 'link gerado; canal não registrado',
    },
    {
      rotulo: 'Visualizada pelo cliente',
      feito: vis > 0,
      detalhe: vis > 0 ? `${vis} ${vis === 1 ? 'visualização' : 'visualizações'}`
        : envio?.enviada ? 'link ainda não aberto' : null,
    },
    {
      rotulo: 'Opção aceita',
      feito: !!aceita,
      detalhe: aceita ? (aceita.opcao_rotulo ?? aceita.nome) : null,
    },
    {
      rotulo: 'Orçamento aprovado e congelado',
      feito: estadoRef === 'APROVADO' && !!ref?.baseline,
      detalhe: ref ? `${ref.opcao_rotulo ?? 'esta opção'}: ${estadoRef ? ESTADO_ORC[estadoRef] ?? estadoRef : 'sem orçamento'}` : null,
    },
  ]
}

export default function EtapaProposta({ secaoAprovacao = null }) {
  const { id } = useParams()
  const navegar = useNavigate()
  const { projeto, carregando, erro, acoes } = useProjeto()

  const [grupo, setGrupo] = useState(null)
  const [carregandoGrupo, setCarregandoGrupo] = useState(true)
  const [erroAcao, setErroAcao] = useState(null)
  const [mensagem, setMensagem] = useState(null)
  const [ocupado, setOcupado] = useState(null)

  const [envio, setEnvio] = useState(null)

  const recarregarGrupo = useCallback(async () => {
    setCarregandoGrupo(true)
    try {
      // FV-UX-035: o estado do ENVIO decide se o aceite pode sequer ser oferecido.
      const [g, e] = await Promise.all([listarOpcoes(id), obterEnvioDaProposta(id)])
      setGrupo(g)
      setEnvio(e)
    } catch (e) {
      setErroAcao(e.message)
    } finally {
      setCarregandoGrupo(false)
    }
  }, [id])

  useEffect(() => { recarregarGrupo() }, [recarregarGrupo])

  const falha = (e) => setErroAcao(e.codigo ? `${e.message} (${e.codigo})` : e.message)

  async function nova() {
    setOcupado('criar')
    setErroAcao(null)
    try {
      const r = await criarOpcao(id)
      await recarregarGrupo()
      await acoes.recarregar?.()
      // A opção nasce vazia: leva o operador direto para montá-la.
      if (r?.item?._id) navegar(`/fv/projetos/${r.item._id}/equipamentos`)
    } catch (e) {
      falha(e)
    } finally {
      setOcupado(null)
    }
  }

  /** Gera (ou renova) o link da proposta inteira — um link, todas as opções. */
  async function gerarLink() {
    setOcupado('enviar')
    setErroAcao(null)
    setMensagem(null)
    try {
      await enviarProposta(id, { enviar_email: false })
      await recarregarGrupo()
    } catch (e) {
      falha(e)
    } finally {
      setOcupado(null)
    }
  }

  /**
   * Entrega a proposta por um canal e registra. Sem link vigente, gera antes.
   * A aba do WhatsApp abre já no clique — depois do `await` o navegador a
   * bloquearia como pop-up.
   */
  async function enviarPor(canal) {
    setOcupado(`canal:${canal}`)
    setErroAcao(null)
    setMensagem(null)
    const aba = canal === 'whatsapp' ? window.open('', '_blank') : null
    try {
      // Aceita a proposta, não se gera link novo: registra-se sobre o último.
      let url = envio?.enviada && (envio?.vigente || grupo?.aceita) ? envio?.ultimo?.url : null
      if (!url) url = (await enviarProposta(id, { enviar_email: false }))?.url ?? null
      if (!url) throw new Error('O servidor não devolveu o link da proposta.')

      const cliente = projeto?.clienteId ?? {}
      const n = grupo?.opcoes?.length ?? 1
      const texto = `Olá${cliente.nome ? `, ${cliente.nome.split(' ')[0]}` : ''}! `
        + `Segue a sua proposta de energia solar${n > 1 ? ` (${n} opções)` : ''}: ${url}`

      if (canal === 'whatsapp') {
        const destino = linkWhatsApp(cliente.telefone, texto)
        if (aba) { aba.opener = null; aba.location.href = destino } else window.open(destino, '_blank', 'noopener')
      } else if (canal === 'email') {
        window.location.href = `mailto:${cliente.email ?? ''}?subject=${encodeURIComponent('Proposta de energia solar')}`
          + `&body=${encodeURIComponent(texto)}`
      } else if (canal === 'link') {
        try { await navigator.clipboard.writeText(url) } catch { /* sem permissão: o link fica visível na tela */ }
      }

      await registrarCanalDaProposta(id, canal)
      await recarregarGrupo()
      setMensagem(canal === 'link' ? 'Link copiado e registrado.' : `Envio registrado: ${ROTULO_CANAL[canal]}.`)
      if (canal === 'impresso') await abrirPdf(id, 'completa', { baixar: baixarPdfDoGrupo, chave: 'pdf:grupo' })
    } catch (e) {
      aba?.close()
      falha(e)
    } finally {
      setOcupado((o) => (o === `canal:${canal}` ? null : o))
    }
  }

  /**
   * FV-UX-036 — abre o PDF da opção numa aba.
   *
   * O documento vem PRONTO do backend, que é a autoridade sobre o conteúdo: o
   * frontend não monta nem recalcula potência, quantidade ou valor. Gerar não
   * altera estado nenhum e não conta como envio — pode ser feito à vontade,
   * antes ou depois do aceite.
   */
  async function abrirPdf(opcaoId, rotulo, { baixar = baixarPdfDaProposta, chave = `pdf:${opcaoId}` } = {}) {
    setOcupado(chave)
    setErroAcao(null)
    let url = null
    try {
      const blob = await baixar(opcaoId)
      url = URL.createObjectURL(blob)
      const janela = window.open(url, '_blank', 'noopener')
      if (!janela) {
        // Bloqueador de pop-up: cai para download, senão o operador fica sem nada.
        const a = document.createElement('a')
        a.href = url
        a.download = `proposta-${(rotulo ?? 'opcao').toLowerCase().replace(/\s+/g, '-')}.pdf`
        a.click()
      }
    } catch (e) {
      falha(e)
    } finally {
      // Revoga depois de dar tempo à aba/download de consumir o blob.
      if (url) setTimeout(() => URL.revokeObjectURL(url), 60000)
      setOcupado(null)
    }
  }

  /**
   * Aceitar leva à página da opção aceita: Baseline, Gate e Engenharia seguem
   * por ela, e a aprovação do orçamento abaixo passa a agir sobre ela.
   */
  async function aceitar(opcaoId) {
    setOcupado(opcaoId)
    setErroAcao(null)
    try {
      await aceitarOpcao(opcaoId)
      avisarMudancaDeAceite()
      if (String(opcaoId) !== String(id)) {
        navegar(`/fv/projetos/${opcaoId}/proposta`)
        return
      }
      await recarregarGrupo()
    } catch (e) {
      falha(e)
    } finally {
      setOcupado(null)
    }
  }

  const [cancelandoAceite, setCancelandoAceite] = useState(false)
  const [motivoCancelamento, setMotivoCancelamento] = useState('')

  async function cancelar() {
    const alvo = grupo?.aceita?._id
    if (!alvo) return
    setOcupado('cancelar-aceite')
    setErroAcao(null)
    try {
      await cancelarAceite(alvo, motivoCancelamento.trim() || null)
      avisarMudancaDeAceite()
      setCancelandoAceite(false)
      setMotivoCancelamento('')
      setMensagem('Aceite cancelado. Outra opção pode ser aceita.')
      await recarregarGrupo()
    } catch (e) {
      falha(e)
    } finally {
      setOcupado(null)
    }
  }

  if (carregando) return <p className="p-6 text-sm text-slate-500">Carregando…</p>
  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!projeto) return <p className="p-6 text-sm text-slate-500">Projeto não encontrado.</p>

  const opcoes = grupo?.opcoes ?? []
  const aceita = grupo?.aceita ?? null
  const passos = passosDaSituacao({ opcoes, envio, aceita, atualId: id })

  return (
    <section className="mx-auto max-w-3xl p-6">
      <h2 className="text-lg font-semibold text-slate-900">Proposta</h2>
      <p className="mt-1 text-sm text-slate-500">
        Opções técnicas concorrentes para o mesmo cliente. Cada uma tem
        equipamentos, engenharia, orçamento e contrato próprios.
      </p>

      {carregandoGrupo && <p className="mt-4 text-sm text-slate-500">Carregando opções…</p>}

      {!carregandoGrupo && opcoes.length === 0 && (
        <div className="mt-4 rounded border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm text-slate-700">
            Este projeto ainda não faz parte de uma proposta com opções.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Ao criar a primeira opção, este projeto passa a ser a <strong>Opção 01</strong> e
            a nova nasce como <strong>Opção 02</strong>, vazia — nada técnico é copiado.
          </p>
        </div>
      )}

      {/* ── Situação ─────────────────────────────────────────────────────── */}
      {opcoes.length > 0 && (
        <div className="mt-4 rounded border border-slate-200 bg-white p-4" data-testid="situacao-proposta">
          <h3 className="text-sm font-semibold text-slate-900">Situação da proposta</h3>
          <ol className="mt-2 space-y-1.5">
            {passos.map((p) => (
              <li key={p.rotulo} className="flex items-baseline gap-3 text-sm">
                <span aria-hidden className={p.feito ? 'text-emerald-600' : 'text-slate-300'}>{p.feito ? '●' : '○'}</span>
                <span className={p.feito ? 'text-slate-900' : 'text-slate-500'}>{p.rotulo}</span>
                {p.detalhe && <span className="text-xs text-slate-500">{p.detalhe}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* ── Envio ────────────────────────────────────────────────────────── */}
      {opcoes.length > 0 && (
        <div className={`mt-4 rounded border p-4 ${
          envio?.enviada ? 'border-sky-200 bg-sky-50' : 'border-amber-200 bg-amber-50'}`}>
          <p className="text-sm font-medium text-slate-800">
            {envio?.enviada ? 'Proposta enviada ao cliente' : 'Proposta ainda não enviada'}
          </p>
          {!envio?.enviada && (
            <p className="mt-1 text-xs text-slate-600">
              O aceite só é possível depois que a proposta for disponibilizada ao
              cliente. O link cobre as {opcoes.length} opções de uma vez.
            </p>
          )}
          {envio?.enviada && envio?.ultimo && (
            <div className="mt-2 space-y-1 text-xs text-slate-600">
              <p>
                Link do cliente:{' '}
                <a href={envio.ultimo.url} target="_blank" rel="noreferrer"
                  className="break-all font-mono text-sky-800 underline">{envio.ultimo.url}</a>
              </p>
              <p>
                {envio.ultimo.visualizacoes > 0
                  ? `Aberto ${envio.ultimo.visualizacoes}× — último acesso em `
                    + new Date(envio.ultimo.ultimo_acesso).toLocaleString('pt-BR')
                  : 'Ainda não foi aberto pelo cliente.'}
              </p>
              {!envio.vigente && (
                <p className="font-medium text-amber-800">
                  O link expirou. Gere um novo link para permitir o aceite.
                </p>
              )}
            </div>
          )}
          {/* Depois do aceite ainda dá para registrar por onde foi (ex.: impresso
              entregue na assinatura); só não se gera link novo. */}
          {(!aceita || envio?.enviada) && (
            <>
              <p className="mt-3 text-xs font-medium text-slate-700">
                {aceita ? 'Registrar envio por' : 'Enviar por'}
              </p>
              <div className="mt-1 flex flex-wrap gap-2">
                {CANAIS.map(([canal, rotulo]) => (
                  <button key={canal} type="button" onClick={() => enviarPor(canal)}
                    disabled={ocupado !== null}
                    className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800
                      hover:bg-slate-50 disabled:text-slate-400">
                    {ocupado === `canal:${canal}` ? 'Enviando…' : rotulo}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                WhatsApp e e-mail abrem a mensagem com o link; impresso abre o PDF completo. Cada um fica registrado.
              </p>
              {!aceita && (
                <button
                  type="button"
                  onClick={gerarLink}
                  disabled={ocupado !== null}
                  className={envio?.enviada
                    ? 'mt-2 block text-xs text-sky-800 underline disabled:text-slate-400'
                    : 'mt-3 rounded bg-sky-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-800 disabled:bg-slate-400'}
                >
                  {ocupado === 'enviar' ? 'Gerando…'
                    : envio?.enviada ? 'Gerar novo link' : 'Gerar link da proposta'}
                </button>
              )}
            </>
          )}
          {mensagem && <p className="mt-2 text-xs text-emerald-700">{mensagem}</p>}
        </div>
      )}

      {/* FV-ORC-001 — proposta completa: todas as opções num documento só. */}
      <button
        type="button"
        onClick={() => abrirPdf(id, 'completa', { baixar: baixarPdfDoGrupo, chave: 'pdf:grupo' })}
        disabled={ocupado !== null}
        data-testid="pdf-proposta-grupo"
        className="mt-4 rounded bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white
          hover:bg-emerald-800 disabled:bg-slate-400"
      >
        {ocupado === 'pdf:grupo' ? 'Gerando…'
          : opcoes.length > 1 ? `PDF da proposta completa (${opcoes.length} opções)` : 'PDF da proposta completa'}
      </button>

      {/* ── Opções ───────────────────────────────────────────────────────── */}
      {opcoes.length > 0 && (
        <ul className="mt-4 space-y-3">
          {opcoes.map((o) => {
            const ehAtual = String(o._id) === String(id)
            const escolhida = o.proposta_aceite?.aceita === true
            return (
              <li
                key={o._id}
                className={`rounded border p-4 ${
                  escolhida ? 'border-emerald-400 bg-emerald-50'
                    : ehAtual ? 'border-slate-900 bg-white' : 'border-slate-200 bg-white'}`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-medium text-slate-900">
                    {o.opcao_rotulo ?? o.nome}
                    {ehAtual && <span className="ml-2 text-xs font-normal text-slate-500">(em edição)</span>}
                  </p>
                  {escolhida && (
                    <span className="shrink-0 rounded bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white">
                      aceita
                    </span>
                  )}
                </div>
                <KitDaOpcao opcao={o} className="mt-1" />

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => navegar(`/fv/projetos/${o._id}/orcamentos`)}
                    className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    {ehAtual ? 'Editar orçamento' : 'Abrir'}
                  </button>
                  <button
                    type="button"
                    onClick={() => abrirPdf(o._id, o.opcao_rotulo ?? o.nome)}
                    disabled={ocupado !== null}
                    className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700
                      hover:bg-slate-50 disabled:text-slate-400"
                  >
                    {ocupado === `pdf:${o._id}`
                      ? 'Gerando…'
                      : `${o.opcao_rotulo ?? 'Opção'} — PDF da proposta`}
                  </button>
                  {!aceita && (
                    <button
                      type="button"
                      onClick={() => aceitar(o._id)}
                      disabled={ocupado !== null || !envio?.enviada || !envio?.vigente}
                      title={envio?.enviada
                        ? undefined
                        : 'Envie a proposta ao cliente antes de registrar o aceite.'}
                      className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:bg-slate-400"
                    >
                      {ocupado === o._id ? 'Registrando…' : 'Aceitar esta opção'}
                    </button>
                  )}
                </div>

                {aceita && !escolhida && (
                  <p className="mt-2 text-xs text-slate-500">
                    Não escolhida. Permanece no histórico, consultável, com a Baseline
                    intacta — mas não avança para engenharia nem homologação.
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {aceita && (
        <div className="mt-4 rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
          data-testid="aceite-atual">
          <p>
            Proposta aceita na {aceita.opcao_rotulo}. Para trocar de opção, cancele o aceite.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {String(aceita._id) !== String(id) && (
              <button type="button" onClick={() => navegar(`/fv/projetos/${aceita._id}/proposta`)}
                className="rounded bg-emerald-700 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-800">
                Ir para a {aceita.opcao_rotulo}
              </button>
            )}
            {!cancelandoAceite && (
              <button type="button" onClick={() => setCancelandoAceite(true)} disabled={ocupado !== null}
                className="rounded border border-red-300 bg-white px-3 py-1 text-xs text-red-700 hover:bg-red-50 disabled:text-slate-400">
                Cancelar aceite
              </button>
            )}
          </div>
          {cancelandoAceite && (
            <div className="mt-2 rounded border border-red-200 bg-white p-2 text-slate-700" data-testid="cancelar-aceite">
              <p>
                A {aceita.opcao_rotulo} deixa de ser a escolhida e nenhuma opção avança no Gate até
                outra ser aceita. O aceite atual fica no histórico; a Baseline não muda.
              </p>
              <label className="mt-2 block">
                <span className="text-[11px] text-slate-500">Motivo (opcional)</span>
                <input type="text" value={motivoCancelamento} onChange={(e) => setMotivoCancelamento(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs" />
              </label>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={cancelar} disabled={ocupado !== null}
                  className="rounded bg-red-700 px-3 py-1 text-xs font-medium text-white hover:bg-red-800 disabled:bg-slate-400">
                  {ocupado === 'cancelar-aceite' ? 'Cancelando…' : 'Confirmar cancelamento'}
                </button>
                <button type="button" onClick={() => { setCancelandoAceite(false); setMotivoCancelamento('') }}
                  className="rounded border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50">
                  Voltar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {erroAcao && <p role="alert" className="mt-3 text-xs text-red-600">{erroAcao}</p>}

      <div className="mt-4">
        <button
          type="button" onClick={nova} disabled={ocupado !== null}
          className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:text-slate-400"
        >
          {ocupado === 'criar' ? 'Criando…' : 'Criar nova opção'}
        </button>
      </div>

      <p className="mt-4 text-xs text-slate-500">
        Aceitar a proposta é ato separado de aprovar o orçamento: uma opção pode ter
        orçamento aprovado e Baseline congelada sem ter sido a escolhida.
      </p>

      {typeof secaoAprovacao === 'function' && secaoAprovacao(recarregarGrupo)}
    </section>
  )
}
