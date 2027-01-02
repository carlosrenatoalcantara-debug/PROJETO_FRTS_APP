import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { faltaLocal } from '../../localDoProjeto'
import { useProjeto } from '../../providers/ProjetoProvider'
import {
  aceitarOpcao, listarOpcoes, enviarProposta, obterEnvioDaProposta, garantirGrupoDaOpcao,
  baixarPdfDoGrupo, registrarCanalDaProposta, cancelarAceite,
} from '../../api/agregadosFvApi'
import KitDaOpcao from '../../componentes/KitDaOpcao'
import IndicadoresDaOpcao from '../../componentes/IndicadoresDaOpcao'
import { avisarMudancaDeAceite, avisarMudancaDeEnvio } from '../../eventosAceite'
import { ROTULO_CANAL, congelada, passosDaSituacao } from '../../situacaoProposta'

/**
 * EtapaProposta — as opções da proposta, como no Orçamento (2026-12-01).
 *
 * Cada opção é um ProjetoFV ligado às irmãs por `proposta_grupo_id`
 * (FV-DOM-032). As opções são CRIADAS no Orçamento; aqui elas são enviadas,
 * comparadas e aceitas.
 *
 * ── Uma página, organizada pelas opções ─────────────────────────────────────
 *   • título com o PDF da proposta completa;
 *   • (a situação foi para o topo do projeto: componentes/SituacaoProjeto);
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
 * ── Enviar só as marcadas ───────────────────────────────────────────────────
 * Com a central de propostas ligada e mais de uma opção, cada cartão tem uma
 * caixa: o PDF e o envio levam só as marcadas. Começa com as do último envio
 * ou, sem envio, com todas as que já têm preço.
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

/** wa.me com DDI 55 quando o número veio só com DDD. */
function linkWhatsApp(telefone, texto) {
  const n = String(telefone ?? '').replace(/\D/g, '')
  const numero = n.length === 10 || n.length === 11 ? `55${n}` : n
  return `https://wa.me/${numero.length >= 12 ? numero : ''}?text=${encodeURIComponent(texto)}`
}

// 2026-12-01: a situação mora no topo do projeto (SituacaoProjeto); a regra é
// pura e compartilhada. Reexportada para quem já a importava daqui.
export { passosDaSituacao }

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

