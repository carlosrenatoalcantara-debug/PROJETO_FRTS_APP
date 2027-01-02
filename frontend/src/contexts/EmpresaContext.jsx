import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { financeiroDaPolitica } from '../fv/politicaComercial'

const CHAVE_LS = 'forte_solar_empresa_v1'

export const PADRAO_EMPRESA = {
  logo:          null,           // base64 string (logomarca principal)
  logoReduzida:  null,           // S7.1 — logomarca reduzida (ícone/favicon)
  // Institucional (S7.1)
  razaoSocial:   '',
  nomeFantasia:  'Forte Solar',
  nomeEmpresa:   'Forte Solar',  // mantido p/ compat (= nome fantasia)
  cnpj:          '',
  ie:            '',             // inscrição estadual
  endereco:      '',
  cidade:        '',
  estado:        'SP',
  cep:           '',
  telefone:      '',
  whatsapp:      '',             // S7.1
  email:         '',
  site:          '',
  representanteNome:  '',        // 2026-12-05 — assina o contrato pela empresa
  representanteCpf:   '',
  representanteCargo: '',
  corPrimaria:   '#48887b',     // 2026-12-16: cores da logo Forte Solar
  corSecundaria: '#1f3d39',
  responsavelTecnico: {
    nome:          '',
    registro:      '',
    tipoRegistro:  'CREA',      // 'CREA' | 'CFT' | 'CFMV'
    uf:            'SP',
    modalidade:    '',          // S7.1 — ex.: Eletricista, Eletrotécnica
    cargo:         '',          // S7.1
    telefone:      '',          // S7.1
    email:         '',          // S7.1
  },
  // S7.1 — documentos técnicos (base64 ou URL)
  uploads: {
    assinatura:  null,
    carimbo:     null,
    artPadrao:   null,
    documentos:  [],            // [{ nome, dados }]
  },
  // S8.3.2 — dados bancários (múltiplas contas) p/ propostas/contratos/financeiro
  dadosBancarios: [],           // [{ banco, agencia, conta, tipo_conta, pix, titular, documento }]
  estadoPrincipal:           'SP',
  tensaoPadrao:              '220',
  forcaFallbackIrradiancia:  false,
  // CFG-04: Parâmetros financeiros padrão
  financeiro: {
    precoMaoDeObra:     50,    // R$/painel (mão de obra)
    precoCabosProtecao: 1500,  // R$ fixo (cabos, proteções, DPS)
    markupPct:          0,     // % de markup sobre custo de equipamentos
    validadeProposta:   15,    // dias de validade da proposta
    reajusteAnualPct:   5,     // % reajuste anual da tarifa (para payback)
    tarifaKwhPadrao:    0.95,  // R$/kWh quando não extraído da fatura

    // ── S4: Módulo financeiro EPC ────────────────────────────────────────────
    // Markup / rentabilidade
    markupPadraoPct:    30,    // % markup padrão sobre CMV (modo composição)
    lucroDesejadoPct:   20,    // % lucro-alvo (referência para o operador)
    descontoMaximoPct:  10,    // % desconto máximo autorizado
    impostosPct:        6,     // % impostos sobre a venda (Simples/ISS médio)
    comissaoPct:        3,     // % comissão de venda
    // Financiamento (Tabela Price)
    finTaxaJurosMesPct: 1.49,  // % a.m.
    finParcelasPadrao:  60,    // nº de parcelas
    finCarenciaMeses:   3,     // meses de carência
    // Parcelamento
    cartaoTaxaMesPct:   2.99,  // % a.m. (cartão)
    boletoTaxaMesPct:   1.99,  // % a.m. (boleto)
    proprioTaxaMesPct:  0,     // % a.m. (parcelamento próprio sem juros)
    parcelasPadraoCartao: 12,
    // Tarifa / energia
    bandeiraPadrao:     'verde',
    inflacaoEnergiaPct: 2,     // % a.a. adicional ao reajuste tarifário
    degradacaoAnualPct: 0.5,   // % perda de geração a.a. (módulos)
  },
}

const EmpresaCtx = createContext(null)

// Escurece uma cor hex em `pct` porcento
function escurecer(hex, pct) {
  const n = parseInt(hex.replace('#', ''), 16)
  const r = Math.max(0, (n >> 16)       - Math.round(2.55 * pct))
  const g = Math.max(0, ((n >> 8) & 255)- Math.round(2.55 * pct))
  const b = Math.max(0, (n & 255)       - Math.round(2.55 * pct))
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')
}

