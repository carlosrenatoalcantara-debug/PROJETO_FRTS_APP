import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ESTADOS_RESPOSTA, INCLUSOS, avisosDaProposta, compararPropostas, confirmacoesNecessarias, contasDaProposta, faltaParaAprovar, normalizarProposta, reais,
} from '@fortesolar/fv-shared/projeto/resposta-kit'
import { TOPOLOGIAS_KIT, nomeDaTopologia } from '@fortesolar/fv-shared/projeto/cotacao-kit'
import { acaoNaRespostaKit, planilhaDaRespostaKit } from '../api/agregadosFvApi'

const inp = 'mt-0.5 w-full rounded border border-slate-300 px-2 py-1.5 text-sm'
const botao = 'rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const forte = 'rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:bg-slate-400'
const br = (n, c = 2) => n.toLocaleString('pt-BR', { maximumFractionDigits: c })
const dia = (iso) => (iso ? iso.split('-').reverse().join('/') : null)
const NI = <span className="text-amber-700">não informado</span>
export const esperando = (respostas) => (respostas ?? []).some((r) => ['recebida', 'processando'].includes(r.estado))

// Número → texto do campo, em pt-BR e sem ponto de milhar: o que se digita de volta é lido igual.
const txt = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v)
const paraCampos = (d) => ({
  ...d, modulos: (d.modulos.length ? d.modulos : [{}]).map((m) => ({ ...m, marca: txt(m.marca), modelo: txt(m.modelo), potencia_wp: txt(m.potencia_wp), quantidade: txt(m.quantidade) })),
  inversores: (d.inversores.length ? d.inversores : [{}]).map((i) => ({ ...i, marca: txt(i.marca), modelo: txt(i.modelo), potencia_kw: txt(i.potencia_kw), quantidade: txt(i.quantidade) })),
  ...Object.fromEntries(['kwp_informado', 'valor_kit', 'frete', 'total', 'valor_avista', 'prazo_dias', 'validade_em', 'emitido_em', 'numero', 'observacao'].map((k) => [k, txt(d[k])])),
})

function Arquivo({ projetoId, r }) {
  const [pagina, setPagina] = useState(1)
  const [abas, setAbas] = useState(null)
  const [erro, setErro] = useState(null)
  const planilha = r.arquivo?.ext === 'xlsx'
  useEffect(() => { if (planilha) planilhaDaRespostaKit(projetoId, r._id).then((x) => setAbas(x.abas)).catch((e) => setErro(e.message)) }, [planilha, projetoId, r._id])
  if (!r.arquivo) return <p className="text-sm text-slate-500">{r.origem === 'lista' ? 'Sem arquivo: valores copiados da lista de preços. Confirme frete e estoque.' : 'Sem arquivo: resposta digitada por você.'}</p>
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <a href={r.arquivo.url} className="underline" rel="noreferrer">Baixar o arquivo</a>
        {r.arquivo.paginas > 1 && <>
          <button type="button" className={botao} disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} aria-label="Página anterior">‹</button>
          <span>página {pagina} de {r.arquivo.paginas}</span>
          <button type="button" className={botao} disabled={pagina >= r.arquivo.paginas} onClick={() => setPagina(pagina + 1)} aria-label="Próxima página">›</button>
        </>}
      </div>
      {erro && <p className="mt-2 text-sm text-red-700">{erro}</p>}
      {!planilha && !erro && <div className="mt-2 max-h-[70vh] overflow-auto rounded border border-slate-200 bg-slate-50"><img src={`${r.arquivo.url}?pagina=${pagina}`} alt={`Página ${pagina} do arquivo recebido`} className="w-full min-w-[32rem]" onError={() => setErro('Não consegui mostrar o arquivo. Recarregue a página ou baixe o arquivo.')} /></div>}
      {planilha && abas && <div className="mt-2 max-h-[70vh] overflow-auto rounded border border-slate-200 text-xs">{abas.map((a) => (
        <table key={a.nome} className="mb-3"><caption className="px-2 py-1 text-left font-medium">{a.nome}</caption><tbody>{a.linhas.map((l, i) => <tr key={i}>{l.map((c, k) => <td key={k} className="whitespace-nowrap border border-slate-100 px-2 py-1">{c}</td>)}</tr>)}</tbody></table>
      ))}</div>}
    </div>
  )
}

