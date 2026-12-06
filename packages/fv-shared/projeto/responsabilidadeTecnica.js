/**
 * responsabilidadeTecnica.js — documento de responsabilidade do RT (2026-12-06).
 *
 * O responsável técnico pode ser engenheiro (CREA → ART) ou técnico industrial
 * em eletrotécnica (CFT/CRT → TRT). O sistema assumia sempre engenheiro/ART;
 * aqui o documento sai do REGISTRO cadastrado. Sem registro conhecido, o texto
 * fica neutro (ART/TRT) — nunca supõe.
 *
 * Aceita os três formatos de RT que circulam no sistema:
 *   Configurações  { tipoRegistro, registro, uf }
 *   Técnico        { tipo_registro, registro, uf }
 *   snapshot       { tipo_registro, numero_registro, uf }
 *   legado         { crea } | { cft }
 */

const CFT = Object.freeze({
  conselho: 'CFT', sigla: 'TRT', nome: 'Termo de Responsabilidade Técnica',
  sistema: 'SINCETI (Sistema CFT/CRT)', url: 'https://www.cft.org.br', profissional: 'técnico industrial',
})
const CREA = Object.freeze({
  conselho: 'CREA', sigla: 'ART', nome: 'Anotação de Responsabilidade Técnica',
  sistema: 'ART online do CREA', url: 'https://www.confea.org.br', profissional: 'engenheiro',
})
const NEUTRO = Object.freeze({
  conselho: 'CREA/CFT', sigla: 'ART/TRT', nome: 'ART (CREA) ou TRT (CFT)',
  sistema: 'sistema do conselho do responsável técnico', url: null, profissional: 'responsável técnico',
})

const texto = (v) => (v === null || v === undefined ? '' : String(v).trim())

/** 'CFT' | 'CREA' | null — conselho do RT pelo que está cadastrado. */
export function conselhoDoRT(rt) {
  const tipo = texto(rt?.tipoRegistro ?? rt?.tipo_registro ?? rt?.conselho).toUpperCase()
  if (/CFT|CRT|T[ÉE]CNIC/.test(tipo)) return 'CFT'
  if (/CREA|CONFEA/.test(tipo)) return 'CREA'
  if (texto(rt?.cft)) return 'CFT'
  if (texto(rt?.crea)) return 'CREA'
  return null
}

/** Documento que o RT emite: TRT (CFT), ART (CREA) ou neutro sem registro. */
export function documentoDeResponsabilidade(rt) {
  const c = conselhoDoRT(rt)
  return c === 'CFT' ? CFT : c === 'CREA' ? CREA : NEUTRO
}

/** "CFT 12345/RN", "CREA 0601234567/RN" ou '' sem número cadastrado. */
export function registroDoRT(rt) {
  const numero = texto(rt?.registro ?? rt?.numero_registro ?? rt?.cft ?? rt?.crea)
  if (!numero) return ''
  // O que foi cadastrado ("CRT-RN", "CFT") tem precedência sobre o conselho deduzido.
  const prefixo = texto(rt?.tipoRegistro ?? rt?.tipo_registro) || conselhoDoRT(rt)
  const uf = texto(rt?.uf).toUpperCase()
  const sufixoUf = uf && !numero.toUpperCase().endsWith(uf) && !texto(prefixo).toUpperCase().endsWith(uf) ? `/${uf}` : ''
  return [prefixo, `${numero}${sufixoUf}`].filter(Boolean).join(' ')
}
