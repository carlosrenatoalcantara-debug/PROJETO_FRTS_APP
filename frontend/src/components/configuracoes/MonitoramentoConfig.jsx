/**
 * MonitoramentoConfig.jsx — conexão com a DeyeCloud (EI360).
 * A senha e o AppSecret são enviados uma vez, conferidos na Deye e guardados cifrados
 * no servidor. A tela nunca os recebe de volta.
 */
import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Save, Trash2 } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../ui/Card'
import Button from '../ui/Button'
import { confirmarNaPagina } from '../ui/confirmarNaPagina'
import { usePermissao } from '../../hooks/usePermissao'
import { buscarDeye, coletarDeye, removerDeye, salvarDeye } from '../../services/ei360Api'

const VAZIO = { regiao: 'us', app_id: '', app_secret: '', email: '', senha: '', company_id: '' }
const CAMPOS = [
  { chave: 'app_id', rotulo: 'AppId', tipo: 'text', dica: 'Só números. Está em developer.deyecloud.com/app.' },
  { chave: 'app_secret', rotulo: 'AppSecret', tipo: 'password' },
  { chave: 'email', rotulo: 'E-mail da conta DeyeCloud', tipo: 'email' },
  { chave: 'senha', rotulo: 'Senha da conta DeyeCloud', tipo: 'password' },
]
const INTERVALO_MS = 5000
const entrada = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-400'
const dataHora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : null)
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

function Situacao({ conexao }) {
  if (conexao.coletando) return <p role="status" className="text-sm text-slate-700">Buscando os dados na Deye. Pode levar alguns minutos.</p>
  if (conexao.ultimo_status === 'error') {
    return <p role="alert" className="text-sm text-red-700">A última coleta falhou: {conexao.ultimo_erro ?? 'motivo não informado.'}</p>
  }
  if (!conexao.ultima_coleta) return <p className="text-sm text-slate-700">Nenhuma coleta feita ainda. A automática roda todo dia às 7h30.</p>
  const r = conexao.resultado
  return (
    <div className="space-y-1 text-sm text-slate-700">
      <p>Última coleta: {dataHora(conexao.ultima_coleta)}. A automática roda todo dia às 7h30.</p>
      {r && <p>{plural(r.novas, 'dia novo gravado', 'dias novos gravados')} e {plural(r.atualizadas, 'completado', 'completados')}, somando todos os equipamentos.</p>}
      {r?.fora_da_conta > 0 && <p className="text-amber-800">{plural(r.fora_da_conta, 'equipamento cadastrado não foi achado', 'equipamentos cadastrados não foram achados')} na conta Deye. Pode ser de outra marca ou estar com o número de série errado.</p>}
      {r?.series_repetidas > 0 && <p className="text-amber-800">{plural(r.series_repetidas, 'número de série está repetido', 'números de série estão repetidos')} no cadastro e {r.series_repetidas === 1 ? 'ficou' : 'ficaram'} de fora.</p>}
    </div>
  )
}

