/** Motor da Alice contra um formulário simulado no estilo JSF (dados fictícios). node tests/motor.check.cjs */
const path = require('path')
const { createRequire } = require('module')
const req = createRequire(path.join(__dirname, '../../frontend/package.json'))
const { JSDOM } = req('jsdom')
const motor = require('../src/motor.js')

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const html = `<form id="solicitacao">
<select id="solicitacao:motivoSolicitacao"><option value="">Nada Selecionado</option><option value="1">1.Ligação Nova - Conexão - MMGD</option><option value="2">2.Modificação Contratual com Conexão MMGD</option></select>
<input id="solicitacao:codUC"><input id="solicitacao:cadNacional">
<input id="solicitacao:titular" readonly>
<select id="solicitacao:modalidadeUC"><option value="">Nada Selecionado</option><option value="L">Compensação Local</option><option value="R">Autoconsumo remoto</option></select>
<table id="solicitacao:tipoGeracao"><tr><td>
<input type="radio" id="solicitacao:tipoGeracao:0" name="g"><label for="solicitacao:tipoGeracao:0">Empregando máquina síncrona sem conversor</label>
<input type="radio" id="solicitacao:tipoGeracao:1" name="g"><label for="solicitacao:tipoGeracao:1">Empregando conversor eletrônico/inversor</label>
<input type="radio" id="solicitacao:tipoGeracao:2" name="g"><label for="solicitacao:tipoGeracao:2">Outro</label></td></tr></table>
<input type="radio" id="solicitacao:tipoDeFonte:0" name="d"><label for="solicitacao:tipoDeFonte:0">Despachável</label>
<input type="radio" id="solicitacao:tipoDeFonte:1" name="d"><label for="solicitacao:tipoDeFonte:1">Não Despachável</label>
<input type="checkbox" id="solicitacao:tarifaBranca"><label for="solicitacao:tarifaBranca">Possui Tarifa Branca</label>
<input type="checkbox" id="solicitacao:possuiCargaPertubadora" checked>
<input type="radio" id="solicitacao:tipoFonte:0" name="f"><label for="solicitacao:tipoFonte:0">Hidráulica</label>
<input type="radio" id="solicitacao:tipoFonte:1" name="f"><label for="solicitacao:tipoFonte:1">Solar</label>
<input type="checkbox" id="solicitacao:haveraInversor"><label for="solicitacao:haveraInversor">Possui Inversor</label>
<select id="solicitacao:j_idt258:0:fabricanteModuloInversor"><option value="">Nada Selecionado</option><option value="K">KEHUA TECH</option><option value="X">OUTRA</option></select>
<select id="solicitacao:j_idt258:0:modeloModuloInversor"><option value="">Nada Selecionado</option></select>
<input id="solicitacao:j_idt258:0:Inversor_quantidade">
<input id="solicitacao:emailSol"><input id="solicitacao:cargaInstalada" readonly>
<a id="validar" href="#">Validar Dados</a></form>`
const dom = new JSDOM(`<body>${html}</body>`, { pretendToBeVisual: true })
const doc = dom.window.document
let validarClicado = 0
doc.getElementById('validar').addEventListener('click', () => { validarClicado++ })
// Lista de modelos chega por ajax (assíncrona) depois de escolher o fabricante, e troca o elemento (JSF).
doc.getElementById('solicitacao:j_idt258:0:fabricanteModuloInversor').addEventListener('change', (e) => {
  setTimeout(() => {
    const velho = doc.getElementById('solicitacao:j_idt258:0:modeloModuloInversor')
    const novo = velho.cloneNode(false)
    novo.innerHTML = '<option value="">Nada Selecionado</option><option value="m1">SPI36K-B</option><option value="m2">SPI40K-B X2</option>'
    velho.replaceWith(novo)
  }, 20)
})

const c = (chave, rotulo, valor, acao, extra = {}) => ({ chave, rotulo, valor, acao, ...extra })
const folha = { blocos: [
  { chave: 'identificacao', campos: [
    c('motivo', 'Motivo', '2. Modificação Contratual com Conexão MMGD', 'preencher', { portal_id: 'motivoSolicitacao' }),
    c('uc_codigo', 'UC', '16751003287', 'preencher', { portal_id: 'codUC' }),
    c('documento', 'Doc', '11144477735', 'conferir', { portal_id: 'cadNacional' }) ] },
  { chave: 'titular', campos: [ c('titular', 'Titular', 'FULANO', 'portal', { portal_id: 'titular' }) ] },
  { chave: 'unidade', campos: [ c('modalidade', 'Modalidade', 'Compensação Local', 'conferir', { portal_id: 'modalidadeUC' }) ] },
  { chave: 'geracao', campos: [
    c('tipo_geracao', 'Tipo de geração', 'Conversor eletrônico/inversor', 'conferir', { portal_id: 'tipoGeracao' }),
    c('tipo_fonte', 'Tipo de fonte', 'Não despachável', 'conferir', { portal_id: 'tipoDeFonte' }),
    c('fonte', 'Fonte', 'Solar', 'conferir', { portal_id: 'tipoFonte' }) ] },
  { chave: 'opcoes', campos: [
    c('tarifa_branca', 'Tarifa branca', 'Sim', 'conferir', { portal_id: 'tarifaBranca' }),
    c('carga_perturbadora', 'Carga perturbadora', 'Não', 'conferir', { portal_id: 'possuiCargaPertubadora' }) ] },
  { chave: 'equipamentos', campos: [
    c('inversor_1', 'Inversor', 'x', 'conferir', { portal_escopo: 'linha', partes: [
      { rotulo: 'fabricante', portal_id: 'fabricanteModuloInversor', valor: 'Kehua Tech' },
      { rotulo: 'modelo', portal_id: 'modeloModuloInversor', valor: 'SPI40K-B X2' },
      { rotulo: 'quantidade', portal_id: 'Inversor_quantidade', valor: '1' } ] }) ] },
  { chave: 'uc', campos: [ c('carga', 'Carga', null, 'portal', { portal_id: 'cargaInstalada' }) ] },
  { chave: 'solicitante', campos: [ c('solicitante_email', 'E-mail', 'cliente@teste.invalid', 'conferir', { portal_id: 'emailSol', alternativas: ['conta@teste.invalid'] }) ] },
] }

