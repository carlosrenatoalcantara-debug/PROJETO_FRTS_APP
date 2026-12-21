/**
 * gruposMppt.check.js — inversor string descrito por grupos de MPPT (2026-12-14).
 *
 *   node backend/src/dominio/__checks__/gruposMppt.check.js
 */
import {
  gruposDoLegado, camposDosGrupos, validarGruposMppt, conferirCorrenteTotal, listaCorrentes,
  sincronizarGruposMppt, ACAO_SINCRONIA, SITUACAO_TOTAL, mpptsDosGrupos, lerInversor,
  textoDosGrupos, gruposDoTexto, gruposDeMpptsDetalhe,
} from '../../equipamentos/inversores/index.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const STR = { fabricante: 'SAJ', modelo: 'R5-6K-S2' }

// ── listaCorrentes ───────────────────────────────────────────────────────────
ok(igual(listaCorrentes(25), [25]), 'número → [25]')
ok(igual(listaCorrentes('25/12.5'), [25, 12.5]), '"25/12.5" → [25, 12.5]')
ok(igual(listaCorrentes('32A/18A'), [32, 18]), '"32A/18A" → [32, 18]')
ok(igual(listaCorrentes('25 (MPPT1)'), [25]), 'parênteses não viram número')
ok(igual(listaCorrentes('12,5'), [12.5]), 'vírgula decimal')
ok(igual(listaCorrentes('1 ou 4'), []), 'alternativa não é chutada')
ok(igual(listaCorrentes(null), []) && igual(listaCorrentes(''), []), 'vazio → []')

// ── legado → grupos ──────────────────────────────────────────────────────────
const unif = gruposDoLegado({ n_mppts: 2, entradas_por_mppt: [2, 2], corrente_max_por_mppt: 32, corrente_isc_max: 40 })
ok(igual(unif.grupos, [{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 32, isc_max_mppt: 40 }]), 'MPPTs iguais → um grupo com os valores')

const saj = gruposDoLegado({ n_mppts: 2, strings_por_mppt: '2/1', corrente_max_por_mppt: 30, corrente_isc_max: 37.5 })
ok(saj.grupos?.length === 2, 'MPPTs diferentes → dois grupos')
ok(saj.grupos?.[0].corrente_max_mppt === 30 && saj.grupos?.[1].corrente_max_mppt === null, 'valor único vai ao MPPT de mais strings; o menor fica lacuna (não herda)')
ok(saj.lacunas.some((l) => /menores/.test(l)) && saj.avisos.length > 0, 'lacuna do MPPT menor é declarada')

const aux = gruposDoLegado({ n_mppts: 2, entradas_por_mppt: [2, 3], corrente_max_por_mppt: '32A/18A' })
ok(igual(mpptsDosGrupos(aux.grupos).map((l) => l.corrente_max), [32, 18]), 'um valor por MPPT → cada MPPT o seu')

ok(gruposDoLegado({ n_mppts: 2, entradas_por_mppt: [14111, 14111] }).grupos === null, 'strings implausíveis (lixo) → sem grupos')
ok(gruposDoLegado({ n_mppts: 3, entradas_por_mppt: [2, 1] }).grupos === null, 'nº de valores ≠ nº de MPPT → sem grupos')
ok(gruposDoLegado({ entradas_por_mppt: [2, 2] }).grupos === null, 'sem nº de MPPT → sem grupos')
ok(igual(gruposDoLegado({ numero_mppt: 3, strings_por_mppt: 2, corrente_max_por_mppt: 16 }).grupos,
  [{ mppts: 3, strings_por_mppt: 2, corrente_max_mppt: 16, isc_max_mppt: null }]), 'alias numero_mppt + valor único replicado')

