/**
 * templatesApi.js — templates de documento da organização (2026-12-05).
 * Erros do servidor chegam como ErroHttp com `codigo` e `corpo.erros[]`.
 */
import { apiJson } from './http'

const JSON_H = { 'Content-Type': 'application/json' }
const B = '/api/templates'

export const catalogoTemplates = () => apiJson(`${B}/catalogo`, { cache: 'no-store' })
export const listarTemplates = ({ arquivados = false } = {}) =>
  apiJson(`${B}${arquivados ? '?arquivados=1' : ''}`, { cache: 'no-store' }).then((d) => d.templates ?? [])
export const obterTemplate = (id) => apiJson(`${B}/${id}`, { cache: 'no-store' }).then((d) => d.template)
export const criarTemplate = (corpo) =>
  apiJson(B, { method: 'POST', headers: JSON_H, body: JSON.stringify(corpo) }).then((d) => d.template)
export const salvarTemplate = (id, corpo) =>
  apiJson(`${B}/${id}`, { method: 'PUT', headers: JSON_H, body: JSON.stringify(corpo) }).then((d) => d.template)
export const arquivarTemplate = (id) => apiJson(`${B}/${id}/arquivar`, { method: 'POST' }).then((d) => d.template)
export const restaurarTemplate = (id) => apiJson(`${B}/${id}/restaurar`, { method: 'POST' }).then((d) => d.template)

/** Mesma regra do servidor, para avisar enquanto digita (o servidor decide). */
const RE_CAMPO = /\{\{\s*([a-z_]+\.[a-z_]+)\s*\}\}/g
export function problemasNoTexto(texto, chavesValidas) {
  const t = String(texto ?? '')
  const desconhecidos = [...new Set([...t.matchAll(RE_CAMPO)].map((m) => m[1]))].filter((c) => !chavesValidas.has(c))
  const erros = desconhecidos.map((c) => `campo desconhecido {{${c}}}`)
  const resto = t.replace(RE_CAMPO, '')
  if (resto.includes('{{') || resto.includes('}}')) erros.push('"{{" ou "}}" fora do formato {{grupo.campo}}')
  return erros
}
export const apagarTemplate = (id) => apiJson(`${B}/${id}`, { method: 'DELETE' })
