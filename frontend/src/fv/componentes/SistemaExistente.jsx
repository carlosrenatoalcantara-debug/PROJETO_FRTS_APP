import { useEffect, useState } from 'react'
import { listarCatalogo } from '../api/agregadosFvApi'
import { arranjosExistentes, ehExistente, quantidade } from '../composicao'
import { painelDoCatalogo, inversorDoCatalogo } from '../catalogo'

/**
 * Sistema EXISTENTE do cliente — o que já está instalado e homologado.
 *
 * Duas origens, mesma forma (`arranjos[]` com `tipo: 'existente'`):
 *   • ampliação de cliente nosso: copiado do projeto original, CONGELADO
 *     (`somente_leitura`) — aqui só aparece;
 *   • usina antiga de outra empresa: não há histórico, então é digitado aqui
 *     (catálogo + quantidade) — `editavel` libera.
 * Não entra no orçamento (o comercial edita só o arranjo novo).
 */

/** Valores aceitos por `arranjos[].origem` no modelo ProjetoFV. */
export const ORIGENS_VALIDAS = new Set(['original', 'ampliacao'])

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null)
const fmt = (n, casas = 2) => n.toLocaleString('pt-BR', { maximumFractionDigits: casas })

export function totaisExistente(arranjos) {
  let kwp = 0; let kw = 0; let modulos = 0; let inversores = 0
  for (const a of arranjos) {
    for (const p of a.paineis ?? []) {
      if (p.situacao === 'desinstalado') continue
      const q = quantidade(p.quantidade) ?? 0
      modulos += q; kwp += (q * (num(p.potencia_w) ?? 0)) / 1000
    }
    for (const i of a.inversores ?? []) {
      if (i.situacao === 'desinstalado') continue
      const q = quantidade(i.quantidade) ?? 0
      inversores += q; kw += q * (num(i.potencia_kw) ?? 0)
    }
  }
  return { kwp, kw, modulos, inversores }
}

/** Situação do equipamento existente: continua (mantido) ou sai (retirado/substituído). */
export const SITUACOES = [
  { chave: 'mantido', rotulo: 'Continua instalado' },
  { chave: 'desinstalado', rotulo: 'Desinstalado' },
]
const desinstalado = (it) => it.situacao === 'desinstalado'
const confirmada = (it) => it.situacao === 'mantido' || it.situacao === 'desinstalado'
const ETIQUETA = {
  mantido: ['Continua instalado', 'bg-emerald-100 text-emerald-800'],
  desinstalado: ['Desinstalado', 'bg-red-100 text-red-800'],
  a_confirmar: ['A confirmar', 'bg-amber-100 text-amber-900'],
}