/**
 * 2026-12-16: as cores PADRÃO antigas (laranja #f97316 e azul-noite #0f172a)
 * eram gravadas mesmo sem o usuário escolher. Elas passam a valer como "não
 * escolhida" e viram as cores da logo. Cor escolhida de verdade fica como está.
 */
const CORES_PADRAO_ANTIGAS = { '#f97316': '#48887b', '#0f172a': '#1f3d39' }
export function corDaMarca(cor) {
  if (typeof cor !== 'string') return cor
  return CORES_PADRAO_ANTIGAS[cor.trim().toLowerCase()] ?? cor
}

function aplicarCSSVars(cor1, cor2) {
  const r = document.documentElement.style
  r.setProperty('--cor-primaria',        cor1)
  r.setProperty('--cor-primaria-hover',  escurecer(cor1, 12))
  r.setProperty('--cor-primaria-light',  cor1 + '1a') // 10% opacity
  r.setProperty('--cor-secundaria',      cor2)
}

// ─── S7.1: mapeamento estado plano ⇄ grupos do banco ────────────────────────────
function paraGrupos(e) {
  return {
    empresa_config: {
      razaoSocial: e.razaoSocial, nomeFantasia: e.nomeFantasia || e.nomeEmpresa,
      cnpj: e.cnpj, ie: e.ie, endereco: e.endereco, cidade: e.cidade,
      uf: e.estado, cep: e.cep, telefone: e.telefone, whatsapp: e.whatsapp,
      email: e.email, website: e.site,
      representante_nome: e.representanteNome, representante_cpf: e.representanteCpf,
      representante_cargo: e.representanteCargo,
    },
    responsavel_tecnico: { ...(e.responsavelTecnico || {}) },
    branding: {
      logo: e.logo, logoReduzida: e.logoReduzida,
      corPrimaria: e.corPrimaria, corSecundaria: e.corSecundaria,
    },
    uploads: { ...(e.uploads || {}) },
    // S8.3.2 — array de contas (substituído inteiro no backend)
    dados_bancarios: Array.isArray(e.dadosBancarios) ? e.dadosBancarios : [],
  }
}
/** Campo plano → grupo do banco (para `salvar` genérico). */
const GRUPO_DO_CAMPO = {
  responsavelTecnico: 'responsavel_tecnico',
  logo: 'branding', logoReduzida: 'branding', corPrimaria: 'branding', corSecundaria: 'branding',
  uploads: 'uploads', dadosBancarios: 'dados_bancarios',
}
function deGrupos(doc) {
  if (!doc) return {}
  const ec = doc.empresa_config || {}
  const rt = doc.responsavel_tecnico || {}
  const br = doc.branding || {}
  const up = doc.uploads || {}
  const flat = {}
  if (ec.razaoSocial != null) flat.razaoSocial = ec.razaoSocial
  if (ec.nomeFantasia != null) { flat.nomeFantasia = ec.nomeFantasia; flat.nomeEmpresa = ec.nomeFantasia }
  if (ec.cnpj != null) flat.cnpj = ec.cnpj
  if (ec.ie != null) flat.ie = ec.ie
  if (ec.endereco != null) flat.endereco = ec.endereco
  if (ec.cidade != null) flat.cidade = ec.cidade
  if (ec.uf != null) flat.estado = ec.uf
  if (ec.cep != null) flat.cep = ec.cep
  if (ec.telefone != null) flat.telefone = ec.telefone
  if (ec.whatsapp != null) flat.whatsapp = ec.whatsapp
  if (ec.email != null) flat.email = ec.email
  if (ec.website != null) flat.site = ec.website
  if (ec.representante_nome != null) flat.representanteNome = ec.representante_nome
  // Sem o campo, apaga a cópia local (mesma regra das contas bancárias, abaixo).
  flat.representanteCpf = ec.representante_cpf ?? ''
  if (ec.representante_cargo != null) flat.representanteCargo = ec.representante_cargo
  if (Object.keys(rt).length) flat.responsavelTecnico = { ...PADRAO_EMPRESA.responsavelTecnico, ...rt }
  if (br.logo != null) flat.logo = br.logo
  if (br.logoReduzida != null) flat.logoReduzida = br.logoReduzida
  if (br.corPrimaria != null) flat.corPrimaria = corDaMarca(br.corPrimaria)
  if (br.corSecundaria != null) flat.corSecundaria = corDaMarca(br.corSecundaria)
  if (Object.keys(up).length) flat.uploads = { ...PADRAO_EMPRESA.uploads, ...up }
  // Sem o campo = este usuário não pode ver as contas. Zera a cópia que o
  // navegador tenha guardado (localStorage) antes da restrição ou de outro login.
  flat.dadosBancarios = Array.isArray(doc.dados_bancarios) ? doc.dados_bancarios : []
  return flat
}

