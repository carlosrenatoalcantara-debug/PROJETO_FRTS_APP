import express from 'express'
import { Lead } from '../models/Lead.js'
import { criarLimitador } from '../services/limiteSolicitacoesSite.js'
import { ipDoCliente } from '../security/ipDoCliente.js'

const router = express.Router()

// Rota PÚBLICA: sem estes freios, qualquer um gravava leads sem fim (e com
// campos enormes) no Atlas M0, que tem 512 MB e não tem backup.
const MIN = 60 * 1000
export const limitadorCalculadora = criarLimitador({
  ip: { intervaloMs: 10 * 1000, janelaMs: 10 * MIN, max: 5 },
  email: { janelaMs: 60 * MIN, max: 3 },
  total: { janelaMs: 60 * MIN, max: 120 },
})
export const TAMANHO_MAX_CAMPO = Object.freeze({ nome: 120, email: 200, telefone: 40, cidade: 120 })
// Corpo pequeno: montado antes do parser global de 50 MB (server.js).
export const corpoCalculadora = express.json({ limit: '10kb' })

const numeroOuNulo = (v) => (Number.isFinite(Number(v)) ? Number(v) : null)

// POST /api/calculadora - Receber submissões da calculadora solar
router.post('/', async (req, res) => {
  try {
    const {
      nome,
      email,
      telefone,
      cidade,
      consumoMedio,
      sistemaKwp,
      economiaMensal,
      economiaAnual,
      data,
    } = req.body

    // Validação básica
    if (!nome || !email || !telefone || !consumoMedio) {
      return res.status(400).json({
        erro: 'Nome, email, telefone e consumo são obrigatórios'
      })
    }
    for (const [campo, max] of Object.entries(TAMANHO_MAX_CAMPO)) {
      const valor = { nome, email, telefone, cidade }[campo]
      if (valor !== undefined && valor !== null && (typeof valor !== 'string' || valor.length > max)) {
        return res.status(400).json({ erro: `Campo "${campo}" deve ser texto com até ${max} caracteres.` })
      }
    }
    const consumo = numeroOuNulo(consumoMedio)
    if (consumo === null || consumo <= 0) {
      return res.status(400).json({ erro: 'Consumo deve ser número > 0.' })
    }

    const chave = { ip: ipDoCliente(req), email: email.trim().toLowerCase() }
    const lim = limitadorCalculadora.verificar(chave)
    if (!lim.ok) {
      res.set('Retry-After', String(lim.espera_s))
      return res.status(429).json({ erro: lim.motivo })
    }
    limitadorCalculadora.registrar(chave)

    // EXCEÇÃO DELIBERADA A M-4 — rota PÚBLICA (/api/calculadora), sem autenticação:
    // capta lead de visitante anônimo do site. Não existe tenant na requisição, por
    // definição. O lead nasce com empresa_id null e é roteado para uma organização
    // por decisão comercial posterior (fora do escopo da Fase 0.5).
    const novoLead = new Lead({
      nome,
      email,
      telefone,
      empresa: 'N/A',
      origem: 'website',
      status: 'prospect',
      tags: ['calculadora-solar', `cidade-${cidade ?? ''}`],
      notas: `Consumo: ${consumo} kWh/mês | Sistema necessário: ${numeroOuNulo(sistemaKwp)} kWp | Economia anual: R$ ${numeroOuNulo(economiaAnual)}`,
      valor_estimado_r: numeroOuNulo(economiaAnual) ?? 0,
      probabilidade_fechamento_pct: 10,
    })

    await novoLead.save()

    res.status(201).json({
      sucesso: true,
      mensagem: 'Calculadora submetida com sucesso! Entraremos em contato em breve.',
      leadId: novoLead._id,
    })
  } catch (erro) {
    console.error('Erro ao processar calculadora:', erro)
    res.status(500).json({
      erro: 'Erro ao processar submissão da calculadora'
    })
  }
})

export default router
