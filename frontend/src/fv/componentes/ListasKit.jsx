import { useCallback, useEffect, useState } from 'react'
import { buscarKitsDeLista, listarListasKit, retirarListaKit } from '../api/agregadosFvApi'
import { TOPOLOGIAS_KIT, UFS } from '@fortesolar/fv-shared/projeto/cotacao-kit'
import { CONFIRMAR } from '@fortesolar/fv-shared/projeto/lista-kit'
import { reais } from '@fortesolar/fv-shared/projeto/resposta-kit'
import { TIPOS_TELHADO } from '../telhado'
import ImportarLista from './ImportarLista'

const inp = 'mt-0.5 w-full rounded border border-slate-300 px-2 py-1.5 text-sm'
const botao = 'rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const br = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
const dia = (iso) => iso.split('-').reverse().join('/')
const NI = 'não informado'
const equipamento = (qtd, marca, modelo, extra) => ([marca, modelo, extra].some(Boolean) ? `${qtd ? `${qtd} × ` : ''}${[marca, modelo, extra].filter(Boolean).join(' ')}` : NI)
const NOME_ESCRITO = { telhado: 'telhado', fases: 'fases', 'tensão': 'tensao' }

function Kit({ k, kwp, ocupado, aoUsar }) {
  const dif = Math.round((k.kwp - kwp) * 100) / 100
  return (
    <li className="rounded border border-slate-200 p-3 text-sm">
      <p className="font-medium text-slate-900">{br(k.kwp)} kWp · {k.tipo === 'micro' ? 'microinversor' : 'string'}
        <span className="font-normal text-slate-500"> {dif === 0 ? '(igual à necessidade)' : `(${dif > 0 ? '+' : '−'}${br(Math.abs(dif))} kWp)`}</span></p>
      <p className="text-slate-700">Módulos: {equipamento(k.qtd_modulos, k.marca_modulo, k.modelo_modulo, k.potencia_modulo_wp && `${br(k.potencia_modulo_wp)} W`)}</p>
      <p className="text-slate-700">Inversor: {equipamento(k.qtd_inversor, k.marca_inversor, k.modelo_inversor)}</p>
      <p className="mt-1"><strong>{reais(k.preco)}</strong> · {reais(k.r_wp)}/Wp · <span className="text-amber-700">frete {NI}</span></p>
      {k.confirmar.length > 0 && (
        <p className="text-xs text-amber-700">{k.confirmar.map((c) => { const t = k.escrito?.[NOME_ESCRITO[c]]; return t ? `${c} (“${t}”)` : c }).join(', ')}: {CONFIRMAR}</p>
      )}
      <p className="text-xs text-slate-500">Lista {k.escopo}, versão {k.versao} · vale até {dia(k.vale_ate)}{k.sem_validade && ' (a lista não diz; conto 30 dias da publicação)'}</p>
      {aoUsar && <button type="button" disabled={ocupado} className={`${botao} mt-2`} onClick={() => aoUsar(k)}>Usar este kit</button>}
    </li>
  )
}

