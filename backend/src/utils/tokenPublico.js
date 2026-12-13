/**
 * tokenPublico.js — credencial dos links públicos de proposta (/p/:token,
 * /proposta/:token). Quem tem o link vê a proposta e pode aceitá-la, então o
 * token precisa ser impossível de adivinhar: 24 bytes de crypto (192 bits),
 * em base64url (seguro em URL, 32 caracteres).
 *
 * Os links emitidos antes (formato adivinhável) continuam valendo até vencer:
 * a busca é pelo texto do token, e nada aqui os invalida.
 */
import crypto from 'node:crypto'

export function tokenPublicoAleatorio() {
  return crypto.randomBytes(24).toString('base64url')
}
