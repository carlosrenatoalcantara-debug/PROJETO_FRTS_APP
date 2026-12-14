import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Search, Phone, Mail, MapPin, X, Edit2, FileUp, Sun, Zap, Trash2 } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../components/ui/Card'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import Input from '../components/ui/Input'
import Dropzone from '../components/ui/Dropzone'
import { anexarConta } from '../services/contasClienteApi'

const API_URL = '' /* URL relativa forçada — Vercel proxy → Railway. Não usar VITE_API_URL */

function ModalNovoClienteComPDF({ onClose, onSalvo }) {
  const [step, setStep] = useState('upload') // 'upload' | 'manual'
  const [arquivo, setArquivo] = useState(null)
  // O que a conta disse (corpo de /api/fatura/extrair): é isto que fica guardado, não o arquivo.
  const [dadosConta, setDadosConta] = useState(null)
  const [extraindo, setExtraindo] = useState(false)
  const [erro, setErro] = useState('')
  // CPF que a conta traz mascarado ("123.4**.***-**"): só para avisar, nunca gravado.
  const [cpfMascarado, setCpfMascarado] = useState(null)

  const [formData, setFormData] = useState({
    nome: '',
    email: '',
    telefone: '',
    cpf_cnpj: '',
    endereco_completo: '',
    bairro: '',
    cep: '',
    cidade: '',
    estado: '',
    tipo: 'Pessoa Física',
    // Dados da conta de energia
    numero_cliente: '',
    codigo_instalacao: '',
    consumo_kwh: '',
    distribuidora: '',
    classificacao: '',
    subgrupo: '',
    tipo_ligacao: '',
    valor_kwh: '',
    // FEATURE-006: disponibilidade elétrica da UC (usada no Memorial Descritivo EV)
    carga_instalada_kw: '',
    disjuntor_geral_a: '',
  })

  function handleChange(e) {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  async function onArquivo(file) {
    setArquivo(file)
    setExtraindo(true)
    setErro('')

    try {
      const formDataUpload = new FormData()
      formDataUpload.append('fatura', file)

      // Passa chave Gemini do localStorage para o backend processar imagens
      const headers = {}
      const geminiKey = localStorage.getItem('geminiApiKey')
      if (geminiKey) headers['X-Gemini-Key'] = geminiKey

      const res = await fetch(`${API_URL}/api/fatura/extrair`, {
        method: 'POST',
        headers,
        body: formDataUpload,
      })

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.erro || 'Erro ao extrair dados da fatura')
      }

      const dados = await res.json()
      setDadosConta(dados)

      // Auto-preencher com todos os dados extraídos
      setFormData(prev => ({
        ...prev,
        nome:             dados.nome             || prev.nome,
        // CPF mascarado na conta (com "*") não é gravado: o campo fica para o operador.
        cpf_cnpj:         dados.cpfCnpj          || prev.cpf_cnpj,
        endereco_completo:dados.endereco          || prev.endereco_completo,
        bairro:           dados.bairro            || prev.bairro,
        cep:              dados.cep               || prev.cep,
        cidade:           dados.cidade            || prev.cidade,
        estado:           dados.estado            || prev.estado,
        telefone:         dados.telefone          || prev.telefone,
        numero_cliente:   dados.numeroCliente     || prev.numero_cliente,
        codigo_instalacao:dados.codigoInstalacao  || prev.codigo_instalacao,
        consumo_kwh:      dados.mediaAnual || dados.consumoKwh || prev.consumo_kwh,
        distribuidora:    dados.distribuidora     || prev.distribuidora,
        classificacao:    dados.classificacao     || prev.classificacao,
        subgrupo:         dados.subgrupo          || prev.subgrupo,
        tipo_ligacao:     dados.tipoLigacao       || prev.tipo_ligacao,
        valor_kwh:        dados.valorKwh          || prev.valor_kwh,
      }))

      setCpfMascarado(dados.cpfCnpj ? null : (dados.cpfCnpjMascarado || null))
      setStep('manual')
    } catch (err) {
      const msg = err.message || 'Erro desconhecido'
      if (msg.toLowerCase().includes('gemini') || msg.toLowerCase().includes('chave')) {
        setErro(`${msg} Clique em "Preencher manualmente" para continuar.`)
      } else {
        setErro(`Erro ao extrair: ${msg}`)
      }
      // Ainda abre o formulário manual para não bloquear o usuário
      setStep('manual')
    } finally {
      setExtraindo(false)
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setErro('')

    if (!formData.nome || !formData.nome.trim()) {
      setErro('Nome é obrigatório')
      return
    }

    if (!formData.email || !formData.email.trim()) {
      setErro('Email é obrigatório')
      return
    }

    try {
      const res = await fetch(`${API_URL}/api/clientes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.mensagem || data.erro || 'Erro ao criar cliente')
      }

      const novoCliente = data
      // O que a conta disse fica guardado no cliente (só os dados; o arquivo é
      // descartado). Se falhar, o cliente já existe: avisa e segue (dá para
      // anexar pela ficha).
      if (dadosConta && novoCliente?._id) {
        try {
          await anexarConta(novoCliente._id, dadosConta)
        } catch (errAnexo) {
          window.alert(`Cliente criado, mas os dados da conta não foram guardados: ${errAnexo.message}. Anexe pela ficha do cliente.`)
        }
      }
      onSalvo(novoCliente)
      onClose()
    } catch (err) {
      setErro(`Erro: ${err.message}`)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 overflow-y-auto">
      <Card className="w-full max-w-2xl my-4">
        <CardHeader className="flex items-center justify-between">
          <h3 className="font-semibold text-brand-ink">Novo Cliente</h3>
          <button onClick={onClose} className="text-brand-muted hover:text-brand-ink">
            <X size={18} />
          </button>
        </CardHeader>
        <CardBody>
          {step === 'upload' ? (
            <div className="space-y-4">
              <div>
                <p className="text-sm font-medium text-brand-ink mb-2">
                  Anexe a fatura de energia para extrair dados automaticamente:
                </p>
                <Dropzone
                  arquivo={arquivo}
                  nomeArquivo={arquivo?.name}
                  onArquivo={onArquivo}
                  onRemover={() => setArquivo(null)}
                />
              </div>

              {erro && (
                <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
                  {erro}
                </div>
              )}

              <div className="flex gap-3 pt-4">
                <Button onClick={onClose} variante="secundario" className="flex-1">
                  Cancelar
                </Button>
                <Button
                  onClick={() => setStep('manual')}
                  variante="secundario"
                  className="flex-1"
                >
                  Preencher manualmente
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4 max-h-96 overflow-y-auto">
              <h4 className="font-semibold text-brand-ink">Dados pessoais</h4>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  rotulo="Nome *"
                  value={formData.nome}
                  onChange={handleChange}
                  name="nome"
                  placeholder="Ex: João Silva"
                />
                <div>
                  <Input
                    rotulo="CPF/CNPJ"
                    value={formData.cpf_cnpj}
                    onChange={handleChange}
                    name="cpf_cnpj"
                  />
                  {cpfMascarado && !formData.cpf_cnpj && (
                    <p role="status" className="mt-1 text-xs text-amber-700">
                      A conta traz o CPF mascarado ({cpfMascarado}). Informe o documento completo.
                    </p>
                  )}
                </div>
                <Input
                  rotulo="Email *"
                  type="email"
                  value={formData.email}
                  onChange={handleChange}
                  name="email"
                  placeholder="Ex: joao@email.com"
                />
                <Input
                  rotulo="Telefone"
                  value={formData.telefone}
                  onChange={handleChange}
                  name="telefone"
                />
              </div>

              <h4 className="font-semibold text-brand-ink mt-4">Endereço</h4>
              <div className="space-y-2">
                <Input
                  rotulo="Endereço completo"
                  value={formData.endereco_completo}
                  onChange={handleChange}
                  name="endereco_completo"
                />
                <div className="grid grid-cols-3 gap-2">
                  <Input
                    rotulo="Bairro"
                    value={formData.bairro || ''}
                    onChange={handleChange}
                    name="bairro"
                  />
                  <Input
                    rotulo="CEP"
                    value={formData.cep}
                    onChange={handleChange}
                    name="cep"
                  />
                  <Input
                    rotulo="Cidade"
                    value={formData.cidade}
                    onChange={handleChange}
                    name="cidade"
                  />
                </div>
              </div>

              <h4 className="font-semibold text-brand-ink mt-4">Dados da conta de energia</h4>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  rotulo="Nº da unidade consumidora (antiga conta contrato)"
                  value={formData.numero_cliente}
                  onChange={handleChange}
                  name="numero_cliente"
                />
                <Input
                  rotulo="Distribuidora"
                  value={formData.distribuidora}
                  onChange={handleChange}
                  name="distribuidora"
                />
                <Input
                  rotulo="Classificação (B1, B2, B3...)"
                  value={formData.classificacao}
                  onChange={handleChange}
                  name="classificacao"
                  placeholder="Ex: B1"
                />
                <Input
                  rotulo="Subgrupo"
                  value={formData.subgrupo}
                  onChange={handleChange}
                  name="subgrupo"
                  placeholder="Ex: Residencial"
                />
                <Input
                  rotulo="Tipo de ligação"
                  value={formData.tipo_ligacao}
                  onChange={handleChange}
                  name="tipo_ligacao"
                  placeholder="Ex: Monofásico 220V"
                />
                <Input
                  rotulo="Tarifa (R$/kWh)"
                  type="number"
                  value={formData.valor_kwh}
                  onChange={handleChange}
                  name="valor_kwh"
                  placeholder="Ex: 0.85"
                />
                <Input
                  rotulo="Consumo médio (kWh)"
                  type="number"
                  value={formData.consumo_kwh}
                  onChange={handleChange}
                  name="consumo_kwh"
                />
                {/* FEATURE-006: disponibilidade elétrica da UC (Memorial Descritivo EV) */}
                <Input
                  rotulo="Carga instalada (kW)"
                  type="number"
                  value={formData.carga_instalada_kw}
                  onChange={handleChange}
                  name="carga_instalada_kw"
                  placeholder="Fornecida pela concessionária"
                />
                <Input
                  rotulo="Disjuntor geral do imóvel (A)"
                  type="number"
                  value={formData.disjuntor_geral_a}
                  onChange={handleChange}
                  name="disjuntor_geral_a"
                  placeholder="Ex: 63"
                />
              </div>

              {erro && (
                <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
                  {erro}
                </div>
              )}

              <div className="flex gap-3 pt-4">
                <Button onClick={onClose} variante="secundario" className="flex-1">
                  Cancelar
                </Button>
                <Button type="submit" className="flex-1">
                  Criar cliente
                </Button>
              </div>
            </form>
          )}
        </CardBody>
      </Card>
    </div>
  )
}

// BUG-018 — form ÚNICO de cliente: mesmo componente usado no Cadastro e na Edição.
// Elimina a divergência "cadastro completo → edição simplificada" (todos os campos do
// modelo Cliente são editáveis nos dois fluxos, sem duplicar a lista de campos).
function CamposCliente({ formData, handleChange }) {
  const f = formData
  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <Input rotulo="Nome *" name="nome" value={f.nome || ''} onChange={handleChange} placeholder="Ex: João Silva" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-brand-ink">Tipo</label>
          <select
            name="tipo"
            value={f.tipo || 'Pessoa Física'}
            onChange={handleChange}
            className="w-full px-3 py-2 text-sm border border-brand-muted rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-forest"
          >
            <option>Pessoa Física</option>
            <option>Pessoa Jurídica</option>
          </select>
        </div>
        <Input rotulo="CPF/CNPJ" name="cpf_cnpj" value={f.cpf_cnpj || ''} onChange={handleChange} placeholder="Ex: 000.000.000-00" />
        <Input rotulo="Email *" type="email" name="email" value={f.email || ''} onChange={handleChange} placeholder="Ex: joao@email.com" />
        <Input rotulo="Telefone" name="telefone" value={f.telefone || ''} onChange={handleChange} placeholder="Ex: (11) 99999-0000" />
      </div>

      <p className="text-xs font-bold uppercase tracking-wide text-brand-muted pt-1">Endereço</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <Input rotulo="Endereço (logradouro e número)" name="endereco_completo" value={f.endereco_completo || ''} onChange={handleChange} placeholder="Rua, número, complemento" />
        </div>
        <Input rotulo="Bairro" name="bairro" value={f.bairro || ''} onChange={handleChange} placeholder="Ex: Petrópolis" />
        <Input rotulo="Cidade" name="cidade" value={f.cidade || ''} onChange={handleChange} placeholder="Ex: Natal" />
        <Input rotulo="Estado (UF)" name="estado" value={f.estado || ''} onChange={handleChange} placeholder="Ex: RN" />
        <Input rotulo="CEP" name="cep" value={f.cep || ''} onChange={handleChange} placeholder="Ex: 59000-000" />
      </div>

      <p className="text-xs font-bold uppercase tracking-wide text-brand-muted pt-1">Concessionária</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input rotulo="Distribuidora" name="distribuidora" value={f.distribuidora || ''} onChange={handleChange} placeholder="Ex: Cosern" />
        <Input rotulo="Nº da unidade consumidora (antiga conta contrato)" name="numero_cliente" value={f.numero_cliente || ''} onChange={handleChange} />
        <Input rotulo="Código de instalação (legado)" name="codigo_instalacao" value={f.codigo_instalacao || ''} onChange={handleChange} />
        <Input rotulo="Classificação (Classe)" name="classificacao" value={f.classificacao || ''} onChange={handleChange} placeholder="Ex: B1" />
        <Input rotulo="Subgrupo (Grupo)" name="subgrupo" value={f.subgrupo || ''} onChange={handleChange} placeholder="Ex: Residencial" />
        <Input rotulo="Tipo de ligação" name="tipo_ligacao" value={f.tipo_ligacao || ''} onChange={handleChange} placeholder="Ex: Trifásica" />
        {/* FEATURE-006: disponibilidade elétrica da UC (Memorial Descritivo EV) */}
        <Input rotulo="Carga instalada (kW)" type="number" name="carga_instalada_kw" value={f.carga_instalada_kw ?? ''} onChange={handleChange} placeholder="Fornecida pela concessionária" />
        <Input rotulo="Disjuntor geral do imóvel (A)" type="number" name="disjuntor_geral_a" value={f.disjuntor_geral_a ?? ''} onChange={handleChange} placeholder="Ex: 63" />
      </div>
    </>
  )
}

function ModalEditarCliente({ cliente, onClose, onSalvo }) {
  const [formData, setFormData] = useState(cliente || {
    nome: '',
    email: '',
    telefone: '',
    cpf_cnpj: '',
  })
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')

  function handleChange(e) {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setCarregando(true)
    setErro('')

    if (!formData.nome) {
      setErro('Nome é obrigatório')
      setCarregando(false)
      return
    }

    try {
      const res = await fetch(`${API_URL}/api/clientes/${cliente._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })

      if (!res.ok) throw new Error('Erro ao atualizar')

      const clienteAtualizado = await res.json()
      onSalvo(clienteAtualizado)
      onClose()
    } catch (err) {
      setErro(`Erro: ${err.message}`)
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-2xl max-h-[90vh] flex flex-col">
        <CardHeader className="flex items-center justify-between">
          <h3 className="font-semibold text-brand-ink">Editar Cliente</h3>
          <button onClick={onClose} className="text-brand-muted hover:text-brand-ink">
            <X size={18} />
          </button>
        </CardHeader>
        <CardBody className="overflow-y-auto">
          <form onSubmit={handleSubmit} className="space-y-4">
            <CamposCliente formData={formData} handleChange={handleChange} />

            {erro && (
              <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
                {erro}
              </div>
            )}

            <div className="flex gap-3 pt-4">
              <Button onClick={onClose} variante="secundario" className="flex-1">
                Cancelar
              </Button>
              <Button type="submit" disabled={carregando} className="flex-1">
                {carregando ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  )
}

function ModalNovoClienteAntigo({ onClose, onSalvo }) {
  const [formData, setFormData] = useState({
    nome: '',
    email: '',
    telefone: '',
    cidade: '',
    tipo: 'Pessoa Física',
    cpf_cnpj: '',
  })
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')

  function handleChange(e) {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setCarregando(true)
    setErro('')

    if (!formData.nome) {
      setErro('Nome é obrigatório')
      setCarregando(false)
      return
    }

    try {
      const res = await fetch(`${API_URL}/api/clientes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })

      if (!res.ok) {
        throw new Error('Erro ao criar cliente')
      }

      const novoCliente = await res.json()
      onSalvo(novoCliente)
      onClose()
    } catch (err) {
      setErro(`Erro: ${err.message}`)
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-2xl max-h-[90vh] flex flex-col">
        <CardHeader className="flex items-center justify-between">
          <h3 className="font-semibold text-brand-ink">Novo Cliente</h3>
          <button onClick={onClose} className="text-brand-muted hover:text-brand-ink">
            <X size={18} />
          </button>
        </CardHeader>
        <CardBody className="overflow-y-auto">
          <form onSubmit={handleSubmit} className="space-y-4">
            <CamposCliente formData={formData} handleChange={handleChange} />

            {erro && (
              <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
                {erro}
              </div>
            )}

            <div className="flex gap-3 pt-4">
              <Button onClick={onClose} variante="secundario" className="flex-1">
                Cancelar
              </Button>
              <Button type="submit" disabled={carregando} className="flex-1">
                {carregando ? 'Salvando...' : 'Salvar Cliente'}
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  )
}

function TelaDetalhes({ cliente, onVoltar }) {
  const navigate = useNavigate()

  // Ir para gerenciamento em vez de tela de detalhes aqui
  React.useEffect(() => {
    navigate(`/clientes/${cliente._id}`)
  }, [cliente._id, navigate])

  return null
  const [projetosFV, setProjetosFV] = useState([])
  const [projetosEV, setProjetosEV] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  useEffect(() => {
    async function carregarProjetos() {
      try {
        setCarregando(true)
        setErro('')
        const [resFV, resEV] = await Promise.all([
          fetch(`${API_URL}/api/projetos-fv/cliente/${cliente._id}`),
          fetch(`${API_URL}/api/projetos-ev/cliente/${cliente._id}`),
        ])
        const dataFV = await resFV.json()
        const dataEV = await resEV.json()
        setProjetosFV(dataFV || [])
        setProjetosEV(dataEV || [])
      } catch (err) {
        console.error('Erro ao carregar projetos:', err)
        setErro('Erro ao carregar projetos')
      } finally {
        setCarregando(false)
      }
    }
    carregarProjetos()
  }, [cliente._id])

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button onClick={onVoltar} className="p-2 rounded-lg hover:bg-brand-subtle text-brand-muted transition-colors">
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">{cliente.nome}</h1>
          <p className="text-sm text-brand-muted mt-0.5">{cliente.tipo}</p>
        </div>
      </div>

      <Card>
        <CardHeader><h2 className="font-semibold text-brand-ink">Informações</h2></CardHeader>
        <CardBody>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-brand-muted font-semibold mb-1">Email</p>
              <p className="text-sm flex items-center gap-1.5"><Mail size={14} />{cliente.email}</p>
            </div>
            <div>
              <p className="text-xs text-brand-muted font-semibold mb-1">Telefone</p>
              <p className="text-sm flex items-center gap-1.5"><Phone size={14} />{cliente.telefone}</p>
            </div>
            <div className="col-span-2">
              <p className="text-xs text-brand-muted font-semibold mb-1">Cidade</p>
              <p className="text-sm flex items-center gap-1.5"><MapPin size={14} />{cliente.cidade}</p>
            </div>
          </div>
        </CardBody>
      </Card>

      {erro && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          {erro}
        </div>
      )}

      <div className="grid grid-cols-2 gap-5">
        <Card>
          <CardHeader className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sun size={18} className="text-amber-500" />
              <h2 className="font-semibold text-brand-ink">Projetos FV</h2>
            </div>
            <Button icone={Plus} tamanho="sm" variante="primario" onClick={() => navigate('/fv/projetos')}>Novo</Button>
          </CardHeader>
          <CardBody>
            {carregando ? (
              <p className="text-sm text-brand-muted">Carregando...</p>
            ) : projetosFV.length === 0 ? (
              <p className="text-sm text-brand-muted">Nenhum projeto FV</p>
            ) : (
              <div className="space-y-2">
                {projetosFV.map((p) => (
                  <button key={p._id} onClick={() => navigate(`/fv/projetos/${p._id}`)} className="w-full text-left p-3 bg-amber-50 rounded-lg border border-amber-200 hover:bg-amber-100 transition-colors">
                    <p className="font-medium text-brand-ink">{p.nome}</p>
                    <p className="text-xs text-brand-muted mt-1">{p.potenciaKwp} kWp · {p.status}</p>
                  </button>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap size={18} className="text-blue-500" />
              <h2 className="font-semibold text-brand-ink">Projetos EV</h2>
            </div>
            <Button icone={Plus} tamanho="sm" variante="primario">Novo</Button>
          </CardHeader>
          <CardBody>
            {carregando ? (
              <p className="text-sm text-brand-muted">Carregando...</p>
            ) : projetosEV.length === 0 ? (
              <p className="text-sm text-brand-muted">Nenhum projeto EV</p>
            ) : (
              <div className="space-y-2">
                {projetosEV.map((p) => (
                  <div key={p._id} className="p-3 bg-blue-50 rounded-lg border border-blue-200">
                    <p className="font-medium text-brand-ink">{p.nome}</p>
                    <p className="text-xs text-brand-muted mt-1">{p.potenciaKw} kW · {p.status}</p>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  )
}

export default function Clientes() {
  const navigate = useNavigate()
  const [clienteSelecionado, setClienteSelecionado] = useState(null)
  const [clienteParaEditar, setClienteParaEditar] = useState(null)
  const [clienteParaDeletar, setClienteParaDeletar] = useState(null)
  const [clientes, setClientes] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [modalAberto, setModalAberto] = useState(false)
  const [filtro, setFiltro] = useState('')

  useEffect(() => {
    carregarClientes()
  }, [])

  async function carregarClientes() {
    setCarregando(true)
    setErro('')
    try {
      const res = await fetch(`${API_URL}/api/clientes`)
      if (!res.ok) {
        throw new Error('Erro ao carregar clientes')
      }
      const dados = await res.json()
      setClientes(Array.isArray(dados) ? dados : [])
    } catch (err) {
      console.error('Erro:', err)
      setErro(`Erro ao carregar clientes: ${err.message}`)
      setClientes([])
    } finally {
      setCarregando(false)
    }
  }

  function handleNovoClienteSalvo(novoCliente) {
    setClientes(prev => [...prev, novoCliente])
    navigate(`/clientes/${novoCliente._id}`)
  }

  function handleClienteEditado(clienteAtualizado) {
    setClientes(prev => prev.map(c => c._id === clienteAtualizado._id ? clienteAtualizado : c))
    setClienteParaEditar(null)
  }

  async function handleDeleteCliente(clienteId) {
    setCarregando(true)
    setErro('')
    try {
      const res = await fetch(`${API_URL}/api/clientes/${clienteId}`, {
        method: 'DELETE',
      })

      if (!res.ok) {
        throw new Error('Erro ao deletar cliente')
      }

      // Remove o cliente da lista
      setClientes(prev => prev.filter(c => c._id !== clienteId))
      setClienteParaDeletar(null)
    } catch (err) {
      setErro(`Erro ao deletar: ${err.message}`)
    } finally {
      setCarregando(false)
    }
  }

  const clientesFiltrados = clientes.filter(c =>
    c.nome.toLowerCase().includes(filtro.toLowerCase()) ||
    c.email.toLowerCase().includes(filtro.toLowerCase()) ||
    c.cidade.toLowerCase().includes(filtro.toLowerCase())
  )

  if (clienteSelecionado) {
    return <TelaDetalhes cliente={clienteSelecionado} onVoltar={() => setClienteSelecionado(null)} />
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <Input
          icone={Search}
          placeholder="Buscar cliente..."
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          className="sm:w-72"
        />
        <Button icone={Plus} onClick={() => setModalAberto(true)}>Novo Cliente</Button>
      </div>

      {erro && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          {erro}
          <button onClick={carregarClientes} className="ml-4 font-semibold hover:underline">
            Tentar novamente
          </button>
        </div>
      )}

      <Card>
        <CardHeader>
          <h2 className="font-semibold text-brand-ink">
            Clientes <span className="text-brand-muted font-normal text-sm ml-1">({clientesFiltrados.length})</span>
          </h2>
        </CardHeader>
        <CardBody className="p-0">
          {carregando ? (
            <div className="p-8 text-center text-brand-muted">Carregando clientes...</div>
          ) : clientesFiltrados.length === 0 ? (
            <div className="p-8 text-center text-brand-muted">
              {clientes.length === 0 ? 'Nenhum cliente cadastrado' : 'Nenhum cliente encontrado'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-brand-line">
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider">Nome</th>
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider hidden md:table-cell">Contato</th>
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider hidden lg:table-cell">Cidade</th>
                    <th className="text-left px-6 py-3 text-xs font-semibold text-brand-muted uppercase tracking-wider">Tipo</th>
                    <th className="px-6 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {clientesFiltrados.map((c) => (
                    <tr key={c._id} className="hover:bg-brand-cream transition-colors">
                      <td className="px-6 py-4 font-medium text-brand-ink">{c.nome}</td>
                      <td className="px-6 py-4 hidden md:table-cell">
                        <div className="flex flex-col gap-1 text-brand-muted">
                          <span className="flex items-center gap-1.5"><Mail size={12} />{c.email}</span>
                          <span className="flex items-center gap-1.5"><Phone size={12} />{c.telefone}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-brand-muted hidden lg:table-cell">
                        <span className="flex items-center gap-1.5"><MapPin size={12} />{c.cidade}</span>
                      </td>
                      <td className="px-6 py-4">
                        <Badge cor={c.tipo === 'Pessoa Física' ? 'azul' : 'laranja'}>{c.tipo}</Badge>
                      </td>
                      <td className="px-6 py-4 text-right flex gap-2 justify-end">
                        <Button variante="fantasma" tamanho="sm" icone={Edit2} onClick={() => setClienteParaEditar(c)} />
                        <Button variante="fantasma" tamanho="sm" icone={Trash2} onClick={() => setClienteParaDeletar(c)} />
                        <Button variante="fantasma" tamanho="sm" onClick={() => setClienteSelecionado(c)}>Ver</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {modalAberto && (
        <ModalNovoClienteComPDF
          onClose={() => setModalAberto(false)}
          onSalvo={handleNovoClienteSalvo}
        />
      )}

      {clienteParaEditar && (
        <ModalEditarCliente
          cliente={clienteParaEditar}
          onClose={() => setClienteParaEditar(null)}
          onSalvo={handleClienteEditado}
        />
      )}

      {clienteParaDeletar && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="w-full max-w-md">
            <CardHeader className="flex items-center justify-between">
              <h3 className="font-semibold text-brand-ink">Confirmar Exclusão</h3>
              <button onClick={() => setClienteParaDeletar(null)} className="text-brand-muted hover:text-brand-ink">
                <X size={18} />
              </button>
            </CardHeader>
            <CardBody>
              <div className="space-y-4">
                <p className="text-sm text-brand-muted">
                  Tem certeza que deseja deletar o cliente <span className="font-semibold text-brand-ink">{clienteParaDeletar.nome}</span>?
                </p>
                <p className="text-xs text-brand-muted">
                  Esta ação não pode ser desfeita.
                </p>
                <div className="flex gap-3 pt-4">
                  <Button onClick={() => setClienteParaDeletar(null)} variante="secundario" className="flex-1">
                    Cancelar
                  </Button>
                  <Button
                    onClick={() => handleDeleteCliente(clienteParaDeletar._id)}
                    disabled={carregando}
                    className="flex-1 bg-red-500 hover:bg-red-600 text-white"
                  >
                    {carregando ? 'Deletando...' : 'Deletar'}
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  )
}
