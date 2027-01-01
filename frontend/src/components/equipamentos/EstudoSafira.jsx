import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Button from '../ui/Button'
import { linkEdicaoCatalogo } from '../../utils/linkEdicaoCatalogo'

/**
 * Estudo por conta própria (2027-01-01): quando a fila acaba, a Safira confere o
 * catálogo na web e procura modelos novos, até o limite de gasto escolhido aqui.
 */
async function chamar(url, corpo) {
  const res = await fetch(url, corpo === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
  const j = await res.json().catch(() => null)
  if (!res.ok || !j?.ok) throw new Error(j?.erro || `Erro ${res.status}`)
  return j
}
const reais = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function EstudoSafira({ aoTerminar }) {
  const [s, setS] = useState(null)
  const [limite, setLimite] = useState('')
  const [aviso, setAviso] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const rodava = useRef(false)

  const carregar = useCallback(async () => {
    try {
      const n = await chamar('/api/safira/estudo')
      if (rodava.current && !n.rodando) aoTerminar?.()
      rodava.current = n.rodando
      setS(n)
    } catch (e) { setAviso(e.message) }
  }, [aoTerminar])
  useEffect(() => { carregar() }, [carregar])
  useEffect(() => {
    if (!s?.rodando) return undefined
    const t = setInterval(carregar, 10000)
    return () => clearInterval(t)
  }, [s?.rodando, carregar])

  async function agir(url, corpo) {
    setOcupado(true); setAviso(null)
    try {
      const r = await chamar(url, corpo)
      if (r.motivo) setAviso(r.motivo)
      if (corpo.limite_mes !== undefined) setLimite('')
      await carregar()
    } catch (e) { setAviso(e.message) } finally { setOcupado(false) }
  }

  if (!s?.config) return aviso ? <p className="text-sm text-slate-500">Estudo da Safira indisponível: {aviso}</p> : null
  const { config, mppt, modelos, fila, catalogo } = s
  return (
    <section aria-label="Estudo da Safira" className="space-y-3 rounded border border-slate-200 bg-white p-4 text-sm text-slate-700">
      <h2 className="font-semibold text-slate-800">Estudo por conta própria</h2>
      <p>
        Quando não há pendência, às 6h, 12h e 18h, confiro no Google os números de todo o catálogo e procuro
        modelos novos das marcas que vendem hoje. Nunca troco um valor que já está no cadastro; só preencho campo vazio, e dá para desfazer.
      </p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={config.ligado} disabled={ocupado} onChange={(e) => agir('/api/safira/estudo/config', { ligado: e.target.checked })} />
        Estudar sozinha
      </label>
      <p>Gasto deste mês: {reais(s.gasto_mes)} de {reais(config.limite_mes)}. <span className="text-xs text-slate-500">Conto o dobro da estimativa, para não passar do limite. Buscas grátis: {s.buscas.usadas} de {s.buscas.cota}.</span></p>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Novo limite por mês" inputMode="decimal" placeholder="Novo limite (R$)" value={limite} onChange={(e) => setLimite(e.target.value)} className="w-36 rounded border border-slate-300 px-2 py-1" />
        <Button tamanho="sm" variante="secundario" disabled={ocupado || !limite.trim()} onClick={() => agir('/api/safira/estudo/config', { limite_mes: limite })}>Mudar limite</Button>
      </div>
      {fila && (fila.a_conferir > 0 || fila.cadastrados + fila.ficaram > 0) && (
        <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3">
          <p>
            Fila: {fila.a_conferir} pendência(s) que posso confirmar no Google. Pergunto os números sem dizer o que li; se baterem, cadastro o modelo novo ou preencho o que falta.
            {fila.cadastrados + fila.ficaram > 0 && <> Até agora: {fila.cadastrados} resolvida(s), {fila.ficaram} para você decidir.</>}
          </p>
          {fila.a_conferir > 0 && !s.rodando && <Button tamanho="sm" disabled={ocupado || !config.ligado} onClick={() => agir('/api/safira/estudo', { so_fila: true })}>Confirmar a fila no Google</Button>}
        </div>
      )}
      {catalogo && <p>Catálogo no Google: {catalogo.confere} confirmados, {catalogo.sem_confirmacao} sem confirmação suficiente, {catalogo.diverge} com diferença, {catalogo.faltam} a conferir.</p>}
      <p>Entradas dos inversores (MPPTs): {mppt.confere} confirmados por outra fonte, {mppt.indicio + mppt.inconclusivo} sem confirmação suficiente, {mppt.faltam} a conferir.</p>
      <p>Modelos novos: {modelos.cadastrados} cadastrados, {modelos.fila} foram para a fila, {modelos.sem_ficha} sem ficha, {modelos.por_ver} a procurar.</p>
      {s.divergem?.length > 0 && (
        <details>
          <summary className="cursor-pointer text-amber-800">{s.divergem.length} equipamento(s) com diferença entre o cadastro e a web</summary>
          <p className="mt-1 text-xs">A web também erra. Mande para o engenheiro comparar com a ficha antes de mudar o cadastro.</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {s.divergem.map((d) => (
              <li key={`${d.assunto}:${d.equipamento_id}`} className="break-words">
                <Link to={linkEdicaoCatalogo({ tipo: d.tipo ?? 'inversor', id: d.equipamento_id }) ?? '/equipamentos/safira'} className="underline">{d.nome}</Link>: {d.diferencas.join('; ')}
                {/^https?:\/\//i.test(d.fonte ?? '') && <> · <a href={d.fonte} target="_blank" rel="noreferrer" className="underline">site</a></>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {s.rodando ? <p role="status" className="text-slate-900">Estudando{s.fazendo ? `: ${s.fazendo}` : ''}. Pode sair desta tela.</p>
        : <Button tamanho="sm" carregando={ocupado} disabled={ocupado || !config.ligado} onClick={() => agir('/api/safira/estudo', {})}>Estudar agora</Button>}
      {!s.rodando && s.ultimo?.motivo && <p className="text-xs text-slate-500">Na última vez parei: {s.ultimo.motivo}</p>}
      {aviso && <p role="alert" className="text-slate-900">{aviso}</p>}
    </section>
  )
}
