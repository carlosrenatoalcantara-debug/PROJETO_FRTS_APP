import { useCallback, useEffect, useState } from 'react'
import { useProjeto } from '../providers/ProjetoProvider'
import {
  listarCotacoesKit, pedirCotacoesKit, mudarEstadoCotacaoKit, salvarDistribuidorKit, removerDistribuidorKit,
  listarRespostasKit, novoLinkKit, anexarRespostaKit, digitarRespostaKit, usarKitDeLista,
} from '../api/agregadosFvApi'
import {
  ESTADOS_KIT, TOPOLOGIAS_KIT, UFS, compatibilidadeDoDistribuidor, mensagemDoKit, pendenciasDoKit, requisitosDoKit, validarPedidoKit,
} from '@fortesolar/fv-shared/projeto/cotacao-kit'
import { textoDoTelhado } from '../telhado'
import { avisarMudancaDeOpcoes } from '../eventosAceite'
import RespostasKit, { esperando } from './RespostasKit'
import ListasKit from './ListasKit'

const inp = 'mt-0.5 w-full rounded border border-slate-300 px-2 py-1.5 text-sm'
const botao = 'rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const grade = 'grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2'
const novaChave = () => globalThis.crypto?.randomUUID?.() ?? `k${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
const br = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
const quando = (d) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '')
const VAZIO = { nome: '', contato: '', whatsapp: '', topologias: ['string', 'micro'], ufs: [], marcas: '' }

const Campo = ({ rotulo, children }) => <label className="block text-xs text-slate-600">{rotulo}{children}</label>
const Marcar = ({ marcado, aoMudar, children, ...resto }) => (
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={marcado} onChange={aoMudar} {...resto} />{children}</label>
)
const alternar = (lista, v) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v])

function FormDistribuidor({ inicial, comMargem, aoSalvar, aoFechar }) {
  const [f, setF] = useState(inicial ? { ...inicial, ...(comMargem ? { retencao_margem_pct: String(inicial.retencao_margem_pct ?? '').replace('.', ',') } : {}), contato: inicial.contato ?? '', whatsapp: inicial.whatsapp ?? '', marcas: inicial.marcas.join(', ') } : { ...VAZIO, ...(comMargem ? { retencao_margem_pct: '' } : {}) })
  const [erro, setErro] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const campo = (k) => ({ className: inp, value: f[k], onChange: (e) => setF((x) => ({ ...x, [k]: e.target.value })) })
  async function salvar(ev) {
    ev.preventDefault(); setSalvando(true); setErro(null)
    try { aoSalvar(await salvarDistribuidorKit(f, inicial?._id ?? null)) } catch (e) { setErro(e.message); setSalvando(false) }
  }
  return (
    <form onSubmit={salvar} aria-label="Distribuidor" className="mt-2 space-y-2 rounded border border-slate-200 p-3">
      <div className={grade}>
        <Campo rotulo="Nome"><input {...campo('nome')} /></Campo>
        <Campo rotulo="Contato (opcional)"><input {...campo('contato')} /></Campo>
        <Campo rotulo="WhatsApp (DDD + número)"><input inputMode="tel" {...campo('whatsapp')} /></Campo>
        <Campo rotulo="Marcas que vende (opcional)"><input placeholder="Deye, Growatt" {...campo('marcas')} /></Campo>
        {comMargem && <Campo rotulo="Desconta da minha margem (%)"><input inputMode="decimal" placeholder="imposto, opcional" {...campo('retencao_margem_pct')} /></Campo>}
      </div>
      <div className="flex flex-wrap gap-4">
        {TOPOLOGIAS_KIT.map((t) => <Marcar key={t.valor} marcado={f.topologias.includes(t.valor)} aoMudar={() => setF((x) => ({ ...x, topologias: alternar(x.topologias, t.valor) }))}>Vende {t.rotulo.toLowerCase()}</Marcar>)}
      </div>
      <details>
        <summary className="cursor-pointer text-xs text-slate-600">Estados que atende: {f.ufs.length ? f.ufs.join(', ') : 'todos'}</summary>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          {UFS.map((u) => <Marcar key={u} marcado={f.ufs.includes(u)} aoMudar={() => setF((x) => ({ ...x, ufs: alternar(x.ufs, u) }))}>{u}</Marcar>)}
        </div>
      </details>
      {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={salvando} className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">{salvando ? 'Salvando…' : 'Salvar distribuidor'}</button>
        <button type="button" className={botao} onClick={aoFechar}>Voltar</button>
      </div>
    </form>
  )
}

const ACOES = {
  rascunho: [['enviado_confirmado', 'Já enviei']],
  whatsapp_aberto: [['enviado_confirmado', 'Sim, enviei']],
  enviado_confirmado: [['respondido', 'Respondeu'], ['sem_resposta', 'Não respondeu'], ['recusado', 'Não vai cotar']],
  sem_resposta: [['respondido', 'Respondeu']],
  respondido: [['enviado_confirmado', 'Desfazer']],
  recusado: [['enviado_confirmado', 'Desfazer']],
}

/** Com o recurso de resposta ligado: link do distribuidor, anexo e digitação. */
function RespostaDoPedido({ p, envio, ocupado, aoGerarLink, aoAnexar, aoDigitar }) {
  return (
    <>
      <label className={`${botao} cursor-pointer ${ocupado ? 'opacity-50' : ''}`}>{p.estado === 'respondido' ? 'Anexar mais' : 'Anexar respostas'}
        <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.xlsx" className="sr-only" disabled={ocupado} aria-label={`Anexar resposta de ${p.distribuidor.nome}`}
          onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) aoAnexar(p, l) }} />
      </label>
      <button type="button" disabled={ocupado} className={botao} onClick={() => aoDigitar(p)}>Digitar resposta</button>
      {!envio && !['rascunho', 'whatsapp_aberto'].includes(p.estado) && <button type="button" disabled={ocupado} className={botao}
        onClick={() => window.confirm('Gerar um link novo? O link que você já mandou deixa de funcionar.') && aoGerarLink(p)}>Mandar link de novo</button>}
    </>
  )
}

function Pedido({ p, ocupado, aoMudar, resposta = null }) {
  const envio = resposta?.envio ?? null
  const mensagem = envio?.mensagem ?? p.mensagem
  const semEnviar = ['rascunho', 'whatsapp_aberto'].includes(p.estado)
  const vivo = p.estado !== 'cancelado'
  const [copiado, setCopiado] = useState(false)
  const copiar = () => navigator.clipboard?.writeText(mensagem).then(() => setCopiado(true)).catch(() => {})
  return (
    <li className="py-3" data-testid={`pedido-${p.codigo}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-medium text-slate-900">{p.distribuidor.nome}</span>
        <span className="text-xs text-slate-500">{p.codigo} · {br(p.requisitos.kwp)} kWp · {quando(p.criado_em)}</span>
      </div>
      <p className={`text-xs ${{ respondido: 'text-emerald-700', cancelado: 'text-slate-500', recusado: 'text-slate-500' }[p.estado] ?? 'text-amber-700'}`}>{ESTADOS_KIT[p.estado] ?? p.estado}</p>
      {p.mudou.length > 0 && <p className="mt-1 text-xs text-red-700">⚠️ Desatualizada: mudou {p.mudou.join(', ')} depois deste pedido. Peça de novo.</p>}
      {vivo && (
        <div className="mt-2 flex flex-wrap gap-2">
          {resposta && !envio && semEnviar && <button type="button" disabled={ocupado} className="rounded bg-emerald-700 px-3 py-1.5 text-sm text-white disabled:opacity-50" onClick={() => resposta.aoGerarLink(p)}>{p.estado === 'rascunho' ? 'Preparar envio' : 'Gerar link novo'}</button>}
          {(resposta ? envio : semEnviar) && (
            <a href={envio?.whatsapp ?? p.whatsapp} target="_blank" rel="noopener noreferrer" onClick={() => aoMudar(p, 'whatsapp_aberto')}
              className="rounded bg-emerald-700 px-3 py-1.5 text-sm text-white">{p.estado === 'rascunho' ? 'Enviar no WhatsApp' : 'Abrir de novo'}</a>
          )}
          {(ACOES[p.estado] ?? []).map(([e, r]) => <button key={e} type="button" disabled={ocupado} className={botao} onClick={() => aoMudar(p, e)}>{r}</button>)}
          {(!resposta || envio) && <button type="button" className={botao} onClick={copiar}>{copiado ? 'Copiado' : 'Copiar mensagem'}</button>}
          {resposta && <RespostaDoPedido p={p} ocupado={ocupado} {...resposta} />}
          <button type="button" disabled={ocupado} className="px-2 py-1.5 text-sm text-red-700 underline"
            onClick={() => window.confirm(`Cancelar o pedido ${p.codigo}? O distribuidor não é avisado.`) && aoMudar(p, 'cancelado')}>Cancelar</button>
        </div>
      )}
    </li>
  )
}

