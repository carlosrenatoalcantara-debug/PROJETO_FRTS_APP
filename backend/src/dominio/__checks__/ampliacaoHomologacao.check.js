/** Ampliação na homologação: existente × novo separados, total na potência, venda só do novo. */
import { composicaoDoProjeto, composicaoSeparada } from '../../services/arranjosService.js'
import { montarFolha } from '../homologacao/folhaHomologacao.js'
import { arranjoDaOpcao } from '../proposta/arranjoDaOpcao.js'

let falhas = 0
const ok = (c, m) => { if (!c) { falhas++; console.error('✗', m) } else console.log('✓', m) }

const mod = (q) => ({ marca: 'Ronma', modelo: 'RM-620', potencia_w: 620, quantidade: q, equipamento_id: 'm1' })
const inv = (q) => ({ marca: 'NEP', modelo: 'BDM-2250', potencia_kw: 2.25, quantidade: q, fases: 1, tipo: 'micro', equipamento_id: 'i1' })
const projeto = { tipo_projeto: 'ampliacao', arranjos: [
  { id: 'e', tipo: 'existente', somente_leitura: true, topologia: 'micro', paineis: [mod(16)], inversores: [inv(4)],
    configuracao_eletrica: { micros: [{ modelo: 'BDM-2250', quantidade: 4 }] } },
  { id: 'a', tipo: 'ampliacao', topologia: 'micro', paineis: [mod(8)], inversores: [inv(2)],
    configuracao_eletrica: { micros: [{ modelo: 'BDM-2250', quantidade: 2 }] } },
] }

const total = composicaoDoProjeto(projeto)
ok(total.inversores[0].quantidade === 6, 'composição soma os micros de todos os arranjos (6, não 4)')
ok(total.modulos[0].quantidade === 24, 'e os módulos (24)')

const s = composicaoSeparada(projeto)
ok(s.existente.modulos[0].quantidade === 16 && s.existente.inversores[0].quantidade === 4, 'existente: 16 módulos, 4 micros')
ok(s.novo.modulos[0].quantidade === 8 && s.novo.inversores[0].quantidade === 2, 'novo: 8 módulos, 2 micros')
ok(composicaoSeparada({ arranjos: [projeto.arranjos[1]] }).existente === null, 'sem existente → existente null')

const f = montarFolha({ projeto, dados: { motivo: 'modificacao_projeto' }, composicao: s.novo, composicaoExistente: s.existente })
const eq = f.blocos.find((b) => b.chave === 'equipamentos').campos
const ex = eq.filter((c) => c.grupo?.startsWith('Existente'))
const nv = eq.filter((c) => c.grupo?.startsWith('Novo'))
ok(ex.length === 2 && nv.length === 2, 'folha: módulo+inversor existentes e módulo+inversor novos')
ok(ex.find((c) => c.equipamento_tipo === 'modulo').partes.find((p) => p.rotulo === 'quantidade').valor === '16', 'existente mostra 16 módulos')
ok(nv.find((c) => c.equipamento_tipo === 'inversor').partes.find((p) => p.rotulo === 'quantidade').valor === '2', 'novo mostra 2 micros')
ok(new Set(eq.map((c) => c.chave)).size === eq.length, 'chaves únicas na folha')

const venda = arranjoDaOpcao(projeto)
ok(venda.potencia_ca_kw === 4.5, `proposta/contrato vendem só o novo (4,5 kW; veio ${venda.potencia_ca_kw})`)

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1) }
console.log('Todas as verificações passaram.')
