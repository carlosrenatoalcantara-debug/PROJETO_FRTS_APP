import { useCallback, useEffect, useRef, useState } from 'react'
import Button from '../ui/Button'

/**
 * Fichas da BelEnergy (2027-01-01): amplia o catálogo com os datasheets que a
 * distribuidora publica. Uma leva por vez e só por pedido, porque a leitura usa a
 * IA paga; a primeira é pequena, para mostrar o custo. `aoTerminar` atualiza a fila.
 */
async function chamar(url, opcoes = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opcoes })
  const corpo = await res.json().catch(() => null)
  if (!res.ok || !corpo?.ok) throw new Error(corpo?.erro || `Erro ${res.status}`)
  return corpo
}
const reais = (v) => (v < 0.01 ? 'menos de R$ 0,01' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))

export default function FichasDistribuidor({ aoTerminar }) {
  const [s, setS] = useState(null)
  const [erro, setErro] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const rodava = useRef(false)

  const carregar = useCallback(async () => {
    try {
      const n = await chamar('/api/safira/distribuidor')
      if (rodava.current && !n.rodando) aoTerminar?.()
      rodava.current = n.rodando
      setS(n); setErro(null)
    } catch (e) { setErro(e.message) }
  }, [aoTerminar])
  useEffect(() => { carregar() }, [carregar])
  useEffect(() => {
    if (!s?.rodando) return undefined
    const t = setInterval(carregar, 10000)
    return () => clearInterval(t)
  }, [s?.rodando, carregar])

  async function ler(todas = false) {
    setOcupado(true); setErro(null)
    try { await chamar('/api/safira/distribuidor', { method: 'POST', body: JSON.stringify({ todas }) }); await carregar() } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }

  if (!s?.resumo) return erro ? <p className="text-sm text-slate-500">Fichas da BelEnergy indisponíveis: {erro}</p> : null
  const u = s.ultima
  const r = s.resumo
  return (
    <section aria-label="Fichas da BelEnergy" className="space-y-3 rounded border border-slate-200 bg-white p-4 text-sm text-slate-700">
      <h2 className="font-semibold text-slate-800">Ampliar o catálogo com a BelEnergy</h2>
      {!s.disponivel ? <p>O site da BelEnergy não respondeu agora. Tente mais tarde.</p> : (
        <p>
          A BelEnergy publica a ficha oficial de {s.produtos} placas, inversores e baterias. {s.faltam > 0 ? `Faltam ${s.faltam}.` : 'Já vi todas.'}
          {s.fora_da_regiao > 0 && ` Destas, ${s.fora_da_regiao} são para rede 127/220 V e ficam por último.`}
          {' '}Cadastro sozinha só o modelo novo que está escrito na ficha, com as contas certas e confirmado pelo site. Com qualquer dúvida, ele vai para a fila acima e você decide.
        </p>
      )}
      {s.rodando && <p role="status" className="text-slate-900">Lendo: {u.feitas} de {u.total} fichas. Pode sair desta tela.</p>}
      {u?.status === 'falhou' && <p className="text-red-700">A última leitura parou. {u.erro}</p>}
      {(r.lidas > 0 || r.ja_tenho > 0) && <p>Até agora: {r.lidas} lidas, {r.cadastrados ?? 0} modelos novos cadastrados, {r.ja_tenho} já estavam completos no catálogo.</p>}
      {s.nao_entraram?.length > 0 && (
        <details>
          <summary className="cursor-pointer underline">{s.nao_entraram.length} não entraram</summary>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {s.nao_entraram.map((f) => <li key={f.sku}>{f.url ? <a href={f.url} target="_blank" rel="noreferrer" className="underline">{f.descricao}</a> : f.descricao}: {f.motivo}</li>)}
          </ul>
        </details>
      )}
      {!s.rodando && s.disponivel && s.faltam > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {s.testada && s.todas > s.leva && <Button tamanho="sm" carregando={ocupado} disabled={ocupado} onClick={() => ler(true)}>Ler todas ({s.todas})</Button>}
          <Button tamanho="sm" variante={s.testada && s.todas > s.leva ? 'secundario' : undefined} carregando={ocupado} disabled={ocupado} onClick={() => ler()}>{s.testada ? `Ler mais ${s.leva}` : `Testar com ${s.leva} fichas`}</Button>
          <span className="text-xs text-slate-500">
            {!s.testada ? 'A leitura usa a IA paga. O teste mostra quanto custa antes de seguir.'
              : s.custo_da_leva === null ? 'Não consegui estimar o custo.'
                : `Custo estimado: ${s.todas > s.leva ? `todas, ${reais(s.custo_todas)}; ` : ''}mais ${s.leva}, ${reais(s.custo_da_leva)}. O valor exato é o da conta do Google.`}
          </span>
        </div>
      )}
      {u?.custo?.pedidos > 0 && !s.rodando && <p className="text-xs text-slate-500">A última leitura ({u.feitas} fichas) custou cerca de {reais(u.custo.reais)}.</p>}
      {erro && <p role="alert" className="text-red-700">{erro}</p>}
    </section>
  )
}
