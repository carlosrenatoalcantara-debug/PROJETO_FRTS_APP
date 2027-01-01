import { useState, useRef } from 'react'
import { X, Upload, CheckCircle, AlertCircle, Loader, FileText, Plus } from 'lucide-react'
import Button from '../ui/Button'
import Card from '../ui/Card'
import CamposAgrupados from './CamposAgrupados'
import BuscaWebFicha from './BuscaWebFicha'
import PainelFichaFabricante from './PainelFichaFabricante'
import FichaAproximada from './FichaAproximada'
import PdfNoOneDrive from './PdfNoOneDrive'
import CertificadosEquipamento from './CertificadosEquipamento'
import { aplicarFicha } from './fichaFabricante'
import { aplicarCampo, classificarCampos, errosDeCampos } from '@fortesolar/fv-shared/ai/campos-equipamento'
import { cadastrosDaLeitura, motivoDaFalha } from '../../utils/leituraFicha'

/** Garantias do módulo vivem no TOPO do documento, não em `especificacoes`. */
const GARANTIA = { garantia_produto_anos: 'garantia_produto', garantia_performance_anos: 'garantia_performance' }

const API_URL = '' /* URL relativa forçada — Vercel proxy → Railway */

// ── Utilitários ───────────────────────────────────────────────────────────────

function statusIcon(item) {
  const s = typeof item === 'string' ? item : item?.status
  if (s === 'pendente')    return <FileText size={16} className="text-slate-400" />
  if (s === 'processando') return <Loader size={16} className="text-blue-500 animate-spin" />
  if (s === 'salvo')       return item?.aviso
    ? <AlertCircle size={16} className="text-amber-500" />
    : <CheckCircle size={16} className="text-emerald-500" />
  if (s === 'erro')        return <AlertCircle size={16} className="text-red-500" />
  return null
}

function statusLabel(item) {
  if (item.status === 'pendente')    return <span className="text-xs text-slate-400">Aguardando…</span>
  if (item.status === 'processando') return <span className="text-xs text-blue-600">Lendo datasheet…</span>
  if (item.status === 'salvo') {
    const n = item.modulosSalvos    || 0
    const u = item.modulosAtualizados || 0
    const aviso = item.aviso
    const partes = []
    if (n > 0) partes.push(`${n} cadastrado${n > 1 ? 's' : ''}`)
    if (u > 0) partes.push(`${u} atualizado${u > 1 ? 's' : ''}`)
    if (!partes.length) return <span className="text-xs text-slate-500">Sem alterações</span>
    return (
      <span className={`text-xs ${aviso ? 'text-amber-600' : 'text-emerald-700'}`}>
        {partes.join(' · ')}{aviso && ' ⚠ verifique os dados'}
      </span>
    )
  }
  if (item.status === 'erro') return <span className="text-xs text-red-600 truncate">{item.erro}</span>
  return null
}

// ── Componente principal ──────────────────────────────────────────────────────

