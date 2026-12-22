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
  const k = motor.classificar(motor.itensDaFolha(fl))
  ok(k.preencher.every((i) => i.campo === 'inversor_2') && k.preencher.length === 2, 'preenche só a 1ª linha nova (não o existente, que vem antes na folha)')
  ok(k.linhasExtras.map((x) => x.campo).join() === 'existente_inversor_1,inversor_3' && /MID15 \(desinstalado\)/.test(k.linhasExtras[0].partes.join()), 'existente e linha extra listados para o operador, com o sufixo')
  const ex = motor.existentes({ blocos: [{ chave: 'equipamentos', campos: [
    { chave: 'existente_modulo_1', valor: 'Jinko · JKM550 · 20 un.', situacao: 'mantido' },
    { chave: 'existente_modulo_2', valor: 'Canadian · CS340 · 10 un. · DESINSTALADO', situacao: 'desinstalado' },
    { chave: 'modulo_1', valor: 'Osda · ODA620' } ] }] })
  ok(ex.length === 2 && ex[1].situacao === 'desinstalado', 'existentes: lê mantido × desinstalado da folha (o novo não entra)')
  ok(r2.falhas.length === 1 && r2.falhas[0].motivo === 'sem_opcao', 'sem opção na lista: relatório diz "sem_opcao" (operador decide)')
  return testeMicro()
}).then(testeReal).then(() => {
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')
  process.exit(falhas ? 1 : 0)
}).catch((e) => { console.error(e); process.exit(1) })