/** Regras do portal real (22/12): micro em UC trifásica por fase, potência igual; demanda; ABNT. */
async function testeFases() {
  const micro = (q, fase = 'Monofásica') => c('micro_1', 'Micro', 'x', 'conferir', { portal_escopo: 'linha', partes: [
    { rotulo: 'fabricante', portal_id: 'fabricanteModuloMicroInversor', valor: 'Deye' },
    { rotulo: 'modelo', portal_id: 'modeloModuloMicroInversor', valor: 'SUN-M225' },
    { rotulo: 'potência unitária (kW)', portal_id: 'potKwpModuloMicroInversor', valor: '2,25' },
    { rotulo: 'fase', portal_id: 'MicroInversor_fase', valor: fase },
    { rotulo: 'quantidade', portal_id: 'MicroInversor_quantidade', valor: String(q) }] })
  const folhaF = (conexao, q, fase) => ({ blocos: [
    { chave: 'equipamentos', campos: [micro(q, fase),
      c('micro_qtd', 'Qtd', String(q), 'conferir', { portal_id: 'qtdeMicroInversor' }),
      c('micro_kw_total', 'Total', String(q * 2.25).replace('.', ','), 'conferir', { portal_id: 'potenciaMicroInversor' }),
      c('inversor_conexao', 'Conexão', 'Monofásica', 'conferir', { portal_escopo: 'linha', portal_id: 'tipoConexao', portal_id_micro: 'MicroInversor_tipoConexao' })] },
    { chave: 'uc', campos: [c('tipo_conexao', 'Tipo de conexão', conexao, 'conferir', { portal_id: 'qtdeFases' })] }] })
  const p = motor.planejar(folhaF('Trifásica', 5))
  const k = motor.classificar(p.itens)
  const linhas = [0, 1, 2].map((n) => ['MicroInversor_fase', 'MicroInversor_quantidade'].map((id) => k.preencher.find((i) => i.id === id && i.linha === n)?.valor).join(' '))
  ok(linhas.join() === 'A 2,B 2,C 2' && k.faseOperador.length === 0, 'UC trifásica, 5 micros: uma linha por fase, 2/2/2 (potência igual por fase)')
  ok(k.preencher.filter((i) => i.id === 'MicroInversor_tipoConexao').length === 3, 'conexão Monofásica em cada uma das 3 linhas')
  ok(p.avisos.length === 1 && /5 micro\(s\) no projeto, 6 declarados/.test(p.avisos[0]), '5 → 6 declarados: avisa o operador')
  const tot = (id) => k.calculados.find((i) => i.id === id)?.valor
  ok(tot('qtdeMicroInversor') === '6' && tot('potenciaMicroInversor') === '13,5', 'totais conferidos pelos declarados (6 · 13,5 kW)')
  ok(k.preencher.find((i) => i.id === 'demandaMaxima')?.valor === '13,5', 'demanda máxima = soma das potências declaradas')
  ok(k.preencher.find((i) => i.id === 'preenchimentoObrigatorio1')?.valor === 'Sim', 'declaração ABNT sempre marcada')
  const p6 = motor.planejar(folhaF('Trifásica', 6))
  ok(p6.avisos.length === 0 && motor.classificar(p6.itens).preencher.find((i) => i.id === 'demandaMaxima').valor === '13,5', '6 micros: 2/2/2 sem aviso')
  const pm = motor.classificar(motor.planejar(folhaF('Monofásica', 5)).itens)
  ok(pm.preencher.filter((i) => i.id === 'MicroInversor_quantidade').length === 1 && pm.faseOperador.length === 1, 'UC monofásica: não divide; fase fica com o operador')
  const pd = motor.planejar({ blocos: [{ chave: 'e', campos: [c('inversor_1', 'Inv', 'x', 'conferir', { portal_escopo: 'linha', partes: [
    { rotulo: 'fabricante', portal_id: 'fabricanteModuloInversor', valor: 'Kehua' }, { rotulo: 'quantidade', portal_id: 'Inversor_quantidade', valor: '1' }] })] }] })
  ok(motor.classificar(pd.itens).digitar.some((i) => i.id === 'demandaMaxima'), 'inversor sem potência: demanda fica para o operador digitar')
}

/** A lista de fase só carrega depois que o Tipo de conexão da linha muda (portal real). */
async function testeConexaoAntesDaFase() {
  const d = new JSDOM(`<body><form id="solicitacao"><input type="checkbox" id="solicitacao:haveraMicroInversor" checked>
<select id="solicitacao:j_idt300:0:fabricanteModuloMicroInversor"><option value="">Nada Selecionado</option><option value="h">DEYE</option></select>
<select id="solicitacao:j_idt300:0:MicroInversor_fase"><option value="">Nada Selecionado</option></select>
<select id="solicitacao:j_idt300:0:MicroInversor_tipoConexao"><option value="">Nada Selecionado</option><option value="1">Monofásica</option><option value="3">Trifásica</option></select>
</form></body>`).window.document
  const ordem = []
  d.getElementById('solicitacao:j_idt300:0:MicroInversor_tipoConexao').addEventListener('change', (e) => {
    ordem.push(`conexao:${e.target.value}`)
    if (e.target.value) setTimeout(() => { d.getElementById('solicitacao:j_idt300:0:MicroInversor_fase').innerHTML = '<option value="">Nada Selecionado</option><option value="x1">A</option><option value="x2">B</option>' }, 15)
  })
  d.getElementById('solicitacao:j_idt300:0:MicroInversor_fase').addEventListener('change', () => ordem.push('fase'))
  const ff = { blocos: [{ chave: 'equipamentos', campos: [
    c('micro_1', 'Micro', 'x', 'conferir', { portal_escopo: 'linha', partes: [
      { rotulo: 'fabricante', portal_id: 'fabricanteModuloMicroInversor', valor: 'Deye' }, { rotulo: 'fase', portal_id: 'MicroInversor_fase', valor: 'B' }] }),
    c('inversor_conexao', 'Conexão', 'Monofásica', 'conferir', { portal_escopo: 'linha', portal_id: 'tipoConexao', portal_id_micro: 'MicroInversor_tipoConexao' })] }] }
  const r = await motor.preencher(d, ff, { esperar: (ms = 20) => new Promise((res) => setTimeout(res, Math.min(ms, 20))) })
  const sel = (s) => { const e = d.querySelector(`[id$="${s}"]`); return e.options[e.selectedIndex]?.text }
  ok(ordem.join() === 'conexao:,conexao:1,fase' && sel('MicroInversor_fase') === 'B' && sel('MicroInversor_tipoConexao') === 'Monofásica',
    'troca o Tipo de conexão antes da fase e escolhe a fase depois que a lista carrega')
  ok(r.falhas.length === 0 && r.feitos.filter((x) => /inversor_conexao/.test(x)).length === 1, 'conexão feita uma vez só, sem falha')
}

