/**
 * Plano de pastas do cliente no OneDrive (puro: só monta os caminhos, não toca em disco).
 *
 *   <ano corrente>/                          ← em "3 - Projetos"; na virada do ano a pasta vai para "4 - Instalados"
 *   <Nome> - <CPF/CNPJ só dígitos>/          ← documentos do cliente (unifilar etc.)
 *     <Concessionária>/                      ← o cliente pode ter mais de uma
 *       <Assunto> (<nº da solicitação>)/     ← Homologação, Mudança de rateio…
 *
 * Quem cria as pastas (Alice, na máquina com o OneDrive) segue este plano.
 */

const ASSUNTO_POR_MOTIVO = {
  ligacao_nova: 'Homologação',
  modificacao_contratual_conexao: 'Homologação',
  modificacao_projeto: 'Homologação',
  desconexao: 'Desconexão',
  alteracao_modalidade: 'Mudança de rateio',
  lista_compensacao: 'Mudança de rateio',
  email_fatura: 'Alteração de e-mail da fatura',
}

// Caracteres proibidos em nome de pasta no Windows + controle.
const limpa = (s) => String(s ?? '')
  .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/[. ]+$/, '')

const soDigitos = (s) => String(s ?? '').replace(/\D/g, '')

export function assuntoDoMotivo(motivo) {
  return ASSUNTO_POR_MOTIVO[motivo] || 'Homologação'
}

/**
 * @param {{ano?:number, nome:string, documento:string, concessionaria?:string, motivo?:string, protocolo?:string}} p
 * @returns {{ok:boolean, faltando:string[], cliente?:string, concessionaria?:string, solicitacao?:string|null, caminho_cliente?:string, caminho_solicitacao?:string|null}}
 */
export function planoPastaCliente({ nome, documento, concessionaria = 'Cosern', motivo, protocolo, ano = new Date().getFullYear() } = {}) {
  const doc = soDigitos(documento)
  const n = limpa(nome)
  const faltando = []
  if (!n) faltando.push('nome')
  if (doc.length !== 11 && doc.length !== 14) faltando.push('cpf_cnpj')
  if (faltando.length) return { ok: false, faltando }

  const cliente = `${n} - ${doc}`
  const conc = limpa(concessionaria) || 'Cosern'
  const prot = soDigitos(protocolo)
  const solicitacao = prot ? `${assuntoDoMotivo(motivo)} (${prot})` : null
  return {
    ok: true,
    faltando: [],
    ano: String(ano),
    cliente,
    concessionaria: conc,
    solicitacao,
    caminho_cliente: `${ano}/${cliente}`,
    caminho_solicitacao: solicitacao ? `${ano}/${cliente}/${conc}/${solicitacao}` : null,
  }
}
