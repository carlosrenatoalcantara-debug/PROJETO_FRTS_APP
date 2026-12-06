/**
 * fichaFabricante.js — comparação campo a campo entre o cadastro e a ficha do
 * fabricante lida pelo AE (POST /api/equipamentos/:id/ficha).
 *
 * A regra vive no fv-shared (mesma usada pela Safira no backend); este módulo
 * só a reexporta para os imports existentes da tela.
 */
export {
  SITUACAO, mesmoValor, compararComFicha, aplicarFicha,
} from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
