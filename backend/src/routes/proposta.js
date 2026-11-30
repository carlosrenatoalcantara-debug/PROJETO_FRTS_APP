import { Router } from 'express'
import {
  gerarPropostaComercial,
  baixarProposta,
  visualizarProposta,
  gerarPropostaDeGrupo,
} from '../controllers/propostaController.js'

const router = Router({ mergeParams: true })

// POST para gerar e baixar proposta (download direto)
router.post('/gerar', gerarPropostaComercial)

// GET para baixar proposta salva
router.get('/download', baixarProposta)

// POST para gerar proposta como preview (base64)
router.post('/visualizar', visualizarProposta)

// FV-ORC-001 — PDF da proposta de GRUPO (todas as opções), só leitura
router.get('/grupo', gerarPropostaDeGrupo)

export default router
