import { useState } from 'react'
import { importarListaKit, previaListaKit, publicarListaKit } from '../api/agregadosFvApi'
import { CAMPOS_LISTA, FIXOS_LISTA } from '@fortesolar/fv-shared/projeto/lista-kit'
import { reais } from '@fortesolar/fv-shared/projeto/resposta-kit'

const inp = 'mt-0.5 w-full rounded border border-slate-300 px-2 py-1.5 text-sm'
const botao = 'rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const forte = 'rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:bg-slate-400'
const grade = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2'
const letra = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26))
const OPCOES_FIXAS = { tipo: [['string', 'String'], ['micro', 'Microinversor']], fases: ['monofásica', 'bifásica', 'trifásica'].map((x) => [x, x]) }
const br = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })

/** O que cada coluna da aba representa. Quem decide é a pessoa; a sugestão só adianta. */
function Aba({ aba, mapa, aoMudar }) {
  const titulos = aba.linhas[mapa.cabecalho] ?? []
  const exemplo = aba.linhas.slice(mapa.cabecalho + 1).find((l) => l.filter(Boolean).length > 1) ?? []
  const largura = Math.max(0, ...aba.linhas.map((l) => l.length))
  const ligadas = Object.keys(mapa.colunas).length
  const coluna = (c, v) => { const colunas = { ...mapa.colunas }; if (v === '') delete colunas[c]; else colunas[c] = Number(v); aoMudar({ ...mapa, colunas }) }
  const fixo = (c, v) => { const fixos = { ...mapa.fixos }; if (v) fixos[c] = v; else delete fixos[c]; aoMudar({ ...mapa, fixos }) }
  return (
    <fieldset className="min-w-0 rounded border border-slate-200 p-3" aria-label={`Aba ${aba.nome}`}>
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={mapa.usar} onChange={() => aoMudar({ ...mapa, usar: !mapa.usar })} />Usar a aba “{aba.nome}” <span className="font-normal text-slate-500">({aba.total} linhas)</span></label>
      {mapa.usar && (
        <>
          <p className="mt-1 text-xs text-slate-500">{mapa.origem === 'salvo' ? 'Igual à última importação. Confira.' : `Reconheci ${ligadas} de ${CAMPOS_LISTA.length} colunas. Confira e complete.`}</p>
          <label className="mt-2 block text-xs text-slate-600">Linha dos títulos
            <select className={inp} value={mapa.cabecalho} onChange={(e) => aoMudar({ ...mapa, cabecalho: Number(e.target.value) })}>
              {aba.linhas.map((l, i) => <option key={i} value={i}>{i + 1}: {l.filter(Boolean).slice(0, 4).join(' | ').slice(0, 60) || '(vazia)'}</option>)}
            </select>
          </label>
          <div className={`${grade} mt-2`}>
            {CAMPOS_LISTA.map(({ campo: c, rotulo }) => {
              const k = mapa.colunas[c]
              return (
                <div key={c}>
                  <label className="block text-xs text-slate-600">{rotulo}
                    <select className={`${inp} ${k === undefined ? 'text-slate-400' : ''}`} value={k ?? ''} onChange={(e) => coluna(c, e.target.value)}>
                      <option value="">não tem</option>
                      {Array.from({ length: largura }, (_, i) => <option key={i} value={i}>{letra(i)}: {titulos[i] || '(sem título)'}</option>)}
                    </select>
                  </label>
                  {k !== undefined && <p className="truncate text-xs text-slate-400">ex.: {exemplo[k] || '(vazio)'}</p>}
                  {k === undefined && FIXOS_LISTA.includes(c) && (OPCOES_FIXAS[c]
                    ? <select aria-label={`${rotulo}: igual na aba toda`} className={inp} value={mapa.fixos[c] ?? ''} onChange={(e) => fixo(c, e.target.value)}><option value="">aba toda: não sei</option>{OPCOES_FIXAS[c].map(([v, t]) => <option key={v} value={v}>aba toda: {t}</option>)}</select>
                    : <input aria-label={`${rotulo}: igual na aba toda`} className={inp} placeholder="igual na aba toda" value={mapa.fixos[c] ?? ''} onChange={(e) => fixo(c, e.target.value)} />)}
                </div>
              )
            })}
          </div>
        </>
      )}
    </fieldset>
  )
}

