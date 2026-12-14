import { useState, useEffect } from 'react'
import { Plus, Zap, Filter, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import Card, { CardHeader, CardBody } from '../components/ui/Card'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'

const API_URL = '' /* URL relativa forçada — Vercel proxy → Railway. Não usar VITE_API_URL */

// FEATURE-008: pipeline único (ver ProjetoEV.status / PropostaComercialEV.STATUS_COMERCIAL).
const corStatus = {
  'dimensionado': 'azul',
  'aguardando_cliente': 'amarelo',
  'aprovado': 'verde',
  'homologacao': 'laranja',
  'concluido': 'verde',
}

const statusLabel = {
  'dimensionado': 'Dimensionado',
  'aguardando_cliente': 'Aguardando Cliente',
  'aprovado': 'Aprovado',
  'homologacao': 'Homologação',
  'concluido': 'Concluído',
}

export default function ProjetosEV() {
  const navigate = useNavigate()
  const [projetos, setProjetos] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState(null)

  useEffect(() => {
    carregarProjetos()
  }, [])

  const carregarProjetos = async () => {
    try {
      setCarregando(true)
      const response = await fetch(`${API_URL}/api/projetos-ev`)
      if (!response.ok) throw new Error('Erro ao carregar projetos')
      const dados = await response.json()
      setProjetos(dados)
      setErro(null)
    } catch (err) {
      console.error('Erro ao carregar projetos EV:', err)
      setErro(err.message)
      setProjetos([])
    } finally {
      setCarregando(false)
    }
  }

  // BUG-010: excluir projeto definitivamente + atualizar a lista imediatamente
  const [excluindoId, setExcluindoId] = useState(null)
  const excluirProjeto = async (p) => {
    if (!window.confirm(`Excluir definitivamente o projeto "${p.nome}"?\n\nEsta ação remove o projeto do banco e não pode ser desfeita.`)) return
    try {
      setExcluindoId(p._id)
      const res = await fetch(`${API_URL}/api/projetos-ev/${p._id}`, { method: 'DELETE' })
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data?.erro || data?.mensagem || `HTTP ${res.status}`)
      }
      // Remove da lista imediatamente (sem esperar novo GET)
      setProjetos(prev => prev.filter(x => x._id !== p._id))
    } catch (err) {
      console.error('Erro ao excluir projeto EV:', err)
      alert(`Erro ao excluir projeto: ${err.message}`)
    } finally {
      setExcluindoId(null)
    }
  }

  const formatarMoeda = (valor) => {
    if (!valor) return 'N/A'
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(valor)
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-lg bg-blue-100">
            <Zap size={18} className="text-blue-600" />
          </div>
          <div>
            <p className="text-sm text-brand-muted">Total de pontos de recarga</p>
            <p className="font-bold text-brand-ink">
              {projetos.reduce((sum, p) => sum + (p.quantidade_pontos || 0), 0)} pontos
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variante="secundario" icone={Filter} tamanho="sm">Filtros</Button>
          <Button icone={Plus} tamanho="sm" onClick={() => navigate('/propostas-ev/nova')}>
            Novo Projeto EV
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <h2 className="font-semibold text-brand-ink">
            Projetos Elétrico-Veicular <span className="text-brand-muted font-normal text-sm ml-1">({projetos.length})</span>
          </h2>
        </CardHeader>
        <CardBody className="p-0">
          {carregando ? (
            <div className="p-6 text-center text-brand-muted">
              Carregando projetos...
            </div>
          ) : erro ? (
            <div className="p-6 text-center">
              <div className="text-amber-600 font-medium mb-1">⚠️ Servidor temporariamente indisponível</div>
              <div className="text-brand-muted text-sm mb-3">Os projetos serão exibidos assim que a conexão for restabelecida.</div>
              <button
                onClick={carregarProjetos}
                className="text-sm text-blue-600 hover:text-blue-800 underline"
              >
                Tentar novamente
              </button>
            </div>
          ) : projetos.length === 0 ? (
            <div className="p-6 text-center text-brand-muted">
              Nenhum projeto criado ainda.{' '}
              <Button
                variante="fantasma"
                tamanho="sm"
                onClick={() => navigate('/propostas-ev/nova')}
                className="inline-block ml-2"
              >
                Criar novo
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-brand-line">
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider">Projeto</th>
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider">Cliente</th>
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider hidden md:table-cell">Pontos</th>
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider hidden md:table-cell">Potência</th>
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider hidden lg:table-cell">Tipo</th>
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider">Status</th>
                    <th className="px-6 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {projetos.map((p) => {
                    const carregador = p.carregadores?.[0]
                    const tipoLabel = carregador?.tipo || 'AC'
                    const potenciaTotal = p.potencia_total_kw || carregador?.potencia_kw || 0
                    const quantidadePontos = p.quantidade_pontos || p.carregadores?.length || 0
                    return (
                      <tr key={p._id} className="hover:bg-brand-cream transition-colors">
                        <td className="px-6 py-4 font-medium text-brand-ink">{p.nome}</td>
                        <td className="px-6 py-4 text-brand-muted">{
                          typeof p.clienteId === 'object'
                            ? (p.clienteId?.nome || 'N/A')
                            : (p.clienteId || 'N/A')
                        }</td>
                        <td className="px-6 py-4 text-brand-muted hidden md:table-cell">{quantidadePontos}</td>
                        <td className="px-6 py-4 text-brand-muted hidden md:table-cell">{potenciaTotal} kW</td>
                        <td className="px-6 py-4 hidden lg:table-cell">
                          <Badge cor={tipoLabel === 'DC' ? 'azul' : 'cinza'}>{tipoLabel}</Badge>
                        </td>
                        <td className="px-6 py-4">
                          <Badge cor={corStatus[p.status] || 'cinza'}>
                            {statusLabel[p.status] || p.status}
                          </Badge>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variante="fantasma"
                              tamanho="sm"
                              onClick={() => navigate(`/projetos-ev/${p._id}`)}
                            >
                              Ver
                            </Button>
                            <button
                              onClick={() => excluirProjeto(p)}
                              disabled={excluindoId === p._id}
                              title="Excluir projeto"
                              className="p-1.5 rounded-lg text-brand-muted hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  )
}
