/** telhado.js — P1-FV-LOCAL-01. A regra mora em `@fortesolar/fv-shared/telhado`; aqui só a chave. */
export {
  TIPOS_TELHADO, APOIOS_TELHADO, pedeApoio, apoioSugerido, validarTelhado, telhadoDoProjeto, textoDoTelhado,
} from '@fortesolar/fv-shared/telhado'

/** O servidor diz se a empresa ligou o telhado na Necessidade (Configurações). */
export const telhadoLigado = (projeto) => projeto?.recursos?.telhado_na_necessidade === true
