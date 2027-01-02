/**
 * Chave do telhado na Necessidade — P1-FV-LOCAL-01.
 *
 * Mora em `EmpresaConfig.fv_padroes.telhado_na_necessidade`, ligada e desligada
 * em Configurações (sem variável de ambiente). Sem configuração, sem banco ou em
 * erro: DESLIGADA, que é o comportamento de sempre.
 */
import mongoose from 'mongoose'
import { EmpresaConfig } from '../models/EmpresaConfig.js'

export async function telhadoNaNecessidade() {
  if (mongoose.connection.readyState !== 1) return false
  try {
    const c = await EmpresaConfig.findOne({ chave: 'default' }, { 'fv_padroes.telhado_na_necessidade': 1 }).lean()
    return c?.fv_padroes?.telhado_na_necessidade === true
  } catch { return false }
}
