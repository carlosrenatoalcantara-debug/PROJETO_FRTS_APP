/**
 * arquivosReservados.js — quem pode receber a assinatura, o carimbo e as contas
 * bancárias da empresa (2027-01-02).
 *
 * A imagem da assinatura do responsável técnico serve para assinar documento em
 * nome da empresa: só sai para quem vê Configurações. Até aqui saía para qualquer
 * usuário e, dentro do snapshot do RT, até na proposta pública (sem login).
 *
 * Módulo PURO: sem banco, sem Express.
 */
import { podeBloco, podeEmAlgum } from '../../services/rbacBlocos.js'

/** Marcador que substitui um arquivo na resposta. O PUT nunca o grava. */
export const ARQUIVO_OMITIDO = '__arquivo_omitido__'
export const CAMPOS_RESERVADOS = Object.freeze(['assinatura', 'carimbo'])
const LIMITE_LEVE = 1024

/** `permissoes` = níveis por bloco (req.permissoes). Sem eles, não pode. */
export function podeVerArquivosReservados(permissoes) {
  return podeBloco(permissoes, 'configuracoes', 'visualizar')
}

/** Contas bancárias da empresa: quem vê Configurações ou Financeiro. */
export function podeVerDadosBancarios(permissoes) {
  return podeEmAlgum(permissoes, ['configuracoes', 'financeiro'], 'visualizar')
}

/**
 * Arquivos pesados viram marcador; assinatura e carimbo viram marcador em
 * qualquer tamanho quando `reservar` (quem lê não vê Configurações).
 */
export function uploadsLeves(uploads, { reservar = false } = {}) {
  const saida = {}
  for (const [k, v] of Object.entries(uploads ?? {})) {
    const reservado = reservar && CAMPOS_RESERVADOS.includes(k) && Boolean(v)
    const pesado = typeof v === 'string' && v.length > LIMITE_LEVE
    saida[k] = reservado || pesado ? ARQUIVO_OMITIDO : v
  }
  return saida
}

/** Identificação congelada do RT sem as imagens. Não altera o original. */
export function identificacaoSemImagens(snap) {
  if (!snap || typeof snap !== 'object') return snap ?? null
  const limpo = { ...snap }
  for (const c of CAMPOS_RESERVADOS) delete limpo[c]
  return limpo
}

/** Governança do projeto com a identificação do RT sem imagens (cópia). */
export function governancaSemImagens(gov) {
  if (!gov?.snapshot_tecnico_identificacao) return gov
  return { ...gov, snapshot_tecnico_identificacao: identificacaoSemImagens(gov.snapshot_tecnico_identificacao) }
}
