/**
 * Congelamento do unifilar + memorial de cálculo num marco — 2026-12-07.
 *
 * PURO. Decide se o marco pode congelar e monta o conteúdo com o hash.
 *
 *   • homologação enviada: congela SEMPRE — é registro do que foi enviado,
 *     mesmo que o memorial tenha ressalva (a ressalva fica gravada junto);
 *   • Projeto Executivo: só emite com o memorial montado e sem item não
 *     conforme. Lacuna de cadastro não impede (fica registrada).
 */
import { calcularHash } from '../baseline/congelarOrcamento.js'

export const MARCOS = Object.freeze({
  homologacao_enviada: 'Homologação enviada à concessionária',
  executivo_emitido: 'Projeto Executivo emitido',
  as_built: 'As-Built (o que foi instalado)',
})

/** `null` quando pode; senão `{ codigo, motivo }`. */
export function impedimentoDoMarco(marco, memorial) {
  if (!MARCOS[marco]) return { codigo: 'MARCO_INVALIDO', motivo: `Marco desconhecido: ${marco}` }
  // As-Built segue a mesma régua do Executivo: só registra obra com memorial conforme.
  if (marco !== 'executivo_emitido' && marco !== 'as_built') return null
  if (!memorial || memorial.situacao === 'impedido') {
    return { codigo: 'MEMORIAL_IMPEDIDO', motivo: memorial?.impedimento?.motivo ?? 'O memorial de cálculo não pôde ser montado.' }
  }
  if (memorial.situacao === 'nao_conforme') {
    return { codigo: 'MEMORIAL_NAO_CONFORME',
      motivo: `O memorial tem item não conforme: ${(memorial.conclusao?.nao_conformes ?? []).join('; ')}. Corrija antes de emitir.` }
  }
  return null
}

/** Conteúdo congelado + hash de integridade (SVG e memorial juntos). */
export function montarCongelamento({ marco, revisao, unifilar, memorial, por = null, em = new Date(), extras = {} }) {
  const conteudo = {
    marco, revisao,
    unifilar_svg: unifilar?.svg ?? null,
    especificacoes: unifilar?.especificacoes ?? null,
    memorial: memorial ?? null,
    // lista de material (Executivo) e ativos instalados (As-Built) entram no hash
    ...extras,
  }
  return {
    ...conteudo,
    situacao: memorial?.situacao ?? null,
    criado_em: em,
    criado_por: por,
    hash: calcularHash(conteudo),
  }
}

/** Rótulo "Rev 00". */
export const rotuloRevisao = (n) => `Rev ${String(n).padStart(2, '0')}`
