/**
 * Chaves do módulo FV ligadas e desligadas em Configurações, sem variável de
 * ambiente. Moram em `EmpresaConfig.fv_padroes`:
 *   telhado_na_necessidade — P1-FV-LOCAL-01
 *   cotacao_kit            — P1-COT-KIT-01
 *
 * Sem configuração, sem banco ou em erro: DESLIGADA, o comportamento de sempre.
 */
import mongoose from 'mongoose'
import { EmpresaConfig } from '../models/EmpresaConfig.js'

export const CHAVES_FV = Object.freeze(['telhado_na_necessidade', 'cotacao_kit'])

/** Só as chaves ligadas: `{ cotacao_kit: true }`. Nenhuma ligada: `{}`. */
export async function chavesFvLigadas() {
  if (mongoose.connection.readyState !== 1) return {}
  try {
    const c = await EmpresaConfig.findOne({ chave: 'default' }, Object.fromEntries(CHAVES_FV.map((k) => [`fv_padroes.${k}`, 1]))).lean()
    return Object.fromEntries(CHAVES_FV.filter((k) => c?.fv_padroes?.[k] === true).map((k) => [k, true]))
  } catch { return {} }
}

export const telhadoNaNecessidade = async () => (await chavesFvLigadas()).telhado_na_necessidade === true
export const cotacaoKitLigada = async () => (await chavesFvLigadas()).cotacao_kit === true
