import { PDFParse } from 'pdf-parse'
import { extrairDadosDoTexto, extrairFaseETensao, mapeiaGrupoTarifario, separarDocumentoMascarado, normalizarTextoOCR } from '../dominio/fatura/textoFatura.js'
import { obterIrradianciaCity, obterIrradianciaFallback } from '../data/irradianciaRN.js'
import { extrairTextoImagem, extrairTextoPdfEscaneado } from '../ai/ocrImagem.js'
import { precisaOCR } from '../ai/ocr.js'
import Anthropic from '@anthropic-ai/sdk'
import { getAnthropicKey } from '../ai/aiKeys.js'
import { CLAUDE_MODELO_PADRAO } from '../ai/adapters/claudeAdapter.js'

// ─── Foto de conta: OCR LOCAL; IA só de reserva (LGPD 2026-12-20) ────────────
// A conta traz nome, CPF/CNPJ, endereço e UC. Decisão do RT: o Gemini não trata
// dado pessoal. A foto é lida no servidor (Tesseract, português, sem rede) pelo
// MESMO parser do PDF; só se faltar o essencial a imagem vai ao Claude (API sem
// treino com os dados), e isso pode ser desligado com FATURA_IA_RESERVA=nenhuma.
const PROMPT_FATURA = `Você é especialista em faturas de energia elétrica brasileiras.
Analise esta imagem de conta de energia e extraia os dados do cliente.

Distribuidoras comuns: COSERN (RN), COELBA (BA), CELPE (PE), COELCE (CE), CEMIG (MG), COPEL (PR), ENEL, ENERGISA, EQUATORIAL, ELEKTRO, LIGHT, EDP, NEOENERGIA.

RETORNE APENAS JSON válido, sem markdown, sem explicação. Use null para campos não encontrados:
{
  "nome": "nome completo do cliente",
  "cpfCnpj": "CPF ou CNPJ do cliente (não da distribuidora)",
  "telefone": "telefone do cliente no formato (XX) 9XXXX-XXXX",
  "numeroCliente": "número da unidade consumidora (UC): rótulo \"NÚMERO DA UNIDADE CONSUMIDORA\" (padrão atual, formato 000.000.000-00) ou, em faturas antigas, \"CONTA CONTRATO\". NUNCA o código de débito em conta, o número do medidor, a nota fiscal ou a chave de acesso",
  "codigoInstalacao": "código da instalação SÓ se a fatura tiver um rótulo próprio diferente do número da UC; senão null",
  "endereco": "logradouro e número da unidade consumidora (sem bairro, CEP e cidade)",
  "bairro": "bairro da unidade consumidora",
  "cep": "CEP formato 00000-000",
  "cidade": "cidade",
  "estado": "sigla UF 2 letras",
  "distribuidora": "nome curto da distribuidora (ex: COSERN, COELBA)",
  "classificacao": "código tarifário exato (B1, B2, B3, A1, A2, A3, A3a, A4, AS)",
  "subgrupo": "Residencial / Comercial / Industrial / Rural / Poder Público",
  "grupoTarifario": "B (baixa tensão até 2,3kV) ou A (alta/média tensão acima)",
  "tipoLigacao": "Monofásico / Bifásico / Trifásico",
  "tensaoV": número da tensão de fornecimento em volts (ex: 127, 220, 380),
  "demandaContratadaKw": número da demanda contratada em kW (só para grupo A, null para B),
  "consumoKwh": número do consumo mensal atual em kWh,
  "historico12meses": [
    {"mes": "JAN/26", "consumo": 450},
    {"mes": "FEV/26", "consumo": 480}
  ],
  "valorR": valor total da fatura em reais como número,
  "valorKwh": tarifa em R$/kWh como número decimal (ex: 0.987)
}`

// ─── Claude Vision: reserva quando o OCR local não acha o essencial ──────────
const MIMES_CLAUDE = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

