import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useProjeto } from '../../providers/ProjetoProvider'
import {
  aceitarOpcao, listarOpcoes, enviarProposta, obterEnvioDaProposta,
  baixarPdfDoGrupo, registrarCanalDaProposta, cancelarAceite,
} from '../../api/agregadosFvApi'
import KitDaOpcao from '../../componentes/KitDaOpcao'
import IndicadoresDaOpcao from '../../componentes/IndicadoresDaOpcao'
import { avisarMudancaDeAceite } from '../../eventosAceite'

/**
 * EtapaProposta — as opções da proposta, como no Orçamento (2026-12-01).
 *
 * Cada opção é um ProjetoFV ligado às irmãs por `proposta_grupo_id`
 * (FV-DOM-032). As opções são CRIADAS no Orçamento; aqui elas são enviadas,
 * comparadas e aceitas.
 *
 * ── Uma página, organizada pelas opções ─────────────────────────────────────
 *   • título com o PDF da proposta completa;
 *   • situação: orçamento → envio → leitura → aceite (aprovado e congelado);
 *   • bloco das opções, cujo cabeçalho é o envio da proposta COMPLETA (todas
 *     as opções num link só);
 *   • um cartão por opção: dados à esquerda, botões numa coluna à direita.
 *
 * ── Aceitar = aprovar e congelar ────────────────────────────────────────────
 * Um clique: o servidor aprova o orçamento da opção, gera a Baseline e grava
 * o aceite. Se a aprovação for impossível, nada é gravado e o erro aparece.
 * Cancelar o aceite desfaz a aprovação (Baseline revogada, nunca apagada) e
 * reabre o orçamento para edição.
 *
 * ── Enviar só esta opção ────────────────────────────────────────────────────
 * Gera um envio com a opção sozinha (link e PDF), e o canal é registrado. O
 * envio mais recente rege o aceite: depois dele, só essa opção é aceitável
 * até um novo envio completo.
 *
 * Quem decide é o servidor; a tela só espelha o que ele respondeu.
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

const dataCurta = (d) => (d
  ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : '')

/** wa.me com DDI 55 quando o número veio só com DDD. */
function linkWhatsApp(telefone, texto) {
  const n = String(telefone ?? '').replace(/\D/g, '')
  const numero = n.length === 10 || n.length === 11 ? `55${n}` : n
  return `https://wa.me/${numero.length >= 12 ? numero : ''}?text=${encodeURIComponent(texto)}`
}

const congelada = (o) => o?.orcamento?.estado === 'APROVADO' && !!o?.baseline

/** Situação da proposta, do orçamento ao aceite — só o que o servidor respondeu. */
export function passosDaSituacao({ opcoes = [], envio = null, aceita = null }) {
  const comOrc = opcoes.filter((o) => o.orcamento).length
  const canais = envio?.canais ?? []
  const vis = envio?.ultimo?.visualizacoes ?? 0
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
      // O aceite aprova e congela: um passo só.
      rotulo: 'Aceita, aprovada e congelada',
      feito: !!aceita && congelada(aceita),
      detalhe: !aceita ? null
        : congelada(aceita) ? (aceita.opcao_rotulo ?? aceita.nome)
          : `${aceita.opcao_rotulo ?? aceita.nome}: aceite sem orçamento aprovado`,
    },
  ]
}

/** Botão da coluna da direita — todos do mesmo tamanho. */
function Botao({ children, tom = 'neutro', ...props }) {
  const tons = {
    primario: 'bg-slate-900 text-white hover:bg-slate-700 disabled:bg-slate-400',
    perigo: 'border border-red-300 bg-white text-red-700 hover:bg-red-50 disabled:text-slate-400',
    neutro: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:text-slate-400',
  }
  return (
    <button type="button" {...props}
      className={`w-full rounded px-3 py-1.5 text-sm font-medium ${tons[tom]}`}>
      {children}
    </button>
  )
}