/** 2.5: o portal recusou o e-mail → tenta a alternativa; esgotou → chama o operador. */
async function testeEmail() {
  const montar = (valor) => new JSDOM(`<body><div class="ui-messages-error">O e-mail do usuário logado deve corresponder ao e-mail do titular.</div>
<form id="solicitacao"><input id="solicitacao:emailSol" value="${valor}"></form></body>`).window.document
  const fe = { blocos: [{ chave: 'solicitante', campos: [c('solicitante_email', 'E-mail', 'cliente@teste.invalid', 'conferir', { portal_id: 'emailSol', alternativas: ['conta@teste.invalid'] })] }] }
  const d1 = montar('cliente@teste.invalid')
  const r1 = await motor.preencher(d1, fe, { esperar: () => Promise.resolve() })
  ok(d1.getElementById('solicitacao:emailSol').value === 'conta@teste.invalid' && r1.email?.tentando === 'conta@teste.invalid', 'recusado: troca para a alternativa')
  ok(motor.verificar(d1, fe).length === 0, 'e-mail trocado pela alternativa não é divergência')
  const r2 = await motor.preencher(montar('conta@teste.invalid'), fe, { esperar: () => Promise.resolve() })
  ok(r2.email?.tentando === null && r2.falhas.some((f) => f.motivo === 'email_recusado_chamar_operador'), 'alternativas esgotadas: chama o operador')
  const d3 = new JSDOM('<body><form id="solicitacao"><input id="solicitacao:emailSol"></form></body>').window.document
  await motor.preencher(d3, fe, { esperar: () => Promise.resolve() })
  ok(d3.getElementById('solicitacao:emailSol').value === 'cliente@teste.invalid', 'sem recusa: e-mail do cliente primeiro')
}

/** 2.4: Lista de Compensação no diálogo (ids do portal real, 22/12; dados fictícios). */
async function testeLista() {
  const fl = (tipo, benefs, uc = '9000') => ({ blocos: [
    { chave: 'identificacao', campos: [c('uc_codigo', 'UC', uc, 'conferir', { portal_id: 'codUC' })] },
    { chave: 'compensacao', campos: [c('tipo_compensacao', 'Tipo', tipo, 'conferir'),
      ...benefs.map((b, i) => c(`benef_${i + 1}`, 'B', 'x', 'conferir', { partes: [
        { rotulo: 'conta contrato', valor: b.uc }, ...(b.doc ? [{ rotulo: 'cpf/cnpj', valor: b.doc }] : []), ...(b.pct ? [{ rotulo: '%', valor: b.pct }] : [])] }))] }] })
  const p = motor.listaDaFolha(fl('Porcentagem', [{ uc: '7001', doc: '11144477735', pct: '30' }, { uc: '7002', pct: '20' }]))
  ok(p.pctGeradora === '50' && p.linhas.length === 1 && p.puladas.length === 1, 'porcentagem: geradora = 100 − soma das outras; sem CPF/CNPJ é pulada')
  ok(motor.listaDaFolha(fl('Porcentagem', [{ uc: '9000', doc: '1', pct: '60' }, { uc: '7001', doc: '2', pct: '40' }])).pctGeradora === '60', 'a própria UC na lista: o % dela vai para a geradora')
  ok(motor.listaDaFolha(fl('Prioridade', [{ uc: '7001', doc: '1' }, { uc: '7002', doc: '2' }])).linhas.map((l) => l.prioridade).join() === '2,3', 'prioridade: geradora é 1, beneficiárias 2, 3')
  ok(motor.listaDaFolha(fl(null, [])) === null, 'sem lista na folha: nada a fazer')

  const d = new JSDOM(`<body><form id="solicitacao">
<a id="solicitacao:btnCompensacao" class="btn">Lista de Compensação</a>
<select id="solicitacao:tipoCompensacao"><option value="p">Porcentagem</option><option value="r">Prioridade</option></select>
<a id="solicitacao:inserirListaCompManualmente">Manual</a><a id="solicitacao:addListaComp">Adicionar</a>
<a id="solicitacao:enviarCompensacao">Salvar</a>
<table><tbody id="solicitacao:gridGeradora_data"><tr><td></td></tr></tbody></table>
<table><tbody id="solicitacao:gridBeneficiarias_data"></tbody></table></form></body>`).window.document
  let salvar = 0; let n = 0
  d.getElementById('solicitacao:enviarCompensacao').addEventListener('click', () => salvar++)
  d.getElementById('solicitacao:inserirListaCompManualmente').addEventListener('click', () => setTimeout(() => {
    d.getElementById('solicitacao:gridGeradora_data').innerHTML = '<tr><td>Geradora</td><td>x</td><td>y</td><td><input type="text" id="solicitacao:gridGeradora:0:j_idt736"></td></tr>' }, 10))
  d.getElementById('solicitacao:addListaComp').addEventListener('click', () => setTimeout(() => {
    const k = n++
    d.getElementById('solicitacao:gridBeneficiarias_data').insertAdjacentHTML('beforeend', `<tr><td>Beneficiária</td>
<td><input type="text" id="solicitacao:gridBeneficiarias:${k}:j_idt747"></td><td><input type="text" id="solicitacao:gridBeneficiarias:${k}:j_idt749"></td>
<td><input type="text" id="solicitacao:gridBeneficiarias:${k}:j_idt751"></td><td><a id="solicitacao:gridBeneficiarias:${k}:listaCompDelete">Deletar</a></td></tr>`) }, 10))
  const folhaL = fl('Porcentagem', [{ uc: '7001', doc: '11144477735', pct: '30' }, { uc: '7002', doc: '52998224725', pct: '20' }])
  const r = await motor.preencherLista(d, folhaL, { esperar: (ms = 25) => new Promise((res) => setTimeout(res, Math.min(ms, 25))) })
  const v = (s) => d.getElementById(`solicitacao:${s}`)?.value
  ok(r.linhas === 2 && r.falhas.length === 0 && v('gridGeradora:0:j_idt736') === '50', 'abre, liga o Manual, geradora com 50%')
  ok([v('gridBeneficiarias:0:j_idt747'), v('gridBeneficiarias:0:j_idt749'), v('gridBeneficiarias:0:j_idt751'), v('gridBeneficiarias:1:j_idt749'), v('gridBeneficiarias:1:j_idt751')].join() === '11144477735,7001,30,7002,20',
    'cada beneficiária na sua linha: CPF/CNPJ, UC e %')
  ok(salvar === 0, 'Salvar do diálogo fica com o operador')
  const dt = new JSDOM('<body><form id="solicitacao"><a id="solicitacao:btnCompensacao" class="btn disabled">L</a></form></body>').window.document
  const rt = await motor.preencherLista(dt, folhaL, { esperar: () => Promise.resolve() })
  ok(rt.linhas === 0 && /travado/.test(rt.falhas[0]), 'botão travado (modalidade/UC): avisa e não força')
}

