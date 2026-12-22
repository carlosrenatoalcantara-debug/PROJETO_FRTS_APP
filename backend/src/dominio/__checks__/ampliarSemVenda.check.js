/** Ampliar/duplicar não herdam o estado da venda (E11000 em unica_opcao_aceita_por_proposta). */
import { semEstadoDeVenda, corpoSemSobrescreverFolha, manterCongelados } from '../../controllers/projetosFVController.js'

let falhas = 0
const ok = (c, m) => { if (!c) { falhas++; console.error('✗', m) } else console.log('✓', m) }

const orig = {
  nome: 'Sistema X', cliente_id: 'c1', unidades_consumidoras: [{ numero: '1' }],
  proposta_grupo_id: 'g1', opcao_numero: 2, opcao_rotulo: 'B',
  proposta_aceite: { aceita: true, share_id: 'ENVIO-1' }, proposta_aceite_historico: [{}],
  trilhas_execucao: {}, caixa_quitacoes: [{}], orcamento: {}, proposta: {}, unifilar: {},
  homologacao: { status: 'aprovado', numero_protocolo: 'P-1', folha: { dados: { motivo: 'ligacao_nova', cpf: '000', uc_codigo: '123' }, pedido_comercial: { x: 1 } } },
}
const r = semEstadoDeVenda(orig)
for (const k of ['proposta_grupo_id', 'opcao_numero', 'proposta_aceite', 'proposta_aceite_historico', 'trilhas_execucao', 'caixa_quitacoes', 'orcamento', 'proposta', 'unifilar']) {
  ok(!(k in r), `não herda ${k}`)
}
ok(r.nome === 'Sistema X' && r.cliente_id === 'c1' && r.unidades_consumidoras.length === 1, 'dados do cliente/UC ficam')
ok(r.homologacao?.folha?.dados?.cpf === '000' && r.homologacao.folha.dados.uc_codigo === '123' && !r.homologacao.folha.pedido_comercial, 'folha do titular fica')
ok(!('motivo' in r.homologacao.folha.dados), 'motivo da solicitação não é herdado')
ok(!r.homologacao.status && !r.homologacao.numero_protocolo, 'status/protocolo da concessionária não são herdados')
ok(semEstadoDeVenda({ nome: 'y' }).homologacao === undefined, 'sem folha → sem homologação')
// 2026-12-22: o local é o mesmo — a ampliação leva o ponto confirmado (exato ou aproximado).
const ponto = { latitude: -5.8, longitude: -35.2, zoom: 13, precisao: 'aproximado', confirmado_em: new Date(), confirmado_por: 'op' }
const comLocal = semEstadoDeVenda({ ...orig, localizacao: { cidade: 'Natal', latitude: -5.8, longitude: -35.2, ponto_confirmado: ponto } })
ok(comLocal.localizacao?.ponto_confirmado === ponto, 'ampliação herda o ponto confirmado, com a precisão')

const corpo = corpoSemSobrescreverFolha({ nome: 'n', homologacao: { status: 'enviado', folha: { dados: {} } } })
ok(corpo.nome === 'n' && corpo['homologacao.status'] === 'enviado', 'PUT do projeto grava homologação campo a campo')
ok(!('homologacao' in corpo) && !Object.keys(corpo).some((k) => k.startsWith('homologacao.folha')), 'PUT do projeto nunca regrava a folha')
ok(corpoSemSobrescreverFolha({ nome: 'x' }).nome === 'x', 'corpo sem homologação passa igual')

const ex = { id: 'e1', tipo: 'existente', somente_leitura: true, paineis: [{ quantidade: 16 }] }
const am = { id: 'a1', tipo: 'ampliacao', paineis: [] }
let m = manterCongelados([ex, am], [{ ...am, paineis: [{ quantidade: 4 }] }])
ok(m.length === 2 && m[0] === ex && m[1].paineis[0].quantidade === 4, 'existente congelado volta se o payload o omite')
m = manterCongelados([ex, am], [{ ...ex, paineis: [{ quantidade: 99 }] }, am])
ok(m[0] === ex && m[0].paineis[0].quantidade === 16, 'existente congelado não é alterado pelo payload')
ok(manterCongelados([am], [{ id: 'x' }])[0].id === 'x', 'sem congelado: payload passa igual')

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1) }
console.log('Todas as verificações passaram.')