/** Importar: arquivo → colunas → prévia → publicar. Até publicar, a lista em uso não muda. */
export default function ImportarLista({ distribuidores, escopos, aoFechar, aoPublicar }) {
  const [dist, setDist] = useState(distribuidores.length === 1 ? distribuidores[0]._id : '')
  const [escopo, setEscopo] = useState('Geral')
  const [arquivo, setArquivo] = useState(null)
  const [imp, setImp] = useState(null)
  const [mapas, setMapas] = useState([])
  const [validade, setValidade] = useState('')
  const [previa, setPrevia] = useState(null)
  const [erros, setErros] = useState([])
  const [ocupado, setOcupado] = useState(false)
  async function fazer(fn) {
    if (ocupado) return
    setOcupado(true); setErros([])
    try { await fn() } catch (e) { setErros(e.corpo?.erros ?? [e.message]) } finally { setOcupado(false) }
  }
  const abrir = (ev) => {
    ev.preventDefault()
    fazer(async () => {
      if (arquivo.size > 10 * 1024 * 1024) throw new Error('O arquivo passa de 10 MB.')
      const r = await importarListaKit({ distribuidor_id: dist, escopo, arquivo })
      setImp(r); setMapas(r.abas.map((a) => a.mapa)); setPrevia(null)
    })
  }
  const mudar = (i, m) => { setMapas((x) => x.map((y, k) => (k === i ? m : y))); setPrevia(null) }
  const emUso = escopos.filter((l) => l.distribuidor._id === dist)
  const r = previa?.resumo

  return (
    <div className="mt-3 min-w-0 space-y-3 rounded border border-slate-300 p-3" role="region" aria-label="Importar lista de preços">
      <p className="text-sm font-medium">Importar lista de preços</p>
      {!imp && (
        <form onSubmit={abrir} className="space-y-2">
          {distribuidores.length === 0 && <p className="text-sm text-amber-800">Cadastre o distribuidor primeiro, em “Novo pedido de kit”.</p>}
          <div className={grade}>
            <label className="block text-xs text-slate-600">Distribuidor<select className={inp} value={dist} onChange={(e) => setDist(e.target.value)}><option value="">—</option>{distribuidores.map((d) => <option key={d._id} value={d._id}>{d.nome}</option>)}</select></label>
            <label className="block text-xs text-slate-600">Nome da lista<input className={inp} value={escopo} maxLength={60} onChange={(e) => setEscopo(e.target.value)} /></label>
            <label className="block text-xs text-slate-600">Planilha (XLSX ou CSV, até 10 MB)<input type="file" accept=".xlsx,.csv" className="mt-1 block w-full text-sm" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} /></label>
          </div>
          <p className="text-xs text-slate-500">
            {emUso.length > 0 ? `Em uso: ${emUso.map((l) => l.escopo).join(', ')}. Com o mesmo nome, a nova substitui a atual; com outro nome, as duas valem.` : 'Se ele manda listas separadas (micro, string…), dê um nome a cada uma.'}{' '}
            <a className="underline" href="/modelo-lista-kit.xlsx" download>Baixar planilha modelo</a>
          </p>
          <div className="flex gap-2">
            <button type="submit" className={forte} disabled={ocupado || !dist || !arquivo}>{ocupado ? 'Abrindo…' : 'Abrir planilha'}</button>
            <button type="button" className={botao} onClick={aoFechar}>Fechar</button>
          </div>
        </form>
      )}

      {imp && (
        <>
          {imp.abas.map((a, i) => <Aba key={a.nome} aba={a} mapa={mapas[i]} aoMudar={(m) => mudar(i, m)} />)}
          <label className="block max-w-xs text-xs text-slate-600">A lista inteira vale até (opcional)<input type="date" className={inp} value={validade} onChange={(e) => { setValidade(e.target.value); setPrevia(null) }} /></label>
          <p className="text-xs text-slate-500">Sem data na planilha nem aqui, conto 30 dias da publicação.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={previa ? botao : forte} disabled={ocupado} onClick={() => fazer(async () => setPrevia(await previaListaKit(imp.lista_id, { abas: mapas, valida_ate: validade || null })))}>{ocupado && !previa ? 'Lendo…' : 'Ver prévia'}</button>
            <button type="button" className={botao} onClick={aoFechar}>Desistir</button>
          </div>
        </>
      )}
      {erros.map((m) => <p key={m} role="alert" className="text-sm text-red-700">{m}</p>)}

      {previa && (
        <div role="region" aria-label="Prévia da lista" className="min-w-0 space-y-2 border-t border-slate-100 pt-3 text-sm">
          <p><strong>{r.validas}</strong> kits certos · <strong className={r.erros ? 'text-red-700' : ''}>{r.erros}</strong> linhas com erro{r.ignoradas > 0 && ` · ${r.ignoradas} linhas de título ignoradas`}</p>
          {previa.vencidos > 0 && <p className="text-amber-700">{previa.vencidos} já estão vencidos e não vão aparecer na busca.</p>}
          {previa.erros.length > 0 && (
            <details open>
              <summary className="cursor-pointer text-red-700">Linhas com erro</summary>
              <ul className="mt-1 max-h-60 space-y-1 overflow-y-auto text-xs">{previa.erros.map((e) => <li key={`${e.aba}-${e.linha}`}><strong>{e.aba}, linha {e.linha}:</strong> {e.motivos.join(' ')}</li>)}</ul>
              {r.erros > previa.erros.length && <p className="text-xs">e mais {r.erros - previa.erros.length}.</p>}
            </details>
          )}
          {previa.kits.length > 0 && (
            <div className="max-h-72 overflow-auto">
              <table className="text-xs" aria-label="Kits lidos"><thead><tr className="text-left text-slate-500">{['Linha', 'kWp', 'Preço', 'Módulos', 'Inversor', 'Vale até'].map((t) => <th key={t} className="whitespace-nowrap pr-3 font-normal">{t}</th>)}</tr></thead>
                <tbody>{previa.kits.slice(0, 50).map((k) => <tr key={`${k.aba}-${k.linha}`} className="border-t border-slate-100">
                  {[k.linha, br(k.kwp), reais(k.preco), [k.qtd_modulos && `${k.qtd_modulos} ×`, k.marca_modulo, k.modelo_modulo].filter(Boolean).join(' ') || '—', [k.marca_inversor, k.modelo_inversor].filter(Boolean).join(' ') || '—', k.vale_ate.split('-').reverse().join('/')].map((t, i) => <td key={i} className="whitespace-nowrap py-1 pr-3">{t}</td>)}
                </tr>)}</tbody></table>
              {r.validas > 50 && <p className="text-xs text-slate-500">Mostrando 50 de {r.validas}.</p>}
            </div>
          )}
          {r.validas === 0 ? <p className="text-amber-800">Nada para publicar. A lista em uso continua a mesma.</p> : (
            <button type="button" className={forte} disabled={ocupado}
              onClick={() => (r.erros === 0 || window.confirm(`Publicar só os ${r.validas} kits certos? As ${r.erros} linhas com erro ficam de fora.`)) && fazer(async () => aoPublicar((await publicarListaKit(imp.lista_id, r.erros > 0)).listas))}>
              {ocupado ? 'Publicando…' : `Publicar ${r.validas} kit${r.validas > 1 ? 's' : ''}`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
