import { useCallback, useEffect, useRef, useState } from 'react'
import { obterMemorialDescritivo } from '../api/agregadosFvApi'

/**
 * Memorial descritivo de geração distribuída — modelo Cosern — 2026-12-07.
 *
 * Mesma estrutura do memorial que o portal da Cosern emite, preenchido pelo
 * servidor com a folha de homologação. Campo sem dado aparece em branco e
 * entra em "faltando"; nada é estimado aqui.
 */
const v = (x) => (x === null || x === undefined || x === '' ? '' : String(x))

function Linha({ rotulo, valor }) {
  return <p className="my-1"><strong>{rotulo}:</strong> {v(valor)}</p>
}

function Conversores({ titulo, rotuloConectados, b }) {
  return (
    <>
      <h4 className="mt-4 font-semibold">{titulo}</h4>
      <Linha rotulo={rotuloConectados} valor={b.modelos} />
      <Linha rotulo="Fabricante" valor={b.fabricantes} />
      <Linha rotulo="Tipo(s) de proteção CC" valor={b.protecao_cc_tipo} />
      <Linha rotulo="Corrente(s) de interrupção CC (A)" valor={b.protecao_cc_a} />
      <Linha rotulo="Tipo(s) de proteção CA" valor={b.protecao_ca_tipo} />
      <Linha rotulo="Corrente(s) de interrupção CA (A)" valor={b.protecao_ca_a} />
      <p className="my-1"><strong>Quantidade:</strong> {v(b.quantidade)} <strong className="ml-6">Potência total (kW):</strong> {b.potencia_kw ? `${b.potencia_kw} kW` : ''}</p>
    </>
  )
}

function Tabela({ colunas, linhas }) {
  return (
    <table className="my-2 w-full border-collapse text-xs">
      <thead><tr>{colunas.map((c) => <th key={c} className="border border-slate-400 px-2 py-1 text-left">{c}</th>)}</tr></thead>
      <tbody>{linhas.map((l) => <tr key={l[0]}>{l.map((c, i) => <td key={i} className="border border-slate-400 px-2 py-1">{c}</td>)}</tr>)}</tbody>
    </table>
  )
}

export function Documento({ m }) {
  const g = m.geracao
  return (
    <div className="font-serif text-sm leading-relaxed text-black">
      <div className="text-center font-semibold">{m.cabecalho.map((l) => <div key={l}>{l}</div>)}</div>
      <h2 className="mt-4 text-center text-base font-bold">{m.titulo}</h2>
      <p className="mt-2"><strong>NÚMERO DA SOLICITAÇÃO:</strong> {v(m.numero_solicitacao)}</p>

      <h3 className="mt-5 font-bold">1. CARACTERÍSTICAS DA UNIDADE CONSUMIDORA</h3>
      <Tabela colunas={['Tipo do padrão', 'Nível de tensão (V)']} linhas={[[v(m.uc.tipo_padrao), v(m.uc.nivel_tensao)]]} />
      <Tabela colunas={['Disjuntor geral (A)', 'Fator de potência', 'Ramal de ligação (mm²)', 'Potência disponibilizada (kW)']}
        linhas={[[v(m.uc.disjuntor_geral), v(m.uc.fator_potencia), v(m.uc.ramal_mm2), v(m.uc.potencia_disponibilizada)]]} />

      <h3 className="mt-5 font-bold">2. CARACTERÍSTICAS DA GERAÇÃO DA UNIDADE CONSUMIDORA</h3>
      <p className="my-1">{g.instrucao}</p>
      <h4 className="mt-4 font-semibold">Estrutura do(s) gerador(es) utilizado(s) na usina</h4>
      <Linha rotulo="Modelo do(s) gerador(es)" valor={g.gerador.modelos} />
      <Linha rotulo="Fabricante" valor={g.gerador.fabricantes} />
      <p className="my-1"><strong>Área (m²):</strong> {v(g.gerador.area_m2)} <strong className="ml-6">Quantidade:</strong> {v(g.gerador.quantidade)}{' '}
        <strong className="ml-6">Potência total dos módulos (kW):</strong> {v(g.gerador.potencia_kw)}</p>
      <Conversores titulo="Estrutura do(s) inversor(es) utilizado(s) na usina" rotuloConectados="Conectados ao(s) inversor(es)" b={g.inversores} />
      <Conversores titulo="Estrutura do(s) micro inversor(es) utilizado(s) na usina" rotuloConectados="Conectados ao(s) micro inversor(es)" b={g.micros} />
      {g.circuito_ca && (
        <>
          <h4 className="mt-4 font-semibold">Circuito CA de conexão (inversor ao quadro/padrão de entrada)</h4>
          <p className="my-1"><strong>Distância:</strong> {v(g.circuito_ca.distancia_m)} <strong className="ml-6">Cabo:</strong> {v(g.circuito_ca.cabo_mm2)}{' '}
            <strong className="ml-6">Queda de tensão:</strong> {v(g.circuito_ca.queda_pct)} ({g.circuito_ca.criterio})</p>
        </>
      )}

      <h3 className="mt-5 font-bold">4.3 Certificação</h3>
      <p className="my-1">{m.certificacao.introducao}</p>
      <p className="my-1">{m.certificacao.requisitos}</p>
      <Tabela colunas={m.certificacao.colunas} linhas={m.certificacao.linhas} />
      <p className="my-1">{m.certificacao.inmetro}</p>

      <h3 className="mt-5 font-bold">5. REQUISITOS DE SEGURANÇA</h3>
      {m.seguranca.map((s) => (
        <div key={s.id}>
          <h4 className="mt-3 font-semibold">{s.id} {s.titulo}</h4>
          <p className="my-1">{s.texto}</p>
          {s.tabela && <Tabela colunas={s.tabela.colunas} linhas={s.tabela.linhas} />}
          {s.placa && (
            <div className="mx-auto my-3 w-56 rounded-lg border-4 border-black bg-yellow-300 p-2 text-center font-sans font-bold">
              <div className="bg-black py-1 text-xl text-yellow-300">{s.placa.titulo}</div>
              {s.placa.linhas.map((l) => <div key={l} className="mt-1 text-sm">{l}</div>)}
              <div className="mt-1 text-[10px] font-normal">{s.placa.largura_cm} cm</div>
            </div>
          )}
        </div>
      ))}

      <div className="ml-auto mt-10 w-72 border-t border-black pt-1 text-center text-xs">
        <div>{m.responsavel_tecnico ? `${m.responsavel_tecnico.nome}${m.responsavel_tecnico.registro ? ` — ${m.responsavel_tecnico.registro}` : ''}` : ''}</div>
        <div>Responsável técnico</div>
      </div>
    </div>
  )
}

