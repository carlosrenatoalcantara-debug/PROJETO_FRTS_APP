/**
 * estadoLeitura.js — 2026-12-12
 *
 * Diz POR QUE uma leitura de ficha não deu certo, sem confundir os casos.
 * Regra: falha de leitura nunca vira "ficha não encontrada".
 */

export const ESTADO_LEITURA = Object.freeze({
  OK: 'ok',
  COTA: 'limite_gemini',              // Gemini sem cota agora — tentar mais tarde
  ILEGIVEL: 'ilegivel',               // PDF sem texto e a IA não leu
  INTERPRETACAO: 'falha_interpretacao', // a IA respondeu fora do formato
  SEM_MODELOS: 'sem_modelos',         // leu, mas não identificou modelo nenhum
  IA_INDISPONIVEL: 'ia_indisponivel', // chave/credencial/rede
})

const MENSAGEM = {
  [ESTADO_LEITURA.OK]: 'Ficha lida.',
  [ESTADO_LEITURA.COTA]: 'O Gemini está no limite de uso agora. A ficha não foi lida — tente de novo em alguns minutos (a Safira tenta sozinha na próxima rodada).',
  [ESTADO_LEITURA.ILEGIVEL]: 'O PDF não tem texto selecionável (é imagem/scan) e a leitura por IA não respondeu. Envie um PDF com texto ou tente mais tarde.',
  [ESTADO_LEITURA.INTERPRETACAO]: 'A IA leu o PDF mas respondeu fora do formato. Tente de novo; se repetir, preencha à mão.',
  [ESTADO_LEITURA.SEM_MODELOS]: 'O PDF foi lido, mas nenhum modelo foi identificado nele. Confira se é a ficha técnica (datasheet) e não um manual ou catálogo.',
  [ESTADO_LEITURA.IA_INDISPONIVEL]: 'A leitura por IA não respondeu (chave, crédito ou rede). Só a leitura de texto rodou.',
}

export const mensagemDoEstado = (estado) => MENSAGEM[estado] ?? MENSAGEM[ESTADO_LEITURA.SEM_MODELOS]

/**
 * @param {{ok?:boolean, total?:number, tentativas?:Array<{provider,ok,motivo,pulado}>}} r  resultado do orquestrador
 * @param {string} [textoOCR]
 */
export function estadoDaLeitura(r, textoOCR = '') {
  if (r?.ok && (r.total ?? 1) > 0) return ESTADO_LEITURA.OK
  const ias = (r?.tentativas ?? []).filter((t) => t && t.provider !== 'internal' && !t.pulado)
  const motivos = ias.map((t) => String(t.motivo ?? '')).join(' | ')
  if (/COTA_GEMINI|\b429\b|quota|RESOURCE_EXHAUSTED/i.test(motivos)) return ESTADO_LEITURA.COTA
  if (/INTERPRETACAO|JSON|Unexpected token/i.test(motivos)) return ESTADO_LEITURA.INTERPRETACAO
  const iaLeu = ias.some((t) => t.ok)
  if (!iaLeu && String(textoOCR ?? '').trim().length < 200) return ESTADO_LEITURA.ILEGIVEL
  if (!iaLeu && ias.length) return ESTADO_LEITURA.IA_INDISPONIVEL
  return ESTADO_LEITURA.SEM_MODELOS
}

/** Estados em que vale tentar a mesma ficha de novo mais tarde. */
export const ESTADOS_TEMPORARIOS = new Set([ESTADO_LEITURA.COTA, ESTADO_LEITURA.IA_INDISPONIVEL, ESTADO_LEITURA.INTERPRETACAO])
