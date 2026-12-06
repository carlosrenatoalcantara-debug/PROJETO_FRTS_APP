/**
 * fichaCompletaUnifilar.check.js — itens 7, 8 e 9 da auditoria (2026-12-06)
 *
 *  7. Cabo CC da string: o fator 1,25 entra UMA vez (na corrente de projeto);
 *     a seção sai da tabela do cabo solar (NBR 16612) com fator de temperatura.
 *  8. Corrente CA do inversor string = corrente máxima da FICHA. Sem ficha,
 *     o unifilar recusa e mostra o link para editar o inversor.
 *  9. Módulo sem Voc/Vmpp/Isc/potência/coef. de Voc: recusa com link — nenhum
 *     valor inventado. NOCT ausente só avisa (referência 45 °C), com link.
 *
 *   node backend/src/dominio/__checks__/fichaCompletaUnifilar.check.js
 */
import { caboSolarCC, montarModeloEletrico } from '@fortesolar/fv-shared/engenharia/normativa'
import { gerarUnifilarDoProjeto } from '../unifilar/index.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// ── 7 · Cabo CC ─────────────────────────────────────────────────────────────
const c1 = caboSolarCC(22.8, 70) // Isc 18,26 × 1,25 = 22,8 A; cabo a 70 °C
ok(c1?.secao === '4' && c1.fator === 0.91, `22,8 A a 70 °C → 4 mm² (Iz ${c1?.iz_corrigida} A)`)
const c2 = caboSolarCC(45, 70)
ok(c2?.secao === '6', `45 A a 70 °C → 6 mm² (Iz ${c2?.iz_corrigida} A; 4 mm² dá só 40 A)`)
ok(caboSolarCC(45, 90)?.secao === '10', '45 A a 90 °C → 10 mm² (6 mm² cai para 40,5 A)')
ok(caboSolarCC(5, 40)?.secao === '4', 'mínimo de 4 mm²')
ok(caboSolarCC(null, 70) === null, 'sem corrente: não escolhe cabo')

const base = {
  painel: { voc: 45.3, vmpp: 37.9, isc: 18.26, potenciaW: 650, coef_temp_voc: -0.25 },
  inversor: { potenciaKW: 5, nMppts: 2, correnteAcMax: 22.8 },
  arranjoMPPTs: [{ numStrings: 1, modulosPorString: 10 }],
  dadosConsumo: { tipoLigacao: 'monofasico' }, uf: 'RN',
}
const m = montarModeloEletrico({ ...base, estrito: true })
ok(!m.incompleto, 'ficha completa: modelo estrito monta')
ok(m.iac === 22.8 && m.corrente_ac_origem === 'ficha', `Iac = corrente máxima da ficha (${m.iac} A)`)
ok(Number(m.cabos.dc.secao) >= 4, `cabo CC ${m.cabos.dc.secao} mm²`)
ok(m.avisos.some((a) => a.campo === 'temp_noct'), 'NOCT ausente vira aviso, não bloqueio')

// ── 8 / 9 · recusa estrita ──────────────────────────────────────────────────
const semIac = montarModeloEletrico({ ...base, inversor: { potenciaKW: 5, nMppts: 2 }, estrito: true })
ok(semIac.incompleto && semIac.lacunas.includes('inversor.corrente_ac_saida'), 'sem corrente CA na ficha: incompleto')
const semVoc = montarModeloEletrico({ ...base, painel: { ...base.painel, voc: null }, estrito: true })
ok(semVoc.incompleto && semVoc.lacunas.includes('modulo.voc'), 'sem Voc: incompleto, nada inventado')

// ── Domínio: impedimento com link de edição ────────────────────────────────
const projeto = (inv, pain) => ({
  nome: 'P',
  equipamentos: { paineis: [{ equipamento_id: 'm1', marca: 'Z', modelo: 'M', potencia_w: 650, quantidade: 10, ...pain }],
    inversor: { equipamento_id: 'i1', marca: 'S', modelo: 'X', potencia_kw: 5, tipo: 'string', quantidade: 1, ...inv } },
  arranjos: [{ tipo: 'principal' }],
  engenharia_eletrica: { arranjo: { mppts: [
    { mppt: 1, strings_paralelo: 1, modulos_por_string: 10, total_modulos: 10 }] } },
  dimensionamento: { num_paineis: 10 },
  fatura_extracao: { tipo_ligacao: 'Monofásico', tensao_v: 220 },
  localizacao: { estado: 'RN' },
})
const FICHA = { voc: 45.3, vmpp: 37.9, isc: 18.26, coef_temp_voc: -0.25 }
const rSemIac = gerarUnifilarDoProjeto(projeto({}, FICHA))
const fInv = rSemIac.impedimento?.detalhe?.faltando?.find((f) => f.equipamento === 'inversor')
ok(rSemIac.svg === null && rSemIac.impedimento?.codigo === 'DADOS_EQUIPAMENTO_FALTANDO', 'inversor sem corrente CA: unifilar recusa')
ok(fInv?.link_edicao === '/equipamentos/inversores?editar=i1', `link de edição do inversor (${fInv?.link_edicao})`)

const rSemMod = gerarUnifilarDoProjeto(projeto({ corrente_ac_saida: 22.8 }, { voc: 45.3 }))
const fMod = rSemMod.impedimento?.detalhe?.faltando?.find((f) => f.equipamento === 'modulo')
ok(rSemMod.svg === null && fMod?.link_edicao === '/equipamentos/modulos?editar=m1', 'módulo incompleto: recusa com link')
ok(fMod?.campos?.includes('isc') && !fMod.campos.includes('voc'), `campos faltando nomeados (${fMod?.campos})`)

const rOk = gerarUnifilarDoProjeto(projeto({ corrente_ac_saida: 22.8 }, FICHA))
ok(typeof rOk.svg === 'string' && rOk.especificacoes.corrente_ac_a === 22.8, `ficha completa desenha (Iac ${rOk.especificacoes?.corrente_ac_a} A)`)
ok(rOk.especificacoes.avisos?.[0]?.link_edicao === '/equipamentos/modulos?editar=m1', 'aviso de NOCT com link do módulo')

console.log(falhas === 0 ? '\nOK — ficha completa ou recusa com link; nada inventado.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