export default function MemorialDescritivoCosern({ projetoId }) {
  const [m, setM] = useState(null)
  const [erro, setErro] = useState(null)
  const [aberto, setAberto] = useState(false)
  const ref = useRef(null)

  const carregar = useCallback(async () => {
    try { setM((await obterMemorialDescritivo(projetoId))?.memorial ?? null); setErro(null) } catch (e) { setErro(e.message) }
  }, [projetoId])
  useEffect(() => { carregar() }, [carregar])

  function imprimir() {
    const w = window.open('', '_blank')
    if (!w || !ref.current) return
    const estilos = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => n.outerHTML).join('')
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Memorial descritivo</title>${estilos}</head><body style="padding:24px">${ref.current.innerHTML}</body></html>`)
    w.document.close()
    w.focus()
    setTimeout(() => w.print(), 300)
  }

  return (
    <section className="mt-6 rounded border border-slate-200 bg-white p-4" aria-label="Memorial descritivo">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Memorial descritivo (modelo Cosern)</h3>
          <p className="text-xs text-slate-500">Preenchido com a folha acima. Mudou a folha? Atualize.</p>
        </div>
        <div className="flex gap-2 text-xs">
          <button type="button" className="underline" onClick={carregar}>atualizar</button>
          {m && <button type="button" className="underline" onClick={() => setAberto((x) => !x)}>{aberto ? 'ocultar' : 'ver documento'}</button>}
          {m && <button type="button" className="rounded bg-slate-900 px-2 py-1 font-medium text-white" onClick={imprimir}>Imprimir / PDF</button>}
        </div>
      </div>
      {erro && <p className="mt-2 text-sm text-red-700" role="alert">{erro}</p>}
      {!m && !erro && <p className="mt-2 text-sm text-slate-500">Carregando…</p>}
      {m && (m.completo
        ? <p className="mt-2 text-xs text-emerald-700">Completo.</p>
        : <p className="mt-2 text-xs text-amber-800">Faltando: {m.lacunas.join(', ')}.</p>)}
      {m && (
        <div ref={ref} className={aberto ? 'mt-3 rounded border border-slate-200 p-6' : 'hidden'}>
          <Documento m={m} />
        </div>
      )}
    </section>
  )
}