/** Linha de canais: WhatsApp, e-mail, copiar link, impresso, em mãos. */
function Canais({ prefixo, ocupado, aoEscolher, testid }) {
  return (
    <div className="mt-1 flex flex-wrap gap-2" data-testid={testid}>
      {CANAIS.map(([canal, rotulo]) => (
        <button key={canal} type="button" onClick={() => aoEscolher(canal)}
          disabled={ocupado !== null}
          className="rounded border border-slate-300 bg-white px-3 py-1 text-sm text-slate-800
            hover:bg-slate-50 disabled:text-slate-400">
          {ocupado === `${prefixo}${canal}` ? 'Enviando…' : rotulo}
        </button>
      ))}
    </div>
  )
}

export default function EtapaProposta() {
  const { id } = useParams()
  const navegar = useNavigate()
  const { projeto, carregando, erro } = useProjeto()

  const [grupo, setGrupo] = useState(null)
  const [carregandoGrupo, setCarregandoGrupo] = useState(true)
  const [erroAcao, setErroAcao] = useState(null)
  const [mensagem, setMensagem] = useState(null)
  const [ocupado, setOcupado] = useState(null)
  const [envio, setEnvio] = useState(null)
  const [envioDaOpcao, setEnvioDaOpcao] = useState(null)        // id do cartão com os canais abertos
  const [linkDaOpcao, setLinkDaOpcao] = useState(null)          // { opcaoId, url } gerado nesta tela
  const [cancelandoAceite, setCancelandoAceite] = useState(false)
  const [motivoCancelamento, setMotivoCancelamento] = useState('')

  const recarregarGrupo = useCallback(async () => {
    setCarregandoGrupo(true)
    try {
      // O estado do ENVIO decide se o aceite pode sequer ser oferecido.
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

  /**
   * Abre o PDF numa aba. O documento vem PRONTO do backend — a tela não monta
   * nem recalcula nada. Gerar não altera estado e não conta como envio.
   * `opcaoId` restringe o documento a essa opção (mesmo modelo do completo).
   */
  async function abrirPdf(opcaoId = null, rotulo = 'completa') {
    const chave = opcaoId ? `pdf:${opcaoId}` : 'pdf:grupo'
    setOcupado(chave)
    setErroAcao(null)
    let url = null
    try {
      const blob = await baixarPdfDoGrupo(id, opcaoId ? [opcaoId] : null)
      url = URL.createObjectURL(blob)
      const janela = window.open(url, '_blank', 'noopener')
      if (!janela) {
        // Bloqueador de pop-up: cai para download, senão o operador fica sem nada.
        const a = document.createElement('a')
        a.href = url
        a.download = `proposta-${String(rotulo).toLowerCase().replace(/\s+/g, '-')}.pdf`
        a.click()
      }
    } catch (e) {
      falha(e)
    } finally {
      if (url) setTimeout(() => URL.revokeObjectURL(url), 60000)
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

  /** Link a usar: o vigente quando ele cobre o que se quer enviar; senão, um novo. */
  async function linkPara(opcao) {
    const ult = envio?.ultimo
    if (!opcao) {
      // Depois do aceite registra-se sobre o último link, sem gerar outro.
      if (envio?.enviada && grupo?.aceita && ult?.url) return ult.url
      if (envio?.enviada && envio?.vigente && ult?.escopo !== 'opcao' && ult?.url) return ult.url
      return (await enviarProposta(id, { enviar_email: false }))?.url ?? null
    }
    if (linkDaOpcao?.opcaoId === opcao._id) return linkDaOpcao.url
    const soEla = ult?.escopo === 'opcao' && ult?.opcoes?.length === 1 && String(ult.opcoes[0]) === String(opcao._id)
    if (envio?.vigente && soEla && ult?.url) return ult.url
    const url = (await enviarProposta(id, { enviar_email: false, opcao_ids: [opcao._id] }))?.url ?? null
    if (url) setLinkDaOpcao({ opcaoId: opcao._id, url })
    return url
  }

  /**
   * Entrega por um canal e registra. `opcao` = só ela; sem `opcao` = completa.
   * A aba do WhatsApp abre já no clique — depois do `await` o navegador a
   * bloquearia como pop-up.
   */
  async function enviarPor(canal, opcao = null) {
    const chave = opcao ? `canal:${opcao._id}:${canal}` : `canal:${canal}`
    setOcupado(chave)
    setErroAcao(null)
    setMensagem(null)
    const aba = canal === 'whatsapp' ? window.open('', '_blank') : null
    try {
      const url = await linkPara(opcao)
      if (!url) throw new Error('O servidor não devolveu o link da proposta.')

      const cliente = projeto?.clienteId ?? {}
      const n = grupo?.opcoes?.length ?? 1
      const oque = opcao ? ` (${opcao.opcao_rotulo ?? opcao.nome})` : n > 1 ? ` (${n} opções)` : ''
      const texto = `Olá${cliente.nome ? `, ${cliente.nome.split(' ')[0]}` : ''}! `
        + `Segue a sua proposta de energia solar${oque}: ${url}`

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
      if (canal === 'impresso') await abrirPdf(opcao?._id ?? null, opcao?.opcao_rotulo ?? 'completa')
    } catch (e) {
      aba?.close()
      falha(e)
    } finally {
      setOcupado((o) => (o === chave ? null : o))
    }
  }

  /**
   * Aceitar = aprovar e congelar (servidor). Aceitou OUTRA opção: vai para a
   * página dela — Baseline, Gate e Engenharia seguem por ela.
   */
  async function aceitar(opcaoId) {
    setOcupado(`aceitar:${opcaoId}`)
    setErroAcao(null)
    setMensagem(null)
    try {
      await aceitarOpcao(opcaoId)
      avisarMudancaDeAceite()
      if (String(opcaoId) !== String(id)) {
        navegar(`/fv/projetos/${opcaoId}/proposta`)
        return
      }
      setMensagem('Opção aceita: orçamento aprovado e congelado.')
      await recarregarGrupo()
    } catch (e) {
      falha(e)
    } finally {
      setOcupado(null)
    }
  }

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
      setMensagem('Aceite cancelado: aprovação desfeita, orçamento reaberto para edição.')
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
  const passos = passosDaSituacao({ opcoes, envio, aceita })
  const ult = envio?.ultimo ?? null
  const soUmaNoEnvio = ult?.escopo === 'opcao'
  const noUltimoEnvio = (o) => !ult?.opcoes?.length || ult.opcoes.some((x) => String(x) === String(o._id))

  return (
    <section className="mx-auto max-w-3xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Proposta</h2>
          <p className="mt-1 text-sm text-slate-500">Envie ao cliente, acompanhe e registre a opção aceita.</p>
        </div>
        {opcoes.length > 0 && (
          <button type="button" onClick={() => abrirPdf(null, 'completa')} disabled={ocupado !== null}
            data-testid="pdf-proposta-grupo"
            className="shrink-0 rounded bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white
              hover:bg-emerald-800 disabled:bg-slate-400">
            {ocupado === 'pdf:grupo' ? 'Gerando…'
              : opcoes.length > 1 ? `PDF da proposta completa (${opcoes.length} opções)` : 'PDF da proposta completa'}
          </button>
        )}
      </div>

      {carregandoGrupo && !grupo && <p className="mt-4 text-sm text-slate-500">Carregando opções…</p>}

      {!carregandoGrupo && opcoes.length === 0 && (
        <div className="mt-4 rounded border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm text-slate-700">Este projeto ainda não tem opções de proposta.</p>
          <p className="mt-1 text-xs text-slate-500">As opções são criadas e editadas no Orçamento.</p>
          <button type="button" onClick={() => navegar(`/fv/projetos/${id}/orcamentos`)}
            className="mt-2 rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50">
            Ir para o Orçamento
          </button>
        </div>
      )}

      {/* ── Situação ─────────────────────────────────────────────────────── */}
      {opcoes.length > 0 && (
        <div className="mt-4 rounded border border-slate-200 bg-white p-4" data-testid="situacao-proposta">
          <h3 className="text-sm font-semibold text-slate-900">Situação</h3>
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

      {/* ── Opções, com o envio completo como cabeçalho ──────────────────── */}
      {opcoes.length > 0 && (
        <div className="mt-4 rounded border border-slate-200 bg-white" data-testid="opcoes-da-proposta">
          <div className={`rounded-t border-b p-4 ${
            envio?.enviada ? 'border-sky-200 bg-sky-50' : 'border-amber-200 bg-amber-50'}`}>
            <p className="text-sm font-medium text-slate-800">
              {envio?.enviada ? 'Proposta enviada ao cliente' : 'Proposta ainda não enviada'}
            </p>
            {!envio?.enviada && (
              <p className="mt-1 text-xs text-slate-600">
                O aceite só é possível depois do envio. O link cobre as {opcoes.length} opções de uma vez.
              </p>
            )}
            {envio?.enviada && ult && (
              <div className="mt-2 space-y-1 text-xs text-slate-600">
                <p>
                  {soUmaNoEnvio ? 'Último envio (só uma opção): ' : 'Link do cliente: '}
                  <a href={ult.url} target="_blank" rel="noreferrer"
                    className="break-all font-mono text-sky-800 underline">{ult.url}</a>
                </p>
                <p>
                  {ult.visualizacoes > 0
                    ? `Aberto ${ult.visualizacoes}× — último acesso em `
                      + new Date(ult.ultimo_acesso).toLocaleString('pt-BR')
                    : 'Ainda não foi aberto pelo cliente.'}
                </p>
                {!envio.vigente && (
                  <p className="font-medium text-amber-800">O link expirou. Gere um novo link para permitir o aceite.</p>
                )}
              </div>
            )}
            {(!aceita || envio?.enviada) && (
              <>
                <p className="mt-3 text-xs font-medium text-slate-700">
                  {aceita ? 'Registrar envio por' : 'Enviar a proposta completa por'}
                </p>
                <Canais prefixo="canal:" ocupado={ocupado} aoEscolher={(c) => enviarPor(c)} testid="canais-completa" />
                {!aceita && (
                  <button type="button" onClick={gerarLink} disabled={ocupado !== null}
                    className={envio?.enviada
                      ? 'mt-2 block text-xs text-sky-800 underline disabled:text-slate-400'
                      : 'mt-3 rounded bg-sky-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-800 disabled:bg-slate-400'}>
                    {ocupado === 'enviar' ? 'Gerando…' : envio?.enviada ? 'Gerar novo link' : 'Gerar link da proposta'}
                  </button>
                )}
              </>
            )}
            {mensagem && <p className="mt-2 text-xs text-emerald-700">{mensagem}</p>}
          </div>

          <ul className="space-y-3 p-4">
            {opcoes.map((o) => {
              const ehAtual = String(o._id) === String(id)
              const escolhida = o.proposta_aceite?.aceita === true
              const apagada = !!aceita && !escolhida
              const rotulo = o.opcao_rotulo ?? o.nome
              const foraDoEnvio = !aceita && envio?.enviada && !noUltimoEnvio(o)
              return (
                <li key={o._id} data-testid={`cartao-${o._id}`}
                  className={`flex flex-col gap-3 rounded border p-4 sm:flex-row ${
                    escolhida ? 'border-emerald-400 bg-emerald-50'
                      : apagada ? 'border-slate-200 bg-slate-50 text-slate-500'
                        : ehAtual ? 'border-slate-900 bg-white' : 'border-slate-200 bg-white'}`}>
                  {/* Dados */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <p className={`font-medium ${apagada ? 'text-slate-500' : 'text-slate-900'}`}>
                        {rotulo}
                        {ehAtual && <span className="ml-2 text-xs font-normal text-slate-500">(em edição)</span>}
                      </p>
                      {escolhida && (
                        <span className="shrink-0 rounded bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white">aceita</span>
                      )}
                    </div>
                    <KitDaOpcao opcao={o} className="mt-1" />
                    {/* Retorno financeiro da opção (era a página Financeiro). Sem
                        orçamento salvo não há investimento: nada a calcular. */}
                    {o.orcamento && !apagada && (
                      <IndicadoresDaOpcao projetoId={o._id} congelado={escolhida && congelada(o)}
                        className="mt-1.5 border-t border-slate-100 pt-1.5" />
                    )}
                    {escolhida && congelada(o) && (
                      <p className="mt-1 text-xs text-emerald-800">Orçamento aprovado e congelado.</p>
                    )}
                    {escolhida && !congelada(o) && (
                      <p className="mt-1 text-xs text-amber-800">
                        Aceite anterior sem orçamento aprovado — use “Aprovar e congelar”.
                      </p>
                    )}
                    {apagada && <p className="mt-1 text-xs">Não escolhida.</p>}
                    {foraDoEnvio && (
                      <p className="mt-1 text-xs text-amber-800">Fora do último envio — envie de novo para permitir o aceite.</p>
                    )}

                    {envioDaOpcao === o._id && (
                      <div className="mt-3 rounded border border-sky-200 bg-sky-50 p-2" data-testid={`envio-opcao-${o._id}`}>
                        <p className="text-xs font-medium text-slate-700">Enviar só a {rotulo} por</p>
                        <Canais prefixo={`canal:${o._id}:`} ocupado={ocupado}
                          aoEscolher={(c) => enviarPor(c, o)} testid={`canais-${o._id}`} />
                        <p className="mt-1 text-[11px] text-slate-500">
                          Gera um link e um PDF só com esta opção; passa a ser o envio que vale para o aceite.
                        </p>
                      </div>
                    )}

                    {escolhida && cancelandoAceite && (
                      <div className="mt-3 rounded border border-red-200 bg-white p-2 text-xs text-slate-700" data-testid="cancelar-aceite">
                        <p>
                          A {rotulo} deixa de ser a escolhida: a aprovação é desfeita (a Baseline fica no
                          histórico, revogada) e o orçamento volta a ser editável.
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

                  {/* Botões: uma coluna, mesmo tamanho; no celular, abaixo dos dados. */}
                  <div className="flex w-full shrink-0 flex-col gap-2 sm:w-48" data-testid={`botoes-${o._id}`}>
                    {!aceita && (
                      <Botao tom="primario" onClick={() => aceitar(o._id)}
                        disabled={ocupado !== null || !envio?.enviada || !envio?.vigente || !noUltimoEnvio(o)}
                        title={envio?.enviada ? undefined : 'Envie a proposta ao cliente antes de registrar o aceite.'}>
                        {ocupado === `aceitar:${o._id}` ? 'Aprovando…' : 'Aceitar esta opção'}
                      </Botao>
                    )}
                    {escolhida && !congelada(o) && (
                      <Botao tom="primario" onClick={() => aceitar(o._id)} disabled={ocupado !== null}>
                        {ocupado === `aceitar:${o._id}` ? 'Aprovando…' : 'Aprovar e congelar'}
                      </Botao>
                    )}
                    {escolhida && (
                      <Botao tom="perigo" onClick={() => setCancelandoAceite(true)}
                        disabled={ocupado !== null || cancelandoAceite}>
                        Cancelar aceite
                      </Botao>
                    )}
                    {!aceita && (
                      <Botao onClick={() => navegar(`/fv/projetos/${o._id}/orcamentos`)}>Editar orçamento</Botao>
                    )}
                    <Botao onClick={() => abrirPdf(o._id, rotulo)} disabled={ocupado !== null}>
                      {ocupado === `pdf:${o._id}` ? 'Gerando…' : 'PDF desta opção'}
                    </Botao>
                    {!apagada && (
                      <Botao onClick={() => setEnvioDaOpcao((x) => (x === o._id ? null : o._id))}
                        disabled={ocupado !== null} aria-expanded={envioDaOpcao === o._id}>
                        Enviar só esta opção
                      </Botao>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>

        </div>
      )}

      {erroAcao && <p role="alert" className="mt-3 text-xs text-red-600">{erroAcao}</p>}
    </section>
  )
}