export function EmpresaProvider({ children }) {
  // EmpresaProvider é montado DENTRO de AuthProvider (main.jsx) — o token é a
  // condição de carregamento da configuração institucional. O valor em si nunca
  // é lido nem repassado adiante: serve apenas como sinal de "já autenticado".
  const { token } = useAuth()
  const [empresa, setEmpresa] = useState(() => {
    try {
      const salvo = localStorage.getItem(CHAVE_LS)
      if (!salvo) return PADRAO_EMPRESA
      const e = { ...PADRAO_EMPRESA, ...JSON.parse(salvo) }
      return { ...e, corPrimaria: corDaMarca(e.corPrimaria), corSecundaria: corDaMarca(e.corSecundaria) }
    } catch {
      return PADRAO_EMPRESA
    }
  })

  useEffect(() => {
    aplicarCSSVars(empresa.corPrimaria, empresa.corSecundaria)
  }, [empresa.corPrimaria, empresa.corSecundaria])

  // Aplica na inicialização
  useEffect(() => {
    aplicarCSSVars(empresa.corPrimaria, empresa.corSecundaria)
  }, [])

  // S7.1: carrega a configuração persistida no banco (singleton), com fallback localStorage.
  //
  // M-4 (fail-closed): /api/empresa exige autenticação; o efeito depende do token
  // (recarrega após login). `carregado` diz se ESTE navegador já leu o banco.
  //
  // 2026-12-01 — INCIDENTE: um navegador que nunca tinha lido o banco (GET com
  // token vencido) arrastou o seletor de cor; cada movimento gravava o estado
  // INTEIRO do navegador (campos vazios) e apagou os dados da empresa. Regras:
  //   1. nada é gravado antes de ler o banco com sucesso;
  //   2. cada salvamento envia SÓ o grupo alterado;
  //   3. a cor grava com espera (debounce), não a cada movimento.
  // Estado mais recente, para salvamentos seguidos não usarem um valor antigo.
  const estadoRef = useRef(empresa)
  estadoRef.current = empresa
  const [carregado, setCarregado] = useState(false)
  const [erroCarga, setErroCarga] = useState(null)
  const [tentativa, setTentativa] = useState(0)
  useEffect(() => {
    if (!token) { setCarregado(false); return }
    let vivo = true
    setErroCarga(null)
    // Leve: arquivos pesados (assinatura, carimbo…) vêm só via garantirUploads().
    fetch('/api/empresa?leve=1')
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json()
      })
      .then(data => {
        if (!vivo) return
        const flat = deGrupos(data?.config)
        // FV-COM-001: os parâmetros financeiros vêm do banco (Configurações →
        // Orçamento FV — preço e custos). O antigo CFG-04 só no navegador saiu.
        const fin = financeiroDaPolitica(data?.config?.fv_padroes?.comercial)
        setEmpresa(prev => {
          const novo = { ...prev, ...flat, financeiro: { ...prev.financeiro, ...fin } }
          try { localStorage.setItem(CHAVE_LS, JSON.stringify(novo)) } catch { /* cheio */ }
          return novo
        })
        setCarregado(true)
      })
      .catch((e) => {
        if (!vivo) return
        setErroCarga(e.message)
        // Token vencido costuma voltar renovado em instantes: tenta de novo.
        if (tentativa < 3) setTimeout(() => vivo && setTentativa((t) => t + 1), 1500 * (tentativa + 1))
      })
    return () => { vivo = false }
  }, [token, tentativa])

  // Grava só os grupos indicados. Sem leitura prévia do banco, recusa.
  async function persistirGrupos(estado, grupos, { permitirLimpar = false } = {}) {
    if (!carregado) {
      throw new Error('Os dados da empresa ainda não foram carregados do sistema. Recarregue a página antes de salvar.')
    }
    const todos = paraGrupos(estado)
    const corpo = Object.fromEntries(grupos.map((g) => [g, todos[g]]))
    if (permitirLimpar) corpo.permitir_limpar = true
    const r = await fetch('/api/empresa', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
    })
    if (!r.ok) {
      const e = await r.json().catch(() => ({}))
      throw new Error(e.erro || `HTTP ${r.status}`)
    }
  }

  // Aplica no estado (sem fechar sobre um `empresa` antigo) e grava os grupos.
  function aplicar(transformar, grupos, opcoes) {
    if (!carregado) return persistirGrupos(null, grupos, opcoes)   // recusa sem tocar no estado
    const atual = estadoRef.current
    const novo = { ...atual, ...transformar(atual) }
    estadoRef.current = novo
    setEmpresa(novo)
    try { localStorage.setItem(CHAVE_LS, JSON.stringify(novo)) } catch { /* cheio */ }
    return persistirGrupos(novo, grupos, opcoes)
  }

  /** Compatibilidade: grava só o que for de grupos conhecidos. */
  function salvar(dados) {
    const grupos = new Set()
    for (const k of Object.keys(dados)) grupos.add(GRUPO_DO_CAMPO[k] ?? 'empresa_config')
    return aplicar(() => dados, [...grupos])
  }

  function salvarRT(dados) {
    return aplicar(prev => ({ responsavelTecnico: { ...prev.responsavelTecnico, ...dados } }), ['responsavel_tecnico'])
  }

  // FV-COM-001: depois de salvar a política no banco, as telas legadas passam
  // a ler os mesmos valores sem recarregar. (O CFG-04 do navegador foi removido.)
  function aplicarPoliticaFv(politica) {
    setEmpresa(prev => ({ ...prev, financeiro: { ...prev.financeiro, ...financeiroDaPolitica(politica) } }))
  }

  // S7.1: salvadores institucionais. Salvar o formulário pode LIMPAR um campo
  // (ação explícita do usuário); os demais caminhos nunca apagam.
  function salvarEmpresa(dados, rt = null) {
    const novo = { ...dados }
    if (dados.nomeFantasia != null) novo.nomeEmpresa = dados.nomeFantasia
    const grupos = ['empresa_config']
    if (rt) grupos.push('responsavel_tecnico')
    return aplicar(prev => ({
      ...novo,
      ...(rt ? { responsavelTecnico: { ...prev.responsavelTecnico, ...rt } } : {}),
    }), grupos, { permitirLimpar: true })
  }

  // Cor: aplica na tela já; grava 700 ms depois do último movimento.
  const esperaBranding = useRef(null)
  function salvarBranding(dados) {
    const soCor = Object.keys(dados).every((k) => k === 'corPrimaria' || k === 'corSecundaria')
    if (!soCor) return aplicar(() => dados, ['branding'])
    estadoRef.current = { ...estadoRef.current, ...dados }
    setEmpresa(estadoRef.current)
    clearTimeout(esperaBranding.current)
    return new Promise((ok, falha) => {
      esperaBranding.current = setTimeout(() => {
        aplicar(() => ({}), ['branding']).then(ok, falha)
      }, 700)
    })
  }
  function salvarUploads(dados) {
    return aplicar(prev => ({ uploads: { ...PADRAO_EMPRESA.uploads, ...prev.uploads, ...dados } }), ['uploads'])
  }

  /**
   * Arquivos de `uploads` completos, para quem os USA (Configurações, snapshot
   * do responsável técnico). A leitura comum traz só o marcador ARQUIVO_OMITIDO.
   */
  const uploadsEmVoo = useRef(null)
  const garantirUploads = useCallback(() => {
    if (!uploadsEmVoo.current) {
      uploadsEmVoo.current = fetch('/api/empresa/uploads')
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() })
        .then((d) => {
          setEmpresa((prev) => ({ ...prev, uploads: { ...PADRAO_EMPRESA.uploads, ...prev.uploads, ...(d?.uploads ?? {}) } }))
          return true
        })
        .catch((e) => { uploadsEmVoo.current = null; throw e })
    }
    return uploadsEmVoo.current
  }, [])

  // S8.3.2 — salva o array de contas bancárias (substitui inteiro; remover conta é explícito)
  function salvarDadosBancarios(contas) {
    return aplicar(() => ({ dadosBancarios: Array.isArray(contas) ? contas : [] }), ['dados_bancarios'], { permitirLimpar: true })
  }

  function resetar() {
    setEmpresa(PADRAO_EMPRESA)
    localStorage.removeItem(CHAVE_LS)
    aplicarCSSVars(PADRAO_EMPRESA.corPrimaria, PADRAO_EMPRESA.corSecundaria)
  }

  return (
    <EmpresaCtx.Provider value={{ empresa, carregado, erroCarga, salvar, salvarRT, aplicarPoliticaFv, salvarEmpresa, salvarBranding, salvarUploads, garantirUploads, salvarDadosBancarios, resetar }}>
      {children}
    </EmpresaCtx.Provider>
  )
}

export function useEmpresa() {
  const ctx = useContext(EmpresaCtx)
  if (!ctx) throw new Error('useEmpresa deve estar dentro de EmpresaProvider')
  return ctx
}
