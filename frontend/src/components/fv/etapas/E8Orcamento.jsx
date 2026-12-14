import { useState, useMemo, useCallback } from 'react'
import { Download, Save, CheckCircle, XCircle, Sun, Zap, Layers, BarChart2, ArrowRight, Cloud, FileText, GitBranch, MessageCircle, Mail, Copy, Package, Plus, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useProjetoFV } from '../../../contexts/ProjetoFVContext'
import { useEmpresa }   from '../../../contexts/EmpresaContext'
import Button from '../../ui/Button'
import Badge from '../../ui/Badge'
import { gerarPdfOrcamento } from '../../../utils/gerarPdfOrcamento'
// Portados de NovaProposta.jsx (consolidação do fluxo FV oficial)
import { gerarUnifilarSVG, baixarUnifilarSVG } from '../../../utils/gerarUnifilarSVG'
import { gerarPropostaPDF, abrirOuBaixarProposta } from '../../../utils/gerarPropostaPDF'
import { gerarLinkWhatsAppBR } from '../../../utils/validacaoBR'
import {
  resolverClientePorNome,
  criarProjeto,
  atualizarProjeto,
  salvarTodosSlices,
} from '../../../services/projetoFVApi'
import GovernancaPainel from '../GovernancaPainel'
import CentroFinanceiroFV from '../CentroFinanceiroFV'
import PropostaEnterprise from '../PropostaEnterprise'
import CrmPainel from '../CrmPainel'
import { construirTodosSnapshots, construirSnapshotTecnico, construirSnapshotGeoespacial } from '../../../utils/engenhariaGovernanca'
// P0-FV-ENGINEERING-WORKFLOW-CONSOLIDATION-01: fonte única = arranjos[]
import { obterTopologiaState } from '../../../utils/obterTopologiaState'
import { resolverTensaoRede } from '../../../utils/tensaoRede'

function LinhaResumo({ rotulo, valor }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-brand-line last:border-0 text-sm">
      <span className="text-brand-muted">{rotulo}</span>
      <span className="font-semibold text-brand-ink">{valor ?? '—'}</span>
    </div>
  )
}

