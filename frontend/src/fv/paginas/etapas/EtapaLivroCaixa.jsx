import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  listarOpcoes, obterCaixa, gerarPrevistoCaixa, criarLancamentoCaixa, realizarLancamentoCaixa,
  estornarLancamentoCaixa, pedirQuitacaoCaixa, decidirQuitacaoCaixa,
} from '../../api/agregadosFvApi'
import { usePermissao } from '../../../hooks/usePermissao'
import { dataDoFato, hojeLocal } from '../../situacaoProposta'

/**
 * EtapaLivroCaixa — livro caixa da opção ACEITA (2026-12-02).
 *
 * Receitas e despesas, previsto × realizado. O previsto nasce do orçamento
 * congelado. Nada se edita nem se apaga: realiza-se o previsto ou estorna-se.
 * Kit pago direto ao distribuidor: quadro à parte, fora das somas.
 * Quitação à vista: pedido (editar) → Financeiro aprova (aprovar).
 * Regras no servidor (dominio/caixa/livroCaixa.js); a tela só espelha.
 */
const brl = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
/** "5.340,00" | "10.000" | "5340.5" | "5340" → número (NaN se inválido). */
export const lerValor = (t) => {
  const x = String(t ?? '').replace(/R\$|\s/g, '')
  if (x.includes(',')) return Number(x.replace(/\./g, '').replace(',', '.'))
  if (/^\d{1,3}(\.\d{3})+$/.test(x)) return Number(x.replace(/\./g, ''))   // ponto de milhar
  return Number(x)
}
const ROTULO_PASSO = { equipamento: 'Equipamento', parte1: 'Parte 1', parte2: 'Parte 2' }

function Cartao({ titulo, previsto, realizado, tom = 'slate', testid }) {
  const tons = { slate: 'border-brand-line bg-white', amber: 'border-amber-200 bg-amber-50', emerald: 'border-emerald-200 bg-emerald-50' }
  return (
    <div className={`rounded border p-2.5 ${tons[tom]}`} data-testid={testid}>
      <p className="text-[11px] font-medium uppercase tracking-wide text-brand-muted">{titulo}</p>
      <p className="text-base font-semibold text-brand-ink">{brl(realizado)}</p>
      {previsto !== undefined && <p className="text-[11px] text-brand-muted">de {brl(previsto)} previsto</p>}
    </div>
  )
}

const campo = 'rounded border border-brand-muted bg-white px-1.5 py-1 text-xs text-brand-ink'
const rotuloCampo = 'flex flex-col gap-0.5 text-[11px] text-brand-muted'

function FormRealizar({ l, ocupado, aoSalvar, aoFechar }) {
  const [data, setData] = useState(hojeLocal())
  const [valor, setValor] = useState(String(l.valor_r))
  const [comprovante, setComprovante] = useState('')
  const [fornecedor, setFornecedor] = useState(l.fornecedor ?? '')
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded border border-sky-200 bg-sky-50 p-2" data-testid={`realizar-${l._id}`}>
      <label className={rotuloCampo}>Data<input type="date" max={hojeLocal()} value={data} onChange={(e) => setData(e.target.value)} className={campo} /></label>
      <label className={rotuloCampo}>Valor (R$)<input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} className={`${campo} w-28`} /></label>
      <label className={rotuloCampo}>Fornecedor<input value={fornecedor} maxLength={120} onChange={(e) => setFornecedor(e.target.value)} className={campo} /></label>
      <label className={`${rotuloCampo} min-w-[10rem] flex-1`}>Comprovante (nº NF, recibo ou link)
        <input value={comprovante} maxLength={300} onChange={(e) => setComprovante(e.target.value)} className={campo} /></label>
      <button type="button" disabled={ocupado} className="rounded bg-emerald-700 px-2 py-1 text-xs font-medium text-white disabled:bg-brand-muted"
        onClick={() => aoSalvar({ data, valor_r: lerValor(valor), comprovante: comprovante || null, fornecedor: fornecedor || null })}>
        {ocupado ? 'Salvando…' : 'Confirmar realizado'}
      </button>
      <button type="button" onClick={aoFechar} className="rounded px-2 py-1 text-xs text-brand-muted hover:bg-white">Cancelar</button>
    </div>
  )
}