export default function ModalNovoModulo({ modulo, onClose, onSalvar, onMudou }) {
  const [modo, setModo] = useState('lote')          // 'lote' | 'manual'
  const [arrastando, setArrastando] = useState(false)
  const [fila, setFila] = useState([])              // itens da fila de processamento
  const [processando, setProcessando] = useState(false)
  const [concluido, setConcluido] = useState(false)
  const inputRef = useRef(null)

  // ── Modo manual ─────────────────────────────────────────────────────────────
  // AE na edição: o que a ficha do fabricante trouxe e o operador aceitou (vai no Salvar).
  const [fonteFicha, setFonteFicha] = useState({})
  const [fichaNova, setFichaNova] = useState(null)
  const [avisoFicha, setAvisoFicha] = useState(null)
  const [formData, setFormData] = useState(
    modulo || {
      tipo: 'modulo',
      fabricante: '',
      modelo: '',
      especificacoes: {},
      preco_sugerido: 0,
      garantia_produto: { value: null, unit: 'anos' },
    }
  )

  // ── Fila de arquivos ─────────────────────────────────────────────────────────

  function criarItens(files) {
    return Array.from(files)
      .filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
      .map((file, i) => ({
        id: Date.now() + i,
        file,
        nome: file.name,
        status: 'pendente',
        dados: null,
        variantes: null,
        modulosSalvos: 0,
        erro: null,
      }))
  }

  function adicionarArquivos(files) {
    const novos = criarItens(files)
    if (!novos.length) return
    setFila(prev => [...prev, ...novos])
    setConcluido(false)
  }

  function adicionarBusca(busca) {
    setFila(prev => [...prev, {
      id: Date.now(), busca, nome: `${busca.fabricante ? busca.fabricante + ' ' : ''}${busca.modelo} (busca na web)`,
      status: 'pendente', dados: null, variantes: null, modulosSalvos: 0, erro: null,
    }])
    setConcluido(false)
  }

  function removerItem(id) {
    setFila(prev => prev.filter(i => i.id !== id))
  }

  function atualizarItem(id, patch) {
    setFila(prev => prev.map(i => i.id === id ? { ...i, ...patch } : i))
  }

  // ── Extrai + salva um arquivo ─────────────────────────────────────────────────

  async function processarItem(item) {
    atualizarItem(item.id, { status: 'processando' })

    try {
      // 1. Leitura pelo LEITOR ÚNICO (PDF enviado) ou busca na web (sem PDF)
      let res
      if (item.busca) {
        res = await fetch(`${API_URL}/api/datasheet/buscar-na-web`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...item.busca, tipo: 'modulo' }),
        })
      } else {
        const fd = new FormData()
        fd.append('pdf', item.file)
        res = await fetch(`${API_URL}/api/datasheet/extrair-multi?tipo=modulo`, { method: 'POST', body: fd })
      }
      const texto = await res.text()
      let json
      try { json = JSON.parse(texto) } catch {
        throw new Error(`Servidor retornou status ${res.status}`)
      }
      const { cadastros, erro, aviso } = cadastrosDaLeitura(json, 'modulo')
      if (!cadastros.length) throw new Error(erro || motivoDaFalha(json, res.status))

      // 2. Persistência: cria novo ou completa existente (dado novo só preenche, nunca apaga)
      const salvarModulo = async (payload) => {
        const params = new URLSearchParams({
          fabricante: payload.fabricante,
          modelo:     payload.modelo,
          tipo:       'modulo',
          potenciaW:  payload.especificacoes.potencia_wp ?? '',
        })
        const dup = await fetch(`${API_URL}/api/datasheet/verificar-duplicata?${params}`)
        const dupJson = await dup.json()

        if (dupJson.duplicata && dupJson.equipamento) {
          const existente = dupJson.equipamento
          const updatePayload = {
            fabricante: payload.fabricante,
            modelo:     payload.modelo,
            especificacoes: { ...existente.especificacoes, ...payload.especificacoes },
            ...(payload.garantia_produto     ? { garantia_produto:    payload.garantia_produto    } : {}),
            ...(payload.garantia_performance ? { garantia_performance: payload.garantia_performance } : {}),
            ...(payload.datasheet_url && !existente.datasheet_url ? { datasheet_url: payload.datasheet_url } : {}),
          }
          const r = await fetch(`${API_URL}/api/equipamentos/${existente._id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updatePayload),
          })
          if (!r.ok) throw new Error((await r.json().catch(() => null))?.erro || 'Erro ao atualizar no banco')
          return 'atualizado'
        }

        const r = await fetch(`${API_URL}/api/equipamentos`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.erro || 'Erro ao salvar no banco')
        return 'criado'
      }

      let modulosSalvos = 0
      let modulosAtualizados = 0
      for (const c of cadastros) {
        const r = await salvarModulo(c)
        if (r === 'criado') modulosSalvos++
        if (r === 'atualizado') modulosAtualizados++
      }

      atualizarItem(item.id, { status: 'salvo', dados: cadastros[0], variantes: cadastros.length > 1 ? cadastros : null, modulosSalvos, modulosAtualizados, aviso })
    } catch (err) {
      console.error('Erro no item', item.nome, err)
      atualizarItem(item.id, { status: 'erro', erro: err.message })
    }
  }

  // ── Processa a fila toda sequencialmente ──────────────────────────────────────

  async function processarFila() {
    setProcessando(true)
    setConcluido(false)

    const pendentes = fila.filter(i => i.status === 'pendente' || i.status === 'erro')
    for (const item of pendentes) {
      await processarItem(item)
    }

    setProcessando(false)
    setConcluido(true)
    onSalvar()
  }

  // ── Drag & Drop ──────────────────────────────────────────────────────────────

  function handleDragOver(e)  { e.preventDefault(); setArrastando(true) }
  function handleDragLeave(e) { e.preventDefault(); setArrastando(false) }
  function handleDrop(e) {
    e.preventDefault()
    setArrastando(false)
    adicionarArquivos(e.dataTransfer.files)
  }

  const camposManual = classificarCampos('modulo', {
    ...(formData.especificacoes || {}),
    garantia_produto_anos: formData.garantia_produto?.value ?? formData.especificacoes?.garantia_produto_anos,
    garantia_performance_anos: formData.garantia_performance?.value ?? formData.especificacoes?.garantia_performance_anos,
  })

  function mudarCampo(campo, valor) {
    const topo = GARANTIA[campo.key]
    setFormData((f) => (topo
      ? { ...f, [topo]: { value: valor === '' ? null : valor, unit: 'anos' },
        especificacoes: aplicarCampo(f.especificacoes, campo, '') }
      : { ...f, especificacoes: aplicarCampo(f.especificacoes, campo, valor) }))
  }

  // ── Modo manual salvar ────────────────────────────────────────────────────────

  async function handleSalvarManual() {
    if (!formData.fabricante || !formData.modelo) {
      alert('Preencha fabricante e modelo')
      return
    }
    const invalidos = errosDeCampos(camposManual)
    if (invalidos.length) { alert(invalidos.join(' ')); return }
    try {
      const url = modulo ? `${API_URL}/api/equipamentos/${modulo._id}` : `${API_URL}/api/equipamentos`
      const { fonte_dados: _fd, ficha_fabricante: _ff, ...resto } = formData
      const corpo = modulo ? { ...resto } : formData
      if (modulo && Object.keys(fonteFicha).length) corpo.fonte_dados = fonteFicha
      if (modulo && fichaNova) corpo.ficha_fabricante = fichaNova
      const res = await fetch(url, {
        method: modulo ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      })
      if (res.ok) { onSalvar(); onClose() }
      else alert((await res.json().catch(() => null))?.erro || 'Erro ao salvar módulo')
    } catch { alert('Erro ao salvar módulo') }
  }

  // ── Sumário ──────────────────────────────────────────────────────────────────

  const totalSalvos      = fila.reduce((s, i) => s + (i.modulosSalvos     || 0), 0)
  const totalAtualizados = fila.reduce((s, i) => s + (i.modulosAtualizados || 0), 0)
  const totalErros    = fila.filter(i => i.status === 'erro').length
  const totalPendente = fila.filter(i => i.status === 'pendente').length
  const podeProcesar  = !processando && totalPendente > 0
  const avisos        = [...new Set(fila.filter(i => i.aviso).map(i => i.aviso))]
  const temAvisoIA    = avisos.length > 0

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-2xl max-h-[92vh] flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b shrink-0">
          <h2 className="text-xl font-bold text-slate-900">
            {modulo ? 'Editar Módulo' : 'Novo Módulo'}
          </h2>
          <button onClick={onClose} className="p-1 hover:bg-slate-100 rounded">
            <X size={20} />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-6 space-y-5">

          {/* Banner: aviso real do servidor */}
          {temAvisoIA && (
            <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-800">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
              <div className="space-y-0.5">
                {avisos.map((a, i) => <p key={i}>{a}</p>)}
                <p className="text-amber-600 text-xs mt-1">Confirme os dados técnicos antes de usar em projetos.</p>
              </div>
            </div>
          )}

          {/* Abas */}
          {!modulo && (
            <div className="flex gap-2">
              <Button
                onClick={() => setModo('lote')}
                variante={modo === 'lote' ? 'primario' : 'secundario'}
                className="flex items-center gap-2"
              >
                <Upload size={15} /> Upload de Datasheets
              </Button>
              <Button
                onClick={() => setModo('manual')}
                variante={modo === 'manual' ? 'primario' : 'secundario'}
              >
                Preencher Manualmente
              </Button>
            </div>
          )}

          {/* ── MODO LOTE ── */}
          {(modo === 'lote' || modulo) && !modulo && (
            <div className="space-y-4">

              {/* Zona de drop */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => !processando && inputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-all select-none ${
                  arrastando
                    ? 'border-emerald-500 bg-emerald-50 scale-[1.02]'
                    : 'border-blue-300 hover:border-blue-500 hover:bg-blue-50'
                } ${processando ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''}`}
              >
                <div className={`flex justify-center mb-3`}>
                  <div className={`p-4 rounded-full ${arrastando ? 'bg-emerald-100' : 'bg-blue-100'}`}>
                    <Upload size={36} className={arrastando ? 'text-emerald-600' : 'text-blue-600'} />
                  </div>
                </div>
                <p className="font-semibold text-blue-700 mb-1">
                  {arrastando ? 'Solte os PDFs aqui' : 'Arraste um ou mais datasheets PDF'}
                </p>
                <p className="text-sm text-slate-500">ou clique para selecionar</p>
                <p className="text-xs text-slate-400 mt-2">Aceita múltiplos arquivos de uma vez</p>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".pdf"
                  multiple
                  className="hidden"
                  onChange={e => { adicionarArquivos(e.target.files); e.target.value = '' }}
                  disabled={processando}
                />
              </div>

              <BuscaWebFicha onAdicionar={adicionarBusca} desabilitado={processando} />

              {/* Fila de arquivos */}
              {fila.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2 flex items-center justify-between border-b">
                    <span className="text-sm font-semibold text-slate-700">
                      {fila.length} arquivo{fila.length > 1 ? 's' : ''} na fila
                    </span>
                    {!processando && (
                      <button
                        onClick={() => setFila([])}
                        className="text-xs text-slate-400 hover:text-red-500 transition-colors"
                      >
                        Limpar tudo
                      </button>
                    )}
                  </div>

                  <ul className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                    {fila.map(item => (
                      <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                        <div className="shrink-0">{statusIcon(item)}</div>

                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-slate-800 truncate">{item.nome}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            {statusLabel(item)}
                            {item.variantes && (
                              <span className="text-xs text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">
                                {item.variantes.length} variantes
                              </span>
                            )}
                          </div>
                        </div>

                        {item.status !== 'processando' && (
                          <button
                            onClick={() => removerItem(item.id)}
                            className="shrink-0 text-slate-300 hover:text-red-400 transition-colors"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Sumário pós-processamento */}
              {concluido && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm space-y-1">
                  <p className="font-semibold text-emerald-800">Processamento concluído</p>
                  {totalSalvos > 0 && (
                    <p className="text-emerald-700">✓ {totalSalvos} módulo{totalSalvos !== 1 ? 's' : ''} cadastrado{totalSalvos !== 1 ? 's' : ''}</p>
                  )}
                  {totalAtualizados > 0 && (
                    <p className="text-blue-700">↻ {totalAtualizados} módulo{totalAtualizados !== 1 ? 's' : ''} atualizado{totalAtualizados !== 1 ? 's' : ''} com novos dados</p>
                  )}
                  {totalErros > 0 && (
                    <p className="text-amber-700">✗ {totalErros} arquivo{totalErros > 1 ? 's' : ''} com erro — verifique e tente novamente.</p>
                  )}
                </div>
              )}

            </div>
          )}

          {/* ── MODO MANUAL ── */}
          {modulo?._id && (
            <div className="space-y-2">
              <FichaAproximada equipamento={modulo} />
              <PainelFichaFabricante equipamentoId={modulo._id} tipo="modulo" especAtual={formData.especificacoes || {}}
                aoAplicar={(linhas, meta) => {
                  const r = aplicarFicha(formData.especificacoes || {}, linhas, meta)
                  setFormData((f) => ({ ...f, especificacoes: r.especificacoes }))
                  setFonteFicha((x) => ({ ...x, ...r.fonte }))
                  if (meta.ficha) setFichaNova(meta.ficha)
                  setAvisoFicha(`${r.aplicados} campo(s) da ficha aplicados${meta.ficha ? ' e a ficha em texto será guardada' : ''}. Confira e clique em Salvar.`)
                }} />
              {avisoFicha && <p role="status" className="text-sm text-emerald-700">{avisoFicha}</p>}
              <PdfNoOneDrive fichaPdf={modulo?.ficha_pdf} />
              <CertificadosEquipamento equipamento={modulo} onMudou={onMudou} />
            </div>
          )}

          {(modo === 'manual' || modulo) && (
            <div className="grid grid-cols-2 gap-4">
              <input
                type="text"
                placeholder="Fabricante"
                value={formData.fabricante}
                onChange={e => setFormData({ ...formData, fabricante: e.target.value })}
                className="px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="text"
                placeholder="Modelo"
                value={formData.modelo}
                onChange={e => setFormData({ ...formData, modelo: e.target.value })}
                className="px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="number"
                placeholder="Preço (R$)"
                aria-label="Preço (R$)"
                value={formData.preco_sugerido ?? ''}
                onChange={e => setFormData({ ...formData, preco_sugerido: e.target.value === '' ? 0 : Number(e.target.value) })}
                className="px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="col-span-2 space-y-4">
                <CamposAgrupados tipo="modulo" campos={camposManual} aoMudar={mudarCampo} />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex gap-2 justify-between items-center p-6 border-t shrink-0">
          <Button onClick={onClose} variante="secundario">
            {concluido ? 'Fechar' : 'Cancelar'}
          </Button>

          {modo === 'lote' && !modulo && (
            <div className="flex items-center gap-3">
              {processando && (
                <span className="text-sm text-slate-500 flex items-center gap-1.5">
                  <Loader size={14} className="animate-spin" />
                  Processando…
                </span>
              )}
              <Button
                onClick={processarFila}
                disabled={!podeProcesar}
                className="flex items-center gap-2"
              >
                <Plus size={15} />
                {totalPendente > 0
                  ? `Cadastrar ${totalPendente} datasheet${totalPendente > 1 ? 's' : ''}`
                  : 'Cadastrar'}
              </Button>
            </div>
          )}

          {(modo === 'manual' || modulo) && (
            <Button onClick={handleSalvarManual}>
              Salvar
            </Button>
          )}
        </div>

      </Card>
    </div>
  )
}
