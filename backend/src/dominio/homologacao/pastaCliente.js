/**
 * Plano de pastas do cliente no OneDrive (puro: só monta os caminhos, não toca em disco).
 *
 *   <ano em que o projeto começou>/           ← em "3 - Projetos"; depois vai para "4 - Instalados"
 *     <Nome> - <CPF/CNPJ só dígitos>/         ← RAIZ do cliente: documentos pessoais e afins
 *       <Nome do projeto>/                    ← um por projeto/endereço (contrato, unifilar, procuração,
 *                                               retorno da instalação…)
 *         <Concessionária>/                   ← o cliente pode ter mais de uma
 *           <Assunto> (<nº da solicitação>)/  ← Homologação, Mudança de rateio…
 *
 * Quem cria as pastas segue este plano. Mesmo cliente, mesmo ano, outro projeto = outra pasta de projeto.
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
 * @param {{ano?:number, nome:string, projeto:string, documento:string, concessionaria?:string, motivo?:string, protocolo?:string}} p
 * @returns {{ok:boolean, faltando:string[], cliente?:string, concessionaria?:string, solicitacao?:string|null, caminho_cliente?:string, caminho_projeto?:string, caminho_solicitacao?:string|null}}
 */
export function planoPastaCliente({ nome, documento, projeto, concessionaria = 'Cosern', motivo, protocolo, ano = new Date().getFullYear() } = {}) {
  const doc = soDigitos(documento)
  const n = limpa(nome)
  const faltando = []
  const pr = limpa(projeto)
  if (!n) faltando.push('nome')
  if (!pr) faltando.push('projeto')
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
    projeto: pr,
    concessionaria: conc,
    solicitacao,
    caminho_cliente: `${ano}/${cliente}`,
    caminho_projeto: `${ano}/${cliente}/${pr}`,
    caminho_solicitacao: solicitacao ? `${ano}/${cliente}/${pr}/${conc}/${solicitacao}` : null,
  }
}