function FormEstorno({ ocupado, aoSalvar, aoFechar, id }) {
  const [motivo, setMotivo] = useState('')
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded border border-red-200 bg-red-50 p-2" data-testid={`estornar-${id}`}>
      <label className={`${rotuloCampo} min-w-[12rem] flex-1`}>Motivo do estorno
        <input value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} className={campo} /></label>
      <button type="button" disabled={ocupado || !motivo.trim()} onClick={() => aoSalvar(motivo.trim())}
        className="rounded bg-red-700 px-2 py-1 text-xs font-medium text-white disabled:bg-brand-muted">
        {ocupado ? 'Estornando…' : 'Estornar'}
      </button>
      <button type="button" onClick={aoFechar} className="rounded px-2 py-1 text-xs text-brand-muted hover:bg-white">Cancelar</button>
    </div>
  )
}

function Linha({ l, rotuloCat, podeEditar, podeAprovar, aberto, setAberto, ocupado, acao }) {
  const anulado = l.estornado || l.origem === 'estorno'
  return (
    <li className={`border-b border-brand-line py-2 last:border-0 ${anulado ? 'opacity-60' : ''}`} data-testid={`lanc-${l._id}`}>
      <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 md:grid-cols-[5.5rem_1fr_8rem_7rem_auto] md:items-center">
        <span className="order-3 text-[11px] text-brand-muted md:order-none">{l.data ? dataDoFato(l.data) : 'sem data'}</span>
        <span className="min-w-0">
          <span className={`block truncate text-sm text-brand-ink ${l.estornado ? 'line-through' : ''}`}>{l.descricao}</span>
          <span className="block text-[11px] text-brand-muted">
            {rotuloCat(l.categoria)}{l.fornecedor ? ` · ${l.fornecedor}` : ''}{l.comprovante ? ` · ${l.comprovante}` : ''}
            {l.passo_trilha ? ` · ${ROTULO_PASSO[l.passo_trilha]}` : ''}{l.observacao ? ` · ${l.observacao}` : ''}
          </span>
        </span>
        <span className={`text-right text-sm font-medium ${l.valor_r < 0 ? 'text-red-700' : 'text-brand-ink'}`}>{brl(l.valor_r)}</span>
        <span className="order-4 text-right md:order-none">
          <span className={`rounded-full px-2 py-0.5 text-[11px] ${l.situacao === 'realizado'
            ? 'bg-emerald-100 text-emerald-800' : 'bg-brand-subtle text-brand-muted'}`}>
            {l.estornado ? 'estornado' : l.situacao}
          </span>
        </span>
        <span className="order-5 col-span-2 flex justify-end gap-1 md:order-none md:col-span-1">
          {!anulado && l.situacao === 'previsto' && podeEditar && (
            <button type="button" onClick={() => setAberto(aberto === `r:${l._id}` ? null : `r:${l._id}`)}
              className="rounded border border-brand-line px-2 py-0.5 text-[11px] text-brand-ink hover:bg-brand-cream">Realizar</button>
          )}
          {!anulado && podeAprovar && (
            <button type="button" onClick={() => setAberto(aberto === `e:${l._id}` ? null : `e:${l._id}`)}
              className="rounded border border-red-200 px-2 py-0.5 text-[11px] text-red-700 hover:bg-red-50">Estornar</button>
          )}
        </span>
      </div>
      {aberto === `r:${l._id}` && <FormRealizar l={l} ocupado={ocupado} aoFechar={() => setAberto(null)}
        aoSalvar={(d) => acao(() => realizarLancamentoCaixa(l.projeto_ref, l._id, d))} />}
      {aberto === `e:${l._id}` && <FormEstorno id={l._id} ocupado={ocupado} aoFechar={() => setAberto(null)}
        aoSalvar={(m) => acao(() => estornarLancamentoCaixa(l.projeto_ref, l._id, m))} />}
    </li>
  )
}

