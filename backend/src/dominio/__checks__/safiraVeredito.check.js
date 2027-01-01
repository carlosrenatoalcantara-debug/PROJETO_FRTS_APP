/**
 * safiraVeredito.check.js — resposta pronta da Safira em linguagem simples (2027-01-01).
 * Regra de ouro: sem prova, nunca verde.
 *
 *   node backend/src/dominio/__checks__/safiraVeredito.check.js
 */
import { vereditoDaProposta } from '../safira/veredito.js'
import { montarProposta, propostaNova, propostaDeCorrecao } from '../safira/safira.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const txt = (v) => [v?.titulo, v?.acao, ...(v?.porque ?? [])].join(' | ')
const nivel = (v, n, m) => ok(v?.nivel === n, `${m} → ${n}${v?.nivel === n ? '' : ` (deu ${v?.nivel}: ${txt(v)})`}`)

// ── módulo 550 W ─────────────────────────────────────────────────────────────
const M = { potencia_wp: 550, voc: 49.9, vmp: 41.96, isc: 13.98, imp: 13.11, coef_temp_voc: -0.27, noct: 45 }
const SEM = { obrigatorios: ['coef_temp_voc'], complementares: [] }
const eqM = (esp) => ({ _id: 'm1', tipo: 'modulo', fabricante: 'JA Solar', modelo: 'JAM72S30-550/MR', especificacoes: esp })
const res = (esp, modelo = 'JAM72S30-550/MR', x = {}) => ({ especificacoes: esp, modelo_ficha: modelo, fabricante_ficha: 'JA Solar', origem: 'busca_web', url: 'https://x.com/f.pdf', ficha: {}, ...x })
const semCoef = { ...M }; delete semCoef.coef_temp_voc
const vm = (cad, fic, modelo, x) => vereditoDaProposta(montarProposta(eqM(cad), SEM, res(fic, modelo, x)))

const verde = vm(semCoef, M)
nivel(verde, 'verde', 'mesmo modelo, contas fecham, cadastro concorda')
ok(verde.aprovar.includes('coef_temp_voc') && verde.recomenda === 'aprovar', 'verde diz o que aprovar')
nivel(vm(semCoef, M, 'JAM72S30-545/GR'), 'amarelo', 'ficha com outro nome')
nivel(vm({ potencia_wp: 550 }, M), 'amarelo', 'só a potência bate: uma fonte só')
ok(vm({ potencia_wp: 550 }, M).pergunta.itens.some((x) => /49,9 V/.test(x)), 'amarelo diz o número para ler na ficha')
nivel(vm({ ...semCoef, voc: 45 }, M), 'amarelo', 'Voc diferente do cadastro: a pessoa lê')
nivel(vm(semCoef, { ...M, vmp: 50.5 }), 'vermelho', 'Vmp ≥ Voc')
nivel(vm(semCoef, { ...M, imp: 12 }), 'vermelho', 'Vmp × Imp não dá a potência')
nivel(vm(semCoef, { ...M, coef_temp_voc: -0.05 }), 'vermelho', 'coeficiente fora do usual')
nivel(vm({ ...M, coef_temp_voc: -0.35 }, M), 'vermelho', 'coeficiente diverge do cadastro')
nivel(vm(semCoef, M, undefined, { ficha: { versoes_consideradas: [{ divergencias: [{ campo: 'voc', anterior: 52 }] }] } }), 'vermelho', 'edições da ficha discordam')
const peq = vm({ ...semCoef, voc: 49.5 }, M)
nivel(peq, 'verde', 'diferença de 0,8 %')
ok(!peq.aprovar.includes('voc'), 'diferença pequena não troca o cadastro')
const semImp = { ...M }; delete semImp.imp
ok(vm(semCoef, semImp)?.nivel !== 'verde', 'faltou número para a conta: nunca verde')
const pares = [1, 2, 3].map((i) => ({ _id: `c${i}`, tipo: 'modulo', especificacoes: M }))
ok(!/undefined|NaN|null/.test(txt(vereditoDaProposta(montarProposta(eqM(semCoef), SEM, res(M)), { catalogo: pares }))), 'texto limpo com módulos parecidos')
const pv = montarProposta(eqM(semCoef), SEM, res(M)); pv.campos[0].duvida = 'difere 20 % de 3 módulo(s)'
nivel(vereditoDaProposta(pv), 'vermelho', 'longe das placas parecidas')