export default function MonitoramentoConfig() {
  const { pode } = usePermissao()
  const administra = pode('configuracoes', 'administrar')
  const [estado, setEstado] = useState(null)
  const [erro, setErro] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [form, setForm] = useState(VAZIO)
  const [empresas, setEmpresas] = useState(null)
  const [editando, setEditando] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  const carregar = useCallback(() => buscarDeye().then(setEstado).catch((e) => setErro(e.message)), [])
  useEffect(() => { carregar() }, [carregar])

  const conexao = estado?.conexao ?? null
  const coletando = conexao?.coletando === true
  useEffect(() => {
    if (!coletando) return undefined
    const t = setInterval(carregar, INTERVALO_MS)
    return () => clearInterval(t)
  }, [coletando, carregar])

  const mudar = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }))
    if (k !== 'company_id') setEmpresas(null)   // outra conta, outra lista
  }
  const fechar = () => { setForm(VAZIO); setEmpresas(null); setEditando(false) }

  async function agir(fn) {
    setOcupado(true); setErro(null); setAviso(null)
    try { await fn(); await carregar() } catch (e) {
      setErro(e.message)
      if (e.empresas) setEmpresas(e.empresas)
    } finally { setOcupado(false) }
  }

  const salvar = (ev) => {
    ev.preventDefault()
    return agir(async () => {
      const { company_id, ...dados } = form
      const r = await salvarDeye(empresas && company_id ? { ...dados, company_id: Number(company_id) } : dados)
      fechar()
      setAviso(`Conectado a ${r.conta}: ${plural(r.usinas, 'usina encontrada', 'usinas encontradas')}.`)
    })
  }
  const remover = async () => {
    if (!(await confirmarNaPagina('A credencial será apagada e a coleta para. As leituras já gravadas ficam.',
      { titulo: 'Desconectar a Deye', botao: 'Desconectar', perigo: true }))) return
    await agir(async () => { await removerDeye(); setAviso('Deye desconectada.') })
  }

  const completo = CAMPOS.every((c) => form[c.chave].trim()) && (!empresas || form.company_id)
  const mostrarForm = estado && administra && estado.cifra_configurada && (!conexao || editando)

  return (
    <Card>
      <CardHeader><h3 className="font-semibold text-slate-900">Deye (DeyeCloud)</h3></CardHeader>
      <CardBody className="space-y-4">
        <p className="text-xs text-slate-500">
          Traz a energia gerada por dia de cada inversor e microinversor. Só leitura: o sistema não envia comandos aos equipamentos.
        </p>

        {!estado && !erro && <p className="text-sm text-slate-500">Carregando…</p>}

        {estado && !estado.cifra_configurada && (
          <p role="alert" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            O servidor está sem a chave de criptografia (ENCRYPTION_KEY). Sem ela não dá para guardar a credencial.
          </p>
        )}

        {estado && (
          <p className="text-sm text-slate-700">
            {estado.ativos.com_serie} de {plural(estado.ativos.total, 'equipamento', 'equipamentos')} com número de série no cadastro. Só esses podem ser monitorados.
          </p>
        )}

        {conexao && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-medium text-slate-900">Conectado: {conexao.conta}</p>
            <Situacao conexao={conexao} />
            {administra && (
              <div className="flex flex-wrap gap-2">
                <Button icone={RefreshCw} disabled={ocupado || coletando} onClick={() => agir(coletarDeye)}>Coletar agora</Button>
                {!editando && <Button variante="secundario" disabled={ocupado || coletando} onClick={() => setEditando(true)}>Trocar credencial</Button>}
                <Button variante="secundario" icone={Trash2} disabled={ocupado || coletando} onClick={remover}>Desconectar</Button>
              </div>
            )}
          </div>
        )}

        {estado && !conexao && !administra && (
          <p className="text-sm text-slate-700">Ainda não conectado. Só quem administra as configurações pode conectar.</p>
        )}

        {mostrarForm && (
          <form onSubmit={salvar} autoComplete="off" className="space-y-3">
            <div>
              <label htmlFor="deye-regiao" className="mb-1 block text-sm font-medium text-slate-700">Região da conta</label>
              <select id="deye-regiao" className={entrada} value={form.regiao} onChange={(e) => mudar('regiao', e.target.value)}>
                <option value="us">AMEA / Américas (Brasil)</option>
                <option value="eu">Europa</option>
                <option value="india">Índia</option>
              </select>
            </div>
            {CAMPOS.map((c) => (
              <div key={c.chave}>
                <label htmlFor={`deye-${c.chave}`} className="mb-1 block text-sm font-medium text-slate-700">{c.rotulo}</label>
                <input id={`deye-${c.chave}`} type={c.tipo} autoComplete={c.tipo === 'password' ? 'new-password' : 'off'}
                  className={entrada} value={form[c.chave]} onChange={(e) => mudar(c.chave, e.target.value)} />
                {c.dica && <p className="mt-1 text-xs text-slate-500">{c.dica}</p>}
              </div>
            ))}
            {empresas && (
              <div>
                <label htmlFor="deye-empresa" className="mb-1 block text-sm font-medium text-slate-700">Empresa na DeyeCloud</label>
                <select id="deye-empresa" className={entrada} value={form.company_id} onChange={(e) => mudar('company_id', e.target.value)}>
                  <option value="">Escolha</option>
                  {empresas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </select>
              </div>
            )}
            <div className="flex gap-2">
              <Button type="submit" icone={Save} disabled={ocupado || !completo}>{ocupado ? 'Conferindo na Deye…' : 'Conferir e salvar'}</Button>
              {editando && <Button type="button" variante="secundario" disabled={ocupado} onClick={fechar}>Cancelar</Button>}
            </div>
          </form>
        )}

        {aviso && <p role="status" className="text-sm text-emerald-700">{aviso}</p>}
        {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
      </CardBody>
    </Card>
  )
}