/** Kit mais próximo nas tabelas de preço — P1-COT-LISTA-01. Só mostra kit que existe na lista. */
export default function ListasKit({ projetoId, requisitos, uf, distribuidores, aoPedir, aoUsar }) {
  // Começa pelo que o projeto diz; "" = qualquer.
  const [f, setF] = useState({ tipo: '', telhado: requisitos.telhado?.tipo ?? '', fases: requisitos.fases ?? '', tensao_v: requisitos.tensao_v ?? '', uf: uf ?? '' })
  const [r, setR] = useState(null)
  const [listas, setListas] = useState(null)
  const [erro, setErro] = useState(null)
  const [importando, setImportando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const { kwp } = requisitos

  const carregarListas = useCallback(async () => { try { setListas((await listarListasKit()).listas) } catch (e) { setErro(e.message) } }, [])
  useEffect(() => { carregarListas() }, [carregarListas])
  useEffect(() => {
    if (!listas?.length) { setR(null); return undefined }
    let vivo = true   // resposta de um filtro antigo não pode cobrir a nova
    buscarKitsDeLista(projetoId, f).then((x) => { if (vivo) { setR(x); setErro(null) } }, (e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [projetoId, f, listas, kwp])

  const escolha = (k, rotulo, opcoes) => (
    <label className="block text-xs text-slate-600">{rotulo}
      <select className={inp} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))}>
        <option value="">qualquer</option>{opcoes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  )
  async function fazer(fn) {
    if (ocupado) return
    setOcupado(true); setErro(null)
    try { await fn() } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  const temAcima = r?.resultados.some((x) => x.acima.length)

  return (
    <div className="mt-3 border-t border-slate-100 pt-3" role="region" aria-label="Listas de preço">
      <h3 className="text-sm font-medium text-slate-900">Kits nas listas de preço</h3>
      {erro && <p role="alert" className="mt-1 text-sm text-red-700">{erro}</p>}

      {listas?.length > 0 && (
        <>
          <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
            {escolha('tipo', 'Tipo', TOPOLOGIAS_KIT.map((t) => [t.valor, t.rotulo]))}
            {escolha('telhado', 'Telhado', TIPOS_TELHADO.filter((t) => t.valor !== 'Outro').map((t) => [t.valor, t.valor]))}
            {escolha('fases', 'Fases', ['monofásica', 'bifásica', 'trifásica'].map((x) => [x, x]))}
            {escolha('tensao_v', 'Tensão', [127, 220, 380, 440].map((x) => [x, `${x} V`]))}
            {escolha('uf', 'UF', UFS.map((x) => [x, x]))}
          </div>
          {r && r.resultados.map(({ distribuidor, acima, abaixo }) => (
            <div key={distribuidor._id} className="mt-3" data-testid={`lista-${distribuidor.nome}`}>
              <p className="text-sm font-medium text-slate-800">{distribuidor.nome}</p>
              <div className="mt-1 grid gap-3 sm:grid-cols-2">
                {[['Igual ou logo acima', acima], ['Logo abaixo', abaixo]].map(([t, kits]) => (
                  <div key={t}>
                    <p className="text-xs text-slate-500">{t}</p>
                    {kits.length === 0 ? <p className="text-sm text-slate-500">Nenhum.</p>
                      : <ul className="mt-1 space-y-2">{kits.slice(0, 6).map((k) => <Kit key={`${k.lista_id}-${k.aba}-${k.linha}`} k={k} kwp={r.kwp} ocupado={ocupado}
                        aoUsar={aoUsar && ((x) => fazer(() => aoUsar({ lista_id: x.lista_id, aba: x.aba, linha: x.linha })))} />)}</ul>}
                    {kits.length > 6 && <p className="text-xs text-slate-500">e mais {kits.length - 6} da mesma potência, mais caros.</p>}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {r && !temAcima && (
            <p className="mt-2 text-sm text-amber-800">
              {r.resultados.length ? 'Nenhum kit das listas chega à sua necessidade.' : 'Nenhum kit válido com esses filtros.'}{' '}
              {aoPedir && <button type="button" className="underline" onClick={aoPedir}>Pedir por WhatsApp</button>}
            </p>
          )}
          {r && (r.vencidos > 0 || r.fora > 0) && (
            <p className="mt-1 text-xs text-slate-500">
              {r.vencidos > 0 && <span className="text-amber-700">{r.vencidos} kit(s) com preço vencido ficaram de fora: peça a lista nova. </span>}
              {r.fora > 0 && `${r.fora} não atendem aos filtros.`}
            </p>
          )}
        </>
      )}
      {listas?.length === 0 && !importando && <p className="mt-1 text-sm text-slate-500">Nenhuma lista importada.</p>}

      {importando
        ? <ImportarLista distribuidores={distribuidores} escopos={listas ?? []} aoFechar={() => setImportando(false)} aoPublicar={(novas) => { setListas(novas); setImportando(false) }} />
        : <button type="button" className={`${botao} mt-2`} onClick={() => setImportando(true)}>Importar lista de preços</button>}
      {listas?.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-slate-600">Listas em uso ({listas.length})</summary>
          <ul className="mt-1 space-y-1 text-sm">
            {listas.map((l) => (
              <li key={l._id}>{l.distribuidor.nome} · {l.escopo} · versão {l.versao} · {l.kits} kits · publicada em {new Date(l.publicada_em).toLocaleDateString('pt-BR')}{l.valida_ate && ` · vale até ${dia(l.valida_ate)}`}{' '}
                <button type="button" disabled={ocupado} className="text-red-700 underline" aria-label={`Retirar lista ${l.escopo} de ${l.distribuidor.nome}`}
                  onClick={() => window.confirm(`Tirar de uso a lista "${l.escopo}" de ${l.distribuidor.nome}? As propostas já feitas continuam.`) && fazer(async () => setListas((await retirarListaKit(l._id)).listas))}>retirar</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