/** Micro: linha só aparece com "Possui Micro Inversor" marcado; conexão e proteções têm ids MicroInversor_… */
async function testeMicro() {
  const dm = new JSDOM(`<body><form id="solicitacao">
<input type="checkbox" id="solicitacao:haveraMicroInversor"><div id="linhas"></div></form></body>`)
  const d = dm.window.document
  d.getElementById('solicitacao:haveraMicroInversor').addEventListener('click', () => {
    setTimeout(() => { d.getElementById('linhas').innerHTML = `
<select id="solicitacao:j_idt300:0:fabricanteModuloMicroInversor"><option value="">Nada Selecionado</option><option value="h">HOYMILES</option></select>
<select id="solicitacao:j_idt300:0:modeloModuloMicroInversor"><option value="">Nada Selecionado</option><option value="1">HMS-2000-4T</option></select>
<select id="solicitacao:j_idt300:0:MicroInversor_tipoProtecaoCACadastrado"><option value="">Nada Selecionado</option><option value="d">Disjuntor</option></select>
<input id="solicitacao:j_idt300:0:MicroInversor_protecaoCACadastrado">
<select id="solicitacao:j_idt300:0:tipoProtecaoCACadastrado" disabled><option value="">Nada Selecionado</option><option value="d">Disjuntor</option></select>` }, 10)
  })
  const fm = { blocos: [{ chave: 'equipamentos', campos: [
    c('micro_1', 'Micro', 'x', 'conferir', { portal_escopo: 'linha', partes: [
      { rotulo: 'fabricante', portal_id: 'fabricanteModuloMicroInversor', valor: 'Hoymiles' },
      { rotulo: 'modelo', portal_id: 'modeloModuloMicroInversor', valor: 'HMS-2000-4T' } ] }),
    c('protecao_ca_tipo', 'Proteção CA', 'Disjuntor', 'conferir', { portal_escopo: 'linha', portal_id: 'tipoProtecaoCACadastrado', portal_id_micro: 'MicroInversor_tipoProtecaoCACadastrado' }),
    c('protecao_ca_a', 'Proteção CA (A)', '20', 'conferir', { portal_escopo: 'linha', portal_id: 'protecaoCACadastrado', portal_id_micro: 'MicroInversor_protecaoCACadastrado' }) ] }] }
  const it = motor.itensDaFolha(fm)
  ok(it.some((i) => i.id === 'MicroInversor_protecaoCACadastrado') && !it.some((i) => i.id === 'protecaoCACadastrado'), 'micro sem string: proteção usa o id MicroInversor_…')
  const rm = await motor.preencher(d, fm, { esperar: (ms = 30) => new Promise((r) => setTimeout(r, Math.min(ms, 30))) })
  const v = (suf) => { const e = [...d.querySelectorAll('input,select')].find((x) => x.id.endsWith(`:${suf}`)); return e?.tagName === 'SELECT' ? e.options[e.selectedIndex]?.text : e?.value }
  ok(d.getElementById('solicitacao:haveraMicroInversor').checked && v('fabricanteModuloMicroInversor') === 'HOYMILES', 'marcou "Possui Micro Inversor", esperou a linha e preencheu')
  ok(v('MicroInversor_tipoProtecaoCACadastrado') === 'Disjuntor' && v('MicroInversor_protecaoCACadastrado') === '20' && rm.falhas.length === 0,
    'proteção CA do micro preenchida nos ids do micro, sem falha')
  const ambos = motor.itensDaFolha({ blocos: [{ chave: 'e', campos: [...fm.blocos[0].campos, c('inversor_1', 'Inv', 'x', 'conferir', { partes: [] })] }] })
  ok(ambos.filter((i) => i.campo.startsWith('protecao_ca_a')).map((i) => i.id).join() === 'protecaoCACadastrado,MicroInversor_protecaoCACadastrado',
    'string + micro: a mesma proteção vai para os dois tipos')
}

/** Achados do portal real (22/12/2026): máscara, campos calculados, caixa travada, fabricante repetido. */
async function testeReal() {
  const dr = new JSDOM(`<body><form id="solicitacao">
<input id="solicitacao:cadNacional"><input id="solicitacao:celular">
<input type="checkbox" id="solicitacao:tarifaBranca" disabled>
<input type="checkbox" id="solicitacao:haveraMicroInversor" checked>
<select id="solicitacao:j_idt300:0:fabricanteModuloMicroInversor"><option value="">Nada Selecionado</option><option value="D">DEYE</option><option value="X">OUTRA</option><option value="D">DEYE</option></select>
<select id="solicitacao:j_idt300:0:modeloModuloMicroInversor"><option value="">Nada Selecionado</option></select>
<input id="solicitacao:j_idt300:0:potKwpModuloMicroInversor" readonly>
<input id="solicitacao:qtdeMicroInversor" readonly></form></body>`)
  const d = dr.window.document
  // Duas entradas "DEYE" com o mesmo value: só a 2ª (pelo índice) tem o modelo.
  d.getElementById('solicitacao:j_idt300:0:fabricanteModuloMicroInversor').addEventListener('change', (e) => {
    const idx = e.target.selectedIndex
    setTimeout(() => {
      const m = d.getElementById('solicitacao:j_idt300:0:modeloModuloMicroInversor')
      m.innerHTML = '<option value="">Nada Selecionado</option>' + (idx === 3 ? '<option value="a">SUN-M225G4-EU-Q0</option>' : '<option value="b">SUN600G3-US-220</option>')
      m.addEventListener('change', () => { d.getElementById('solicitacao:j_idt300:0:potKwpModuloMicroInversor').value = '2.25'; d.getElementById('solicitacao:qtdeMicroInversor').value = '5' })
    }, 10)
  })
  const fr = { blocos: [{ chave: 'x', campos: [
    c('documento', 'Doc', '11144477735', 'conferir', { portal_id: 'cadNacional' }),
    c('celular', 'Cel', '84999990000', 'conferir', { portal_id: 'celular' }),
    c('tarifa_branca', 'TB', 'Não', 'conferir', { portal_id: 'tarifaBranca' }),
    c('micro_1', 'Micro', 'x', 'conferir', { portal_escopo: 'linha', partes: [
      { rotulo: 'fabricante', portal_id: 'fabricanteModuloMicroInversor', valor: 'Deye' },
      { rotulo: 'modelo', portal_id: 'modeloModuloMicroInversor', valor: 'SUN-M225G4-EU-Q0' },
      { rotulo: 'potência unitária (kW)', portal_id: 'potKwpModuloMicroInversor', valor: '2,25' } ] }),
    c('micro_qtd', 'Qtd', '5', 'conferir', { portal_id: 'qtdeMicroInversor' }) ] }] }
  const k = motor.classificar(motor.itensDaFolha(fr))
  ok(k.calculados.map((i) => i.id).join() === 'potKwpModuloMicroInversor,qtdeMicroInversor', 'potência unitária e totais vão para "calculados" (não se digita)')
  const rr = await motor.preencher(d, fr, { esperar: (ms = 30) => new Promise((r) => setTimeout(r, Math.min(ms, 30))) })
  const fab = d.getElementById('solicitacao:j_idt300:0:fabricanteModuloMicroInversor')
  ok(fab.selectedIndex === 3 && d.getElementById('solicitacao:j_idt300:0:modeloModuloMicroInversor').selectedOptions[0].text === 'SUN-M225G4-EU-Q0',
    'fabricante repetido (mesmo value): percorre pelo índice até a lista ter o modelo')
  ok(rr.falhas.length === 0, 'tarifa branca travada e já desmarcada não é falha; calculados não são falha')
  // Portal mascara o que foi digitado.
  d.getElementById('solicitacao:cadNacional').value = '111.444.777-35'
  d.getElementById('solicitacao:celular').value = '(84) 999990000'
  ok(motor.verificar(d, fr).length === 0, 'releitura: máscara de CPF/celular e "2.25" × "2,25" não são divergência')
  d.getElementById('solicitacao:qtdeMicroInversor').value = '4'
  ok(motor.verificar(d, fr).some((x) => x.chave === 'micro_qtd' && x.lido === '4'), 'releitura confere o que o portal calculou (quantidade diferente aparece)')
  // Modelo que nenhuma entrada tem: fora da lista (operador decide o Manual).
  const fora = JSON.parse(JSON.stringify(fr)); fora.blocos[0].campos[3].partes[1].valor = 'NAO-EXISTE-1'
  const rf = await motor.preencher(d, fora, { esperar: (ms = 30) => new Promise((r) => setTimeout(r, Math.min(ms, 30))) })
  ok(rf.falhas.some((f) => f.chave === 'micro_1.modelo' && f.motivo === 'modelo_fora_da_lista'), 'modelo em nenhuma entrada: "modelo_fora_da_lista"')
  const fora2 = JSON.parse(JSON.stringify(fr)); fora2.blocos[0].campos[3].partes[0].valor = 'Ronma Solar'
  const rf2 = await motor.preencher(d, fora2, { esperar: () => Promise.resolve() })
  ok(rf2.falhas.some((f) => f.chave === 'micro_1.fabricante' && f.motivo === 'fabricante_fora_da_lista'), 'fabricante ausente: "fabricante_fora_da_lista"')
}