/**
 * Cotar kit com distribuidor — P1-COT-KIT-01. Fica entre a Necessidade e as
 * opções: pede preço do kit na potência da necessidade, antes de escolher
 * equipamento. Não altera o projeto. Quem aperta enviar no WhatsApp é a pessoa.
 */
export default function CotarKit({ projetoId }) {
  const { projeto, recarregar } = useProjeto()
  const id = projetoId ?? projeto?._id
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [aberto, setAberto] = useState(false)
  const [form, setForm] = useState(null)         // null = sugestão do projeto
  const [marcados, setMarcados] = useState([])
  const [chave, setChave] = useState(novaChave)  // uma por pedido: o segundo toque não duplica
  const [ocupado, setOcupado] = useState(false)
  const [editando, setEditando] = useState(null) // 'novo' | distribuidor
  const comResposta = projeto?.recursos?.resposta_kit === true
  const [respostas, setRespostas] = useState([])
  const [abrirResposta, setAbrirResposta] = useState(null)
  const [envios, setEnvios] = useState({})       // link por pedido: só existe aqui, o servidor guarda o hash

  const carregar = useCallback(async () => {
    try { setDados(await listarCotacoesKit(id)); setErro(null) } catch (e) { setErro(e.message) }
  }, [id])
  // `projeto` na lista: salvar a Necessidade ou o telhado pode deixar pedido desatualizado.
  useEffect(() => { if (id) carregar() }, [id, projeto, carregar])

  const carregarRespostas = useCallback(async () => {
    try { setRespostas((await listarRespostasKit(id)).respostas) } catch (e) { setErro(e.message) }
  }, [id])
  useEffect(() => { if (id && comResposta) carregarRespostas() }, [id, comResposta, projeto, carregarRespostas])
  // Enquanto o servidor lê um arquivo, confere a cada poucos segundos.
  const lendo = comResposta && esperando(respostas)
  useEffect(() => {
    if (!lendo) return undefined
    const t = setInterval(carregarRespostas, 4000)
    return () => clearInterval(t)
  }, [lendo, carregarRespostas])

  if (!projeto) return null
  const requisitos = requisitosDoKit(projeto)
  const pendencias = pendenciasDoKit(requisitos)
  const pedidos = dados?.pedidos ?? []
  const distribuidores = dados?.distribuidores ?? []
  const ultimo = pedidos[0]
  const f = form ?? {
    topologias: ultimo?.topologias ?? ['string'], kwp_min: '', kwp_max: '', marca: ultimo?.marca ?? '', aceita_equivalente: ultimo?.aceita_equivalente ?? true,
    cidade: projeto.localizacao?.cidade ?? '', uf: UFS.includes(projeto.localizacao?.estado) ? projeto.localizacao.estado : '',
  }
  const mudar = (campos) => { setForm({ ...f, ...campos }); setChave(novaChave()) }
  const v = validarPedidoKit(f, requisitos)
  const lista = distribuidores.map((d) => ({ d, c: compatibilidadeDoDistribuidor(d, v.pedido) }))
  const escolhidos = lista.filter(({ d, c }) => c.compativel && marcados.includes(d._id))
  const comPedido = (did) => pedidos.find((p) => p.distribuidor._id === did && !['cancelado', 'recusado'].includes(p.estado) && p.mudou.length === 0)

  async function pedir() {
    if (ocupado) return
    setOcupado(true); setErro(null); setAviso(null)
    try {
      const r = await pedirCotacoesKit(id, { ...f, distribuidor_ids: escolhidos.map(({ d }) => d._id), chave })
      setAviso(`Pedido pronto para ${r.pedidos.length} distribuidor${r.pedidos.length > 1 ? 'es' : ''}. Agora envie cada um pelo WhatsApp, logo abaixo.`)
      if (comResposta) setEnvios((x) => ({ ...x, ...Object.fromEntries(r.pedidos.filter((y) => y.envio).map((y) => [y._id, y.envio])) }))
      setMarcados([]); setForm(null); setChave(novaChave()); setAberto(false)
      await carregar()
    } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  async function mudarEstado(p, estado) {
    setOcupado(true); setErro(null)
    try {
      const r = await mudarEstadoCotacaoKit(id, p._id, estado)
      setDados((x) => ({ ...x, pedidos: x.pedidos.map((y) => (y._id === r.pedido._id ? r.pedido : y)) }))
    } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  async function comResultado(fn) {
    if (ocupado) return
    setOcupado(true); setErro(null); setAviso(null)
    try { await fn() } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  const daResposta = (p) => ({
    envio: envios[p._id] ?? null,
    aoGerarLink: (x) => comResultado(async () => { const r = await novoLinkKit(id, x._id); setEnvios((y) => ({ ...y, [x._id]: r.envio })); setAviso('Link pronto. Toque em "Enviar no WhatsApp".') }),
    // Um por vez, na ordem: um arquivo ruim não derruba os outros.
    aoAnexar: (x, arquivos) => comResultado(async () => {
      let novos = 0; let repetidos = 0; const falhas = []
      for (const f of arquivos) {
        try {
          if (f.size > 10 * 1024 * 1024) throw new Error('O arquivo passa de 10 MB.')
          const r = await anexarRespostaKit(id, x._id, f); setRespostas(r.respostas)
          if (r.repetida) repetidos++; else novos++
        } catch (e) { falhas.push(arquivos.length > 1 ? `${f.name}: ${e.message}` : e.message) }
      }
      await carregar()
      setAviso([
        novos === 1 && 'Arquivo recebido. Confira na "Central de propostas" quando a leitura terminar.',
        novos > 1 && `${novos} arquivos recebidos. Confira na "Central de propostas" quando a leitura terminar.`,
        repetidos > 0 && (repetidos === 1 ? 'Este arquivo já tinha sido recebido.' : `${repetidos} arquivos já tinham sido recebidos.`),
      ].filter(Boolean).join(' ') || null)
      if (falhas.length) setErro(falhas.join(' '))
    }),
    aoDigitar: (x) => comResultado(async () => { const r = await digitarRespostaKit(id, x._id, novaChave()); setRespostas(r.respostas); setAbrirResposta(r.resposta_id); await carregar() }),
  })
  async function remover(d) {
    if (!window.confirm(`Tirar ${d.nome} da lista de distribuidores? Os pedidos antigos continuam.`)) return
    try { await removerDistribuidorKit(d._id); await carregar() } catch (e) { setErro(e.message) }
  }

  return (
    <section id="cotar-kit" className="mx-auto max-w-[96rem] scroll-mt-4 px-3 pb-6 sm:px-6" aria-label="Cotar kit com distribuidor">
      <div className="rounded border border-slate-300 bg-white p-4">
        <h2 className="text-lg font-semibold text-slate-900">Cotar kit com distribuidor</h2>
        <p className="mt-1 text-sm text-slate-700">
          Necessidade estimada: <strong>{requisitos.kwp ? `${br(requisitos.kwp)} kWp` : 'ainda não calculada'}</strong>
          {pendencias.length === 0 && ` · rede ${requisitos.fases}, ${requisitos.tensao_v} V · ${textoDoTelhado(requisitos.telhado)}`}
        </p>
        <p className="mt-1 text-xs text-slate-500">Opcional. Não muda o projeto e não envia nenhum dado do cliente.</p>

        {pendencias.length > 0 && (
          <div className="mt-2 text-sm text-amber-800">
            <p>Para cotar, falta:</p>
            <ul className="list-disc pl-5">{pendencias.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}
        {erro && <p role="alert" className="mt-2 text-sm text-red-700">{erro}</p>}
        {aviso && <p role="status" className="mt-2 text-sm text-emerald-700">{aviso}</p>}

        {projeto.recursos?.lista_kit === true && dados && requisitos.kwp && (
          <ListasKit projetoId={id} requisitos={requisitos} uf={f.uf} distribuidores={distribuidores}
            aoPedir={pendencias.length === 0 ? () => { setAberto(true); setAviso(null) } : null}
            aoUsar={comResposta ? async (kit) => { const r = await usarKitDeLista(id, kit); setRespostas(r.respostas); setAbrirResposta(r.resposta_id); await carregar(); setAviso('O kit entrou na "Central de propostas". Confira e aprove.') } : null} />
        )}

        {pendencias.length === 0 && !aberto && dados && (
          <button type="button" onClick={() => { setAberto(true); setAviso(null) }} className="mt-3 rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">Novo pedido de kit</button>
        )}

        {pendencias.length === 0 && aberto && (
          <div className="mt-3 space-y-4 border-t border-slate-100 pt-3">
            <fieldset>
              <legend className="text-sm font-medium text-slate-700">Tipo de kit</legend>
              <div className="mt-1 flex flex-wrap gap-4">
                {TOPOLOGIAS_KIT.map((t) => <Marcar key={t.valor} marcado={f.topologias.includes(t.valor)} aoMudar={() => mudar({ topologias: alternar(f.topologias, t.valor) })}>{t.rotulo}</Marcar>)}
              </div>
            </fieldset>
            <div className={grade}>
              <Campo rotulo="Mínimo aceito (kWp)"><input inputMode="decimal" className={inp} value={f.kwp_min} placeholder="opcional" onChange={(e) => mudar({ kwp_min: e.target.value })} /></Campo>
              <Campo rotulo="Máximo aceito (kWp)"><input inputMode="decimal" className={inp} value={f.kwp_max} placeholder="opcional" onChange={(e) => mudar({ kwp_max: e.target.value })} /></Campo>
              <Campo rotulo="Marca preferida"><input className={inp} value={f.marca} placeholder="sem preferência" onChange={(e) => mudar({ marca: e.target.value })} /></Campo>
              <Campo rotulo="Cidade de entrega"><input className={inp} value={f.cidade} onChange={(e) => mudar({ cidade: e.target.value })} /></Campo>
              <Campo rotulo="UF"><select className={inp} value={f.uf} onChange={(e) => mudar({ uf: e.target.value })}><option value="">—</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select></Campo>
            </div>
            <p className="text-xs text-slate-500">Sem mínimo e máximo, o distribuidor manda o kit mais próximo.</p>
            {f.marca.trim() !== '' && <Marcar marcado={f.aceita_equivalente} aoMudar={() => mudar({ aceita_equivalente: !f.aceita_equivalente })}>Aceito marca equivalente</Marcar>}

            <fieldset>
              <legend className="text-sm font-medium text-slate-700">Distribuidores</legend>
              {distribuidores.length === 0 && <p className="mt-1 text-sm text-slate-500">Nenhum cadastrado. Cadastre o primeiro abaixo.</p>}
              <ul className="mt-1 space-y-2">
                {lista.map(({ d, c }) => (
                  <li key={d._id} className="text-sm">
                    <Marcar marcado={c.compativel && marcados.includes(d._id)} disabled={!c.compativel}
                      aoMudar={() => { setMarcados((m) => alternar(m, d._id)); setChave(novaChave()) }}>
                      <span className={c.compativel ? 'font-medium' : 'text-slate-400'}>{d.nome}</span>
                    </Marcar>
                    <div className="pl-5 text-xs text-slate-500">
                      {!c.compativel && <span className="text-amber-700">{c.motivo} </span>}
                      {c.compativel && comPedido(d._id) && <span className="text-amber-700">Já tem o pedido {comPedido(d._id).codigo}. </span>}
                      <button type="button" className="underline" onClick={() => setEditando(d)} aria-label={`Editar ${d.nome}`}>editar</button>{' · '}
                      <button type="button" className="underline" onClick={() => remover(d)} aria-label={`Remover ${d.nome}`}>remover</button>
                    </div>
                  </li>
                ))}
              </ul>
              {!editando && <button type="button" className="mt-2 text-sm text-slate-700 underline" onClick={() => setEditando('novo')}>+ Cadastrar distribuidor</button>}
            </fieldset>
            {editando && (
              <FormDistribuidor key={editando?._id ?? 'novo'} inicial={editando === 'novo' ? null : editando} comMargem={comResposta} aoFechar={() => setEditando(null)}
                aoSalvar={async (r) => {
                  setEditando(null); setMarcados((m) => [...new Set([...m, r.distribuidor._id])]); setChave(novaChave())
                  setAviso(r.ja_existia ? `${r.distribuidor.nome} já era fornecedor; agora também vende kit.` : null)
                  await carregar()
                }} />
            )}

            {v.erros.map((m) => <p key={m} role="alert" className="text-xs text-red-700">{m}</p>)}
            {v.ok && escolhidos.length > 0 && (
              <div>
                <p className="text-sm font-medium text-slate-700">Como a mensagem vai sair{escolhidos.length > 1 ? ` (exemplo: ${escolhidos[0].d.nome})` : ''}</p>
                <p data-testid="previa-kit" className="mt-1 whitespace-pre-line rounded bg-emerald-50 p-3 text-sm text-slate-800">
                  {mensagemDoKit({ codigo: 'KIT-…', distribuidor: escolhidos[0].d, requisitos, pedido: v.pedido, topologias: escolhidos[0].c.topologias })}
                </p>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={pedir} disabled={ocupado || !v.ok || escolhidos.length === 0}
                className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:bg-slate-400">
                {ocupado ? 'Gerando…' : `Gerar pedido (${escolhidos.length})`}
              </button>
              <button type="button" className={botao} onClick={() => { setAberto(false); setForm(null); setMarcados([]); setEditando(null) }}>Fechar</button>
            </div>
          </div>
        )}

        {pedidos.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <h3 className="text-sm font-medium text-slate-900">Pedidos de kit ({pedidos.length})</h3>
            <ul className="divide-y divide-slate-100">{pedidos.map((p) => <Pedido key={p._id} p={p} ocupado={ocupado} aoMudar={mudarEstado} resposta={comResposta ? daResposta(p) : null} />)}</ul>
          </div>
        )}
        {comResposta && <RespostasKit projetoId={id} respostas={respostas} pedidos={pedidos} abrir={abrirResposta} aoMudar={setRespostas}
          aoAplicar={() => { avisarMudancaDeOpcoes(); recarregar?.() }} />}
      </div>
    </section>
  )
}
