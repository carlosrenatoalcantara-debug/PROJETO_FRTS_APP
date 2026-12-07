/** Ampliar/duplicar não herdam o estado da venda (E11000 em unica_opcao_aceita_por_proposta). */
import { semEstadoDeVenda } from '../../controllers/projetosFVController.js'

let falhas = 0
const ok = (c, m) => { if (!c) { falhas++; console.error('✗', m) } else console.log('✓', m) }

const orig = {
  nome: 'Sistema X', cliente_id: 'c1', unidades_consumidoras: [{ numero: '1' }],
  proposta_grupo_id: 'g1', opcao_numero: 2, opcao_rotulo: 'B',
  proposta_aceite: { aceita: true, share_id: 'ENVIO-1' }, proposta_aceite_historico: [{}],
  trilhas_execucao: {}, caixa_quitacoes: [{}], orcamento: {}, proposta: {}, unifilar: {},
  homologacao: { status: 'aprovado', numero_protocolo: 'P-1', folha: { motivo: 'ligacao_nova', cpf: '000', uc_codigo: '123' } },
}
const r = semEstadoDeVenda(orig)
for (const k of ['proposta_grupo_id', 'opcao_numero', 'proposta_aceite', 'proposta_aceite_historico', 'trilhas_execucao', 'caixa_quitacoes', 'orcamento', 'proposta', 'unifilar']) {
  ok(!(k in r), `não herda ${k}`)
}
ok(r.nome === 'Sistema X' && r.cliente_id === 'c1' && r.unidades_consumidoras.length === 1, 'dados do cliente/UC ficam')
ok(r.homologacao?.folha?.cpf === '000' && r.homologacao.folha.uc_codigo === '123', 'folha do titular fica')
ok(!('motivo' in r.homologacao.folha), 'motivo da solicitação não é herdado')
ok(!r.homologacao.status && !r.homologacao.numero_protocolo, 'status/protocolo da concessionária não são herdados')
ok(semEstadoDeVenda({ nome: 'y' }).homologacao === undefined, 'sem folha → sem homologação')

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1) }
console.log('Todas as verificações passaram.')
