import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Edit2, Trash2, ChevronDown, ChevronUp, Battery, Sparkles, X } from 'lucide-react'
import Card, { CardBody } from '../components/ui/Card'
import Button from '../components/ui/Button'
import CamposAgrupados from '../components/equipamentos/CamposAgrupados'
import { useEdicaoPorLink } from '../hooks/useEdicaoPorLink'
import { agruparCampos, aplicarCampo, classificarCampos, errosDeCampos } from '@fortesolar/fv-shared/ai/campos-equipamento'

const API_URL = '' /* URL relativa forçada — Vercel proxy → Railway. Não usar VITE_API_URL */

// ── Modal de cadastro/edição de bateria ───────────────────────────────────────

function ModalNovaBateria({ bateria, onClose, onSalvar }) {
  const [form, setForm] = useState(bateria || {
    tipo: 'bateria',
    fabricante: '',
    modelo: '',
    especificacoes: {},
    preco_sugerido: 0,
  })
  const [salvando, setSalvando] = useState(false)

  // Mesmos campos da Safira: o que ela lê na ficha aparece aqui, e os nomes antigos também.
  const campos = classificarCampos('bateria', form.especificacoes || {})
  const mudarCampo = (c, valor) => setForm(f => ({ ...f, especificacoes: aplicarCampo(f.especificacoes, c, valor) }))

  async function salvar() {
    if (!form.fabricante || !form.modelo) return alert('Preencha fabricante e modelo')
    const erros = errosDeCampos(campos)
    if (erros.length) return alert(erros.join('\n'))
    setSalvando(true)
    try {
      const url = bateria ? `${API_URL}/api/equipamentos/${bateria._id}` : `${API_URL}/api/equipamentos`
      const res = await fetch(url, {
        method: bateria ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (res.ok) { onSalvar(); onClose() }
      else alert((await res.json().catch(() => null))?.erro || 'Erro ao salvar bateria')
    } catch { alert('Erro ao salvar bateria') }
    finally { setSalvando(false) }
  }

  const inp = 'px-4 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-full'

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-lg max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b shrink-0">
          <h2 className="text-lg font-bold text-slate-900">{bateria ? 'Editar Bateria' : 'Nova Bateria'}</h2>
          <button onClick={onClose} className="p-1 hover:bg-slate-100 rounded"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto flex-1 p-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Fabricante *</label>
              <input value={form.fabricante} onChange={e => setForm(f => ({ ...f, fabricante: e.target.value }))} placeholder="Ex: BYD" className={inp} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Modelo *</label>
              <input value={form.modelo} onChange={e => setForm(f => ({ ...f, modelo: e.target.value }))} placeholder="Ex: Battery-Box Premium HVS" className={inp} />
            </div>
            <div className="col-span-2 space-y-4">
              <CamposAgrupados tipo="bateria" campos={campos} aoMudar={mudarCampo} />
            </div>
            <div className="col-span-2">
              <label className="text-xs font-medium text-slate-600 block mb-1">Preço sugerido (R$)</label>
              <input type="number" value={form.preco_sugerido || ''}
                onChange={e => setForm(f => ({ ...f, preco_sugerido: parseFloat(e.target.value) || 0 }))}
                placeholder="Ex: 18000" className={inp} />
            </div>
          </div>
        </div>
        <div className="p-5 border-t flex justify-end gap-3 shrink-0">
          <Button onClick={onClose} variante="secundario">Cancelar</Button>
          <Button onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </Card>
    </div>
  )
}

const mostra = (v) => (v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) : String(v))

function Linha({ label, value }) {
  if (value === '—') return null
  return (
    <div className="flex justify-between items-center py-1 border-b border-slate-100 last:border-0">
      <span className="text-xs text-slate-500">{label}</span>
      <span className="text-xs font-semibold text-slate-800 text-right ml-4">{value}</span>
    </div>
  )
}

function Secao({ titulo, children }) {
  const visiveis = Array.isArray(children) ? children.filter(Boolean) : [children].filter(Boolean)
  if (!visiveis.length) return null
  return (
    <div>
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">{titulo}</p>
      <div className="space-y-0">{visiveis}</div>
    </div>
  )
}

