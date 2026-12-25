/**
 * VincularEquipamentos.jsx — liga os inversores das contas dos fabricantes aos clientes.
 * Uma linha por usina: o cliente escolhido vale para todos os inversores dela.
 * A lista só é buscada quando a pessoa pede: consultar a conta pode levar um minuto.
 */
import { useMemo, useState } from 'react'
import { Link2, RefreshCw } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../ui/Card'
import Button from '../ui/Button'
import { buscarEquipamentos, vincularEquipamentos } from '../../services/ei360Api'

const FILTROS = [['falta', 'Sem cliente'], ['feito', 'Já vinculados'], ['todos', 'Todos']]
const POR_VEZ = 50   // cada linha tem a lista inteira de clientes: todas de uma vez pesariam
/** Uma linha por usina; sem usina (Growatt), uma por equipamento. Os de projeto ficam à parte. */
function agrupar(equipamentos) {
  const grupos = new Map()
  for (const e of equipamentos) {
    const base = `${e.provider}:${e.usina_id ? `usina:${e.usina_id}` : e.serie}`
    // Cliente já gravado entra na chave: usina dividida entre dois clientes vira duas linhas.
    const k = e.vinculado ? `${base}:${e.de_projeto ? 'projeto' : 'vinculo'}:${e.cliente_id}` : base
    if (!grupos.has(k)) grupos.set(k, { ...e, k, itens: [] })
    grupos.get(k).itens.push(e)
  }
  return [...grupos.values()]
}
const quantos = (itens) => [['microinversor', 'microinversor', 'microinversores'], ['inversor', 'inversor', 'inversores']]
  .map(([t, um, varios]) => [itens.filter((e) => e.tipo === t).length, um, varios]).filter(([n]) => n).map((x) => plural(...x)).join(' e ')