// ── grupos → campos antigos ──────────────────────────────────────────────────
const g6 = [
  { mppts: 3, strings_por_mppt: 3, corrente_max_mppt: 40, isc_max_mppt: 50 },
  { mppts: 3, strings_por_mppt: 2, corrente_max_mppt: 26, isc_max_mppt: 32 },
]
const c6 = camposDosGrupos(g6)
ok(c6.n_mppts === 6 && igual(c6.entradas_por_mppt, [3, 3, 3, 2, 2, 2]), '6 MPPT (3×3 + 3×2) → n e entradas')
ok(c6.corrente_max_por_mppt === 40 && c6.corrente_isc_max === 50, 'corrente/Isc antigos = maior (convenção atual), nunca soma')
ok(camposDosGrupos([{ mppts: 2, strings_por_mppt: 1, corrente_max_mppt: null, isc_max_mppt: null }]).corrente_max_por_mppt === null, 'sem corrente conhecida → null')

// ── validação ────────────────────────────────────────────────────────────────
ok(!validarGruposMppt([]).ok, 'lista vazia recusada')
ok(!validarGruposMppt([{ mppts: 0, strings_por_mppt: 2 }]).ok, '0 MPPT recusado')
ok(!validarGruposMppt([{ mppts: 2, strings_por_mppt: 9 }]).ok, '9 strings por MPPT recusado')
ok(!validarGruposMppt([{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: -1 }]).ok, 'corrente negativa recusada')
ok(!validarGruposMppt([{ mppts: 1.5, strings_por_mppt: 2 }]).ok, 'MPPT fracionário recusado')
const vIsc = validarGruposMppt([{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 37.5, isc_max_mppt: 25 }])
ok(vIsc.ok && vIsc.avisos.some((a) => /Isc/.test(a)), 'Isc < corrente de trabalho = aviso')
ok(validarGruposMppt([{ mppts: '2', strings_por_mppt: '2', corrente_max_mppt: '12,5' }]).grupos?.[0].corrente_max_mppt === 12.5, 'texto numérico normalizado')

// ── corrente total ───────────────────────────────────────────────────────────
const gs = [{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25 }, { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5 }]
ok(conferirCorrenteTotal(gs, 37.5).situacao === SITUACAO_TOTAL.IGUAL_SOMA, 'SAJ 25+12,5 = 37,5')
ok(conferirCorrenteTotal(gs, 30).situacao === SITUACAO_TOTAL.OK, 'total limitado abaixo da soma = ok')
ok(conferirCorrenteTotal(gs, 25).situacao === SITUACAO_TOTAL.IGUAL_A_UM_MPPT, 'total = um MPPT = suspeito')
ok(conferirCorrenteTotal(gs, 50).situacao === SITUACAO_TOTAL.MAIOR_QUE_SOMA, 'total > soma = erro')
ok(conferirCorrenteTotal(gs, 20).situacao === SITUACAO_TOTAL.MENOR_QUE_UM_MPPT, 'total < um MPPT = erro')
ok(conferirCorrenteTotal(gs, null).situacao === SITUACAO_TOTAL.SEM_DADOS, 'sem total = sem dados')

// ── sincronia ────────────────────────────────────────────────────────────────
const esp0 = { n_mppts: 2, strings_por_mppt: '2/1', corrente_max_por_mppt: 30, corrente_isc_max: 37.5, tensao_max_entrada: 600, corrente_max_entrada: 45 }
const s1 = sincronizarGruposMppt(esp0, STR)
ok(s1.acao === ACAO_SINCRONIA.CRIADO, 'sem grupos → cria')
ok(!('n_mppts' in s1.alteracoes) && !('corrente_max_por_mppt' in s1.alteracoes) && !('entradas_por_mppt' in s1.alteracoes), 'criar NÃO mexe nos campos antigos')
ok(esp0.grupos_mppt === undefined, 'não altera o objeto recebido')
const antes = lerInversor(esp0, STR); const depois = lerInversor(s1.especificacoes, STR)
ok(igual(antes, depois), 'leitura do motor idêntica antes/depois de criar grupos')