function Linhas({ itens, potencia, onQtd, onRemover, onSituacao }) {
  return itens.map((it, idx) => (
    <li key={`${it.equipamento_id ?? it.modelo}-${idx}`} data-situacao={confirmada(it) ? it.situacao : 'a_confirmar'} className="flex flex-wrap items-center gap-2 py-0.5">
      {onQtd ? (
        <input aria-label={`Quantidade ${it.modelo}`} className="w-14 rounded border border-slate-300 px-1 text-right" inputMode="numeric"
          value={it.quantidade ?? ''} onChange={(e) => onQtd(idx, e.target.value)} />
      ) : <span className="w-10 text-right font-semibold">{it.quantidade ?? '?'}</span>}
      <span>×</span>
      <span className={`flex-1 ${desinstalado(it) ? 'text-slate-500 line-through' : ''}`}>{[it.marca, it.modelo].filter(Boolean).join(' ')} <span className="text-slate-500">({potencia(it)})</span></span>
      {onSituacao ? (
        <select aria-label={`Situação ${it.modelo}`} className={`rounded border px-1 py-0.5 text-xs ${confirmada(it) ? 'border-slate-300' : 'border-amber-500 bg-amber-50'}`}
          value={confirmada(it) ? it.situacao : ''} onChange={(e) => onSituacao(idx, e.target.value || null)}>
          <option value="">— continua ou sai? —</option>
          {SITUACOES.map((s) => <option key={s.chave} value={s.chave}>{s.rotulo}</option>)}
        </select>
      ) : (
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase ${ETIQUETA[confirmada(it) ? it.situacao : 'a_confirmar'][1]}`}>
          {ETIQUETA[confirmada(it) ? it.situacao : 'a_confirmar'][0]}
        </span>
      )}
      {onRemover && <button type="button" className="text-xs text-red-700 underline" onClick={() => onRemover(idx)}>remover</button>}
    </li>
  ))
}

export default function SistemaExistente({ projeto, salvarEtapa = null, editavel = false, compacto = false }) {
  const existentes = arranjosExistentes(projeto?.arranjos)
  const congelado = existentes.some((a) => a.somente_leitura)
  const podeEditar = editavel && !congelado && typeof salvarEtapa === 'function'

  const [rasc, setRasc] = useState(null)          // { paineis, inversores } em edição
  const [catalogo, setCatalogo] = useState(null)
  const [novo, setNovo] = useState({ tipo: 'modulo', id: '', q: '' })
  const [estado, setEstado] = useState({ salvando: false, erro: null })

  useEffect(() => {
    if (!rasc || catalogo) return
    let vivo = true
    Promise.all([listarCatalogo('modulo'), listarCatalogo('inversor')])
      .then(([m, i]) => vivo && setCatalogo({ modulo: m?.equipamentos ?? [], inversor: i?.equipamentos ?? [] }))
      .catch((e) => vivo && setEstado({ salvando: false, erro: `Catálogo indisponível: ${e.message}` }))
    return () => { vivo = false }
  }, [rasc, catalogo])

  const t = totaisExistente(existentes)
  const vazio = !existentes.some((a) => (a.paineis?.length || a.inversores?.length))

  function abrirEdicao() {
    const a = existentes[0]
    setRasc({ paineis: (a?.paineis ?? []).map((p) => ({ ...p })), inversores: (a?.inversores ?? []).map((i) => ({ ...i })) })
  }
  function adicionar() {
    const eq = (catalogo?.[novo.tipo] ?? []).find((e) => String(e._id) === novo.id)
    const q = quantidade(novo.q)
    if (!eq || q === null) return
    setRasc((r) => novo.tipo === 'modulo'
      ? { ...r, paineis: [...r.paineis, painelDoCatalogo(eq, q)] }
      : { ...r, inversores: [...r.inversores, { ...inversorDoCatalogo(eq), quantidade: q }] })
    setNovo({ tipo: novo.tipo, id: '', q: '' })
  }
  async function gravar() {
    if ([...rasc.paineis, ...rasc.inversores].some((x) => !confirmada(x))) {
      setEstado({ salvando: false, erro: 'Confirme em cada equipamento se continua instalado ou se será desinstalado.' })
      return
    }
    setEstado({ salvando: true, erro: null })
    try {
      const base = existentes[0] ?? {}
      const arranjo = {
        ...base, id: base.id ?? 'existente', rotulo: base.rotulo ?? 'Sistema existente', tipo: 'existente',
        // `origem` no banco só aceita 'original' | 'ampliacao' ('manual' derrubava o save inteiro).
        // Usina de outra empresa = 'original'; quem diz que é existente é `tipo`.
        origem: ORIGENS_VALIDAS.has(base.origem) ? base.origem : 'original', somente_leitura: false,
        paineis: rasc.paineis.map((p) => ({ ...p, quantidade: quantidade(p.quantidade) })),
        inversores: rasc.inversores.map((i) => ({ ...i, quantidade: quantidade(i.quantidade) })),
      }
      const outros = (projeto?.arranjos ?? []).filter((a) => !ehExistente(a))
      const vazioNovo = !arranjo.paineis.length && !arranjo.inversores.length
      await salvarEtapa('arranjos', { lista: vazioNovo ? outros : [arranjo, ...outros] })
      setRasc(null); setEstado({ salvando: false, erro: null })
    } catch (e) { setEstado({ salvando: false, erro: e.message }) }
  }

  const potModulo = (p) => (num(p.potencia_w) ? `${fmt(num(p.potencia_w), 0)} W` : 'potência ?')
  const potInv = (i) => (num(i.potencia_kw) ? `${fmt(num(i.potencia_kw))} kW` : 'potência ?')
  const lista = rasc ?? { paineis: existentes.flatMap((a) => a.paineis ?? []), inversores: existentes.flatMap((a) => a.inversores ?? []) }
  const editando = rasc !== null

  return (
    <div className={`rounded border border-slate-300 bg-slate-50 ${compacto ? 'p-3' : 'p-4'}`} aria-label="Sistema existente">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold text-slate-900">
          Sistema existente {congelado && <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600">travado · projeto original</span>}
        </h4>
        {!vazio && (
          <span className="text-xs text-slate-600">
            {t.modulos} módulo(s) · <strong>{fmt(t.kwp)} kWp</strong> · {t.inversores} inversor(es) · <strong>{fmt(t.kw)} kW</strong>
          </span>
        )}
      </div>

      {vazio && !editando ? (
        <p className="mt-2 text-xs text-amber-800">
          Nenhum equipamento existente informado.{podeEditar ? ' Usina de outra empresa: informe abaixo o que está instalado.' : ''}
        </p>
      ) : (
        <div className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Módulos</p>
            <ul><Linhas itens={lista.paineis} potencia={potModulo}
              onQtd={editando ? (i, v) => setRasc((r) => ({ ...r, paineis: r.paineis.map((p, k) => (k === i ? { ...p, quantidade: v } : p)) })) : null}
              onRemover={editando ? (i) => setRasc((r) => ({ ...r, paineis: r.paineis.filter((_, k) => k !== i) })) : null}
              onSituacao={editando ? (i, v) => setRasc((r) => ({ ...r, paineis: r.paineis.map((p, k) => (k === i ? { ...p, situacao: v } : p)) })) : null} /></ul>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Inversores</p>
            <ul><Linhas itens={lista.inversores} potencia={potInv}
              onQtd={editando ? (i, v) => setRasc((r) => ({ ...r, inversores: r.inversores.map((p, k) => (k === i ? { ...p, quantidade: v } : p)) })) : null}
              onRemover={editando ? (i) => setRasc((r) => ({ ...r, inversores: r.inversores.filter((_, k) => k !== i) })) : null}
              onSituacao={editando ? (i, v) => setRasc((r) => ({ ...r, inversores: r.inversores.map((p, k) => (k === i ? { ...p, situacao: v } : p)) })) : null} /></ul>
          </div>
        </div>
      )}

      {editando && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <select aria-label="Tipo do equipamento existente" className="rounded border border-slate-300 px-1 py-0.5" value={novo.tipo}
            onChange={(e) => setNovo({ tipo: e.target.value, id: '', q: '' })}>
            <option value="modulo">Módulo</option><option value="inversor">Inversor</option>
          </select>
          <select aria-label="Modelo do equipamento existente" className="min-w-[14rem] flex-1 rounded border border-slate-300 px-1 py-0.5" value={novo.id}
            onChange={(e) => setNovo({ ...novo, id: e.target.value })} disabled={!catalogo}>
            <option value="">{catalogo ? '— modelo do catálogo —' : 'carregando catálogo…'}</option>
            {(catalogo?.[novo.tipo] ?? []).map((e) => <option key={e._id} value={e._id}>{e.fabricante} {e.modelo}</option>)}
          </select>
          <input aria-label="Quantidade existente" className="w-16 rounded border border-slate-300 px-1 py-0.5 text-right" inputMode="numeric"
            placeholder="qtd" value={novo.q} onChange={(e) => setNovo({ ...novo, q: e.target.value })} />
          <button type="button" className="rounded border border-slate-400 px-2 py-0.5 text-xs" onClick={adicionar}>Adicionar</button>
        </div>
      )}

      {podeEditar && (
        <div className="mt-3 flex gap-2">
          {editando ? (
            <>
              <button type="button" disabled={estado.salvando} onClick={gravar}
                className="rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white disabled:opacity-50">
                {estado.salvando ? 'Salvando…' : 'Salvar sistema existente'}
              </button>
              <button type="button" className="text-xs underline" onClick={() => setRasc(null)}>cancelar</button>
            </>
          ) : (
            <button type="button" className="rounded border border-slate-400 px-3 py-1 text-xs font-medium" onClick={abrirEdicao}>
              {vazio ? 'Informar sistema existente' : 'Editar sistema existente'}
            </button>
          )}
        </div>
      )}
      {estado.erro && <p className="mt-2 text-xs text-red-700" role="alert">{estado.erro}</p>}
    </div>
  )
}