/**
 * 2.2: várias linhas. Portal simulado: só a linha 0 existe; o "Adicionar" da linha n cria a n+1
 * (ids `j_idt258:<n>:…`, como no portal real). Inclui existente mantido, desinstalado e "a confirmar".
 */
async function testeLinhas() {
  const dl = new JSDOM(`<body><form id="solicitacao">
<input type="checkbox" id="solicitacao:haveraInversor"><div id="tab"></div>
<input id="solicitacao:qtdeInversor" readonly><a id="solicitacao:cmlNext" href="#">Validar Dados</a></form></body>`)
  const d = dl.window.document
  let validar = 0
  d.getElementById('solicitacao:cmlNext').addEventListener('click', () => { validar++ })
  const linhaHtml = (n) => `<div id="l${n}">
<select id="solicitacao:j_idt258:${n}:fabricanteModuloInversor"><option value="">Nada Selecionado</option><option value="K">KEHUA TECH</option><option value="G">GROWATT</option></select>
<select id="solicitacao:j_idt258:${n}:modeloModuloInversor"><option value="">Nada Selecionado</option><option>SPI40K-B X2</option><option>MID15KTL3-X</option></select>
<select id="solicitacao:j_idt258:${n}:tipoProtecaoCACadastrado"><option value="">Nada Selecionado</option><option>Disjuntor</option></select>
<input id="solicitacao:j_idt258:${n}:protecaoCACadastrado"><input id="solicitacao:j_idt258:${n}:Inversor_quantidade">
<a id="solicitacao:j_idt258:${n}:removeInversor" href="#">Remover</a><a id="solicitacao:j_idt258:${n}:addInversor" href="#">Adicionar</a></div>`
  let removidos = 0
  const ligar = (n) => {
    d.getElementById(`solicitacao:j_idt258:${n}:addInversor`).addEventListener('click', (e) => {
      e.preventDefault()
      setTimeout(() => { d.getElementById('tab').insertAdjacentHTML('beforeend', linhaHtml(n + 1)); ligar(n + 1) }, 15)
    })
    d.getElementById(`solicitacao:j_idt258:${n}:removeInversor`).addEventListener('click', () => { removidos++ })
  }
  d.getElementById('solicitacao:haveraInversor').addEventListener('click', () => {
    setTimeout(() => { d.getElementById('tab').innerHTML = linhaHtml(0); ligar(0) }, 10)
  })
  const inv = (chave, fab, mod, qtd, extra = {}) => c(chave, 'Inversor', 'x', 'conferir', { portal_escopo: 'linha', ...extra, partes: [
    { rotulo: 'fabricante', portal_id: 'fabricanteModuloInversor', valor: fab }, { rotulo: 'modelo', portal_id: 'modeloModuloInversor', valor: mod },
    { rotulo: 'quantidade', portal_id: 'Inversor_quantidade', valor: qtd }] })
  const fl = { blocos: [{ chave: 'equipamentos', campos: [
    inv('existente_inversor_1', 'Growatt', 'MID15KTL3-X (desinstalado)', '1', { situacao: 'desinstalado' }),
    inv('existente_inversor_2', 'Growatt', 'MID15KTL3-X (existente)', '2', { situacao: 'mantido' }),
    inv('existente_inversor_3', 'Growatt', 'MID15KTL3-X (existente)', '1', { situacao: 'a_confirmar' }),
    inv('inversor_4', 'Kehua Tech', 'SPI40K-B X2', '1'),
    c('inversor_qtd', 'Qtd', '1', 'conferir', { portal_id: 'qtdeInversor' }),
    c('protecao_ca_tipo', 'CA', 'Disjuntor', 'conferir', { portal_escopo: 'linha', portal_id: 'tipoProtecaoCACadastrado', portal_id_micro: 'MicroInversor_tipoProtecaoCACadastrado' }),
    c('protecao_ca_a', 'CA A', '80', 'conferir', { portal_escopo: 'linha', portal_id: 'protecaoCACadastrado', portal_id_micro: 'MicroInversor_protecaoCACadastrado' }) ] }] }
  const k = motor.classificar(motor.itensDaFolha(fl))
  ok(k.totaisComExistente.some((i) => i.id === 'qtdeInversor') && !k.calculados.some((i) => i.id === 'qtdeInversor'),
    'com existente no portal, o total da folha (só o novo) não é conferido contra o do portal')
  const r = await motor.preencher(d, fl, { esperar: (ms = 30) => new Promise((x) => setTimeout(x, Math.min(ms, 30))) })
  const v = (n, suf) => { const e = d.getElementById(`solicitacao:j_idt258:${n}:${suf}`); return e?.tagName === 'SELECT' ? e.options[e.selectedIndex]?.text : e?.value }
  ok(r.falhas.length === 0, `3 linhas preenchidas sem falha${r.falhas.length ? ' — ' + JSON.stringify(r.falhas) : ''}`)
  ok(v(0, 'fabricanteModuloInversor') === 'KEHUA TECH' && v(0, 'Inversor_quantidade') === '1', 'linha 1 = novo')
  ok(v(1, 'modeloModuloInversor') === 'MID15KTL3-X' && v(1, 'Inversor_quantidade') === '2', 'linha 2 = existente mantido, criada pelo Adicionar')
  ok(v(2, 'modeloModuloInversor') === 'MID15KTL3-X' && v(2, 'Inversor_quantidade') === '0', 'linha 3 = desinstalado com quantidade 0')
  ok(!d.getElementById('solicitacao:j_idt258:3:fabricanteModuloInversor'), '"a confirmar" não vira linha')
  ok([0, 1, 2].every((n) => v(n, 'tipoProtecaoCACadastrado') === 'Disjuntor' && v(n, 'protecaoCACadastrado') === '80'), 'proteção CA em cada linha')
  ok(r.linhasExtras.length === 1 && /existente_inversor_3/.test(r.linhasExtras[0]), '"a confirmar" listado para o operador')
  ok(validar === 0 && removidos === 0, 'nunca clicou Validar nem Remover')
  ok(motor.verificar(d, fl).length === 0, 'releitura das 3 linhas sem divergência')
  d.getElementById('solicitacao:j_idt258:2:Inversor_quantidade').value = '1'
  ok(motor.verificar(d, fl).some((x) => /existente_inversor_1/.test(x.chave) && x.lido === '1'), 'releitura pega a quantidade do desinstalado mudada')
  // Fase do micro fora de A/B/C fica para o operador.
  const km = motor.classificar(motor.itensDaFolha({ blocos: [{ chave: 'e', campos: [c('micro_1', 'M', 'x', 'conferir', { portal_escopo: 'linha', partes: [
    { rotulo: 'fabricante', portal_id: 'fabricanteModuloMicroInversor', valor: 'Deye' }, { rotulo: 'fase', portal_id: 'MicroInversor_fase', valor: 'Monofásica' }] })] }] }))
  ok(km.faseOperador.length === 1 && !km.preencher.some((i) => /fase/.test(i.id)), 'fase "Monofásica" não é A/B/C: operador escolhe')
  // Sem "Adicionar" (linha anterior não existe): falha explícita, não finge.
  const d2 = new JSDOM('<body><form id="solicitacao"><input type="checkbox" id="solicitacao:haveraInversor" checked></form></body>').window.document
  const r2 = await motor.preencher(d2, { blocos: [{ chave: 'e', campos: [inv('inversor_1', 'Kehua Tech', 'X', '1'), inv('inversor_2', 'Kehua Tech', 'Y', '1')] }] }, { esperar: () => Promise.resolve() })
  ok(r2.falhas.some((f) => f.motivo === 'linha_nao_criada'), 'linha que não dá para criar: "linha_nao_criada"')
}

