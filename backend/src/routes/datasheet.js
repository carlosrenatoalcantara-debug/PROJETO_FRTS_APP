import { Router } from 'express'
import { uploadDatasheet } from '../middleware/uploadDatasheet.js'
import {
  extrairDatasheet,
  criarPainelManual,
  criarInversorManual,
  listarFabricantesAprendidos,
  verificarDuplicata,
  diagnosticoIA,
} from '../controllers/datasheetController.js'
import { extrairDatasheetMulti } from '../controllers/datasheetMultiController.js'  // P0-INV-01C
import { buscarNaWeb } from '../controllers/datasheetBuscaWebController.js'

const router = Router()

// 2026-12-12 — LEITOR ÚNICO: todo tipo (módulo, inversor, carregador, bateria) passa
// por extrair-multi (Gemini → reservas → leitor de texto). A rota antiga do módulo
// (que só usava o Claude) agora é um apelido com tipo=modulo.
router.post('/extrair-datasheet',    uploadDatasheet(), (req, res) => {
  req.tipoLeitor = req.query?.tipo || 'modulo'
  return extrairDatasheetMulti(req, res)
})
router.post('/extrair-multi',        uploadDatasheet(), extrairDatasheetMulti)  // P0-INV-01C
// 2026-12-13 — cadastro novo sem PDF: fabricante + modelo → busca, baixa e lê a ficha oficial.
router.post('/buscar-na-web',        buscarNaWeb)
void extrairDatasheet
router.post('/painel',               criarPainelManual)
router.post('/inversor',             criarInversorManual)
router.get('/fabricantes-aprendidos', listarFabricantesAprendidos)
router.get('/diagnostico-ia',        diagnosticoIA)
router.get('/verificar-duplicata',   verificarDuplicata)

export default router