const Campo = ({ rotulo, origem, children }) => (
  <label className="block text-xs text-slate-600">{rotulo}{children}{origem && <span className="mt-0.5 block text-[11px] text-slate-400">lido: “{origem.trecho.slice(0, 90)}”{origem.pagina > 1 ? ` (pág. ${origem.pagina})` : ''}</span>}</label>
)

function Equipamento({ titulo, item, campo, unidade, origem, aoMudar, aoTirar }) {
  const mudar = (x) => aoMudar({ ...item, equipamento_id: null, catalogo: null, ...x })
  const escolher = (id) => { const e = item.parecidos.find((x) => x.id === id); if (e) aoMudar({ ...item, equipamento_id: e.id, catalogo: e.nome, marca: e.marca, modelo: e.modelo, [campo]: txt(e.potencia ?? item[campo]) }) }
  return (
    <fieldset className="min-w-0 rounded border border-slate-200 p-2">
      <legend className="px-1 text-sm font-medium text-slate-700">{titulo}</legend>
      <div className="grid grid-cols-2 gap-2">
        <Campo rotulo="Marca"><input className={inp} value={item.marca ?? ''} onChange={(e) => mudar({ marca: e.target.value })} aria-label={`Marca do ${titulo.toLowerCase()}`} /></Campo>
        <Campo rotulo="Modelo"><input className={inp} value={item.modelo ?? ''} onChange={(e) => mudar({ modelo: e.target.value })} aria-label={`Modelo do ${titulo.toLowerCase()}`} /></Campo>
        <Campo rotulo={`Potência (${unidade})`}><input className={inp} inputMode="decimal" value={item[campo] ?? ''} onChange={(e) => mudar({ [campo]: e.target.value })} aria-label={`Potência do ${titulo.toLowerCase()}`} /></Campo>
        <Campo rotulo="Quantidade"><input className={inp} inputMode="numeric" value={item.quantidade ?? ''} onChange={(e) => aoMudar({ ...item, quantidade: e.target.value })} aria-label={`Quantidade do ${titulo.toLowerCase()}`} /></Campo>
      </div>
      {origem && <p className="mt-1 text-[11px] text-slate-400">lido: “{origem.trecho.slice(0, 120)}”</p>}
      {item.catalogo ? <p className="mt-1 text-xs text-emerald-700">✓ No catálogo: {item.catalogo}</p> : item.modelo && (
        <div className="mt-1 text-xs text-amber-700">
          Não achei este modelo exato no catálogo.
          {item.parecidos?.length > 0 && <select className={inp} value="" onChange={(e) => escolher(e.target.value)} aria-label={`Escolher ${titulo.toLowerCase()} do catálogo`}>
            <option value="">Se for um destes, escolha…</option>{item.parecidos.map((e) => <option key={e.id} value={e.id}>{e.nome} ({br(e.potencia ?? 0)} {unidade})</option>)}
          </select>}
        </div>
      )}
      {aoTirar && <button type="button" className="mt-1 text-xs text-red-700 underline" onClick={aoTirar}>tirar este modelo</button>}
    </fieldset>
  )
}