function CardBateria({ bateria, onEditar, onExcluir }) {
  const [aberto, setAberto] = useState(false)
  const e = bateria.especificacoes || {}
  const campos = classificarCampos('bateria', e)
  const de = Object.fromEntries(campos.map((c) => [c.key, c.valor]))

  return (
    <Card className="overflow-hidden transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <div className="p-2.5 bg-green-50 rounded-xl shrink-0">
          <Battery size={18} className="text-green-500" />
        </div>

        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <p className="font-bold text-slate-900 break-words">{bateria.fabricante} — {bateria.modelo}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-0.5 text-xs text-slate-500">
            {de.capacidade_kwh != null && <span className="font-semibold text-slate-700">{mostra(de.capacidade_kwh)} kWh</span>}
            {de.tensao_nominal_v != null && <span>{mostra(de.tensao_nominal_v)} V</span>}
            {de.quimica != null && <span>{de.quimica}</span>}
            {de.ciclos_vida != null && <span>{mostra(de.ciclos_vida)} ciclos</span>}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setAberto(a => !a)}
            className="p-2 hover:bg-slate-100 rounded-lg text-slate-400 transition-colors"
            title={aberto ? 'Recolher' : 'Ver todos os dados'}
          >
            {aberto ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          <button onClick={() => onEditar(bateria)} className="p-2 hover:bg-blue-50 rounded-lg text-blue-600 transition-colors">
            <Edit2 size={16} />
          </button>
          <button onClick={() => onExcluir(bateria._id)} className="p-2 hover:bg-red-50 rounded-lg text-red-500 transition-colors">
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {aberto && (
        <div className="border-t border-slate-100 bg-slate-50 px-5 py-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            {agruparCampos('bateria', campos.filter((c) => c.valor != null && c.valor !== '')).map((g) => (
              <Secao key={g.id} titulo={g.titulo}>
                {g.campos.map((c) => <Linha key={c.key} label={c.label} value={mostra(c.valor)} />)}
              </Secao>
            ))}
            {/* O campo antigo não diz se é carga ou descarga, então não entra em nenhuma das duas. */}
            {e.corrente_max != null && e.corrente_max !== '' && (
              <Secao titulo="Cadastro antigo"><Linha label="Corrente máxima (A)" value={mostra(e.corrente_max)} /></Secao>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

export default function Baterias() {
  const [baterias, setBaterias] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')
  const [ordenar, setOrdenar] = useState('data')
  const [modalAberto, setModalAberto] = useState(false)
  const [bateriaEditar, setBateriaEditar] = useState(null)

  useEffect(() => { carregarBaterias() }, [busca, ordenar])

  async function carregarBaterias() {
    try {
      setCarregando(true)
      const params = new URLSearchParams({
        tipo: 'bateria', ativo: 'true',
        ...(busca && { search: busca }),
        ...(ordenar && { ordenar }),
      })
      const res = await fetch(`${API_URL}/api/equipamentos?${params}`)
      const dados = await res.json()
      setBaterias(dados.equipamentos || [])
    } catch (err) { console.error('Erro ao carregar baterias:', err) }
    finally { setCarregando(false) }
  }

  async function handleExcluir(id) {
    if (!confirm('Tem certeza que deseja excluir esta bateria?')) return
    try {
      await fetch(`${API_URL}/api/equipamentos/${id}`, { method: 'DELETE' })
      carregarBaterias()
    } catch (err) { console.error('Erro ao excluir:', err) }
  }

  function handleNovo() { setBateriaEditar(null); setModalAberto(true) }
  function handleEditar(b) { setBateriaEditar(b); setModalAberto(true) }
  useEdicaoPorLink({ itens: baterias, carregando, abrir: handleEditar })
  function handleSalvar() { setModalAberto(false); carregarBaterias() }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Baterias</h1>
          <p className="text-slate-600 mt-1">
            Envie a ficha (PDF) e a Safira preenche, ou cadastre à mão.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/equipamentos/safira?ficha=bateria" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
            <Sparkles size={18} /> Cadastrar por ficha
          </Link>
          <Button icone={Plus} onClick={handleNovo}>Nova Bateria</Button>
        </div>
      </div>

      <Card>
        <CardBody>
          <div className="flex flex-wrap gap-3">
            <input
              type="text"
              placeholder="Buscar por fabricante ou modelo…"
              value={busca}
              onChange={e => setBusca(e.target.value)}
              className="w-full min-w-0 sm:w-auto sm:flex-1 px-4 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <select
              value={ordenar}
              onChange={e => setOrdenar(e.target.value)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="data">Mais recentes</option>
              <option value="capacidade">Maior capacidade</option>
            </select>
          </div>
        </CardBody>
      </Card>

      {carregando ? (
        <Card><CardBody><p className="text-center text-slate-500 py-6">Carregando…</p></CardBody></Card>
      ) : baterias.length === 0 ? (
        <Card><CardBody>
          <div className="text-center py-10 text-slate-400">
            <Battery size={44} className="mx-auto mb-3 opacity-25" />
            <p className="font-medium text-slate-600">Nenhuma bateria cadastrada</p>
            <p className="text-sm mt-1">Use <strong>Cadastrar por ficha</strong> ou <strong>Nova Bateria</strong></p>
          </div>
        </CardBody></Card>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-500 font-medium">
            {baterias.length} bateria{baterias.length > 1 ? 's' : ''} cadastrada{baterias.length > 1 ? 's' : ''}
            <span className="ml-2 text-slate-400 text-xs">— clique em ▼ para ver todos os dados técnicos</span>
          </p>
          {baterias.map(b => (
            <CardBateria
              key={b._id}
              bateria={b}
              onEditar={handleEditar}
              onExcluir={handleExcluir}
            />
          ))}
        </div>
      )}

      {modalAberto && (
        <ModalNovaBateria
          bateria={bateriaEditar}
          onClose={() => setModalAberto(false)}
          onSalvar={handleSalvar}
        />
      )}
    </div>
  )
}