/**
 * 2.3: fabricante/modelo fora da lista. Ids do modo Manual lidos no portal real (22/12):
 * módulo `fabricanteModuloSolarManual`…, micro `MicroInversor_fabricante`, `MicroInversor_modelo`, `potMicroInversorManual`.
 */
async function testeManual() {
  const dm = new JSDOM(`<body><form id="solicitacao"><div id="pg">
<select id="solicitacao:j_idt210:0:fabricanteModuloSolar"><option value="">Nada Selecionado</option><option value="1">MARCA A</option></select>
<select id="solicitacao:j_idt210:0:modeloModuloSolar"><option value="">Nada Selecionado</option></select>
<input id="solicitacao:j_idt210:0:potKwpModuloSolar" readonly><input id="solicitacao:j_idt210:0:qtdGer">
<a id="solicitacao:j_idt210:0:inserirGerardorSolarManualmente" href="#">Manual</a><a id="solicitacao:j_idt210:0:addGerador" href="#">Adicionar</a></div>
<input id="solicitacao:qtdeModulo" readonly><a id="solicitacao:cmlNext" href="#">Validar Dados</a></form></body>`)
  const d = dm.window.document
  let manualClicado = 0, validar = 0
  d.getElementById('solicitacao:j_idt210:0:inserirGerardorSolarManualmente').addEventListener('click', (e) => {
    e.preventDefault(); manualClicado++
    d.getElementById('pg').innerHTML = `<input id="solicitacao:j_idt210:0:fabricanteModuloSolarManual"><input id="solicitacao:j_idt210:0:modeloModuloSolarManual">
<input id="solicitacao:j_idt210:0:potKwpModuloSolarManual"><input id="solicitacao:j_idt210:0:qtdGer">
<a id="solicitacao:j_idt210:0:inserirGerardorSolarCadastrado" href="#">Desfazer</a><a id="solicitacao:j_idt210:0:addGerador" href="#">Adicionar</a>`
  })
  d.getElementById('solicitacao:cmlNext').addEventListener('click', () => { validar++ })
  const fl = { blocos: [{ chave: 'equipamentos', campos: [
    c('modulo_1', 'Módulo', 'x', 'conferir', { portal_escopo: 'linha', partes: [
      { rotulo: 'fabricante', portal_id: 'fabricanteModuloSolar', valor: 'Marca Fictícia' },
      { rotulo: 'modelo', portal_id: 'modeloModuloSolar', valor: 'MF-600' },
      { rotulo: 'potência unitária (kWp)', portal_id: 'potKwpModuloSolar', valor: '0,6' },
      { rotulo: 'quantidade', portal_id: 'qtdGer', valor: '10' }] })] }] }
  const esperar = () => Promise.resolve()
  const r1 = await motor.preencher(d, fl, { esperar })
  ok(r1.manual.length === 1 && r1.manual[0].botao === 'solicitacao:j_idt210:0:inserirGerardorSolarManualmente'
    && r1.manual[0].modelo === 'MF-600' && r1.manual[0].potencia === '0,6', 'fora da lista: aponta o "Manual" da linha com fabricante, modelo e potência')
  ok(manualClicado === 0, 'a Alice não clica "Manual"')
  ok(motor.verificar(d, fl).length === 0, 'fora da lista não vira divergência repetida')
  // O operador clica "Manual" e manda preencher de novo.
  d.getElementById('solicitacao:j_idt210:0:inserirGerardorSolarManualmente').click()
  const ordem = []
  d.getElementById('pg').addEventListener('change', (e) => ordem.push(e.target.id.split(':').pop()))
  const r2 = await motor.preencher(d, fl, { esperar })
  ok(ordem.indexOf('potKwpModuloSolarManual') === ordem.indexOf('modeloModuloSolarManual') + 1,
    'em Manual, a potência vem logo depois do modelo (no portal a fase do micro só carrega depois dela)')
  const v = (s) => d.getElementById(`solicitacao:j_idt210:0:${s}`).value
  ok(v('fabricanteModuloSolarManual') === 'Marca Fictícia' && v('modeloModuloSolarManual') === 'MF-600' && v('potKwpModuloSolarManual') === '0,6' && v('qtdGer') === '10',
    'com a linha em Manual, digita fabricante, modelo, potência e quantidade')
  ok(r2.manual.length === 0 && r2.falhas.length === 0 && !d.getElementById('solicitacao:j_idt210:1:qtdGer'), 'em Manual: sem falha e sem linha nova criada')
  ok(motor.verificar(d, fl).length === 0, 'releitura lê os campos do Manual')
  ok(validar === 0 && manualClicado === 1, 'só o operador clicou Manual; Validar nunca')
}