function NovoLancamento({ categorias, ocupado, aoSalvar, aoFechar }) {
  const [f, setF] = useState({ tipo: 'despesa', categoria: 'cabo_ca', descricao: '', valor_r: '', situacao: 'realizado',
    data: hojeLocal(), fornecedor: '', comprovante: '', fora_do_caixa: false, passo_trilha: '' })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const trocarTipo = (e) => {
    const tipo = e.target.value
    setF((x) => ({ ...x, tipo, categoria: categorias[tipo][0][0], fora_do_caixa: false, passo_trilha: '' }))
  }
  const passos = f.tipo === 'receita' ? ['parte1', 'parte2'] : ['equipamento']
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 rounded border border-brand-line bg-brand-cream p-3 md:grid-cols-4" data-testid="novo-lancamento">
      <label className={rotuloCampo}>Tipo<select value={f.tipo} onChange={trocarTipo} className={campo}>
        <option value="despesa">Despesa</option><option value="receita">Receita</option></select></label>
      <label className={rotuloCampo}>Categoria<select value={f.categoria} onChange={set('categoria')} className={campo}>
        {categorias[f.tipo].map(([c, r]) => <option key={c} value={c}>{r}</option>)}</select></label>
      <label className={rotuloCampo}>Valor (R$)<input inputMode="decimal" value={f.valor_r} onChange={set('valor_r')} className={campo} /></label>
      <label className={rotuloCampo}>Situação<select value={f.situacao} onChange={set('situacao')} className={campo}>
        <option value="realizado">Realizado</option><option value="previsto">Previsto</option></select></label>
      <label className={`${rotuloCampo} col-span-2`}>Descrição<input value={f.descricao} maxLength={200} onChange={set('descricao')} className={campo} /></label>
      <label className={rotuloCampo}>Data<input type="date" value={f.data} onChange={set('data')}
        max={f.situacao === 'realizado' ? hojeLocal() : undefined} className={campo} /></label>
      <label className={rotuloCampo}>Fornecedor<input value={f.fornecedor} maxLength={120} onChange={set('fornecedor')} className={campo} /></label>
      <label className={`${rotuloCampo} col-span-2`}>Comprovante (nº NF, recibo ou link)
        <input value={f.comprovante} maxLength={300} onChange={set('comprovante')} className={campo} /></label>
      <label className={rotuloCampo}>Passo do Financeiro<select value={f.passo_trilha} onChange={set('passo_trilha')} className={campo}>
        <option value="">—</option>{passos.map((p) => <option key={p} value={p}>{ROTULO_PASSO[p]}</option>)}</select></label>
      {f.tipo === 'despesa' && (
        <label className="flex items-center gap-1.5 self-end text-[11px] text-brand-ink">
          <input type="checkbox" checked={f.fora_do_caixa} onChange={set('fora_do_caixa')} />Pago direto ao distribuidor
        </label>
      )}
      <div className="col-span-2 flex justify-end gap-2 md:col-span-4">
        <button type="button" onClick={aoFechar} className="rounded px-3 py-1 text-xs text-brand-muted hover:bg-white">Cancelar</button>
        <button type="button" disabled={ocupado || !f.valor_r} className="rounded bg-brand-deep px-3 py-1 text-xs font-medium text-white disabled:bg-brand-muted"
          onClick={() => aoSalvar({
            ...f, valor_r: lerValor(f.valor_r),
            data: f.data || null, passo_trilha: f.passo_trilha || null,
            fornecedor: f.fornecedor || null, comprovante: f.comprovante || null, descricao: f.descricao || null,
          })}>
          {ocupado ? 'Salvando…' : 'Lançar'}
        </button>
      </div>
    </div>
  )
}

