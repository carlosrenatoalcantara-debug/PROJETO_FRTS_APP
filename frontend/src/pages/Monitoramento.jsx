/**
 * Monitoramento.jsx — geração das usinas por cliente: último dia fechado, mês e quem parou.
 * Mostra só o que a coleta diária já gravou; não consulta o fabricante.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react'
import Card, { CardBody } from '../components/ui/Card'
import Button from '../components/ui/Button'
import GeracaoDiaria from '../components/monitoramento/GeracaoDiaria'
import { diaBr, kwh, plural, porCliente, semAcento, situacao } from '../components/monitoramento/formato'
import { dataHora, mesBr } from '../components/charge/formato'
import { buscarGeracao } from '../services/ei360Api'

const POR_VEZ = 50
const entrada = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-400'
const somar = (lista, campo) => lista.reduce((s, x) => (x[campo] == null ? s : (s ?? 0) + x[campo]), null)

const temProblema = (u) => u.parados > 0 || u.sem_leitura > 0

function resumoDaLinha(u) {
  const total = u.equipamentos.length
  if (u.parados) return total === 1 ? situacao(u.equipamentos[0]) : `${u.parados} de ${total} inversores parados`
  if (u.sem_leitura) return total === 1 ? situacao(u.equipamentos[0]) : `${u.sem_leitura} de ${total} inversores sem leitura`
  const estados = new Set(u.equipamentos.map((e) => e.estado))
  if (estados.has('ok')) return 'Gerando'
  return situacao(u.equipamentos[0])
}

function Numero({ rotulo, valor, alerta }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-sm text-slate-600">{rotulo}</p>
      <p className={`text-xl font-semibold ${alerta ? 'text-red-700' : 'text-slate-900'}`}>{valor}</p>
    </Card>
  )
}

function Linha({ u, dados, aberta, alternar }) {
  const nome = u.cliente ?? 'Sem cliente'
  const Seta = aberta ? ChevronDown : ChevronRight
  return (
    <li className="border-b border-slate-200 last:border-b-0">
      <button type="button" aria-expanded={aberta} onClick={alternar}
        className="grid w-full grid-cols-2 items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-400 md:grid-cols-[minmax(0,2fr)_8rem_8rem_minmax(0,1.3fr)]">
        <span className="col-span-2 flex min-w-0 items-center gap-2 md:col-span-1">
          <Seta size={16} className="shrink-0 text-slate-500" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-slate-900">{nome}</span>
            <span className="block truncate text-xs text-slate-500">{u.usina || 'Usina não informada'} · {u.fabricantes.join(', ')}</span>
          </span>
        </span>
        <span className="text-sm tabular-nums text-slate-900 md:text-right"><span className="text-xs text-slate-500 md:hidden">Dia </span>{kwh(u.dia_kwh)}</span>
        <span className="text-sm tabular-nums text-slate-900 md:text-right"><span className="text-xs text-slate-500 md:hidden">Mês </span>{kwh(u.mes_kwh)}</span>
        <span className={`col-span-2 flex items-center gap-1.5 text-sm md:col-span-1 ${u.parados ? 'text-red-700' : u.sem_leitura ? 'text-amber-800' : 'text-slate-600'}`}>
          {temProblema(u) && <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />}{resumoDaLinha(u)}
        </span>
      </button>
      {aberta && (
        <div className="grid gap-6 bg-slate-50 px-4 py-4 lg:grid-cols-2">
          <GeracaoDiaria mes={dados.mes} ultimoDia={dados.ultimo_dia} dias={u.dias} nome={nome} />
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500">
                <th className="pb-1 pr-4 font-medium">Inversor</th><th className="pb-1 pr-4 text-right font-medium">Mês</th><th className="pb-1 font-medium">Situação</th>
              </tr></thead>
              <tbody>
                {u.equipamentos.map((e) => (
                  <tr key={e.id} className="border-t border-slate-200 align-top">
                    <td className="py-1.5 pr-4"><span className="font-mono text-xs text-slate-900">{e.serie}</span></td>
                    <td className="whitespace-nowrap py-1.5 pr-4 text-right tabular-nums text-slate-900">{kwh(e.mes_kwh)}</td>
                    <td className="py-1.5 text-slate-700">{situacao(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </li>
  )
}

export default function Monitoramento() {
  const [mes, setMes] = useState('')          // vazio = o servidor escolhe o mês do último dia fechado
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [por, setPor] = useState('usina')
  const [soProblemas, setSoProblemas] = useState(false)
  const [busca, setBusca] = useState('')
  const [abertas, setAbertas] = useState({})
  const [limite, setLimite] = useState(POR_VEZ)
  const pedido = useRef(0)

  const carregar = useCallback(async (m) => {
    const n = ++pedido.current   // resposta atrasada de outro mês não sobrescreve a atual
    setCarregando(true); setErro(null)
    try { const d = await buscarGeracao(m); if (n === pedido.current) setDados(d) }
    catch (e) { if (n === pedido.current) { setDados(null); setErro(e.message) } }
    finally { if (n === pedido.current) setCarregando(false) }
  }, [])
  useEffect(() => { carregar(mes) }, [carregar, mes])

  const linhas = useMemo(() => (por === 'cliente' ? porCliente(dados?.usinas ?? []) : dados?.usinas ?? []), [dados, por])
  const filtradas = linhas.filter((u) => (!soProblemas || temProblema(u))
    && semAcento(`${u.cliente} ${(u.usinas ?? [u.usina]).join(' ')} ${u.fabricantes.join(' ')} ${u.equipamentos.map((e) => e.serie).join(' ')}`).includes(semAcento(busca.trim())))
  const usinas = dados?.usinas ?? []
  const comParada = usinas.filter((u) => u.parados > 0).length
  const semLeitura = usinas.filter((u) => u.sem_leitura > 0).length

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium text-slate-700">Mês
          <input type="month" className={`${entrada} mt-1 block`} value={mes || dados?.mes || ''} onChange={(e) => { if (e.target.value) setMes(e.target.value) }} />
        </label>
        <label className="text-sm font-medium text-slate-700">Agrupar por
          <select className={`${entrada} mt-1 block`} value={por} onChange={(e) => { setPor(e.target.value); setAbertas({}) }}>
            <option value="usina">Usina</option><option value="cliente">Cliente</option>
          </select>
        </label>
        <label className="min-w-0 flex-1 basis-48 text-sm font-medium text-slate-700">Procurar
          <input className={`${entrada} mt-1 block w-full`} placeholder="Cliente, usina ou série" value={busca} onChange={(e) => { setBusca(e.target.value); setLimite(POR_VEZ) }} />
        </label>
        <label className="flex items-center gap-2 py-2 text-sm text-slate-700">
          <input type="checkbox" checked={soProblemas} onChange={(e) => { setSoProblemas(e.target.checked); setLimite(POR_VEZ) }} />Só com problema
        </label>
      </div>

      {erro && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
          {erro}<Button variante="secundario" tamanho="sm" onClick={() => carregar(mes)}>Tentar de novo</Button>
        </div>
      )}
      {!dados && carregando && <p className="text-sm text-slate-500">Carregando…</p>}
      {dados?.contas.filter((c) => c.erro || c.atrasada).map((c) => (
        <p key={c.fabricante} role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {c.fabricante}: última coleta em {dataHora(c.ultima_coleta)}{c.erro ? `. ${c.erro}` : ''} Os números podem estar desatualizados.
        </p>
      ))}
      {dados && !usinas.length && (
        <Card><CardBody className="text-sm text-slate-700">
          Nenhuma usina para mostrar. Vincule os inversores aos clientes em <Link className="font-medium text-primary-700 underline" to="/configuracoes?aba=monitoramento">Configurações → Monitoramento</Link>.
        </CardBody></Card>
      )}

      {usinas.length > 0 && (
        <div className={`space-y-4 ${carregando ? 'opacity-60' : ''}`} aria-busy={carregando}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(13rem,100%),1fr))] gap-3">
            <Numero rotulo={`Energia em ${diaBr(dados.dia)}`} valor={kwh(somar(usinas, 'dia_kwh'))} />
            <Numero rotulo={`Energia em ${mesBr(dados.mes)}`} valor={kwh(somar(usinas, 'mes_kwh'))} />
            <Numero rotulo="Usinas acompanhadas" valor={usinas.length} />
            <Numero rotulo="Usinas com inversor parado" valor={comParada} alerta={comParada > 0} />
            {semLeitura > 0 && <Numero rotulo="Usinas com inversor sem leitura" valor={semLeitura} />}
          </div>
          <Card>
            <div className="hidden grid-cols-[minmax(0,2fr)_8rem_8rem_minmax(0,1.3fr)] gap-x-4 border-b border-slate-200 px-4 py-2 text-xs font-medium text-slate-500 md:grid">
              <span className="pl-6">Cliente e usina</span><span className="text-right">{diaBr(dados.dia)}</span><span className="text-right">{mesBr(dados.mes)}</span><span>Situação</span>
            </div>
            <ul>
              {filtradas.slice(0, limite).map((u) => (
                <Linha key={u.id} u={u} dados={dados} aberta={Boolean(abertas[u.id])} alternar={() => setAbertas((s) => ({ ...s, [u.id]: !s[u.id] }))} />
              ))}
              {!filtradas.length && <li className="px-4 py-4 text-sm text-slate-500">{soProblemas && !busca.trim() ? 'Nenhuma usina parada ou sem leitura.' : 'Nada encontrado com esse filtro.'}</li>}
            </ul>
          </Card>
          {filtradas.length > limite && <Button variante="secundario" onClick={() => setLimite((n) => n + POR_VEZ)}>Mostrar mais ({filtradas.length - limite})</Button>}
          <p className="text-xs text-slate-500">
            Um inversor conta como parado depois de dois dias completos sem energia. Pode ser só falta de internet: confira no portal do fabricante antes de ir ao local. {plural(usinas.reduce((s, u) => s + u.equipamentos.length, 0), 'inversor acompanhado', 'inversores acompanhados')}.
          </p>
        </div>
      )}
    </div>
  )
}