function CardEquipSelecionado({ icone: Icone, titulo, item, qtd, precoUnitario, setPrecoUnitario, total }) {
  return (
    <div className="p-4 bg-white border border-brand-line rounded-xl space-y-3">
      <div className="flex items-center gap-2">
        <Icone size={15} className="text-primary-600" style={{ color: 'var(--cor-primaria)' }} />
        <span className="text-xs font-semibold text-brand-muted uppercase">{titulo}</span>
      </div>
      <p className="font-semibold text-brand-ink">{item.marca} {item.modelo}</p>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <p className="text-xs text-brand-muted">Quantidade</p>
          <p className="font-medium text-brand-ink">{qtd} unid.</p>
        </div>
        <div>
          <p className="text-xs text-brand-muted">Preço unitário</p>
          <input
            type="number"
            value={precoUnitario}
            onChange={(e) => setPrecoUnitario(Number(e.target.value))}
            placeholder="0.00"
            className="w-full px-2 py-1 text-sm border border-brand-line rounded focus:outline-none focus:ring-2 focus:ring-brand-forest"
            step="0.01"
            min="0"
          />
        </div>
      </div>
      <div className="flex items-center justify-between pt-2 border-t border-brand-line">
        <span className="text-xs text-brand-muted">Subtotal</span>
        <Badge cor="verde">R$ {total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Badge>
      </div>
    </div>
  )
}

export default function E8Orcamento() {
  const navigate = useNavigate()
  const { state, dispatch, anterior, resetar } = useProjetoFV()
  const { empresa } = useEmpresa()

  const {
    dadosCliente, dadosConsumo, localizacao,
    irradiancia, dimensionamento: dimBase, area, equipamentos,
  } = state

  // ── P0-FV-ENGINEERING-WORKFLOW-CONSOLIDATION-01: FONTE ÚNICA = arranjos[] ──────
  // A E8 NÃO recalcula módulos/inversores/potência: deriva dos arranjos configurados
  // em E7 (Arranjo A em equipamentos + secundários em state.arranjos). Corrige
  // BUG-E8-01 (E8 mostrava a estimativa do E5 em vez da config real do E7).
  // `dim` passa a ser o dimensionamento agregado — todas as referências dim.* abaixo
  // refletem a fonte única sem alterações pontuais.
  const totaisArranjos = useMemo(() => obterTopologiaState(state), [state.equipamentos, state.arranjos, state.dimensionamento])
  const dim = useMemo(() => ({
    ...dimBase,
    numPaineis:      totaisArranjos.modulos     > 0 ? totaisArranjos.modulos     : dimBase.numPaineis,
    numInversores:   totaisArranjos.inversores  > 0 ? totaisArranjos.inversores  : dimBase.numInversores,
    potenciaRealKwp: totaisArranjos.kwp         > 0 ? totaisArranjos.kwp         : (dimBase.potenciaRealKwp ?? dimBase.potenciaKwp),
  }), [dimBase, totaisArranjos])

  const [gerando,    setGerando]    = useState(false)
  const [salvando,   setSalvando]   = useState(false)
  const [salvo,      setSalvo]      = useState(false)
  const [erroPdf,    setErroPdf]    = useState('')
  const [erroSalvar, setErroSalvar] = useState('')
  // Portados: estados para Unifilar SVG + Proposta HTML
  const [gerandoUnifilar, setGerandoUnifilar] = useState(false)
  const [gerandoProposta, setGerandoProposta] = useState(false)
  const [erroUnifilar,    setErroUnifilar]    = useState('')
  const [erroProposta,    setErroProposta]    = useState('')
  // S3.5: governança técnica (snapshots congelados)
  const [governancaProj, setGovernancaProj]   = useState(null)
  // S4: resultado do centro financeiro EPC (alimenta freeze + PDF)
  const [resultadoFinanceiro, setResultadoFinanceiro] = useState(null)
  // S4.2: governança comercial (workflow, assinaturas, cenários)
  const [comercialProj, setComercialProj] = useState(null)

  // ⚠️ Destructuring movido para ANTES dos useState que referenciam painel/inversor/estrutura
  //    para eliminar ReferenceError TDZ (Temporal Dead Zone).
  const { painel, inversor, estrutura } = equipamentos

  // CFG-04: defaults vindos da configuração financeira da empresa
  const fin = empresa?.financeiro || {}

  // FV-09: preços iniciais vêm do catálogo (precoUnitario dos seletores)
  // O usuário pode ajustar livremente — são apenas sugestões de mercado.
  const [precoPainel,    setPrecoPainel]    = useState(painel?.precoUnitario    || 0)
  const [precoInversor,  setPrecoInversor]  = useState(inversor?.precoUnitario  || 0)
  const [precoEstrutura, setPrecoEstrutura] = useState(estrutura?.precoUnitario || 0)
  const [maoDeTrabaho,   setMaoDeTrabaho]   = useState(fin.precoMaoDeObra     ?? 50)   // R$/painel
  const [cabosProtecao,  setCabosProtecao]  = useState(fin.precoCabosProtecao ?? 1500) // R$ fixo

  // ── P1-FV-COMMERCIAL-KIT-FIRST-01: modo de orçamento (Kit = padrão) ──────────
  const [modoOrcamento, setModoOrcamento] = useState('kit')   // 'kit' | 'detalhado'
  // Campos do Kit (modo padrão — kit fechado do fornecedor)
  const [kitFornecedor,  setKitFornecedor]  = useState('')
  const [kitValor,       setKitValor]       = useState(0)     // valor do kit (material)
  const [kitFrete,       setKitFrete]       = useState(0)     // frete (material)
  const [kitProjeto,     setKitProjeto]     = useState(0)     // projeto elétrico / ART (serviço)
  const [kitMaoObra,     setKitMaoObra]     = useState(0)     // mão de obra (serviço)
  const [kitObservacoes, setKitObservacoes] = useState('')
  // Itens adicionais (ampliação, inversor extra, BESS, adequação elétrica, etc.)
  const [itensAdicionais, setItensAdicionais] = useState([])

  const adicionarItem  = useCallback(() => setItensAdicionais((l) => [...l, { descricao: '', quantidade: 1, valor: 0, tipo: 'material' }]), [])
  const removerItem    = useCallback((i) => setItensAdicionais((l) => l.filter((_, idx) => idx !== i)), [])
  const atualizarItem  = useCallback((i, patch) => setItensAdicionais((l) => l.map((it, idx) => idx === i ? { ...it, ...patch } : it)), [])

  // ── Modo DETALHADO: composição item a item (compatibilidade preservada) ──────
  const subtotalPaineis    = dim.numPaineis * precoPainel
  const subtotalInversores = dim.numInversores * precoInversor
  const subtotalEstrutura  = dim.numPaineis * precoEstrutura
  const subtotalMaoDeTrabaho = dim.numPaineis * maoDeTrabaho
  const subtotalCabosProtecao = cabosProtecao
  const totalDetalhadoBase = subtotalPaineis + subtotalInversores + subtotalEstrutura + subtotalMaoDeTrabaho + subtotalCabosProtecao

  // ── Itens adicionais: somatório por tipo ────────────────────────────────────
  const totalItensMaterial = itensAdicionais
    .filter((i) => i.tipo === 'material')
    .reduce((s, i) => s + (Number(i.quantidade) || 0) * (Number(i.valor) || 0), 0)
  const totalItensServico = itensAdicionais
    .filter((i) => i.tipo === 'servico')
    .reduce((s, i) => s + (Number(i.quantidade) || 0) * (Number(i.valor) || 0), 0)

  // ── Totais unificados (por modo) ────────────────────────────────────────────
  const isKit = modoOrcamento === 'kit'
  const totalMaterial = isKit
    ? (Number(kitValor) || 0) + (Number(kitFrete) || 0) + totalItensMaterial
    : subtotalPaineis + subtotalInversores + subtotalEstrutura + totalItensMaterial
  const totalServicos = isKit
    ? (Number(kitProjeto) || 0) + (Number(kitMaoObra) || 0) + totalItensServico
    : subtotalMaoDeTrabaho + subtotalCabosProtecao + totalItensServico
  // Total de venda = material + serviços. Em modo detalhado sem itens adicionais,
  // é idêntico ao total legado (compatibilidade verificada).
  const total = totalMaterial + totalServicos

  // ── Payload de orçamento persistido (compartilhado: salvar + snapshots) ──────
  const montarOrcamentoLocal = useCallback(() => ({
    total,
    subtotalPaineis,
    subtotalInversores,
    subtotalEstrutura,
    subtotalMaoDeTrabaho,
    subtotalCabosProtecao,
    // P1-FV-COMMERCIAL-KIT-FIRST-01
    modo: modoOrcamento,
    kit: {
      fornecedor:  kitFornecedor || null,
      valor_kit_r: Number(kitValor)   || null,
      frete_r:     Number(kitFrete)   || null,
      projeto_r:   Number(kitProjeto) || null,
      mao_obra_r:  Number(kitMaoObra) || null,
      observacoes: kitObservacoes || null,
    },
    itensAdicionais: itensAdicionais.map((i) => ({
      descricao:  i.descricao || null,
      quantidade: Number(i.quantidade) || 0,
      valor:      Number(i.valor) || 0,
      tipo:       i.tipo === 'servico' ? 'servico' : 'material',
    })),
    totalMaterial,
    totalServicos,
    totalVenda: total,
  }), [total, subtotalPaineis, subtotalInversores, subtotalEstrutura, subtotalMaoDeTrabaho,
       subtotalCabosProtecao, modoOrcamento, kitFornecedor, kitValor, kitFrete, kitProjeto,
       kitMaoObra, kitObservacoes, itensAdicionais, totalMaterial, totalServicos])

  // ── S4: snapshot técnico LIVE (engineering lock p/ o módulo financeiro) ──────
  // Calculado de forma determinística pelo mesmo motor que congela em S3.5.
  const snapshotTecnicoLive = useMemo(() => construirSnapshotTecnico({
    painel, inversor,
    arranjoMPPTs: equipamentos.arranjoMPPTs || null,
    dimensionamento: dim,
    dadosConsumo,
    uf: localizacao.uf || null,
    irradiancia,
  }), [painel, inversor, equipamentos.arranjoMPPTs, dim, dadosConsumo, localizacao.uf, irradiancia])

  const tarifaFin = useMemo(() => ({
    tarifaKwh:          Number(dadosConsumo.valorKwh) || fin.tarifaKwhPadrao || 0.95,
    reajusteAnualPct:   fin.reajusteAnualPct ?? 5,
    inflacaoEnergiaPct: fin.inflacaoEnergiaPct ?? 2,
    bandeira:           fin.bandeiraPadrao || 'verde',
  }), [dadosConsumo.valorKwh, fin])

  const custosInicaisFin = useMemo(() => ({
    custo_painel:    subtotalPaineis,
    custo_inversor:  subtotalInversores,
    custo_estrutura: subtotalEstrutura,
    custo_cabos:     subtotalCabosProtecao,
    custo_mao_obra:  subtotalMaoDeTrabaho,
    total,
  }), [subtotalPaineis, subtotalInversores, subtotalEstrutura, subtotalCabosProtecao, subtotalMaoDeTrabaho, total])

  const onResultadoFinanceiro = useCallback((r) => setResultadoFinanceiro(r), [])

  function baixarPdf() {
    setGerando(true)
    setErroPdf('')
    try {
      const doc = gerarPdfOrcamento({
        cliente:         dadosCliente,
        consumo:         dadosConsumo,
        localizacao,
        dimensionamento: dim,
        area,
        equipamentos,
        irradiancia,
        empresa,
        // P1-FV-PDF-KIT-RESTORE-01: orçamento (modo kit/detalhado + kit + itens + totais)
        orcamento:       montarOrcamentoLocal(),
      })
      const nomeArq = `orcamento-${(dadosCliente.nomeCliente || 'projeto').replace(/\s+/g, '-').toLowerCase()}-${Date.now()}.pdf`
      doc.save(nomeArq)
    } catch (e) {
      console.error('Erro ao gerar PDF:', e)
      setErroPdf(`Erro ao gerar PDF: ${e.message ?? 'tente novamente'}`)
    } finally {
      setGerando(false)
    }
  }

  // ── Portado: gera Unifilar SVG e baixa ─────────────────────────────────────
  function baixarUnifilar() {
    setGerandoUnifilar(true)
    setErroUnifilar('')
    try {
      const svg = gerarUnifilarSVG({
        nome:         dadosCliente.nomeProjeto || `Sistema FV ${dim.potenciaRealKwp ?? '?'} kWp`,
        nomeCliente:  dadosCliente.nomeCliente || 'Cliente',
        dimensionamento: {
          numPaineis:          dim.numPaineis ?? 0,
          numStrings:          dim.numStrings ?? 1,
          potenciaArredondada: dim.potenciaRealKwp ?? dim.potenciaKwp ?? 0,
        },
        tipo_ligacao:  dadosConsumo.tipoLigacao || 'monofasico',
        // Sem tensão resolvida segue null (lacuna) — nunca '220' de reserva.
        tensao:        resolverTensaoRede({
          tensao: dadosConsumo.tensao, tipoLigacao: dadosConsumo.tipoLigacao,
          concessionaria: dadosConsumo.concessionaria || dadosConsumo.distribuidora,
        }).valor,
        distribuidora: dadosConsumo.concessionaria || dadosConsumo.distribuidora || 'Concessionária',
        painel:        painel || null,
        inversor:      inversor || null,
        // Sprint 2.5: dados para topologia multi-MPPT e temperatura por UF
        arranjoMPPTs: equipamentos.arranjoMPPTs || null,
        uf:           localizacao.uf || null,
      })
      const nomeArq = `unifilar-${(dadosCliente.nomeCliente || 'projeto').replace(/\s+/g, '-').toLowerCase()}`
      baixarUnifilarSVG(svg, nomeArq)
    } catch (e) {
      console.error('Erro ao gerar Unifilar:', e)
      setErroUnifilar(`Erro ao gerar unifilar: ${e.message ?? 'tente novamente'}`)
    } finally {
      setGerandoUnifilar(false)
    }
  }

  // ── Portado: gera Proposta HTML e abre em nova aba ─────────────────────────
  function gerarProposta() {
    setGerandoProposta(true)
    setErroProposta('')
    try {
      // Estimativa simples de payback (anos) — pode ser refinada depois
      const consumoMensalKwh = Number(dadosConsumo.consumoMensal) || 0
      const valorKwh         = Number(dadosConsumo.valorKwh) || 0.95
      const economiaAnual    = consumoMensalKwh * 12 * valorKwh
      const payback          = economiaAnual > 0 ? +(total / economiaAnual).toFixed(1) : null
      const precoWp          = dim.potenciaRealKwp > 0 ? +(total / (dim.potenciaRealKwp * 1000)).toFixed(2) : null

      const htmlProposta = gerarPropostaPDF({
        cliente: {
          nome:     dadosCliente.nomeCliente,
          email:    dadosCliente.email,
          telefone: dadosCliente.telefone,
          endereco: localizacao.endereco || localizacao.cidadeEstado || '',
        },
        sistema: {
          potenciakWp:   dim.potenciaRealKwp ?? dim.potenciaKwp,
          numPaineis:    dim.numPaineis,
          numInversores: dim.numInversores,
          economiaAnual,
          payback,
        },
        orcamento: {
          // P1-FV-PDF-KIT-RESTORE-01: modo kit/detalhado + kit + itens + totais
          ...montarOrcamentoLocal(),
          precoWp,
          itens: [
            { descricao: `Módulos FV (${dim.numPaineis} × ${painel?.marca || ''} ${painel?.modelo || ''})`, valor: subtotalPaineis    },
            { descricao: `Inversor(es) (${dim.numInversores} × ${inversor?.marca || ''} ${inversor?.modelo || ''})`, valor: subtotalInversores },
            { descricao: `Estrutura de fixação`,        valor: subtotalEstrutura },
            { descricao: `Mão de obra`,                 valor: subtotalMaoDeTrabaho },
            { descricao: `Cabos e proteções`,           valor: subtotalCabosProtecao },
          ],
        },
        empresa: {
          nome:        empresa?.nomeEmpresa || empresa?.nomeFantasia || 'Forte Solar',
          razaoSocial: empresa?.razaoSocial || '',
          cnpj:        empresa?.cnpj || '',
          logo:        empresa?.logo || '',
          telefone:    empresa?.telefone || '',
          email:       empresa?.email || '',
          endereco:    [empresa?.endereco, empresa?.cidade, empresa?.estado].filter(Boolean).join(', '),
          responsavelTecnico: empresa?.responsavelTecnico || null,
        },
        // S4: dados do centro financeiro EPC (parcelamento, ROI, economia 25a)
        financeiro:   resultadoFinanceiro || null,
        // S4.2: cenários comerciais comparados
        comercial:    comercialProj || null,
        // S6: layout/telhado (panos, área útil, capacidade)
        geoespacial:  construirSnapshotGeoespacial({ panos: state.area?.panos || [], lat: localizacao.lat, lon: localizacao.lon, painel }),
        validadeDias: fin.validadeProposta || 15,
      })
      abrirOuBaixarProposta(htmlProposta)
    } catch (e) {
      console.error('Erro ao gerar Proposta:', e)
      setErroProposta(`Erro ao gerar proposta: ${e.message ?? 'tente novamente'}`)
    } finally {
      setGerandoProposta(false)
    }
  }

  async function salvarProposta() {
    setSalvando(true)
    setErroSalvar('')
    try {
      let projetoIdAtual = state.projetoId  // pode já existir de sessão anterior

      // ── 1. Criar projeto (se ainda não existe) ─────────────────────────────
      if (!projetoIdAtual) {
        const cliente = await resolverClientePorNome(dadosCliente.nomeCliente)
        if (!cliente) {
          setErroSalvar('Cliente não encontrado. Cadastre o cliente antes de salvar.')
          setSalvando(false)
          return
        }

        const nomeProjeto = dadosCliente.nomeProjeto?.trim()
          || `Sistema FV ${dim.potenciaRealKwp ?? '?'} kWp`

        const projeto = await criarProjeto({
          clienteId:         cliente._id,
          nome:              nomeProjeto,
          status:            'proposta',
          endereco_completo: localizacao.cidadeEstado || localizacao.endereco || '',
          latitude:          localizacao.lat  ?? null,
          longitude:         localizacao.lon  ?? null,
        })

        projetoIdAtual = String(projeto._id)

        // Persiste projetoId no contexto (futuros autosaves usarão este ID)
        dispatch({ type: 'SET_PROJETO_ID',  payload: projetoIdAtual })
        dispatch({ type: 'SET_CLIENTE_ID',  payload: String(cliente._id) })
      } else {
        // P1-FV-WIZARD-PERSISTENCE-FIX-01: projeto já nasceu como rascunho durante
        // o wizard. Promove a 'proposta' (mantém o resultado de status do fluxo legado).
        try { await atualizarProjeto(projetoIdAtual, { status: 'proposta' }) }
        catch (err) { console.warn('[E8] promoção de status falhou:', err.message) }
      }

      // ── 2. Salvar todos os slices acumulados ───────────────────────────────
      const orcamentoLocal = montarOrcamentoLocal()

      const resultado = await salvarTodosSlices(projetoIdAtual, state, orcamentoLocal)

      if (resultado.falhou.length > 0) {
        console.warn('[E8] Slices com falha:', resultado.falhou)
        // P1-01/02: NÃO engolir silenciosamente. Se um slice falhou, o Resumo/
        // Documentos não terão esses dados — avisa o operador para re-salvar.
        const etapas = resultado.falhou.map(f => f.etapa).join(', ')
        setErroSalvar(`Atenção: dados parcialmente salvos. Falharam: ${etapas}. Clique em salvar novamente para completar.`)
      }

      setSalvo(true)
    } catch (e) {
      setErroSalvar(`Erro ao salvar: ${e.message}`)
    } finally {
      setSalvando(false)
    }
  }

  // ── FV-10: Ações de compartilhamento ────────────────────────────────────────
  function abrirWhatsApp() {
    const telefone = dadosCliente.telefone?.replace(/\D/g, '') || ''
    const kWp      = dim.potenciaRealKwp ?? dim.potenciaKwp ?? '?'
    const msgText  =
      `Olá ${dadosCliente.nomeCliente?.split(' ')[0] || 'cliente'}, tudo bem?\n\n` +
      `Segue a proposta do seu sistema fotovoltaico:\n` +
      `• Sistema: *${kWp} kWp*\n` +
      `• Módulos: *${dim.numPaineis} painéis*\n` +
      `• Investimento: *R$ ${total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}*\n\n` +
      `Fico à disposição para qualquer dúvida! 🌞`

    const link = gerarLinkWhatsAppBR(telefone, msgText)
    if (link) {
      window.open(link, '_blank', 'noopener,noreferrer')
    } else {
      alert('Telefone do cliente não encontrado. Verifique os dados do cliente.')
    }
  }

  function abrirEmail() {
    const kWp     = dim.potenciaRealKwp ?? dim.potenciaKwp ?? '?'
    const assunto = `Proposta Sistema Solar ${kWp} kWp — ${dadosCliente.nomeCliente || 'Cliente'}`
    const corpo   =
      `Olá ${dadosCliente.nomeCliente || 'Cliente'},\n\n` +
      `Conforme combinado, segue a proposta do seu sistema fotovoltaico:\n\n` +
      `  Sistema: ${kWp} kWp\n` +
      `  Módulos: ${dim.numPaineis} painéis (${equipamentos.painel?.marca || ''} ${equipamentos.painel?.modelo || ''})\n` +
      `  Inversor: ${equipamentos.inversor?.marca || ''} ${equipamentos.inversor?.modelo || ''}\n` +
      `  Localização: ${localizacao.cidadeEstado || localizacao.endereco || ''}\n` +
      `  Investimento total: R$ ${total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n\n` +
      `Fico à disposição para qualquer dúvida.\n\nAtt.,\n${empresa?.nomeEmpresa || 'Forte Solar'}`

    const mailto = `mailto:${dadosCliente.email || ''}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`
    window.open(mailto, '_blank')
  }

  function copiarResumo() {
    const kWp  = dim.potenciaRealKwp ?? dim.potenciaKwp ?? '?'
    const texto =
      `PROPOSTA — ${dadosCliente.nomeCliente || 'Cliente'}\n` +
      `Sistema: ${kWp} kWp | ${dim.numPaineis} módulos | ${dim.numInversores} inversor(es)\n` +
      `Local: ${localizacao.cidadeEstado || localizacao.endereco || ''}\n` +
      `Total: R$ ${total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n` +
      (state.projetoId ? `ID: ${state.projetoId}` : '')
    navigator.clipboard?.writeText(texto).then(() => alert('Resumo copiado!')).catch(() => {})
  }

  // ── S3.5: monta o SVG do unifilar (mesma config do baixarUnifilar) ──────────
  function gerarUnifilarSVGString() {
    try {
      return gerarUnifilarSVG({
        nome:         dadosCliente.nomeProjeto || `Sistema FV ${dim.potenciaRealKwp ?? '?'} kWp`,
        nomeCliente:  dadosCliente.nomeCliente || 'Cliente',
        dimensionamento: {
          numPaineis:          dim.numPaineis ?? 0,
          numStrings:          dim.numStrings ?? 1,
          potenciaArredondada: dim.potenciaRealKwp ?? dim.potenciaKwp ?? 0,
        },
        tipo_ligacao:  dadosConsumo.tipoLigacao || 'monofasico',
        // Sem tensão resolvida segue null (lacuna) — nunca '220' de reserva.
        tensao:        resolverTensaoRede({
          tensao: dadosConsumo.tensao, tipoLigacao: dadosConsumo.tipoLigacao,
          concessionaria: dadosConsumo.concessionaria || dadosConsumo.distribuidora,
        }).valor,
        distribuidora: dadosConsumo.concessionaria || dadosConsumo.distribuidora || 'Concessionária',
        painel:        painel || null,
        inversor:      inversor || null,
        arranjoMPPTs:  equipamentos.arranjoMPPTs || null,
        uf:            localizacao.uf || null,
      })
    } catch (e) {
      console.warn('[E8] unifilar para snapshot falhou:', e.message)
      return null
    }
  }

  // ── S3.5: constrói todos os snapshots para congelamento ─────────────────────
  function construirSnapshotsE8() {
    const orcamentoLocal = montarOrcamentoLocal()
    return construirTodosSnapshots({
      state,
      orcamentoLocal,
      unifilarSVG: (painel && inversor) ? gerarUnifilarSVGString() : null,
      resultadoFinanceiro,
      tarifa: tarifaFin,
      empresa,
    })
  }

  // Tela de sucesso após salvar
  if (salvo) {
    return (
      <div className="py-10 space-y-6 max-w-lg mx-auto text-center">
        <div className="flex justify-center">
          <div className="p-4 bg-emerald-100 rounded-full">
            <CheckCircle size={40} className="text-emerald-600" />
          </div>
        </div>
        <div>
          <h2 className="text-xl font-bold text-brand-ink">Proposta salva!</h2>
          <p className="text-brand-muted mt-1">
            O projeto <strong>{dadosCliente.nomeProjeto || `Sistema FV ${dim.potenciaRealKwp} kWp`}</strong>{' '}
            foi persistido com todos os dados no banco.
          </p>
          {state.projetoId && (
            <p className="text-xs text-brand-muted font-mono mt-1">ID: {state.projetoId}</p>
          )}
        </div>

        {/* FV-10: ações de compartilhamento */}
        <div className="bg-brand-cream border border-brand-line rounded-xl p-5 space-y-4 text-left">
          <p className="text-sm font-semibold text-brand-ink text-center">Compartilhar proposta</p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {dadosCliente.telefone && (
              <button
                onClick={abrirWhatsApp}
                className="flex items-center justify-center gap-2 px-4 py-3 bg-green-500 hover:bg-green-600 text-white rounded-xl text-sm font-medium transition-colors"
              >
                <MessageCircle size={18} />
                WhatsApp
              </button>
            )}
            <button
              onClick={abrirEmail}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-brand-forest hover:bg-brand-forestHover text-white rounded-xl text-sm font-medium transition-colors"
            >
              <Mail size={18} />
              E-mail
            </button>
            <button
              onClick={copiarResumo}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-slate-500 hover:bg-slate-600 text-white rounded-xl text-sm font-medium transition-colors"
            >
              <Copy size={18} />
              Copiar resumo
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-brand-line">
            <Button variante="secundario" icone={Download} onClick={baixarPdf} carregando={gerando} className="w-full justify-center">
              Orçamento PDF
            </Button>
            <Button variante="secundario" icone={GitBranch} onClick={baixarUnifilar} carregando={gerandoUnifilar} disabled={!painel || !inversor} className="w-full justify-center">
              Unifilar SVG
            </Button>
            <Button variante="secundario" icone={FileText} onClick={gerarProposta} carregando={gerandoProposta} className="w-full justify-center sm:col-span-2">
              Abrir Proposta Comercial
            </Button>
          </div>
        </div>

        {/* S3.5: Governança técnica — congelar/homologar snapshots */}
        {state.projetoId && (
          <GovernancaPainel
            projetoId={state.projetoId}
            governanca={governancaProj}
            construirSnapshots={construirSnapshotsE8}
            onAtualizar={setGovernancaProj}
            usuario={empresa?.email || dadosCliente?.email || null}
          />
        )}

        {/* S4.2: Proposta enterprise — multi-cenário, workflow, assinaturas */}
        {state.projetoId && (
          <PropostaEnterprise
            projetoId={state.projetoId}
            snapshotTecnico={snapshotTecnicoLive}
            resultadoFinanceiro={resultadoFinanceiro}
            consumoAnualKwh={(Number(dadosConsumo.consumoMensal) || 0) * 12}
            tipoLigacao={dadosConsumo.tipoLigacao || 'monofasico'}
            config={fin}
            governancaComercial={comercialProj}
            onAtualizar={setComercialProj}
            usuario={empresa?.email || dadosCliente?.email || null}
          />
        )}

        {/* S5: CRM operacional leve + comunicação auditável */}
        {state.projetoId && (
          <CrmPainel
            projetoId={state.projetoId}
            comercial={comercialProj}
            cliente={{ nome: dadosCliente.nomeCliente, email: dadosCliente.email, telefone: dadosCliente.telefone }}
            empresa={empresa}
            resumo={{ potenciaKwp: dim.potenciaRealKwp ?? dim.potenciaKwp, valor: resultadoFinanceiro?.orcamento?.preco_venda ?? total }}
            onAtualizar={setComercialProj}
            usuario={empresa?.email || dadosCliente?.email || null}
          />
        )}

        <div className="flex justify-center gap-3">
          <Button
            icone={ArrowRight}
            iconeDir
            onClick={() => navigate(state.projetoId ? `/projetos-fv/${state.projetoId}` : '/projetos-fv')}
          >
            Ver Projeto
          </Button>
        </div>

        <button
          className="text-sm text-brand-muted hover:text-brand-muted"
          onClick={() => {
            if (typeof resetar === 'function') resetar()
            else dispatch({ type: 'RESETAR' })
          }}
        >
          Criar novo projeto
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-brand-ink">Orçamento</h2>
        <p className="text-sm text-brand-muted mt-1">
          Resumo completo do sistema para{' '}
          <strong>{dadosCliente.nomeCliente || '—'}</strong>.
        </p>
      </div>

      {/* P1-FV-COMMERCIAL-KIT-FIRST-01: seletor de modo (Kit = padrão) */}
      <div className="inline-flex rounded-xl border border-brand-line bg-brand-cream p-1">
        <button
          type="button"
          onClick={() => setModoOrcamento('kit')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            isKit ? 'bg-white text-brand-ink shadow-sm' : 'text-brand-muted hover:text-brand-ink'
          }`}
        >
          <Package size={15} /> Orçamento por Kit
        </button>
        <button
          type="button"
          onClick={() => setModoOrcamento('detalhado')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            !isKit ? 'bg-white text-brand-ink shadow-sm' : 'text-brand-muted hover:text-brand-ink'
          }`}
        >
          <Layers size={15} /> Orçamento detalhado
        </button>
      </div>

      {/* Resumo */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-brand-cream border border-brand-line rounded-xl p-5">
          <p className="text-xs font-semibold text-brand-muted uppercase mb-3">Dados Técnicos</p>
          <LinhaResumo rotulo="Cliente"              valor={dadosCliente.nomeCliente} />
          <LinhaResumo rotulo="Projeto"              valor={dadosCliente.nomeProjeto || `Sistema FV ${dim.potenciaRealKwp} kWp`} />
          <LinhaResumo rotulo="Localização"          valor={localizacao.cidadeEstado || localizacao.endereco} />
          <LinhaResumo rotulo="Concessionária"       valor={dadosConsumo.concessionaria} />
          <LinhaResumo rotulo="Consumo mensal"       valor={`${dadosConsumo.consumoMensal} kWh/mês`} />
          <LinhaResumo rotulo="Tipo de ligação"      valor={dadosConsumo.tipoLigacao === 'monofasico' ? 'Monofásico' : dadosConsumo.tipoLigacao === 'bifasico' ? 'Bifásico' : 'Trifásico'} />
          <LinhaResumo rotulo="Tensão"               valor={`${dadosConsumo.tensao} V`} />
          <LinhaResumo rotulo="Irradiância média"    valor={`${irradiancia.mediaAnual} kWh/m²/dia${irradiancia.fonte === 'cresesb' ? ' (CRESESB)' : ''}`} />
          <LinhaResumo rotulo="Potência do sistema"  valor={`${dim.potenciaRealKwp} kWp`} />
          <LinhaResumo rotulo="Número de painéis"    valor={`${dim.numPaineis} painéis`} />
          <LinhaResumo rotulo="Número de inversores" valor={`${dim.numInversores} inversor(es)`} />
          <LinhaResumo rotulo="Área necessária"      valor={`${dim.areaMinima} m²`} />
          <LinhaResumo rotulo="Área disponível"      valor={area.areaDisponivel ? `${area.areaDisponivel} m²` : null} />
          <LinhaResumo rotulo="Orientação"           valor={`${area.orientacao} / ${area.inclinacao}°`} />
        </div>

        {/* P0-FV-ENGINEERING-WORKFLOW-CONSOLIDATION-01: breakdown por arranjo —
            prova que módulos/inversores/potência derivam de E7 (arranjos), não do E5. */}
        {totaisArranjos.porArranjo.length > 0 && (
          <div className="bg-white border border-emerald-200 rounded-xl p-4 space-y-1.5">
            <div className="flex items-center gap-2">
              <Layers size={15} className="text-emerald-600" />
              <p className="text-xs font-semibold text-brand-muted uppercase">Resumo por arranjo · fonte única (E7)</p>
            </div>
            {totaisArranjos.porArranjo.map((a, i) => (
              <div key={i} className="flex items-center justify-between text-sm border-b border-brand-line last:border-0 py-1">
                <span className="text-brand-ink font-medium">{a.rotulo}</span>
                <span className="text-brand-muted font-mono text-xs">{a.modulos} mód · {a.inversores} inv · {a.kwp} kWp</span>
              </div>
            ))}
            <div className="flex items-center justify-between text-sm font-semibold pt-1">
              <span className="text-brand-ink">Total</span>
              <span className="text-emerald-700 font-mono">{dim.numPaineis} mód · {dim.numInversores} inv · {dim.potenciaRealKwp} kWp</span>
            </div>
          </div>
        )}

        {isKit ? (
          /* P1-FV-COMMERCIAL-KIT-FIRST-01: formulário do Kit (modo padrão) */
          <div className="bg-white border border-brand-line rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Package size={15} className="text-primary-600" style={{ color: 'var(--cor-primaria)' }} />
              <p className="text-xs font-semibold text-brand-muted uppercase">Kit fechado</p>
            </div>
            <div>
              <label className="text-xs font-semibold text-brand-ink block mb-1">Fornecedor</label>
              <input
                type="text" value={kitFornecedor}
                onChange={(e) => setKitFornecedor(e.target.value)}
                placeholder="Ex.: Aldo, Edeltec, Soulen…"
                className="w-full px-3 py-2 border border-brand-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-brand-ink block mb-1">Valor do Kit (R$)</label>
                <input type="number" min="0" step="0.01" value={kitValor}
                  onChange={(e) => setKitValor(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-brand-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest" />
              </div>
              <div>
                <label className="text-xs font-semibold text-brand-ink block mb-1">Frete (R$)</label>
                <input type="number" min="0" step="0.01" value={kitFrete}
                  onChange={(e) => setKitFrete(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-brand-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest" />
              </div>
              <div>
                <label className="text-xs font-semibold text-brand-ink block mb-1">Projeto (R$)</label>
                <input type="number" min="0" step="0.01" value={kitProjeto}
                  onChange={(e) => setKitProjeto(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-brand-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest" />
              </div>
              <div>
                <label className="text-xs font-semibold text-brand-ink block mb-1">Mão de obra (R$)</label>
                <input type="number" min="0" step="0.01" value={kitMaoObra}
                  onChange={(e) => setKitMaoObra(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-brand-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-brand-ink block mb-1">Observações</label>
              <textarea value={kitObservacoes} rows={2}
                onChange={(e) => setKitObservacoes(e.target.value)}
                placeholder="Condições, prazo de entrega, garantia…"
                className="w-full px-3 py-2 border border-brand-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest" />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-brand-muted uppercase">Equipamentos</p>
            {painel && (
              <CardEquipSelecionado
                icone={Sun} titulo="Módulo FV" item={painel}
                qtd={dim.numPaineis}
                precoUnitario={precoPainel}
                setPrecoUnitario={setPrecoPainel}
                total={subtotalPaineis}
              />
            )}
            {inversor && (
              <CardEquipSelecionado
                icone={Zap} titulo="Inversor" item={inversor}
                qtd={dim.numInversores}
                precoUnitario={precoInversor}
                setPrecoUnitario={setPrecoInversor}
                total={subtotalInversores}
              />
            )}
            {estrutura && (
              <CardEquipSelecionado
                icone={Layers} titulo="Estrutura" item={estrutura}
                qtd={dim.numPaineis}
                precoUnitario={precoEstrutura}
                setPrecoUnitario={setPrecoEstrutura}
                total={subtotalEstrutura}
              />
            )}
          </div>
        )}
      </div>

      {/* Campos editáveis - Mão de obra e Cabos (modo DETALHADO) */}
      {!isKit && (
        <div className="p-4 bg-brand-cream border border-brand-line rounded-xl space-y-3">
          <p className="text-sm font-semibold text-brand-ink">Custos Adicionais</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-brand-ink block mb-1">Mão de obra por painel (R$)</label>
              <input
                type="number"
                value={maoDeTrabaho}
                onChange={(e) => setMaoDeTrabaho(Number(e.target.value))}
                className="w-full px-3 py-2 border border-brand-line rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-forest"
                step="0.01"
                min="0"
              />
              <p className="text-xs text-brand-muted mt-1">Total: R$ {subtotalMaoDeTrabaho.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
            <div>
              <label className="text-xs font-semibold text-brand-ink block mb-1">Cabos e proteções (R$)</label>
              <input
                type="number"
                value={cabosProtecao}
                onChange={(e) => setCabosProtecao(Number(e.target.value))}
                className="w-full px-3 py-2 border border-brand-line rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-forest"
                step="0.01"
                min="0"
              />
            </div>
          </div>
        </div>
      )}

      {/* P1-FV-COMMERCIAL-KIT-FIRST-01: itens adicionais (ambos os modos) */}
      <div className="p-4 bg-brand-cream border border-brand-line rounded-xl space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-brand-ink">Itens adicionais</p>
          <Button variante="secundario" icone={Plus} onClick={adicionarItem} className="text-xs py-1.5">
            Adicionar Item
          </Button>
        </div>
        {itensAdicionais.length === 0 ? (
          <p className="text-xs text-brand-muted">
            Ex.: ampliação, inversor adicional, módulos adicionais, estrutura, BESS, adequação elétrica.
          </p>
        ) : (
          <div className="space-y-2">
            {itensAdicionais.map((item, i) => {
              const subtotal = (Number(item.quantidade) || 0) * (Number(item.valor) || 0)
              return (
                <div key={i} className="grid grid-cols-12 gap-2 items-end bg-white border border-brand-line rounded-lg p-3">
                  <div className="col-span-12 sm:col-span-5">
                    <label className="text-xs text-brand-muted block mb-1">Descrição</label>
                    <input type="text" value={item.descricao}
                      onChange={(e) => atualizarItem(i, { descricao: e.target.value })}
                      placeholder="Ex.: Inversor adicional 5kW"
                      className="w-full px-2 py-1.5 text-sm border border-brand-line rounded focus:outline-none focus:ring-2 focus:ring-brand-forest" />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="text-xs text-brand-muted block mb-1">Qtd</label>
                    <input type="number" min="0" step="1" value={item.quantidade}
                      onChange={(e) => atualizarItem(i, { quantidade: Number(e.target.value) })}
                      className="w-full px-2 py-1.5 text-sm border border-brand-line rounded focus:outline-none focus:ring-2 focus:ring-brand-forest" />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="text-xs text-brand-muted block mb-1">Valor (R$)</label>
                    <input type="number" min="0" step="0.01" value={item.valor}
                      onChange={(e) => atualizarItem(i, { valor: Number(e.target.value) })}
                      className="w-full px-2 py-1.5 text-sm border border-brand-line rounded focus:outline-none focus:ring-2 focus:ring-brand-forest" />
                  </div>
                  <div className="col-span-3 sm:col-span-2">
                    <label className="text-xs text-brand-muted block mb-1">Tipo</label>
                    <select value={item.tipo}
                      onChange={(e) => atualizarItem(i, { tipo: e.target.value })}
                      className="w-full px-2 py-1.5 text-sm border border-brand-line rounded focus:outline-none focus:ring-2 focus:ring-brand-forest">
                      <option value="material">Material</option>
                      <option value="servico">Serviço</option>
                    </select>
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <button type="button" onClick={() => removerItem(i)}
                      className="p-2 text-brand-muted hover:text-red-600 transition-colors" title="Remover item">
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="col-span-12 text-right text-xs text-brand-muted">
                    Subtotal: R$ {subtotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Total — composição por modo + Total Material / Serviços / Venda */}
      <div className="bg-brand-deep text-white rounded-xl p-6 space-y-3">
        <div className="space-y-2">
          {isKit ? (
            <>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>Valor do Kit{kitFornecedor ? ` — ${kitFornecedor}` : ''}</span>
                <span>R$ {(Number(kitValor) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>Frete</span>
                <span>R$ {(Number(kitFrete) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>Projeto</span>
                <span>R$ {(Number(kitProjeto) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>Mão de obra</span>
                <span>R$ {(Number(kitMaoObra) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>{dim.numPaineis} painéis × R$ {precoPainel.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                <span>R$ {subtotalPaineis.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>{dim.numInversores} inversor(es) × R$ {precoInversor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                <span>R$ {subtotalInversores.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>Estrutura ({dim.numPaineis} un × R$ {precoEstrutura.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})</span>
                <span>R$ {subtotalEstrutura.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>Mão de obra ({dim.numPaineis} painéis × R$ {maoDeTrabaho.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})</span>
                <span>R$ {subtotalMaoDeTrabaho.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex items-center justify-between text-sm text-brand-muted">
                <span>Cabos e proteções</span>
                <span>R$ {subtotalCabosProtecao.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              </div>
            </>
          )}
          {(totalItensMaterial > 0 || totalItensServico > 0) && (
            <div className="flex items-center justify-between text-sm text-brand-muted">
              <span>Itens adicionais ({itensAdicionais.length})</span>
              <span>R$ {(totalItensMaterial + totalItensServico).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
            </div>
          )}
        </div>

        <div className="border-t border-slate-700 pt-3 space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-300">Total Material</span>
            <span className="font-medium">R$ {totalMaterial.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-300">Total Serviços</span>
            <span className="font-medium">R$ {totalServicos.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>

        <div className="border-t border-slate-700 pt-4 flex items-center justify-between">
          <span className="font-semibold">TOTAL DE VENDA</span>
          <span
            className="text-3xl font-bold"
            style={{ color: 'var(--cor-primaria, #f97316)' }}
          >
            R$ {total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>
        <p className="text-xs text-brand-muted">
          {isKit
            ? '* Kit fechado do fornecedor. Itens adicionais e serviços somados ao total de venda.'
            : '* Composição detalhada item a item. Confira projeto elétrico, ART e homologação nos serviços.'}
        </p>
      </div>

      {/* S4: Centro Financeiro EPC (camada profissional opcional) */}
      <CentroFinanceiroFV
        snapshotTecnico={snapshotTecnicoLive}
        config={fin}
        custosIniciais={custosInicaisFin}
        tarifaInicial={tarifaFin}
        consumoAnualKwh={(Number(dadosConsumo.consumoMensal) || 0) * 12}
        tipoLigacao={dadosConsumo.tipoLigacao || 'monofasico'}
        onResultado={onResultadoFinanceiro}
      />

      {/* Erros */}
      {erroPdf && (
        <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          <XCircle size={16} /> {erroPdf}
        </div>
      )}
      {erroSalvar && (
        <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          <XCircle size={16} /> {erroSalvar}
        </div>
      )}
      {erroUnifilar && (
        <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          <XCircle size={16} /> {erroUnifilar}
        </div>
      )}
      {erroProposta && (
        <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          <XCircle size={16} /> {erroProposta}
        </div>
      )}

      {/* Entregáveis técnicos/comerciais — FV-10 */}
      <div className="p-4 bg-brand-cream border border-brand-line rounded-xl space-y-3">
        <p className="text-sm font-semibold text-brand-ink">Entregáveis</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Button variante="secundario" icone={GitBranch} onClick={baixarUnifilar} carregando={gerandoUnifilar} disabled={!painel || !inversor} className="w-full justify-center">
            Baixar Unifilar (SVG)
          </Button>
          <Button variante="secundario" icone={FileText} onClick={gerarProposta} carregando={gerandoProposta} className="w-full justify-center">
            Proposta Comercial
          </Button>
          {dadosCliente.telefone && (
            <button
              onClick={abrirWhatsApp}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded-lg text-sm font-medium transition-colors w-full"
            >
              <MessageCircle size={16} />
              Enviar por WhatsApp
            </button>
          )}
          <button
            onClick={abrirEmail}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-brand-forest hover:bg-brand-forestHover text-white rounded-lg text-sm font-medium transition-colors w-full"
          >
            <Mail size={16} />
            Enviar por E-mail
          </button>
        </div>
        {(!painel || !inversor) && (
          <p className="text-xs text-brand-muted">
            ⚠️ Selecione painel e inversor na etapa anterior para habilitar o unifilar.
          </p>
        )}
      </div>

      {/* Ações principais */}
      <div className="flex flex-col sm:flex-row gap-3 pt-2">
        <Button variante="secundario" onClick={anterior} className="sm:mr-auto">
          ← Anterior
        </Button>
        <Button
          variante="secundario"
          icone={Save}
          onClick={salvarProposta}
          carregando={salvando}
        >
          Salvar Proposta
        </Button>
        <Button
          icone={Download}
          onClick={baixarPdf}
          carregando={gerando}
          className="bg-emerald-600 hover:bg-emerald-700"
        >
          Baixar Orçamento (PDF)
        </Button>
      </div>

      <div className="flex items-center gap-2 text-xs text-brand-muted">
        <BarChart2 size={13} />
        Orçamento via jsPDF · Unifilar SVG conforme NBR 16274/5410 · Proposta válida por 15 dias
      </div>
    </div>
  )
}