const itens = motor.itensDaFolha(folha)
ok(itens.some((i) => i.chave === 'inversor_1.modelo' && i.id === 'modeloModuloInversor' && i.escopo === 'linha'), 'itens: partes da linha de equipamento viram itens com o id do portal')
const cl = motor.classificar(itens)
ok(cl.portal.some((i) => i.chave === 'titular') && cl.portal.some((i) => i.chave === 'carga'), 'o que o portal traz sozinho não é digitado (titular, carga)')
ok(cl.digitar.length === 0 && cl.preencher.length >= 8, 'o resto entra na lista de preenchimento')

const rel = await_(motor.preencher(doc, folha, { esperar: (ms = 30) => new Promise((r) => setTimeout(r, Math.min(ms, 30))) }))
function await_(p) { return p }
rel.then((r) => {
  const t = (id) => { const e = doc.getElementById(`solicitacao:${id}`) ?? [...doc.querySelectorAll('input,select')].find((x) => x.id.endsWith(`:${id}`)); return e?.tagName === 'SELECT' ? e.options[e.selectedIndex]?.text : e?.value }
  ok(t('motivoSolicitacao') === '2.Modificação Contratual com Conexão MMGD', 'motivo: casa "2. Modificação" com "2.Modificação" pelo número')
  ok(t('codUC') === '16751003287' && t('cadNacional') === '11144477735', 'UC e CPF/CNPJ digitados')
  ok(t('titular') === '' && t('cargaInstalada') === '', 'campos travados/do portal intocados')
  ok(t('modalidadeUC') === 'Compensação Local', 'select de modalidade por texto')
  ok(doc.getElementById('solicitacao:tipoFonte:1').checked === true, 'rádio escolhido pelo texto do label (Solar)')
  ok(doc.getElementById('solicitacao:tipoGeracao:1').checked === true, 'rádio: "Conversor eletrônico/inversor" casa com o rótulo real "Empregando conversor eletrônico/inversor"')
  ok(doc.getElementById('solicitacao:tipoDeFonte:1').checked === true && !doc.getElementById('solicitacao:tipoDeFonte:0').checked,
    'rádio: "Não despachável" não marca "Despachável" (exato antes de "contém")')
  ok(doc.getElementById('solicitacao:tarifaBranca').checked === true && doc.getElementById('solicitacao:tarifaBranca').value !== 'Sim',
    'caixa de marcar: "Sim" marca (não escreve "Sim" no valor)')
  ok(doc.getElementById('solicitacao:possuiCargaPertubadora').checked === false, 'caixa de marcar: "Não" desmarca a que vinha marcada')
  ok(t('fabricanteModuloInversor') === 'KEHUA TECH', 'fabricante casa sem diferença de maiúsculas ("Kehua Tech")')
  ok(t('modeloModuloInversor') === 'SPI40K-B X2', 'modelo: esperou a lista por ajax, reencontrou o elemento trocado e escolheu')
  ok(t('Inversor_quantidade') === '1' && t('emailSol') === 'cliente@teste.invalid', 'quantidade e e-mail do solicitante (1ª tentativa = cliente)')
  ok(r.falhas.length === 0 && r.feitos.length === cl.preencher.length + 1, 'relatório: tudo feito, sem falhas')
  ok(doc.getElementById('solicitacao:haveraInversor').checked === true && r.feitos.includes('haveraInversor'), 'marcou "Possui Inversor" antes da linha de inversor')
  ok(validarClicado === 0, 'NUNCA clicou em Validar Dados')
  ok(motor.verificar(doc, folha).length === 0, 'verificação (ler de volta): sem divergência')
  doc.getElementById('solicitacao:tarifaBranca').checked = false
  const dvc = motor.verificar(doc, folha)
  ok(dvc.length === 1 && dvc[0].chave === 'tarifa_branca' && dvc[0].lido === 'Não', 'verificação detecta caixa desmarcada pelo portal')
  doc.getElementById('solicitacao:tarifaBranca').checked = true
  // Portal corrompe depois de "Voltar e alterar": a verificação pega.
  const m = [...doc.querySelectorAll('select')].find((x) => x.id.endsWith('modeloModuloInversor'))
  m.value = 'm1'
  const div = motor.verificar(doc, folha)
  ok(div.length === 1 && div[0].chave === 'inversor_1.modelo' && div[0].lido === 'SPI36K-B', 'verificação detecta modelo trocado pelo portal')
  // Valor sem opção na lista: falha explícita, não finge.
  const f2 = { blocos: [{ chave: 'x', campos: [c('modalidade', 'Mod', 'Geração compartilhada X', 'conferir', { portal_id: 'modalidadeUC' })] }] }
  return motor.preencher(doc, f2, { esperar: () => Promise.resolve() })
}).then((r2) => {
  // Várias linhas: só a 1ª NOVA de cada tipo é preenchida; existente e extras vão para o operador.
  const fl = { blocos: [{ chave: 'equipamentos', campos: [
    c('existente_inversor_1', 'Inversor', 'x', 'conferir', { portal_escopo: 'linha', situacao: 'desinstalado', partes: [
      { rotulo: 'fabricante', portal_id: 'fabricanteModuloInversor', valor: 'Growatt' }, { rotulo: 'modelo', portal_id: 'modeloModuloInversor', valor: 'MID15 (desinstalado)' } ] }),
    c('inversor_2', 'Inversor', 'x', 'conferir', { portal_escopo: 'linha', partes: [
      { rotulo: 'fabricante', portal_id: 'fabricanteModuloInversor', valor: 'Kehua Tech' }, { rotulo: 'modelo', portal_id: 'modeloModuloInversor', valor: 'SPI40K-B X2' } ] }),
    c('inversor_3', 'Inversor', 'x', 'conferir', { portal_escopo: 'linha', partes: [
      { rotulo: 'fabricante', portal_id: 'fabricanteModuloInversor', valor: 'Outra' } ] }) ] }] }
  fl.blocos[0].campos[0].partes.push({ rotulo: 'quantidade', portal_id: 'Inversor_quantidade', valor: '2' })
  const k = motor.classificar(motor.itensDaFolha(fl))
  const linhaDe = (campo) => [...new Set(k.preencher.filter((i) => i.campo === campo).map((i) => i.linha))].join()
  ok(linhaDe('inversor_2') === '0' && linhaDe('inversor_3') === '1' && linhaDe('existente_inversor_1') === '2',
    '2.2: todas as linhas vão ao portal, na ordem novo → existente (o existente vem antes na folha)')
  const exM = k.preencher.find((i) => i.campo === 'existente_inversor_1' && /modelo/.test(i.id))
  const exQ = k.preencher.find((i) => i.campo === 'existente_inversor_1' && /quantidade/.test(i.id))
  ok(exM.valor === 'MID15' && exQ.valor === '0' && k.linhasExtras.length === 0, 'desinstalado: modelo sem o sufixo e quantidade 0 (decisão 22/12)')
  const ex = motor.existentes({ blocos: [{ chave: 'equipamentos', campos: [
    { chave: 'existente_modulo_1', valor: 'Jinko · JKM550 · 20 un.', situacao: 'mantido' },
    { chave: 'existente_modulo_2', valor: 'Canadian · CS340 · 10 un. · DESINSTALADO', situacao: 'desinstalado' },
    { chave: 'modulo_1', valor: 'Osda · ODA620' } ] }] })
  ok(ex.length === 2 && ex[1].situacao === 'desinstalado', 'existentes: lê mantido × desinstalado da folha (o novo não entra)')
  ok(r2.falhas.length === 1 && r2.falhas[0].motivo === 'sem_opcao', 'sem opção na lista: relatório diz "sem_opcao" (operador decide)')
  return testeMicro()
}).then(testeReal).then(testeLinhas).then(testeManual).then(testeFases).then(testeConexaoAntesDaFase).then(testeEmail).then(testeLista).then(testeConferencia).then(() => {
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')
  process.exit(falhas ? 1 : 0)
}).catch((e) => { console.error(e); process.exit(1) })