async function extrairComClaudeVision(buffer, mimeType) {
  const key = getAnthropicKey()
  if (!key) throw new Error('ANTHROPIC_API_KEY não configurada')
  if (!MIMES_CLAUDE.includes(mimeType)) throw new Error(`Formato ${mimeType} não suportado pelo Claude`)

  const client = new Anthropic({ apiKey: key, timeout: 60000 })
  const msg = await client.messages.create({
    model: CLAUDE_MODELO_PADRAO,
    max_tokens: 2048,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mimeType, data: buffer.toString('base64') } },
        { type: 'text', text: PROMPT_FATURA },
      ],
    }],
  })
  const text = (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('')
  console.log(`🖼️ Fatura extraída com ${CLAUDE_MODELO_PADRAO}`)
  return parseJsonIA(text, 'Claude')
}

// Remove markdown se presente; isola o objeto JSON caso venha texto ao redor
function parseJsonIA(texto, provedor) {
  const semMarkdown = String(texto || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()
  const ini = semMarkdown.indexOf('{')
  const fim = semMarkdown.lastIndexOf('}')
  const jsonStr = ini >= 0 && fim > ini ? semMarkdown.slice(ini, fim + 1) : semMarkdown
  try {
    return JSON.parse(jsonStr)
  } catch {
    throw new Error(`Resposta do ${provedor} não é JSON válido`)
  }
}

// Endpoint de debug: retorna o texto bruto do PDF linha por linha
export async function debugFatura(req, res) {
  // Devolve o texto INTEIRO da conta (nome, CPF, endereço): só fora de produção.
  if (process.env.NODE_ENV === 'production') return res.status(404).json({ erro: 'Não encontrado' })
  try {
    if (!req.file) return res.status(400).json({ erro: 'Nenhum arquivo enviado' })
    const parser = new PDFParse({ data: req.file.buffer })
    const textResult = await parser.getText()
    await parser.destroy()
    const linhas = (textResult.text || '').split('\n').map((l, i) => ({ linha: i + 1, texto: l }))
    res.json({ totalLinhas: linhas.length, linhas })
  } catch (err) {
    res.status(500).json({ erro: err.message })
  }
}

/** A leitura serve ao dimensionamento se trouxe consumo e a distribuidora/classe. */
export function temEssencialDaFatura(d) {
  return !!d && Number(d.consumoKwh) > 0 && !!(d.distribuidora || d.classificacao)
}

/** Resposta da reserva (Claude) no mesmo formato da leitura do PDF. */
function respostaDaIA(dadosIA, metodo) {
  const { fase, tensao } = extrairFaseETensao(dadosIA.tipoLigacao)
  const grupoTarifario = dadosIA.grupoTarifario || mapeiaGrupoTarifario(dadosIA.classificacao)
  const cidade = dadosIA.cidade || null
  const estado = dadosIA.estado || null
  const irradiancia = (cidade && estado)
    ? (obterIrradianciaCity(cidade, estado) || obterIrradianciaFallback(estado))
    : (estado ? obterIrradianciaFallback(estado) : null)
  const historico = Array.isArray(dadosIA.historico12meses)
    ? dadosIA.historico12meses.filter(h => h && typeof h.consumo === 'number' && h.consumo > 0)
    : []
  const mediaAnual = historico.length > 0
    ? Math.round(historico.reduce((s, h) => s + h.consumo, 0) / historico.length)
    : (dadosIA.consumoKwh || null)
  return {
    ...dadosIA,
    ...separarDocumentoMascarado(dadosIA.cpfCnpj),
    grupoTarifario,
    fase,
    tensao: dadosIA.tensaoV || tensao,
    irradiancia,
    mediaAnual,
    historico12Meses: historico.length > 0 ? historico : null,
    periodoMeses: historico.length || null,
    valorR: dadosIA.valorR || null,
    _metodo: metodo,
    _extraidoEm: new Date().toISOString(),
  }
}

export async function extrairDadosFatura(req, res) {
  try {
    if (!req.file) return res.status(400).json({ erro: 'Nenhum arquivo enviado' })

    const mimeType = req.file.mimetype || ''
    const isImagem = mimeType.startsWith('image/') ||
      /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(req.file.originalname || '')

    console.log(`📄 Processando fatura (${mimeType || 'tipo desconhecido'})`)

    // ── Imagem → OCR local (Tesseract); Claude só de reserva ─────────────────
    if (isImagem) {
      const ocr = await extrairTextoImagem(req.file.buffer)
      const dadosOcr = ocr.texto ? extrairDadosDoTexto(normalizarTextoOCR(ocr.texto)) : null
      if (temEssencialDaFatura(dadosOcr)) {
        console.log(`🖼️ Foto da conta lida no servidor (OCR local, confiança ${ocr.confianca ?? '—'})`)
        return res.json({ ...dadosOcr, _metodo: 'ocr_local', _confianca_ocr: ocr.confianca, _extraidoEm: new Date().toISOString() })
      }

      const imgMime = mimeType.startsWith('image/') ? mimeType : 'image/jpeg'
      const reservaLigada = String(process.env.FATURA_IA_RESERVA || 'claude').toLowerCase() !== 'nenhuma'
      if (reservaLigada && getAnthropicKey() && MIMES_CLAUDE.includes(imgMime)) {
        try {
          const dadosIA = await extrairComClaudeVision(req.file.buffer, imgMime)
          console.log('🖼️ Foto da conta: OCR local insuficiente, extraída pela reserva (Claude)')
          return res.json(respostaDaIA(dadosIA, 'claude_vision'))
        } catch (errClaude) {
          console.warn('⚠️ Reserva (Claude) falhou ao ler a foto da conta:', String(errClaude?.message || '').slice(0, 200))
        }
      }
      // Leitura parcial do OCR ainda ajuda o preenchimento manual.
      if (dadosOcr && Object.values(dadosOcr).some((v) => v !== null && v !== '' && !(Array.isArray(v) && !v.length))) {
        return res.json({ ...dadosOcr, _metodo: 'ocr_local_parcial', _confianca_ocr: ocr.confianca,
          _aviso: 'Leitura parcial da foto: confira e complete os campos. O PDF da conta dá leitura completa.',
          _extraidoEm: new Date().toISOString() })
      }
      return res.status(422).json({ erro: 'Não foi possível ler a foto da conta. Envie o PDF da conta ou preencha manualmente.' })
    }

    // ── PDF → PDFParse (lógica original) ────────────────────────────────────
    let textoOriginal = ''
    try {
      const parser = new PDFParse({ data: req.file.buffer })
      const textResult = await parser.getText()
      textoOriginal = textResult.text || ''
      await parser.destroy()
    } catch (pdfErr) {
      console.warn('⚠️ PDF parse falhou:', pdfErr.message)
      return res.json(templateVazio('Não foi possível extrair dados do PDF.'))
    }

    // PDF escaneado (sem texto): OCR local, no servidor.
    if (precisaOCR(textoOriginal)) {
      const ocr = await extrairTextoPdfEscaneado(req.file.buffer)
      if (!ocr.texto.trim()) return res.json(templateVazio('PDF sem texto legível. Preencha manualmente.'))
      const dadosOcr = extrairDadosDoTexto(normalizarTextoOCR(ocr.texto))
      console.log(`✓ PDF escaneado lido no servidor (OCR local, confiança ${ocr.confianca ?? '—'})`)
      return res.json({ ...dadosOcr, _metodo: 'ocr_local', _confianca_ocr: ocr.confianca })
    }

    const dados = extrairDadosDoTexto(textoOriginal)
    // LGPD: o log registra só que leu e o que serve ao dimensionamento — nunca nome, CPF ou endereço.
    console.log('✓ Fatura lida (PDF):', {
      distribuidora: dados.distribuidora, classificacao: dados.classificacao,
      tipoLigacao: dados.tipoLigacao, consumo: dados.consumoKwh,
    })

    res.json(dados)
  } catch (err) {
    console.error('❌ Erro:', err.message)
    res.status(500).json({ erro: 'Erro ao processar PDF' })
  }
}

function templateVazio(aviso) {
  return {
    nome: null, cpfCnpj: null, numeroCliente: null, codigoInstalacao: null,
    endereco: null, bairro: null, cep: null, cidade: null, estado: null,
    distribuidora: null, classificacao: null, subgrupo: null, tipoLigacao: null,
    consumoKwh: null, mediaAnual: null, historico12Meses: null, periodoMeses: null,
    valorR: null, valorKwh: null, aviso,
    // Dados auto-preenchimento etapa 2
    grupoTarifario: null,
    fase: null,
    tensao: null,
    irradiancia: null,
  }
}
