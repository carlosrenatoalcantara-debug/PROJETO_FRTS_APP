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
// Novo: módulo + qtd + kWp total, micro + qtd + kW total (o portal pede). Existente: sem o campo de quantidade.
ok(ex.length === 4 && nv.length === 6, 'folha: módulo+micro existentes e módulo+micro novos, cada um com seus totais')
const val = (lista, ch) => lista.find((c) => c.chave === ch)?.valor
ok(val(ex, 'existente_micro_kw_total') === '9' && val(nv, 'micro_kw_total') === '4,5', 'potência total dos micros: 4×2,25 = 9 kW (existente) e 2×2,25 = 4,5 kW (novo)')
ok(nv.find((c) => c.chave === 'micro_1').partes.some((p) => p.rotulo === 'potência unitária (kW)' && p.valor === '2,25'), 'micro mostra a potência unitária (2,25 kW)')
ok(ex.find((c) => c.equipamento_tipo === 'modulo').partes.find((p) => p.rotulo === 'quantidade').valor === '16', 'existente mostra 16 módulos')
ok(nv.find((c) => c.equipamento_tipo === 'inversor').partes.find((p) => p.rotulo === 'quantidade').valor === '2', 'novo mostra 2 micros')
ok(new Set(eq.map((c) => c.chave)).size === eq.length, 'chaves únicas na folha')

const venda = arranjoDaOpcao(projeto)
ok(venda.potencia_ca_kw === 4.5, `proposta/contrato vendem só o novo (4,5 kW; veio ${venda.potencia_ca_kw})`)

// Área dos módulos: com a dimensão puxa sozinha; sem ela, a nota diz QUAL modelo falta (não estima).
{
  const comp = { modulos: [{ marca: 'Osda', modelo: 'ODA620', potencia_w: 620, quantidade: 40 }], inversores: [] }
  const area = (f) => f.blocos.find((b) => b.chave === 'equipamentos').campos.find((c) => c.chave === 'area_modulos_m2')
  const a1 = area(montarFolha({ dados: { motivo: 'ligacao_nova' }, composicao: comp, areaModulosM2: 112.3 }))
  ok(a1.valor === '112,3' && a1.origem === 'derivado', 'área vem do cadastro × quantidade (origem derivado)')
  ok(/Catálogo × quantidade/.test(a1.nota), 'nota: dimensão do Catálogo')
  const a2 = area(montarFolha({ dados: { motivo: 'ligacao_nova' }, composicao: comp, areaModulosM2: 120, modulosSemDimensao: ['Osda ODA620'] }))
  ok(a2.valor === '120,0' || a2.valor === '120', 'sem dimensão: usa a área estimada')
  ok(/3 m² por módulo para: Osda ODA620/.test(a2.nota), 'nota diz que foi estimada (3 m²/módulo) e qual modelo')
}

