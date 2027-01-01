import { useEffect, useRef, useState } from 'react'
import { gruposDoTexto, mpptsDosGrupos, gruposDosMppts, validarGruposMppt } from '@fortesolar/fv-shared/inversores'

/**
 * MPPTs do inversor, UM POR LINHA (2026-12-31). O banco guarda grupos
 * (`grupos_mppt`: MPPTs iguais juntos); a tela abre cada MPPT com as suas
 * strings, corrente e Isc — antes era uma frase só ("1×2 25 A / Isc 32 A + …"),
 * fácil de ler errado e de quebrar ao editar.
 *
 * `valor` aceita a lista de grupos ou o texto antigo. `referencia` (opcional,
 * o que está no cadastro) destaca, célula a célula, o que a ficha muda.
 * Vazio = a ficha não informa (nunca vira número). MPPT que não existe: remover.
 */
export function linhasDoValor(valor) {
  const grupos = Array.isArray(valor) ? valor : (typeof valor === 'string' ? gruposDoTexto(valor) : null)
  if (!grupos?.length) return null
  return mpptsDosGrupos(grupos).map((l) => ({ strings: l.strings ?? null, corrente_max: l.corrente_max ?? null, isc_max: l.isc_max ?? null }))
}

const COLUNAS = [
  { k: 'strings', rotulo: 'Strings', unidade: '' },
  { k: 'corrente_max', rotulo: 'Corrente máx.', unidade: ' A' },
  { k: 'isc_max', rotulo: 'Isc máx.', unidade: ' A' },
]
const br = (v) => (v == null ? '—' : String(v).replace('.', ','))
const paraNumero = (s, inteiro) => {
  const t = String(s ?? '').trim().replace(',', '.')
  if (!t) return null
  const n = Number(t)
  if (!Number.isFinite(n)) return NaN
  return inteiro && !Number.isInteger(n) ? NaN : n
}