const s2 = sincronizarGruposMppt(s1.especificacoes, STR)
ok(s2.acao === ACAO_SINCRONIA.NADA && Object.keys(s2.alteracoes).length === 0, 'idempotente')

// usuário informa a corrente do MPPT menor (edita os grupos)
const editado = { ...s1.especificacoes, grupos_mppt: [{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 30, isc_max_mppt: 37.5 }, { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 15, isc_max_mppt: 18.75 }] }
const s3 = sincronizarGruposMppt(editado, STR)
ok(s3.acao === ACAO_SINCRONIA.LEGADO_ATUALIZADO, 'grupos editados → reescreve antigos')
ok(s3.especificacoes.corrente_max_por_mppt === 30 && s3.especificacoes.n_mppts === 2 && igual(s3.especificacoes.entradas_por_mppt, [2, 1]), 'antigos coerentes com os grupos (maior)')
ok(sincronizarGruposMppt(s3.especificacoes, STR).acao === ACAO_SINCRONIA.NADA, 'estável depois de reescrever')

// campo único editado com MPPTs diferentes (30 e 15): não altera os grupos (decisão de 19/12/2026)
const s4 = sincronizarGruposMppt({ ...s3.especificacoes, corrente_max_por_mppt: 32 }, STR)
ok(s4.acao === ACAO_SINCRONIA.GRUPOS_RECONSTRUIDOS, 'campo antigo editado → reconstrói grupos')
const l4 = mpptsDosGrupos(s4.especificacoes.grupos_mppt)
ok(l4[0].corrente_max === 30 && l4[1].corrente_max === 15 && s4.especificacoes.corrente_max_por_mppt === 30, 'valor único não altera MPPTs diferentes; o campo volta ao resumo (30)')
ok(sincronizarGruposMppt(s4.especificacoes, STR).acao === ACAO_SINCRONIA.NADA, 'estável depois de reconstruir')

// estrutura mudou (agora 3 MPPT) → não herda correntes antigas por posição
const s5 = sincronizarGruposMppt({ ...s4.especificacoes, n_mppts: 3, entradas_por_mppt: [1, 1, 1], strings_por_mppt: 1 }, STR)
ok(s5.acao === ACAO_SINCRONIA.GRUPOS_RECONSTRUIDOS && mpptsDosGrupos(s5.especificacoes.grupos_mppt).length === 3, 'estrutura nova → grupos novos')

// micro: fora do escopo, nada muda
const micro = { n_mppts: 4, entradas_por_mppt: [1, 1, 1, 1], corrente_max_por_mppt: 14, tensao_max_entrada: 60 }
const sm = sincronizarGruposMppt(micro, { fabricante: 'Hoymiles', modelo: 'HMS-2000-4T' })
ok(sm.acao === ACAO_SINCRONIA.FORA_ESCOPO && sm.especificacoes === micro, 'micro fica congelado (sem grupos)')

// lixo: não cria, não quebra
ok(sincronizarGruposMppt({ n_mppts: 2, entradas_por_mppt: '4/1, 4/1', tensao_max_entrada: 1000 }, STR).acao === ACAO_SINCRONIA.SEM_DADOS, 'texto estranho (ABB "4/1, 4/1") → sem grupos, para revisão')
ok(sincronizarGruposMppt(null, STR).acao === ACAO_SINCRONIA.SEM_DADOS, 'null → sem dados')
ok(sincronizarGruposMppt({ ...esp0, grupos_mppt: [{ mppts: 0 }] }, STR).acao === ACAO_SINCRONIA.GRUPOS_INVALIDOS, 'grupos inválidos não sobrescrevem nada')