const rotulo = (g) => g.usina || g.serie
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`
const entrada = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-400'

export default function VincularEquipamentos() {
  const [dados, setDados] = useState(null)
  const [escolha, setEscolha] = useState({})     // linha → cliente_id
  const [marcados, setMarcados] = useState({})   // linha → true
  const [filtro, setFiltro] = useState('falta')
  const [busca, setBusca] = useState('')
  const [limite, setLimite] = useState(POR_VEZ)
  const [ocupado, setOcupado] = useState(null)
  const [erro, setErro] = useState(null)
  const [aviso, setAviso] = useState(null)

  async function carregar(atualizar) {
    const d = await buscarEquipamentos(atualizar)
    setDados(d)
    const linhas = agrupar(d.equipamentos)
    setEscolha(Object.fromEntries(linhas.map((e) => [e.k, e.cliente_id ?? e.sugestao?.cliente_id ?? ''])))
    setMarcados(Object.fromEntries(linhas.filter((e) => e.sugestao?.certa).map((e) => [e.k, true])))
  }
  async function agir(nome, fn) {
    setOcupado(nome); setErro(null); setAviso(null)
    try { await fn() } catch (e) { setErro(e.message) } finally { setOcupado(null) }
  }

  const nomes = useMemo(() => new Map((dados?.clientes ?? []).map((c) => [c.id, c.nome])), [dados])
  const lista = dados?.equipamentos ?? []
  const grupos = useMemo(() => agrupar(dados?.equipamentos ?? []), [dados])
  const mudou = (e) => Boolean(escolha[e.k]) && escolha[e.k] !== e.cliente_id
  const filtrados = grupos.filter((e) => (filtro === 'todos' || (filtro === 'feito') === e.vinculado)
    && semAcento(`${e.usina} ${e.itens.map((i) => i.serie).join(' ')} ${e.fabricante} ${nomes.get(escolha[e.k]) ?? ''}`).includes(semAcento(busca.trim())))
  const visiveis = filtrados.slice(0, limite)
  // Só o que está à vista: ninguém grava uma linha que o filtro escondeu.
  const prontos = visiveis.filter((e) => marcados[e.k] && !e.de_projeto && mudou(e))
  const faltam = grupos.filter((e) => !e.vinculado).length

  const escolher = (e, id) => {
    setEscolha((s) => ({ ...s, [e.k]: id }))
    setMarcados((s) => ({ ...s, [e.k]: Boolean(id) && id !== e.cliente_id }))
  }
  const salvar = () => agir('salvar', async () => {
    const r = await vincularEquipamentos(prontos.flatMap((g) => g.itens.map((e) => ({ provider: e.provider, serie: e.serie, cliente_id: escolha[g.k] }))))
    await carregar(false)
    setAviso(`${plural(r.novos + r.alterados, 'equipamento vinculado', 'equipamentos vinculados')}. A energia entra na próxima coleta.`)
  })

  return (
    <Card>
      <CardHeader><h3 className="font-semibold text-slate-900">Vincular equipamentos</h3></CardHeader>
      <CardBody className="space-y-4">
        <p className="text-xs text-slate-500">
          Diga de qual cliente é cada inversor que já existe nas contas conectadas. O número de série vem do fabricante.
        </p>
        <Button icone={RefreshCw} variante={dados ? 'secundario' : undefined} disabled={Boolean(ocupado)}
          onClick={() => agir('lista', () => carregar(Boolean(dados)))}>
          {ocupado === 'lista' ? 'Buscando… pode levar um minuto' : dados ? 'Atualizar lista' : 'Buscar equipamentos das contas'}
        </Button>

        {dados?.falhas.map((f) => <p key={f.fabricante} role="alert" className="text-sm text-red-700">{f.fabricante}: {f.erro}</p>)}
        {dados && !lista.length && !dados.falhas.length && <p className="text-sm text-slate-700">Nenhum equipamento encontrado. Conecte uma conta abaixo.</p>}

        {lista.length > 0 && (
          <>
            <p className="text-sm text-slate-700">
              {plural(lista.length, 'equipamento', 'equipamentos')} nas contas; {plural(faltam, 'usina', 'usinas')} sem cliente. O cliente escolhido vale para todos os inversores da usina. Já vêm marcadas as que têm o mesmo nome do cliente. Confira antes de salvar.
            </p>
            <div className="flex flex-wrap gap-2">
              <select aria-label="Mostrar" className={entrada} value={filtro} onChange={(ev) => { setFiltro(ev.target.value); setLimite(POR_VEZ) }}>
                {FILTROS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
              </select>
              <input aria-label="Procurar" placeholder="Usina, série ou cliente" className={`${entrada} min-w-0 flex-1`} value={busca} onChange={(ev) => setBusca(ev.target.value)} />
            </div>
            <ul className="max-h-[32rem] divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
              {visiveis.map((e) => {
                const { k } = e
                return (
                  <li key={k} className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <input type="checkbox" aria-label={`Marcar ${rotulo(e)}`} checked={Boolean(marcados[k]) && mudou(e)} disabled={e.de_projeto || !mudou(e)}
                      onChange={(ev) => setMarcados((s) => ({ ...s, [k]: ev.target.checked }))} />
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="truncate text-sm font-medium text-slate-900">{e.usina || 'Usina não informada pelo fabricante'}</p>
                      <p className="text-xs text-slate-500">{e.fabricante} · {quantos(e.itens)} · <span className="font-mono">{e.itens.slice(0, 3).map((i) => i.serie).join(', ')}</span>{e.itens.length > 3 && ` e mais ${e.itens.length - 3}`}</p>
                    </div>
                    {e.de_projeto
                      ? <p className="basis-56 text-sm text-slate-700">{nomes.get(e.cliente_id) ?? 'Cliente do projeto'} (pelo projeto)</p>
                      : (
                        <select aria-label={`Cliente de ${rotulo(e)}`} className={`${entrada} w-full sm:w-64`} value={escolha[k] ?? ''} onChange={(ev) => escolher(e, ev.target.value)}>
                          <option value="">Escolha o cliente</option>
                          {dados.clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.cidade ? ` (${c.cidade})` : ''}</option>)}
                        </select>
                      )}
                  </li>
                )
              })}
              {!visiveis.length && <li className="px-3 py-4 text-sm text-slate-500">Nada para mostrar com esse filtro.</li>}
            </ul>
            {filtrados.length > visiveis.length && (
              <Button variante="secundario" onClick={() => setLimite((n) => n + POR_VEZ)}>Mostrar mais ({filtrados.length - visiveis.length})</Button>
            )}
            <Button icone={Link2} disabled={Boolean(ocupado) || !prontos.length} onClick={salvar}>
              {ocupado === 'salvar' ? 'Salvando…' : `Vincular ${plural(prontos.length, 'usina marcada', 'usinas marcadas')}`}
            </Button>
          </>
        )}
        {aviso && <p role="status" className="text-sm text-emerald-700">{aviso}</p>}
        {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
      </CardBody>
    </Card>
  )
}