/** O PDF saiu sem a foto aérea: por quê e o que fazer (null quando saiu com foto ou não se sabe). */
export function textoSemFoto(situacao) {
  return ({
    sem_ponto: 'PDF sem foto aérea: o local não foi marcado. Na página Projeto › Cadastro, ponha o marcador no telhado e clique em "É aqui (local exato)".',
    aproximado: 'PDF sem foto aérea: o local foi marcado como aproximado (cidade). Para a foto, marque o local exato na página Projeto › Cadastro.',
    sem_chave: 'PDF sem foto aérea: falta a chave do Google Maps do servidor (Configurações › Integrações).',
    recusada: 'PDF sem foto aérea: o Google recusou a chave do mapa (a chave do servidor precisa da Maps Static API liberada).',
    sem_resposta: 'PDF sem foto aérea: o Google não respondeu a tempo. Gere o PDF de novo.',
  })[situacao] ?? null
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
  const [marcadas, setMarcadas] = useState(null)               // null = ainda não mexeu
  const [cancelandoAceite, setCancelandoAceite] = useState(false)
  const [motivoCancelamento, setMotivoCancelamento] = useState('')

  const recarregarGrupo = useCallback(async () => {
    setCarregandoGrupo(true)
    try {
      // O estado do ENVIO decide se o aceite pode sequer ser oferecido.
      let [g, e] = await Promise.all([listarOpcoes(id), obterEnvioDaProposta(id)])
      // 2026-12-05: opção única sem grupo (laço Proposta ↔ Orçamento). Se há
      // orçamento, o servidor a converte em "Opção 01"; sem orçamento, 409 e
      // a tela segue mandando ao Orçamento, como deve.
      if (!g?.proposta_grupo_id && !(g?.opcoes?.length)) {
        const r = await garantirGrupoDaOpcao(id).catch(() => null)
        if (r?.proposta_grupo_id) {
          ;[g, e] = await Promise.all([listarOpcoes(id), obterEnvioDaProposta(id)])
          avisarMudancaDeAceite()   // cabeçalho e Situação releem o grupo
        }
      }
      setGrupo(g)
      setEnvio(e)
      avisarMudancaDeEnvio()
    } catch (e) {
      setErroAcao(e.message)
    } finally {
      setCarregandoGrupo(false)
    }
  }, [id])

  useEffect(() => { recarregarGrupo() }, [recarregarGrupo])

  // ── Quais opções vão ao cliente ──
  const todasOpcoes = grupo?.opcoes ?? []
  const escolhe = projeto?.recursos?.resposta_kit === true && todasOpcoes.length > 1 && !grupo?.aceita
  const comPreco = todasOpcoes.filter((o) => o.orcamento).map((o) => String(o._id))
  const doUltimo = (envio?.enviada && envio?.ultimo?.opcoes?.length ? envio.ultimo.opcoes.map(String) : []).filter((x) => comPreco.includes(x))
  const escolhidas = !escolhe ? todasOpcoes.map((o) => String(o._id))
    : marcadas ? comPreco.filter((x) => marcadas.includes(x)) : doUltimo.length ? comPreco.filter((x) => doUltimo.includes(x)) : comPreco
  const parcial = escolhe && escolhidas.length < todasOpcoes.length
  const marcar = (x) => setMarcadas(escolhidas.includes(x) ? escolhidas.filter((y) => y !== x) : [...escolhidas, x])
  const corpoDoEnvio = () => ({ enviar_email: false, ...(parcial ? { opcao_ids: escolhidas } : {}) })

  const falha = (e) => setErroAcao(e.codigo ? `${e.message} (${e.codigo})` : e.message)
  const [avisoFoto, setAvisoFoto] = useState(null)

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
      const blob = await baixarPdfDoGrupo(id, opcaoId ? [opcaoId] : parcial ? escolhidas : null)
      setAvisoFoto(textoSemFoto(blob?.fotoLocal))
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
      await enviarProposta(id, corpoDoEnvio())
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
      if (escolhe) {
        // O link vigente serve se leva exatamente as marcadas.
        const nele = (ult?.opcoes ?? []).map(String)
        if (envio?.enviada && envio?.vigente && ult?.url && nele.length === escolhidas.length && nele.every((x) => escolhidas.includes(x))) return ult.url
      } else if (envio?.enviada && envio?.vigente && ult?.escopo !== 'opcao' && ult?.url) return ult.url
      return (await enviarProposta(id, corpoDoEnvio()))?.url ?? null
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
      const n = escolhe ? escolhidas.length : grupo?.opcoes?.length ?? 1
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
  const ult = envio?.ultimo ?? null
  const soUmaNoEnvio = ult?.escopo === 'opcao'
  const noUltimoEnvio = (o) => !ult?.opcoes?.length || ult.opcoes.some((x) => String(x) === String(o._id))

  return (
    <section className="mx-auto max-w-5xl p-6">
      {faltaLocal(projeto) && (
        <p role="status" className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="falta-local">
          Marque o local da instalação no mapa antes de gerar ou enviar a proposta.{' '}
          <Link to={`/fv/projetos/${id}/projeto`} className="font-medium underline">Ir ao Cadastro</Link>
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Proposta</h2>
          <p className="mt-1 text-sm text-slate-500">Envie ao cliente, acompanhe e registre a opção aceita.</p>
        </div>
        {opcoes.length > 0 && (
          <button type="button" onClick={() => abrirPdf(null, 'completa')} disabled={ocupado !== null || escolhidas.length === 0}
            data-testid="pdf-proposta-grupo"
            className="shrink-0 rounded bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white
              hover:bg-emerald-800 disabled:bg-slate-400">
            {ocupado === 'pdf:grupo' ? 'Gerando…'
              : parcial ? `PDF das marcadas (${escolhidas.length} de ${opcoes.length} opções)`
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
                O aceite só é possível depois do envio. {escolhe ? 'O link leva as opções marcadas abaixo.' : `O link cobre as ${opcoes.length} opções de uma vez.`}
              </p>
            )}
            {envio?.enviada && ult && (
              <div className="mt-2 space-y-1 text-xs text-slate-600">
                <p>
                  {soUmaNoEnvio ? (ult.opcoes?.length > 1 ? `Último envio (${ult.opcoes.length} opções): ` : 'Último envio (só uma opção): ') : 'Link do cliente: '}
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
                  {aceita ? 'Registrar envio por' : parcial
                    ? `Enviar ${escolhidas.length === 1 ? 'a opção marcada' : `as ${escolhidas.length} opções marcadas`} por` : 'Enviar a proposta completa por'}
                </p>
                {escolhe && escolhidas.length === 0 && <p role="alert" className="text-xs text-red-700">Marque ao menos uma opção com preço salvo.</p>}
                <Canais prefixo="canal:" ocupado={escolhe && escolhidas.length === 0 ? 'nada' : ocupado} aoEscolher={(c) => enviarPor(c)} testid="canais-completa" />
                {!aceita && (
                  <button type="button" onClick={gerarLink} disabled={ocupado !== null || escolhidas.length === 0}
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
                    {escolhe && (o.orcamento ? (
                      <label className="mt-1 flex items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" className="h-4 w-4" checked={escolhidas.includes(String(o._id))} disabled={ocupado !== null}
                          onChange={() => marcar(String(o._id))} aria-label={`Enviar ${rotulo} ao cliente`} />
                        Vai para o cliente
                      </label>
                    ) : <p className="mt-1 text-xs text-amber-800">Sem preço salvo: não vai para o cliente. Toque em “Editar orçamento”.</p>)}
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

      {avisoFoto && <p data-testid="aviso-foto-aerea" className="mt-3 text-xs text-amber-800">{avisoFoto}</p>}
      {erroAcao && <p role="alert" className="mt-3 text-xs text-red-600">{erroAcao}</p>}
    </section>
  )
}