// ── inversor ─────────────────────────────────────────────────────────────────
const G = [{ mppts: 2, strings: 2, corrente_max: 32, isc_max: 48 }]
const I = { potencia_kw: 20, corrente_ac_saida: 30.4, tensao_ac: '380', fases: 3, tensao_max_entrada: 1000, tensao_mppt_min: 200, tensao_mppt_max: 850, grupos_mppt: G }
const eqI = { _id: 'i1', tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN-20K-G05', especificacoes: { potencia_kw: 20, corrente_ac_saida: 30.4, tensao_ac: '380', fases: 3 } }
const pi = (x = {}, modelo = 'SUN-20K-G05', esp = I) => ({ ...montarProposta(eqI, SEM, { especificacoes: esp, modelo_ficha: modelo, fabricante_ficha: 'Deye', origem: 'busca_web', url: 'https://d.com/f.pdf', ficha: {} }), ...x })
const conf = (situacao, base = null) => ({ confronto_mppt: { situacao, base, diferencas: [], sites: [] } })
ok(pi().campos.some((c) => c.key === 'grupos_mppt'), 'a proposta traz a tabela de MPPTs')
nivel(vereditoDaProposta(pi(conf('confere', 'fabricante'))), 'verde', 'MPPTs conferidos no fabricante')
nivel(vereditoDaProposta(pi()), 'amarelo', 'MPPTs só da ficha')
nivel(vereditoDaProposta(pi(conf('indicio'))), 'amarelo', 'MPPTs só com indício')
nivel(vereditoDaProposta(pi(conf('diverge'))), 'vermelho', 'MPPTs divergem na web')
nivel(vereditoDaProposta(pi({ alertas: ['A ficha traz correntes diferentes por MPPT (32 A / 18 A). Confira'] })), 'vermelho', 'correntes por MPPT sem confirmação')
nivel(vereditoDaProposta(pi(conf('confere', 'fabricante'), 'SUN-20K-G05-LV')), 'vermelho', 'ficha da versão LV')
const rede = (v) => vereditoDaProposta({ ...pi(conf('confere', 'fabricante'), undefined, { ...I, tensao_ac: v }) })
nivel(rede('220/380'), 'verde', '"380" e "220/380" são a mesma rede')
nivel(rede('127/220'), 'vermelho', '"127/220" é outra rede')
const novo = (x = {}) => ({ ...propostaNova({ tipo: 'inversor', fabricante: 'Solis', modelo: 'S5-GC50K', especificacoes: { ...I, potencia_kw: 50, corrente_ac_saida: 76 } },
  { fonte: { origem: 'busca_web', url: 'https://s.com/f.pdf', modelo_ficha: 'S5-GC50K', fabricante_ficha: 'Solis' } }), ...conf('confere', 'fabricante'), ...x })
nivel(vereditoDaProposta(novo()), 'verde', 'inversor novo com MPPTs confirmados')
const gen = vereditoDaProposta(novo({ alertas: ['o projeto chama de "50K"; a ficha, de "S5-GC50K". Confira antes de aprovar'] }))
nivel(gen, 'amarelo', 'nome genérico no projeto não vira "mesmo modelo"')
ok(gen.pergunta.itens.includes('modelo S5-GC50K'), 'e pede para ler o modelo na etiqueta')
nivel(vereditoDaProposta(novo({ alertas: ['o projeto usa 50 kW e a ficha diz 60 kW'] })), 'vermelho', 'potência diferente da do projeto')

// ── sem dado elétrico, correção interna, estados ─────────────────────────────
const corr = vereditoDaProposta(propostaDeCorrecao({ ...eqI, especificacoes: { ...eqI.especificacoes, potencia_maxima_kw: 22000 } }, SEM, [{ key: 'potencia_maxima_kw', atual: 22000, proposto: 22, motivo: 'W' }]))
nivel(corr, 'verde', 'correção provada pelo cadastro')
nivel(vereditoDaProposta({ status: 'pendente', tipo: 'modulo', modelo: 'AB 1', campos: [{ key: 'modelo', atual: 'AB 1', proposto: 'AB-1', situacao: 'diverge' }] }), 'verde', 'só grafia do nome')
nivel(vereditoDaProposta({ status: 'escolher_modelo', tipo: 'modulo', modelo: 'Módulo-590W', campos: [] }), 'amarelo', 'sem código do modelo')
ok(vereditoDaProposta({ status: 'aprovada', campos: [] }) === null && vereditoDaProposta(null) === null, 'decidida ou vazia: sem veredito')
nivel(vereditoDaProposta({ status: 'pendente', tipo: 'inversor', modelo: 'X', fonte: null, campos: [{ key: 'potencia_kw', atual: null, proposto: 5, situacao: 'novo' }] }), 'amarelo', 'proposta antiga sem leitura guardada')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.')
process.exit(falhas ? 1 : 0)
