/**
 * cifraCampo.js — LGPD Fase 2 (2026-12-21)
 *
 * Cifra de CAMPO para dado pessoal em repouso (CPF/CNPJ, telefone, e-mail):
 *   • AES-256-GCM, IV aleatório por valor → "enc:v1:<iv>:<tag>:<cifra>" (base64url).
 *     O mesmo CPF gravado duas vezes vira dois textos diferentes.
 *   • Índice cego (HMAC-SHA256) do valor NORMALIZADO para buscar e impedir
 *     duplicidade sem decifrar: "123.456.789-01" e "12345678901" dão o mesmo hash.
 *
 * Chaves: derivadas (HKDF-SHA256) da ENCRYPTION_KEY (64 hex = 32 bytes), uma para
 * cifrar e outra para o índice — o hash não serve para decifrar nada.
 * Derivação feita UMA vez (a do EncryptionService roda PBKDF2 100k por valor:
 * inviável para listar clientes).
 *
 * Sem ENCRYPTION_KEY: em produção RECUSA gravar (fail-closed); fora dela grava
 * em claro com um aviso (dev/testes sem chave).
 */
import crypto from 'node:crypto'

export const PREFIXO = 'enc:v1:'
let _chaves = null
let _avisou = false

function chaveMestra() {
  const hex = process.env.ENCRYPTION_KEY
  if (!hex) return null
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error('ENCRYPTION_KEY inválida: use 64 caracteres hexadecimais (32 bytes).')
  return Buffer.from(hex, 'hex')
}

function chaves() {
  const mestra = chaveMestra()
  if (!mestra) return null
  if (_chaves && _chaves.origem.equals(mestra)) return _chaves
  const derivar = (rotulo) => Buffer.from(crypto.hkdfSync('sha256', mestra, Buffer.from('fortesolar-pii'), Buffer.from(rotulo), 32))
  _chaves = { origem: mestra, cifra: derivar('cifra-v1'), indice: derivar('indice-v1') }
  return _chaves
}

/** Chave disponível? Em produção, sem ela nada pessoal é gravado. */
export function cifraAtiva() {
  if (chaves()) return true
  if (process.env.NODE_ENV === 'production') {
    throw Object.assign(new Error('ENCRYPTION_KEY ausente: dado pessoal não é gravado em claro em produção.'), { status: 503, codigo: 'CIFRA_INDISPONIVEL' })
  }
  if (!_avisou) { console.warn('⚠️ ENCRYPTION_KEY ausente (fora de produção): dados pessoais gravados SEM cifra.'); _avisou = true }
  return false
}

export const estaCifrado = (v) => typeof v === 'string' && v.startsWith(PREFIXO)
const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

/** Cifra um valor; vazio e já-cifrado passam como estão. */
export function cifrar(valor) {
  if (vazio(valor) || estaCifrado(valor)) return valor
  if (!cifraAtiva()) return valor
  const { cifra } = chaves()
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', cifra, iv)
  const dados = Buffer.concat([c.update(String(valor), 'utf8'), c.final()])
  return `${PREFIXO}${iv.toString('base64url')}:${c.getAuthTag().toString('base64url')}:${dados.toString('base64url')}`
}

/** Decifra; texto em claro (registro antigo) volta como está. Falha → null (nunca o texto cifrado). */
export function decifrar(valor) {
  if (!estaCifrado(valor)) return valor
  const k = chaves()
  if (!k) return null
  try {
    const [iv, tag, dados] = valor.slice(PREFIXO.length).split(':')
    const d = crypto.createDecipheriv('aes-256-gcm', k.cifra, Buffer.from(iv, 'base64url'))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([d.update(Buffer.from(dados, 'base64url')), d.final()]).toString('utf8')
  } catch {
    console.error('⚠️ cifraCampo: valor não decifra (chave trocada ou dado corrompido)')
    return null
  }
}

/** Normalização por tipo — a mesma pessoa, escrita de jeitos diferentes, dá o mesmo índice. */
export const NORMALIZAR = Object.freeze({
  email: (v) => String(v).trim().toLowerCase(),
  documento: (v) => String(v).replace(/\D/g, ''),
  telefone: (v) => String(v).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''),
})

/** Índice cego; null para vazio ou quando não há chave (fora de produção). */
export function indiceCego(valor, tipo) {
  if (vazio(valor)) return null
  const v = estaCifrado(valor) ? decifrar(valor) : valor
  if (vazio(v)) return null
  const norm = (NORMALIZAR[tipo] ?? String)(v)
  if (!norm) return null
  if (!cifraAtiva()) return null
  return crypto.createHmac('sha256', chaves().indice).update(`${tipo}:${norm}`).digest('base64url')
}

/** Só para testes: esquece as chaves derivadas (troca de ENCRYPTION_KEY). */
export function _reiniciarCifra() { _chaves = null; _avisou = false }