// Existente mantido × desinstalado (14/12/2026): desinstalado aparece na folha, mas não soma.
{
  const proj = { arranjos: [
    { id: 'existente', tipo: 'existente', origem: 'original', paineis: [
      { marca: 'Jinko', modelo: 'JKM550', potencia_w: 550, quantidade: 20 },
      { marca: 'Canadian', modelo: 'CS340', potencia_w: 340, quantidade: 10, situacao: 'desinstalado' } ],
      inversores: [{ marca: 'Growatt', modelo: 'MID15', potencia_kw: 15, quantidade: 1, situacao: 'desinstalado' }] },
    { id: 'a1', tipo: 'principal', paineis: [{ marca: 'Osda', modelo: 'ODA620', potencia_w: 620, quantidade: 40 }],
      inversores: [{ marca: 'Kehua', modelo: 'SPI40K-B X2', potencia_kw: 40, quantidade: 1 }] } ] }
  const sep = composicaoSeparada(proj)
  ok(sep.existente.modulos.length === 2 && sep.existente.inversores[0].situacao === 'desinstalado', 'existente: mostra também o desinstalado, marcado')
  ok(sep.total.modulos.every((m) => m.modelo !== 'CS340') && sep.total.inversores.length === 1 && sep.total.inversores[0].modelo === 'SPI40K-B X2', 'total (instalação final): sem o desinstalado')
  ok(composicaoDoProjeto(proj).total_modulos === 60, 'composição do projeto: 20 mantidos + 40 novos')
  const projConf = { arranjos: proj.arranjos.map((a) => (a.tipo !== 'existente' ? a : { ...a, paineis: a.paineis.map((p) => (p.situacao ? p : { ...p, situacao: 'mantido' })) })) }
  ok(composicaoSeparada(projConf).existente.modulos.find((m) => m.modelo === 'JKM550').situacao === 'mantido', 'mantido confirmado chega à folha')
  const f = montarFolha({ dados: { motivo: 'modificacao_projeto' }, composicao: sep.novo, composicaoExistente: sep.existente })
  const eq = f.blocos.find((b) => b.chave === 'equipamentos').campos
  const ex = eq.filter((c) => c.chave.startsWith('existente_'))
  const linhaDes = ex.find((c) => c.valor?.includes('CS340'))
  ok(linhaDes?.situacao === 'desinstalado' && linhaDes.situacao_rotulo === 'Desinstalado', 'linha desinstalada: situação para a Alice e rótulo "Desinstalado"')
  ok(linhaDes.partes.find((p) => p.rotulo === 'modelo').valor === 'CS340 (desinstalado)' && !!linhaDes.partes.find((p) => p.rotulo === 'modelo').portal_id,
    'portal: desinstalado se preenche como o novo, modelo com "(desinstalado)"')
  const linhaSem = ex.find((c) => c.valor?.includes('JKM550'))
  ok(linhaSem?.situacao === 'a_confirmar' && linhaSem.partes.find((p) => p.rotulo === 'modelo').valor === 'JKM550 (existente)', 'sem confirmação: conta como existente, "(existente)", e pede confirmar')
  const confirmado = montarFolha({ dados: { motivo: 'modificacao_projeto' }, composicao: sep.novo,
    composicaoExistente: { ...sep.existente, modulos: sep.existente.modulos.map((m) => (m.situacao ? m : { ...m, situacao: 'mantido' })) } })
  const lm = confirmado.blocos.find((b) => b.chave === 'equipamentos').campos.find((c) => c.valor?.includes('JKM550'))
  ok(lm.situacao === 'mantido' && lm.situacao_rotulo === 'Continua instalado' && lm.valor.includes('JKM550 (existente)'), 'mantido: "Continua instalado" e modelo "(existente)"')
  ok(!eq.find((c) => c.chave === 'modulo_1').partes.some((p) => /\(existente\)|\(desinstalado\)/.test(p.valor)), 'equipamento novo sem sufixo')
  ok(!ex.some((c) => c.chave.endsWith('_qtd')), 'existente sem campo de quantidade à parte (já está em cada linha)')
  const kwpEx = ex.find((c) => c.chave === 'existente_modulos_kwp_total')
  ok(kwpEx.valor === '11' && /continua instalada/.test(kwpEx.rotulo) && /3,4 kWp/.test(kwpEx.nota), 'potência existente: soma o que fica (11 kWp) e cita o que saiu')
  ok(/1 item\(ns\) desinstalado|2 item\(ns\) desinstalado/.test(ex[0].grupo) && /2 item/.test(ex[0].grupo), 'título do grupo avisa os desinstalados fora da soma')
  const kwEx = ex.find((c) => c.chave === 'existente_inversor_kw_total')
  ok(kwEx.valor === '15' && /desinstalada/.test(kwEx.rotulo), 'inversor todo desinstalado: mostra o total desinstalado (15 kW), sem "falta no cadastro"')
  ok(eq.find((c) => c.chave === 'modulos_qtd').valor === '40', 'novo mantém a quantidade (campo do portal)')
}

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1) }
console.log('Todas as verificações passaram.')