// ── texto (tela) ⇄ grupos ────────────────────────────────────────────────────
const gSaj = [{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 }, { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: null }]
const txt = textoDosGrupos(gSaj)
ok(txt === '1×2 25 A / Isc 32 A + 1×1 12,5 A / Isc ? A', `texto dos grupos: ${txt}`)
ok(igual(gruposDoTexto(txt), gSaj), 'texto → grupos (ida e volta)')
ok(igual(gruposDoTexto('3x3 40/isc 50 + 3x2 26 isc32'), [{ mppts: 3, strings_por_mppt: 3, corrente_max_mppt: 40, isc_max_mppt: 50 }, { mppts: 3, strings_por_mppt: 2, corrente_max_mppt: 26, isc_max_mppt: 32 }]), 'texto tolerante (x, sem A)')
ok(gruposDoTexto('dois MPPTs') === null && gruposDoTexto('2x9 10') === null, 'texto ilegível ou impossível → null')

// texto digitado no cadastro vira lista e reescreve os antigos
const sTxt = sincronizarGruposMppt({ ...s1.especificacoes, grupos_mppt: '1×2 30 A / Isc 37,5 A + 1×1 15 A / Isc 18 A' }, STR)
ok(Array.isArray(sTxt.alteracoes.grupos_mppt) && sTxt.especificacoes.corrente_max_por_mppt === 30, 'texto no cadastro → grupos + antigos')
const sRuim = sincronizarGruposMppt({ ...s1.especificacoes, grupos_mppt: 'qualquer coisa' }, STR)
ok(sRuim.acao === ACAO_SINCRONIA.GRUPOS_INVALIDOS && Object.keys(sRuim.alteracoes).length === 0, 'texto ilegível: nada muda, avisa')

// ── leitura "uma linha por MPPT" ─────────────────────────────────────────────
ok(igual(gruposDeMpptsDetalhe([{ strings: 2, corrente_max_a: 25, isc_max_a: 32 }, { strings: 1, corrente_max_a: 12.5, isc_max_a: 16 }], 2),
  [{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 }, { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: 16 }]), 'detalhe por MPPT → grupos')
ok(gruposDeMpptsDetalhe([{ strings: 2, corrente_max_a: 16 }, { strings: 2, corrente_max_a: 16 }, { strings: 2, corrente_max_a: 16 }], 3)?.length === 1, 'MPPTs iguais juntam num grupo')
ok(gruposDeMpptsDetalhe([{ strings: 2 }, { strings: 1 }], 3) === null, 'tamanho ≠ nº de MPPT → descartado')
ok(gruposDeMpptsDetalhe([{ strings: 0 }], 1) === null && gruposDeMpptsDetalhe(null) === null, 'lixo → descartado')

// 2026-12-19: texto em campo numérico é apontado; 32 num campo único não nivela 32/18.
{
  const { valoresSuspeitos } = await import('../safira/safira.js')
  const sus = valoresSuspeitos({ tipo: 'inversor', especificacoes: { potencia_kw: 8, corrente_max_por_mppt: '32A/18A' } })
  ok(sus.some((x) => x.campo === 'corrente_max_por_mppt' && /texto/.test(x.motivo)), 'Safira aponta "32A/18A" como texto que o cálculo não lê')
  ok(!valoresSuspeitos({ tipo: 'inversor', especificacoes: { potencia_kw: '8', corrente_max_por_mppt: '18,5' } }).some((x) => /texto/.test(x.motivo)), 'número limpo em texto não é apontado')
  const dois = sincronizarGruposMppt({ tipo_topologia: 'STRING', grupos_mppt: [
    { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 32, isc_max_mppt: 40 }, { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 18, isc_max_mppt: 23 }] }, STR).especificacoes
  const r = sincronizarGruposMppt({ ...dois, corrente_max_por_mppt: 24 }, STR)
  ok(r.especificacoes.grupos_mppt.map((g) => g.corrente_max_mppt).join() === '32,18' && r.especificacoes.corrente_max_por_mppt === 32, 'valor único não altera MPPTs diferentes')
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