function Quitacao({ caixa, projetoId, podeEditar, podeAprovar, ocupado, acao }) {
  const [valor, setValor] = useState('')
  const [data, setData] = useState(hojeLocal())
  const [obs, setObs] = useState('')
  const [motivo, setMotivo] = useState('')
  const pendente = caixa.quitacoes.find((q) => q.estado === 'PENDENTE')
  const decididas = caixa.quitacoes.filter((q) => q.estado !== 'PENDENTE')
  if (!pendente && caixa.resumo.a_receber <= 0 && !decididas.length) return null
  return (
    <section className="mt-4 rounded border border-brand-line bg-white p-3" data-testid="quitacao">
      <h3 className="text-sm font-semibold text-brand-ink">Quitação à vista</h3>
      {pendente ? (
        <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" data-testid="quitacao-pendente">
          <p>Pedido de {pendente.pedido_por_nome ?? 'operador'}: receber <strong>{brl(pendente.valor_acordado_r)}</strong> pelo
            pendente de {brl(pendente.pendente_r)} (desconto {brl(pendente.desconto_r)}) em {dataDoFato(pendente.data)}.
            {pendente.observacao ? ` ${pendente.observacao}` : ''} Aguardando o Financeiro.</p>
          {podeAprovar && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <button type="button" disabled={ocupado} onClick={() => acao(() => decidirQuitacaoCaixa(projetoId, pendente.id, true))}
                className="rounded bg-emerald-700 px-2 py-1 font-medium text-white disabled:bg-brand-muted">Aprovar quitação</button>
              <label className={`${rotuloCampo} min-w-[10rem] flex-1`}>Motivo da rejeição
                <input value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} className={campo} /></label>
              <button type="button" disabled={ocupado || !motivo.trim()} onClick={() => acao(() => decidirQuitacaoCaixa(projetoId, pendente.id, false, motivo.trim()))}
                className="rounded border border-red-300 bg-white px-2 py-1 text-red-700 disabled:text-brand-muted">Rejeitar</button>
            </div>
          )}
        </div>
      ) : podeEditar && caixa.resumo.a_receber > 0 ? (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <p className="w-full text-[11px] text-brand-muted">
            Pendente a receber: {brl(caixa.resumo.a_receber)}. Registre o total acordado; as parcelas pendentes serão dadas
            como recebidas e o desconto lançado à parte, depois da aprovação do Financeiro.
          </p>
          <label className={rotuloCampo}>Total acordado (R$)<input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} className={`${campo} w-32`} /></label>
          <label className={rotuloCampo}>Data<input type="date" max={hojeLocal()} value={data} onChange={(e) => setData(e.target.value)} className={campo} /></label>
          <label className={`${rotuloCampo} min-w-[10rem] flex-1`}>Observação<input value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} className={campo} /></label>
          <button type="button" disabled={ocupado || !valor} className="rounded bg-brand-deep px-2 py-1 text-xs font-medium text-white disabled:bg-brand-muted"
            onClick={() => acao(() => pedirQuitacaoCaixa(projetoId, {
              valor_acordado_r: lerValor(valor), data, observacao: obs || null,
            }))}>Pedir aprovação</button>
        </div>
      ) : null}
      {decididas.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[11px] text-brand-muted">
          {decididas.map((q) => (
            <li key={q.id}>{q.estado === 'APROVADA' ? 'Aprovada' : 'Rejeitada'}: {brl(q.valor_acordado_r)} (desconto {brl(q.desconto_r)})
              {' '}por {q.decidido_por_nome ?? '—'}{q.motivo ? ` · ${q.motivo}` : ''}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function EtapaLivroCaixa() {
  const { id } = useParams()
  const { pode } = usePermissao()
  const podeEditar = pode('financeiro', 'editar')
  const podeAprovar = pode('financeiro', 'aprovar')
  const [alvo, setAlvo] = useState(null)         // { id, rotulo, outra }
  const [caixa, setCaixa] = useState(null)
  const [erro, setErro] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [aberto, setAberto] = useState(null)
  const [novo, setNovo] = useState(false)
  const [lacunas, setLacunas] = useState([])

  useEffect(() => {
    let vivo = true
    listarOpcoes(id).then((g) => {
      if (!vivo) return
      const a = g?.aceita
      setAlvo(a ? { id: a._id, rotulo: a.opcao_rotulo ?? a.nome, outra: String(a._id) !== String(id) } : { id: null })
    }).catch((e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [id])

  const carregar = useCallback(() => {
    if (!alvo?.id) return
    obterCaixa(alvo.id).then(setCaixa).catch((e) => setErro(e.message))
  }, [alvo])
  useEffect(() => { carregar() }, [carregar])

  const acao = async (fn) => {
    setOcupado(true); setErro(null)
    try {
      const r = await fn()
      setCaixa(r)
      if (r?.lacunas) setLacunas(r.lacunas)
      setAberto(null); setNovo(false)
    } catch (e) {
      setErro(e.message)
    } finally {
      setOcupado(false)
    }
  }

  if (!alvo) return <p className="p-6 text-sm text-brand-muted">Carregando…</p>
  if (!alvo.id) {
    return (
      <section className="mx-auto max-w-4xl p-6" data-testid="caixa-fechado">
        <h2 className="text-lg font-semibold text-brand-ink">Livro caixa</h2>
        <p className="mt-2 text-sm text-brand-muted">O livro caixa abre depois do aceite da proposta, só na opção aceita.</p>
        <Link to={`/fv/projetos/${id}/proposta`} className="mt-2 inline-block text-sm underline">Ir para a Proposta</Link>
      </section>
    )
  }
  if (!caixa) return <p className="p-6 text-sm text-brand-muted">{erro ?? 'Carregando livro caixa…'}</p>

  const ROT = Object.fromEntries([...caixa.categorias.receita, ...caixa.categorias.despesa,
    ['estorno', 'Estorno'], ['desconto_quitacao', 'Desconto de quitação à vista']])
  const rotuloCat = (c) => ROT[c] ?? c
  const noCaixa = caixa.lancamentos.filter((l) => !l.fora_do_caixa)
  const distribuidor = caixa.lancamentos.filter((l) => l.fora_do_caixa)
  const props = { rotuloCat, podeEditar, podeAprovar, aberto, setAberto, ocupado, acao }
  const r = caixa.resumo

  return (
    <section className="mx-auto max-w-5xl p-4 md:p-6" data-testid="livro-caixa">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-brand-ink">Livro caixa</h2>
          <p className="text-xs text-brand-muted">
            {alvo.rotulo}{alvo.outra ? ' (opção aceita)' : ''} · nada se edita nem se apaga: realize o previsto ou estorne.
          </p>
        </div>
        {podeEditar && (
          <div className="flex gap-2">
            {!caixa.tem_previsto && (
              <button type="button" disabled={ocupado} onClick={() => acao(() => gerarPrevistoCaixa(alvo.id))}
                className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white disabled:bg-brand-muted"
                data-testid="gerar-previsto">Gerar previsto do orçamento</button>
            )}
            <button type="button" onClick={() => setNovo((v) => !v)}
              className="rounded border border-brand-line bg-white px-3 py-1.5 text-xs font-medium text-brand-ink hover:bg-brand-cream">
              Novo lançamento
            </button>
          </div>
        )}
      </div>

      {erro && <p role="alert" className="mt-2 text-xs text-red-600">{erro}</p>}
      {lacunas.length > 0 && (
        <ul className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
          {lacunas.map((x) => <li key={x}>{x}</li>)}
        </ul>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-5" data-testid="resumo-caixa">
        <Cartao titulo="Receitas" previsto={r.receitas.previsto} realizado={r.receitas.realizado} testid="resumo-receitas" />
        <Cartao titulo="Despesas" previsto={r.despesas.previsto} realizado={r.despesas.realizado} testid="resumo-despesas" />
        <Cartao titulo="Saldo" previsto={r.saldo.previsto} realizado={r.saldo.realizado} tom="emerald" testid="resumo-saldo" />
        <Cartao titulo="A receber" realizado={r.a_receber} testid="resumo-a-receber" />
        <Cartao titulo="Distribuidor (fora do caixa)" previsto={r.distribuidor.previsto} realizado={r.distribuidor.realizado}
          tom="amber" testid="resumo-distribuidor" />
      </div>

      {novo && podeEditar && (
        <NovoLancamento categorias={caixa.categorias} ocupado={ocupado} aoFechar={() => setNovo(false)}
          aoSalvar={(d) => acao(() => criarLancamentoCaixa(alvo.id, d))} />
      )}

      {['receita', 'despesa'].map((tipo) => {
        const lista = noCaixa.filter((l) => l.tipo === tipo)
        return (
          <section key={tipo} className="mt-4 rounded border border-brand-line bg-white p-3" data-testid={`caixa-${tipo}s`}>
            <h3 className="text-sm font-semibold text-brand-ink">{tipo === 'receita' ? 'Receitas' : 'Despesas'}</h3>
            {lista.length === 0
              ? <p className="mt-1 text-xs text-brand-muted">Nenhum lançamento.</p>
              : <ul className="mt-1">{lista.map((l) => <Linha key={l._id} l={l} {...props} />)}</ul>}
          </section>
        )
      })}

      <section className="mt-4 rounded border border-amber-200 bg-amber-50/60 p-3" data-testid="caixa-distribuidor">
        <h3 className="text-sm font-semibold text-amber-900">Pago direto ao distribuidor</h3>
        <p className="text-[11px] text-amber-800">O cliente paga o kit ao distribuidor: aparece aqui para controle e não entra nas somas.</p>
        {distribuidor.length === 0
          ? <p className="mt-1 text-xs text-brand-muted">Nenhum lançamento.</p>
          : <ul className="mt-1">{distribuidor.map((l) => <Linha key={l._id} l={l} {...props} />)}</ul>}
      </section>

      <Quitacao caixa={caixa} projetoId={alvo.id} podeEditar={podeEditar} podeAprovar={podeAprovar} ocupado={ocupado} acao={acao} />
    </section>
  )
}