export default function TabelaGruposMppt({ valor, referencia = undefined, editavel = false, aoMudar, id = 'mppt' }) {
  const inicial = linhasDoValor(valor)
  const ref = referencia === undefined ? undefined : linhasDoValor(referencia)
  // Texto digitado fica local (permite "12," no meio da digitação); o pai recebe grupos.
  const txt = (v) => (v == null ? '' : String(v).replace('.', ','))
  const paraLinhas = (ls) => (ls ?? []).map((l) => ({ strings: txt(l.strings), corrente_max: txt(l.corrente_max), isc_max: txt(l.isc_max) }))
  const [linhas, setLinhas] = useState(() => paraLinhas(inicial))
  // Valor trocado por fora (ex.: "aplicar ficha" no cadastro) recarrega a tabela;
  // a volta do que a própria tabela emitiu não (apagaria o que está sendo digitado).
  const sigValor = Array.isArray(valor) || typeof valor === 'string' ? JSON.stringify(valor) : ''
  const [origem, setOrigem] = useState(sigValor)
  const propria = useRef(false)
  if (sigValor !== origem) {
    setOrigem(sigValor)
    if (!propria.current) setLinhas(paraLinhas(inicial))
  }
  // A marca vale só para a renderização que segue a própria edição.
  useEffect(() => { propria.current = false })
  const textoIlegivel = typeof valor === 'string' && valor.trim() && !inicial && !linhas.length

  const numeros = (ls) => ls.map((l) => ({ strings: paraNumero(l.strings, true), corrente_max: paraNumero(l.corrente_max), isc_max: paraNumero(l.isc_max) }))
  function emitir(novas) {
    setLinhas(novas)
    if (!novas.length) { propria.current = true; aoMudar?.(null); return }
    const nums = numeros(novas)
    // Valor ilegível não vai ao pai (NaN viraria null = "não informa" sem ninguém ver): o erro fica na tela.
    if (nums.some((l) => Object.values(l).some(Number.isNaN))) return
    propria.current = true
    aoMudar?.(gruposDosMppts(nums))
  }
  // Só dígitos e uma vírgula/ponto; strings só inteiros.
  const mudar = (i, k, v) => {
    if (!(k === 'strings' ? /^\d*$/ : /^\d*([.,]\d*)?$/).test(v)) return
    emitir(linhas.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  }
  const remover = (i) => emitir(linhas.filter((_, j) => j !== i))
  const adicionar = () => emitir([...linhas, linhas.length ? { ...linhas[linhas.length - 1] } : { strings: '1', corrente_max: '', isc_max: '' }])

  const vistas = editavel ? numeros(linhas) : (inicial ?? [])
  const total = Math.max(vistas.length, ref?.length ?? 0)
  const ilegivel = vistas.findIndex((l) => Object.values(l).some(Number.isNaN))
  const semStrings = vistas.flatMap((l, i) => (l.strings == null ? [i + 1] : []))
  const validacao = !editavel || !linhas.length ? null
    : ilegivel >= 0 ? { ok: false, erros: [`MPPT ${ilegivel + 1}: valor ilegível.`], avisos: [] }
      : semStrings.length ? { ok: false, erros: [`Preencha quantas strings tem o MPPT ${semStrings.join(' e o ')}.`], avisos: [] }
        : validarGruposMppt(gruposDosMppts(vistas))
  const difere = (i, k) => ref !== undefined && (ref?.[i]?.[k] ?? null) !== (vistas[i]?.[k] ?? null)

  if (!editavel && !vistas.length && !ref?.length) {
    return <span className="text-slate-400">{textoIlegivel ? `ilegível: ${valor}` : '—'}</span>
  }

  return (
    <div className="space-y-1" data-testid={`${id}-tabela`}>
      {textoIlegivel && <p className="text-xs text-red-700">Texto antigo ilegível ({valor}). Preencha a tabela.</p>}
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-slate-500">
          <th className="w-10">MPPT</th>
          {COLUNAS.map((c) => <th key={c.k}>{c.rotulo}</th>)}
          {editavel && <th className="w-8" />}
        </tr></thead>
        <tbody>
          {Array.from({ length: total }, (_, i) => {
            const existe = i < vistas.length
            const sumiu = !existe && ref?.[i]
            return (
              <tr key={i} className={`border-t border-slate-100 ${sumiu ? 'bg-red-50' : ''}`} data-mppt={i + 1}>
                <td className="py-1 font-medium">{i + 1}</td>
                {COLUNAS.map((c) => {
                  const mudou = existe && difere(i, c.k)
                  return (
                    <td key={c.k} className={mudou ? 'bg-amber-100' : ''} data-mudou={mudou || undefined}>
                      {existe && editavel ? (
                        <input aria-label={`MPPT ${i + 1} ${c.rotulo}`} inputMode="decimal" value={linhas[i][c.k]}
                          onChange={(e) => mudar(i, c.k, e.target.value)}
                          className="w-full min-w-0 max-w-20 rounded border border-slate-300 px-1 py-0.5 text-sm" />
                      ) : existe ? `${br(vistas[i][c.k])}${vistas[i][c.k] == null ? '' : c.unidade}` : '—'}
                      {mudou && ref && <div className="text-[11px] text-amber-800">cadastro: {br(ref[i]?.[c.k])}</div>}
                    </td>
                  )
                })}
                {editavel && (
                  <td>{existe && <button type="button" aria-label={`Remover MPPT ${i + 1}`} onClick={() => remover(i)} className="text-xs text-red-600 hover:underline">remover</button>}</td>
                )}
                {sumiu && <td className="text-[11px] text-red-700">a ficha não tem este MPPT</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
      {editavel && (
        <button type="button" onClick={adicionar} className="text-xs font-medium text-blue-700 hover:underline">+ MPPT</button>
      )}
      {validacao && !validacao.ok && <p role="alert" className="text-xs text-red-700">{validacao.erros.join(' ')}</p>}
      {validacao?.ok && validacao.avisos.length > 0 && <p className="text-xs text-amber-700">{validacao.avisos.join(' ')}</p>}
      <p className="text-[11px] text-slate-400">Vazio = a ficha não informa. MPPT que o inversor não tem: remover.</p>
    </div>
  )
}