function Conferencia({ projetoId, r, pedido, aoAgir, ocupado, aoFechar }) {
  const [d, setD] = useState(() => paraCampos(r.dados))
  const [mexeu, setMexeu] = useState(false)
  const [confirmou, setConfirmou] = useState([])
  // Salvou: volta o que o servidor entendeu (equipamento ligado ao catálogo, sugestões).
  // Pelo conteúdo: a lista é relida enquanto outro arquivo é lido, e isso não pode apagar o que se digita.
  const gravado = JSON.stringify(r.dados)
  useEffect(() => { setD(paraCampos(JSON.parse(gravado))); setMexeu(false) }, [gravado])
  const mudar = (x) => { setD((y) => ({ ...y, ...x })); setMexeu(true) }
  const campo = (k, x = {}) => ({ className: inp, value: d[k], onChange: (e) => mudar({ [k]: e.target.value }), ...x })
  const item = (lista, i, novo) => mudar({ [lista]: novo === null ? d[lista].filter((_, k) => k !== i) : d[lista].map((y, k) => (k === i ? novo : y)) })
  const { dados, erros } = normalizarProposta(d)
  const c = contasDaProposta(dados)
  const avisos = [...r.lidos, ...avisosDaProposta(dados, pedido)]
  const confirmar = confirmacoesNecessarias({ dados, mudou: pedido?.mudou ?? [], recebida_em: r.recebida_em })
  const falta = faltaParaAprovar(dados)
  const pronto = erros.length === 0 && falta.length === 0 && confirmar.every((x) => confirmou.includes(x.codigo))
  const lista = (nome, titulo, campoPot, un) => (
    <div className="space-y-2">
      {d[nome].map((m, i) => <Equipamento key={i} titulo={d[nome].length > 1 ? `${titulo} ${i + 1}` : titulo} item={m} campo={campoPot} unidade={un} origem={r.origens[`${nome}.${i}`]} aoMudar={(x) => item(nome, i, x)} aoTirar={d[nome].length > 1 ? () => item(nome, i, null) : null} />)}
      {d[nome].length < 6 && <button type="button" className="text-xs text-slate-600 underline" onClick={() => mudar({ [nome]: [...d[nome], { marca: '', modelo: '', [campoPot]: '', quantidade: '' }] })}>+ outro modelo de {titulo.toLowerCase()}</button>}
    </div>
  )
  return (
    <div className="mt-2 grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 lg:grid-cols-2" aria-label={`Conferir resposta ${r.codigo}`} role="region">
      <Arquivo projetoId={projetoId} r={r} />
      <div className="min-w-0 space-y-3">
        <p className="text-sm text-slate-700">Compare com o arquivo e corrija o que estiver errado. Campo vazio fica como “não informado”.</p>
        <Campo rotulo="Tipo de kit" origem={r.origens.topologia}>
          <select className={inp} value={d.topologia ?? ''} onChange={(e) => mudar({ topologia: e.target.value || null })}><option value="">não informado</option>{TOPOLOGIAS_KIT.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}</select>
        </Campo>
        {lista('modulos', 'Módulo', 'potencia_wp', 'W')}
        {lista('inversores', 'Inversor', 'potencia_kw', 'kW')}
        <div className="grid grid-cols-3 gap-2">
          {INCLUSOS.map(([k, rot]) => <Campo key={k} rotulo={`${rot} no kit?`}>
            <select className={inp} value={d[k] === null ? '' : String(d[k])} onChange={(e) => mudar({ [k]: e.target.value === '' ? null : e.target.value === 'true' })}><option value="">não informado</option><option value="true">sim</option><option value="false">não</option></select>
          </Campo>)}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Campo rotulo="Valor do kit (R$)" origem={r.origens.valor_kit}><input {...campo('valor_kit', { inputMode: 'decimal' })} /></Campo>
          <Campo rotulo="Frete (R$) — 0 se for grátis" origem={r.origens.frete}><input {...campo('frete', { inputMode: 'decimal', placeholder: 'não informado' })} /></Campo>
          <Campo rotulo="Total a prazo (R$): cartão, boleto" origem={r.origens.total}><input {...campo('total', { inputMode: 'decimal' })} /></Campo>
          <Campo rotulo="Total à vista (R$): Pix, depósito" origem={r.origens.valor_avista}><input {...campo('valor_avista', { inputMode: 'decimal', placeholder: 'não informado' })} /></Campo>
          <Campo rotulo="Potência escrita (kWp)" origem={r.origens.kwp_informado}><input {...campo('kwp_informado', { inputMode: 'decimal' })} /></Campo>
          <Campo rotulo="Prazo (dias)" origem={r.origens.prazo_dias}><input {...campo('prazo_dias', { inputMode: 'numeric' })} /></Campo>
          <Campo rotulo="Vale até" origem={r.origens.validade_em}><input type="date" {...campo('validade_em')} /></Campo>
        </div>
        <p className="rounded bg-slate-50 px-3 py-2 text-sm text-slate-800" data-testid="contas-kit">{c.kwp === null ? 'kWp: falta potência ou quantidade' : `${br(c.kwp)} kWp`} · {c.valor === null ? 'sem preço' : `${reais(c.valor)}${c.frete_em_aberto ? ' + frete não informado' : ''}`}{c.r_wp !== null && ` · ${reais(c.r_wp)}/Wp`}{c.avista !== null && c.prazo !== null && ` · à vista ${reais(c.avista)}${c.r_wp_avista !== null ? ` (${reais(c.r_wp_avista)}/Wp)` : ''}`}</p>
        {avisos.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-800">{[...new Set(avisos)].map((a) => <li key={a}>{a}</li>)}</ul>}
        {erros.map((e) => <p key={e} role="alert" className="text-xs text-red-700">{e}</p>)}
        {falta.length > 0 && <p className="text-xs text-slate-600">Para aprovar, falta: {falta.join(' ')}</p>}
        {confirmar.map((x) => <label key={x.codigo} className="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800"><input type="checkbox" className="mt-1" checked={confirmou.includes(x.codigo)} onChange={() => setConfirmou((l) => (l.includes(x.codigo) ? l.filter((y) => y !== x.codigo) : [...l, x.codigo]))} /><span>{x.texto} Quero usar mesmo assim.</span></label>)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={forte} disabled={ocupado || !pronto} onClick={() => aoAgir(r, 'aprovar', { dados: d, confirmou })}>Aprovar proposta</button>
          <button type="button" className={botao} disabled={ocupado || !mexeu || erros.length > 0} onClick={() => aoAgir(r, 'salvar', { dados: d })}>Salvar sem aprovar</button>
          <button type="button" className={botao} disabled={ocupado} onClick={() => aoAgir(r, 'rejeitar')}>Rejeitar</button>
          {r.arquivo && <button type="button" className={botao} disabled={ocupado} onClick={() => aoAgir(r, 'outro-kit')}>Tem outro kit neste arquivo</button>}
          <button type="button" className={botao} onClick={aoFechar}>Fechar</button>
        </div>
      </div>
    </div>
  )
}

const preco = (r, v, wp) => ((v ?? null) === null ? null : <>{reais(v)}{r.contas.frete_em_aberto ? ' + frete' : ''}{(wp ?? null) !== null && <span className="block text-slate-500">{reais(wp)}/Wp</span>}</>)
const LINHAS = [
  ['Potência', (r) => (r.contas.kwp === null ? null : `${br(r.contas.kwp)} kWp`)],
  ['Módulos', (r) => r.dados.modulos.map((m) => `${m.quantidade ?? '?'} × ${m.marca ?? '?'} ${m.potencia_wp ? `${br(m.potencia_wp)} W` : ''}`).join(' + ') || null],
  ['Inversor', (r) => r.dados.inversores.map((i) => `${i.quantidade ?? '?'} × ${i.marca ?? '?'} ${i.modelo ?? ''}`).join(' + ') || null],
  ['Falta no kit', (r) => (r.contas.faltantes.length ? r.contas.faltantes.join(', ') : r.contas.nao_informados.length ? null : 'nada')],
  ['Não informado', (r) => r.contas.nao_informados.join(', ') || '—'],
  ['Kit', (r) => (r.dados.valor_kit === null ? null : reais(r.dados.valor_kit))],
  ['Frete', (r) => (r.dados.frete === null ? null : r.dados.frete === 0 ? 'grátis' : reais(r.dados.frete))],
  ['A prazo', (r) => preco(r, r.contas.prazo, r.contas.prazo === null ? null : r.contas.r_wp)],
  ['À vista', (r) => preco(r, r.contas.avista, r.contas.r_wp_avista)],
  ['Prazo', (r) => (r.dados.prazo_dias === null ? null : `${r.dados.prazo_dias} dias`)],
  ['Vale até', (r) => dia(r.dados.validade_em)],
  ['Situação', (r) => (r.aplicada ? `Na ${r.aplicada.rotulo}` : ESTADOS_RESPOSTA[r.estado])],
]
const selo = 'mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium'
/** Uma tabela por tipo de kit: string não disputa preço com micro. */
function Comparativo({ respostas, marcadas, aoMarcar, aoConferir, ocupado }) {
  const grupos = compararPropostas(respostas.map((r) => ({ _id: r._id, dados: r.dados, vencida: r.confirmar.some((x) => x.codigo === 'vencida') })))
  return grupos.map((g) => {
    const colunas = g.linhas.map((l) => ({ l, r: respostas.find((r) => r._id === l.id) }))
    return (
      <div key={g.rotulo} className="mt-4">
        <h4 className="text-sm font-medium text-slate-800">Kit {g.rotulo.toLowerCase()} ({colunas.length})</h4>
        <div className="overflow-x-auto">
          <table className="text-xs sm:text-sm" aria-label={`Comparativo: ${g.rotulo}`}>
            <thead><tr><td className="sticky left-0 bg-white pr-3" />{colunas.map(({ l, r }) => (
              <th key={r._id} className="min-w-[7.5rem] border-b border-slate-200 px-1.5 py-1 text-left align-top font-medium">
                {r.estado === 'aprovada' && !r.aplicada
                  ? <label className="flex items-start gap-1.5 py-1"><input type="checkbox" className="mt-0.5 h-4 w-4" disabled={ocupado} checked={marcadas.includes(r._id)} onChange={() => aoMarcar(r._id)} aria-label={`Escolher ${nomeDa(r)}`} /><span>{r.distribuidor}</span></label>
                  : <span className="block py-1">{r.distribuidor}</span>}
                <span className="block text-xs font-normal text-slate-500">{r.codigo} · {r.versao}ª</span>
                {l.menor_preco && <span className={`${selo} bg-emerald-100 text-emerald-800`}>Menor preço por Wp</span>}
                {l.maior_potencia && <span className={`${selo} bg-sky-100 text-sky-800`}>Maior potência</span>}
                {l.motivos.length > 0 && <span className={`${selo} bg-amber-100 text-amber-900`}>Não compare direto: {l.motivos.join(', ')}</span>}
                {r.estado === 'em_conferencia' && <button type="button" className="mt-1 block text-left text-xs font-normal text-slate-700 underline" onClick={() => aoConferir(r._id)}>Conferir para poder escolher</button>}
              </th>
            ))}</tr></thead>
            <tbody>{LINHAS.map(([rot, ler]) => <tr key={rot} className="align-top"><th scope="row" className="sticky left-0 max-w-[5.5rem] bg-white py-1 pr-2 text-left text-xs font-normal text-slate-500">{rot}</th>{colunas.map(({ r }) => <td key={r._id} className="border-b border-slate-100 px-1.5 py-1">{ler(r) ?? NI}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </div>
    )
  })
}
const nomeDa = (r) => `${r.distribuidor} ${r.codigo}, ${r.versao}ª proposta`

/**
 * Central de propostas dos distribuidores — P1-COT-RESP-01: conferir, comparar e
 * escolher quais viram opção da proposta do cliente, uma opção por kit. Nada entra
 * sem a pessoa aprovar e escolher.
 */
export default function RespostasKit({ projetoId, respostas, pedidos, abrir, aoMudar, aoAplicar }) {
  const [aberta, setAberta] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [confirmar, setConfirmar] = useState([])   // [{ id, lista }] antes de usar no projeto
  const [marcadas, setMarcadas] = useState([])
  const [noFim, setNoFim] = useState(false)   // recado perto do botão que foi tocado
  const [antigas, setAntigas] = useState(false)
  const pedidoAberto = useRef(null)
  useEffect(() => { if (abrir && abrir !== pedidoAberto.current) { pedidoAberto.current = abrir; setAberta(abrir) } }, [abrir])
  if (!respostas.length) return null

  async function agir(r, acao, corpo = {}) {
    if (ocupado) return
    setNoFim(false); setOcupado(true); setErro(null); setAviso(null)
    try {
      const x = await acaoNaRespostaKit(projetoId, r._id, acao, corpo)
      aoMudar(x.respostas)
      if (acao === 'salvar') setAviso('Salvo.')
      if (acao === 'aprovar') { setAviso('Aprovada. Agora você pode adicionar à proposta do cliente.'); setAberta(null) }
      if (acao === 'rejeitar' || acao === 'substituir') setAberta(null)
      if (acao === 'substituir') setAviso('A proposta antiga saiu da comparação. Ela continua em "versões antigas".')
      if (acao === 'outro-kit' || acao === 'reabrir') setAberta(x.resposta_id ?? r._id)
      if (acao === 'aplicar') {
        tirar(r._id)
        setAviso(x.situacao?.liberado === false ? `Entrou no projeto, mas o orçamento ainda não pode sair. ${x.situacao.motivos.join(' ')}` : 'Entrou na proposta do cliente como uma opção.')
        aoAplicar?.(x.opcao_id)
      }
    } catch (e) {
      if (acao === 'aplicar' && e.corpo?.confirmar) setConfirmar((l) => [...l.filter((x) => x.id !== r._id), { id: r._id, lista: e.corpo.confirmar }])
      else setErro(e.message)
    } finally { setOcupado(false) }
  }

  const tirar = (id) => { setConfirmar((l) => l.filter((x) => x.id !== id)); setMarcadas((l) => l.filter((x) => x !== id)) }
  const marcar = (id) => setMarcadas((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))
  const perguntas = (r) => confirmar.find((x) => x.id === r._id)?.lista ?? null
  const atuais = respostas.filter((r) => r.atual)
  const escolhidas = atuais.filter((r) => marcadas.includes(r._id) && r.estado === 'aprovada' && !r.aplicada)

  /** Uma por vez: cada kit vira uma opção. A que pede confirmação fica para a pessoa decidir; as outras seguem. */
  async function adicionar() {
    if (ocupado || !escolhidas.length) return
    setNoFim(true); setOcupado(true); setErro(null); setAviso(null)
    const falhas = []; const presas = []; let feitas = 0; let perguntas = 0; let ultima = null
    for (const r of escolhidas) {
      try {
        const x = await acaoNaRespostaKit(projetoId, r._id, 'aplicar', {})
        feitas++; ultima = x.opcao_id; tirar(r._id); aoMudar(x.respostas)
        if (x.situacao?.liberado === false) presas.push(`${r.distribuidor}: ${x.situacao.motivos.join(' ')}`)
      } catch (e) {
        if (e.corpo?.confirmar) { perguntas++; setConfirmar((l) => [...l.filter((y) => y.id !== r._id), { id: r._id, lista: e.corpo.confirmar }]) } else falhas.push(`${nomeDa(r)}: ${e.message}`)
      }
    }
    setOcupado(false)
    setAviso([
      feitas > 0 && `${feitas === 1 ? '1 kit entrou' : `${feitas} kits entraram`} na proposta do cliente, cada um como uma opção. Agora confira o preço de cada opção.`,
      perguntas > 0 && `${perguntas === 1 ? '1 proposta precisa' : `${perguntas} propostas precisam`} da sua confirmação, em vermelho na lista acima.`,
      presas.length > 0 && `O orçamento ainda não pode sair em: ${presas.join(' ')}`,
    ].filter(Boolean).join(' ') || null)
    if (falhas.length) setErro(falhas.join(' '))
    if (feitas) aoAplicar?.(ultima)
  }
  const outras = respostas.filter((r) => !r.atual)
  const comparar = atuais.filter((r) => ['em_conferencia', 'aprovada'].includes(r.estado) && (r.contas.valor !== null || r.contas.kwp !== null))
  const linha = (r) => (
    <li key={r._id} id={`resposta-${r._id}`} className="py-3" data-testid={`resposta-${r.codigo}-${r.versao}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 text-sm"><span className="font-medium text-slate-900">{r.distribuidor}</span><span className="text-xs text-slate-500">{r.codigo} · {r.versao}ª proposta{r.parte > 1 ? ` · kit ${r.parte} do arquivo` : ''} · {new Date(r.recebida_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span></div>
      <p className={`text-xs ${r.estado === 'aprovada' ? 'text-emerald-700' : r.estado === 'rejeitada' ? 'text-slate-500' : 'text-amber-700'}`}>{r.substituida ? 'Substituída por um preço novo' : r.aplicada ? `Está na ${r.aplicada.rotulo}` : r.estado === 'falha_leitura' && r.motivo ? r.motivo : ESTADOS_RESPOSTA[r.estado]}</p>
      {r.estado === 'aprovada' && !r.aplicada && r.sem_cadastro.length > 0 && <p className="mt-1 text-xs text-amber-700">Sem ficha no catálogo: {r.sem_cadastro.join(', ')}. Pode usar no projeto, mas o orçamento só sai depois de cadastrar a ficha na Safira.</p>}
      {r.igual && <div className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900"><p>Mesmos equipamentos da {r.igual.versao}ª proposta do {r.igual.codigo}{r.igual.valor !== null ? ` (${reais(r.igual.valor)})` : ''}. É preço novo do mesmo kit?</p><button type="button" disabled={ocupado} className={`${botao} mt-2 bg-white`} onClick={() => agir(r, 'substituir', { antiga_id: r.igual._id })}>Sim, substituir a antiga</button><span className="ml-2 text-xs">Se não, deixe as duas.</span></div>}
      {perguntas(r) && <div className="mt-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">{perguntas(r).map((x) => <p key={x.codigo}>{x.texto}</p>)}<div className="mt-2 flex gap-2"><button type="button" disabled={ocupado} className={botao} onClick={() => agir(r, 'aplicar', { confirmou: perguntas(r).map((x) => x.codigo) })}>Usar mesmo assim</button><button type="button" className={botao} onClick={() => setConfirmar((l) => l.filter((x) => x.id !== r._id))}>Voltar</button></div></div>}
      <div className="mt-2 flex flex-wrap gap-2">
        {['em_conferencia', 'falha_leitura'].includes(r.estado) && aberta !== r._id && <button type="button" className={forte} onClick={() => { setAberta(r._id); setAviso(null); setErro(null) }}>{r.estado === 'falha_leitura' ? 'Digitar dados' : 'Conferir'}</button>}
        {r.estado === 'aprovada' && !r.aplicada && <><button type="button" className={forte} disabled={ocupado} onClick={() => agir(r, 'aplicar')}>{ocupado ? 'Aguarde…' : 'Adicionar à proposta'}</button><button type="button" className={botao} disabled={ocupado} onClick={() => agir(r, 'reabrir')}>Voltar a conferir</button></>}
        {(r.estado === 'rejeitada' || r.substituida) && <button type="button" className={botao} disabled={ocupado} onClick={() => agir(r, 'reabrir')}>Voltar a conferir</button>}
        {r.aplicada && <Link className={botao} to={`/fv/projetos/${r.aplicada.projeto_id}/orcamentos`}>Ver {r.aplicada.rotulo}</Link>}
      </div>
      {aberta === r._id && ['em_conferencia', 'falha_leitura'].includes(r.estado) && <Conferencia projetoId={projetoId} r={r} pedido={pedidos.find((p) => p._id === r.cotacao_id)} ocupado={ocupado} aoAgir={agir} aoFechar={() => setAberta(null)} />}
    </li>
  )
  const recado = <>
    {erro && <p role="alert" className="mt-1 text-sm text-red-700">{erro}</p>}
    {aviso && <p role="status" className="mt-1 text-sm text-emerald-700">{aviso}</p>}
  </>
  return (
    <div className="mt-4 border-t border-slate-100 pt-3">
      <h3 className="text-sm font-medium text-slate-900">Central de propostas ({atuais.length})</h3>
      {!noFim && recado}
      <ul className="divide-y divide-slate-100">{atuais.map(linha)}</ul>
      {comparar.length > 1 && <Comparativo respostas={comparar} marcadas={marcadas} aoMarcar={marcar} ocupado={ocupado} aoConferir={(id) => { setAberta(id); setAviso(null); setErro(null); requestAnimationFrame(() => document.getElementById(`resposta-${id}`)?.scrollIntoView?.({ behavior: 'smooth' })) }} />}
      {comparar.some((r) => r.estado === 'aprovada' && !r.aplicada) && comparar.length > 1 && (
        <div className="mt-3">
          <button type="button" className={`${forte} w-full py-2.5 sm:w-auto`} disabled={ocupado || !escolhidas.length} onClick={adicionar}>
            {ocupado ? 'Aguarde…' : escolhidas.length ? `Adicionar ${escolhidas.length} à proposta do cliente` : 'Marque os kits que vão para o cliente'}
          </button>
          <p className="mt-1 text-xs text-slate-500">Cada kit marcado vira uma opção. Os outros ficam só aqui, o cliente não vê.</p>
        </div>
      )}
      {noFim && recado}
      {outras.length > 0 && <div className="mt-2"><button type="button" className="text-xs text-slate-600 underline" onClick={() => setAntigas(!antigas)}>{antigas ? 'Esconder' : 'Ver'} versões antigas e rejeitadas ({outras.length})</button>{antigas && <ul className="divide-y divide-slate-100">{outras.map(linha)}</ul>}</div>}
    </div>
  )
}