/** 2.6: conferência dos passos 2 a 4, só leitura (textos do portal real de 22/12, dados fictícios). */
function testeConferencia() {
  const f2 = { blocos: [
    { chave: 'analise', campos: [c('an_potencia_disponibilizada', '', '19,38'), c('an_potencia_geracao', '', '13,5'), c('an_classificacao', '', 'Microgeração'), c('an_garantia', '', 'Não')] },
    { chave: 'id', campos: [c('uc_codigo', 'UC', '7000123456', 'preencher', { portal_id: 'codUC' }), c('documento', 'Doc', '11144477735', 'conferir', { portal_id: 'cadNacional' })] },
    { chave: 'eq', campos: [c('modulos_kwp_total', '', '9,92', 'conferir', { portal_id: 'potenciaModulo' }),
      c('modulo_1', '', 'x', 'conferir', { portal_escopo: 'linha', partes: [{ rotulo: 'modelo', portal_id: 'modeloModuloSolar', valor: 'MOD-620' }] })] }] }
  const texto = (disp, ger) => `Dados validados com sucesso! Veja o resultado dos cálculos de rede disponibilizados: Potência Disponibilizada ${disp} kW Potência de Geração ${ger} kW Classificação de geração Microgeração Será necessário documento garantia de fiel cumprimento ? Não Voltar e alterar`
  const a = motor.conferirPasso2(texto('19,38', '9,92'), f2)
  ok(a.validado && a.linhas.length === 4 && a.linhas.every((l) => l.situacao === 'ok'), '2.6 passo 2: cálculo do portal bate com a folha (geração = soma dos módulos)')
  const b = motor.conferirPasso2(texto('15,00', '12,00'), f2)
  ok(b.linhas[0].situacao === 'diferente' && b.linhas[1].situacao === 'diferente', '2.6 passo 2: valor diferente é apontado')
  const n = motor.conferirPasso2('Erro no portal', f2)
  ok(!n.validado && n.linhas.every((l) => l.situacao === 'nao_lido'), '2.6 passo 2: página sem resultado não vira "bate"')

  const revisao = (uc, modelo) => new JSDOM(`<body><form><input id="dados_calculados:codUC" value="${uc}" disabled><input id="dados_calculados:cadNacional" value="111.444.777-35" disabled>
    <input id="dados_calculados:potenciaModulo" value="9.92" disabled><select id="dados_calculados:j_idt9:0:modeloModuloSolar" disabled><option selected>${modelo}</option></select><a id="dados_calculados:cmlNext">Próximo Passo</a></form></body>`).window.document
  const d = revisao('007000123456', 'MOD-620'); const antes = d.body.innerHTML; let cliques = 0
  d.addEventListener('click', () => { cliques++ })
  const r = motor.conferirPasso3(d, f2)
  ok(r.mesmoCliente === true && r.divergencias.length === 0 && r.lidos === 4, '2.6 passo 3: cliente confere e campos iguais')
  ok(cliques === 0 && d.body.innerHTML === antes, '2.6: a conferência não clica nem altera a página')
  ok(motor.conferirPasso3(revisao('7000999999', 'MOD-620'), f2).mesmoCliente === false, '2.6 passo 3: UC de outro cliente é apontada')
  ok(motor.conferirPasso3(revisao('', 'MOD-620'), f2).mesmoCliente === null, '2.6 passo 3: UC ilegível não conta como conferida')
  ok(motor.conferirPasso3(revisao('7000123456', 'OUTRO'), f2).divergencias[0]?.chave === 'modulo_1.modelo', '2.6 passo 3: modelo trocado pelo portal é apontado')
  const p4 = motor.conferirPasso4(['Memorial Descritivo', 'Formulário de Solicitação', 'Diagrama Unifilar Básico'])
  ok(p4.presentes.length === 3 && p4.faltando[0] === 'Dados para Geradora Solar Fotovoltaica', '2.6 passo 4: aponta o documento que falta')
}
