/**
 * listaKit.check.js — P1-COT-LISTA-01: tabela de preços do distribuidor.
 *   1. célula e linha; 2. colunas e abas; 3. validade e busca; 4. CSV;
 *   5. chave desligada; 6. importar, prévia, publicar; 7. busca no projeto; 8. usar o kit.
 *   node backend/src/dominio/__checks__/listaKit.check.js
 */
process.env.JWT_SECRET ??= 'segredo-so-de-teste-0123456789abcdef'
process.env.JWT_REFRESH_SECRET ??= 'outro-segredo-so-de-teste-0123456789'
process.env.APP_PUBLIC_ORIGIN ??= 'https://app.exemplo.test'
process.env.APP_ORIGIN ??= 'https://app.exemplo.test'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { CAMPOS_LISTA, buscarKits, lerLinha, lerLista, reaproveitarAba, sugerirAba, validarMapa } from '@fortesolar/fv-shared/projeto/lista-kit'
import { hojeEmFortaleza, somarDias } from '@fortesolar/fv-shared/projeto/resposta-kit'
import { lerCsv } from '../arquivos/csv.js'
import { validarFvPadroes } from '../empresa/fvPadroes.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import { pdf, xlsx } from '../../testing/arquivosDeProva.mjs'

let falhas = 0
const ok = (c, m, extra) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) { falhas++; if (extra !== undefined) console.log('   →', JSON.stringify(extra)?.slice(0, 900)) } }
const secao = (t) => console.log(`\n══ ${t}`)
const TIT = ['tipo', 'marca_inversor', 'modelo_inversor', 'qtd_inversor', 'marca_modulo', 'modelo_modulo', 'potencia_modulo_wp', 'qtd_modulos', 'kwp', 'tipo_telhado', 'fases', 'tensao', 'preco', 'uf', 'validade']

secao('1 · Célula e linha')
const BASE = { tipo: 'String', marca_inversor: 'Deye', modelo_inversor: 'SUN-5K', qtd_inversor: 1, marca_modulo: 'Jinko', modelo_modulo: 'J550', potencia_modulo_wp: '550 W', qtd_modulos: 10, kwp: '5,5 kWp', tipo_telhado: 'Fibrocimento/Metálico', fases: 'Monofásico', tensao: '220V', preco: 'R$ 1.234,56', uf: 'RN, CE', validade: '31/01/2027' }
const L = (x = {}) => lerLinha((c) => ({ ...BASE, ...x })[c] ?? null)
ok(JSON.stringify(TIT) === JSON.stringify(CAMPOS_LISTA.map((c) => c.campo)), 'modelo oficial com as 15 colunas, na ordem do plano')
const k0 = L().kit
ok(k0.preco === 1234.56 && k0.kwp === 5.5 && k0.potencia_modulo_wp === 550 && k0.tipo === 'string' && k0.telhados.join() === 'Fibrocimento,Metálico' && k0.fases[0] === 'monofásica' && k0.tensao_v === 220 && k0.ufs.join() === 'RN,CE' && k0.validade_em === '2027-01-31', 'linha completa', L())
ok(L({ preco: '1234.56' }).kit.preco === 1234.56 && L({ preco: 1234.56 }).kit.preco === 1234.56, 'R$ 1.234,56 · 1234.56 · número da planilha')
const E = (x) => L(x).erros?.join(' ') ?? ''
ok(/dois jeitos/.test(E({ preco: '12.500' })) && /não entendi/.test(E({ preco: '10.000 a 12.000' })) && /vazio/.test(E({ preco: null })) && /maior que zero/.test(E({ preco: 0 })) && /maior que zero/.test(E({ preco: -5 })) && /não entendi/.test(E({ preco: 'consultar' })), 'preço ambíguo, faixa, vazio, zero, negativo e texto: erro da linha')
ok(/fórmula/.test(E({ preco: { erro: 'fórmula sem resultado salvo' } })) && /#REF/.test(E({ kwp: { erro: 'a célula mostra #REF!' } })) && /data/.test(E({ preco: { data: '2027-01-01' } })), 'fórmula quebrada e data no lugar do número: erro')
ok(L({ kwp: null }).kit.kwp === 5.5 && /vazia/.test(E({ kwp: null, qtd_modulos: null })) && /somam 5,5/.test(E({ kwp: 6 })), 'kWp vazio sai de quantidade × módulo; sem como calcular ou sem bater, erro')
ok(L({ kwp: '5.500' }).kit?.kwp === 5.5 && /dois jeitos/.test(E({ kwp: '5.500', qtd_modulos: null })), '"5.500" só passa quando os módulos provam qual é')
ok(/dois jeitos/.test(E({ tensao: '220/380', fases: null })) && L({ tensao: '220/380', fases: 'Trifásico' }).kit.tensao_v === 380 && L({ tensao: '127/220', fases: 3 }).kit.tensao_v === 220, '220/380 depende das fases')
const vz = L({ tipo_telhado: null, fases: null, tensao: null, uf: null }).kit
ok(vz.telhados.length === 0 && vz.fases.length === 0 && vz.tensao_v === null && vz.ufs.length === 0, 'compatibilidade vazia fica vazia')
ok(L({ tipo_telhado: 'Mini trilho' }).kit.escrito.telhado === 'Mini trilho' && L({ tipo_telhado: 'exceto cerâmico' }).kit.telhados.length === 0 && L({ tensao: '400V' }).kit.escrito.tensao === '400V', 'texto que não reconheço fica como foi escrito, sem virar "serve"')
ok(L({ uf: 'Nordeste' }).kit.ufs.length === 9 && L({ uf: 'todos' }).kit.ufs.length === 27 && /UF/.test(E({ uf: 'XX' })) && /Validade/.test(E({ validade: 'jan/27' })) && /Validade/.test(E({ validade: '31/02/2027' })) && L({ validade: { data: '2027-02-01' } }).kit.validade_em === '2027-02-01', 'UF, região e validade')
ok(/não é string nem micro/.test(E({ tipo: 'Híbrido' })) && /não é string nem micro/.test(E({ tipo: 'string ou micro' })) && L({ tipo: 'Microinversor' }).kit.tipo === 'micro' && /não parece um módulo/.test(E({ potencia_modulo_wp: 5 })) && /quantidade/.test(E({ qtd_modulos: 2.5 })), 'tipo, módulo e quantidade')

secao('2 · Colunas e abas')
const aba = (nome, linhas, x = {}) => ({ nome, linhas, ...x })
const ofi = aba('Kits', [TIT, TIT.map((c) => BASE[c])])
const sOfi = sugerirAba(ofi)
ok(sOfi.usar && sOfi.cabecalho === 0 && TIT.every((c, i) => sOfi.colunas[c] === i), 'modelo oficial: reconhece tudo sozinho', sOfi)
const mi = sugerirAba(aba('Micro NEP', [['Tabela de janeiro'], [], ['Inversor', 'Qtd placas', 'Potência módulo', 'Potência', 'Preço à vista', 'Valor', 'Preço']]))
ok(mi.cabecalho === 2 && mi.fixos.tipo === 'micro' && mi.colunas.potencia_modulo_wp === 2 && mi.colunas.kwp === undefined && mi.colunas.preco === undefined, 'título duvidoso ("Potência", dois preços) fica para a pessoa dizer', mi)
const semNada = validarMapa([{ nome: 'Micro', usar: true, cabecalho: 0, colunas: {} }], [aba('Micro', [['a', 'b']])])
ok(semNada.erros.length === 3 && /preço/.test(semNada.erros[0]) && validarMapa([], [ofi]).erros.length === 1 && validarMapa([{ nome: 'Kits', usar: true, cabecalho: 99, colunas: {} }], [ofi]).erros.length === 1 && validarMapa({ $gt: '' }, [ofi]).erros.length === 1, 'mapa incompleto ou inventado é recusado', semNada)
ok(validarMapa([{ ...sOfi, colunas: { ...sOfi.colunas, kwp: sOfi.colunas.preco } }], [ofi]).erros.some((e) => /mesma coluna/.test(e)) && validarMapa([{ ...sOfi, colunas: { preco: 12, kwp: 8 }, fixos: { tipo: 'híbrido' } }], [ofi]).erros.length === 1, 'mesma coluna duas vezes, valor fixo sem sentido')
const salvo = validarMapa([sOfi], [ofi]).abas[0]
const trocada = aba('Kits', [['x'], [...TIT].reverse(), [...TIT].reverse().map((c) => BASE[c])])
const re = reaproveitarAba(trocada, salvo)
ok(re.origem === 'salvo' && re.cabecalho === 1 && re.colunas.preco === 2 && reaproveitarAba(aba('Kits', [['outra', 'coisa']]), salvo) === null, 'mapa salvo acha as colunas pelo título, mesmo fora de ordem')
const li = lerLista([aba('Kits', [TIT, TIT.map((c) => BASE[c]), [], ['LINHA PREMIUM'], TIT.map((c) => BASE[c]), TIT.map((c) => (c === 'preco' ? 'consulte' : BASE[c]))])], [salvo])
ok(li.kits.length === 1 && li.ignoradas === 1 && li.erros.length === 2 && /Igual à linha 2/.test(li.erros[0].motivos[0]) && li.erros[1].linha === 6, 'vazia e título são ignoradas; repetida e errada aparecem com a linha', li)

secao('3 · Validade e busca')
const agora = new Date('2027-01-10T12:00:00Z')
const kit = (kwp, preco, x = {}) => ({ ...k0, kwp, preco, validade_em: null, ufs: ['RN'], ...x })
const lista = (kits, x = {}) => ({ _id: 'l1', distribuidor: { _id: 'd1', nome: 'Fotus' }, escopo: 'Geral', versao: 1, publicada_em: '2027-01-02T12:00:00Z', valida_ate: null, kits, ...x })
const b = (kits, kwp = 4.8, filtros = {}, x = {}) => buscarKits({ listas: [lista(kits, x)], kwp, filtros, agora })
const r48 = b([kit(4, 8000), kit(5, 9000), kit(3, 7000), kit(8, 15000)])
ok(r48.resultados[0].acima.length === 1 && r48.resultados[0].acima[0].kwp === 5 && r48.resultados[0].acima[0].preco === 9000 && r48.resultados[0].abaixo[0].kwp === 4 && r48.resultados[0].abaixo[0].preco === 8000, 'ACEITE: 4,8 kWp com kits de 4 e 5 devolve os dois, sem preço inventado', r48)
ok(b([kit(4.8, 1), kit(5, 2)]).resultados[0].acima[0].kwp === 4.8 && b([kit(5, 9), kit(5, 7)]).resultados[0].acima.map((x) => x.preco).join() === '7,9' && b([kit(4, 1)]).resultados[0].acima.length === 0 && b([]).resultados.length === 0, 'igual vale como acima; empate mostra todos, mais barato primeiro; só abaixo; vazio')
const v = (d) => b([kit(5, 9000, { validade_em: d })])
ok(v('2027-01-09').resultados.length === 0 && v('2027-01-09').vencidos === 1 && v('2027-01-10').resultados.length === 1, 'ACEITE: kit vencido não aparece; vale até o fim do dia')
ok(b([kit(5, 9000)], 4.8, {}, { valida_ate: '2027-01-05' }).vencidos === 1 && b([kit(5, 9000)], 4.8, {}, { publicada_em: '2026-12-01T12:00:00Z' }).vencidos === 1 && b([kit(5, 9000)]).resultados[0].acima[0].sem_validade === true, 'validade da lista; sem validade nenhuma, 30 dias da publicação')
ok(b([kit(5, 1, { tipo: 'micro' })], 4.8, { tipo: 'string' }).fora === 1 && b([kit(5, 1)], 4.8, { telhado: 'Cerâmico' }).fora === 1 && b([kit(5, 1)], 4.8, { fases: 'trifásica' }).fora === 1 && b([kit(5, 1)], 4.8, { tensao_v: 380 }).fora === 1 && b([kit(5, 1)], 4.8, { uf: 'SP' }).fora === 1, 'filtra por tipo, telhado, fases, tensão e UF')
const conf = b([kit(5, 1, { telhados: [], fases: [], tensao_v: null, ufs: [] })], 4.8, { telhado: 'Cerâmico', fases: 'trifásica', tensao_v: 380, uf: 'RN' }).resultados[0].acima[0]
ok(conf.confirmar.join() === 'telhado,fases,tensão,UF', 'vazio na lista: aparece como "confirmar", não como compatível', conf.confirmar)

secao('4 · CSV')
const csv = (t) => lerCsv(Buffer.from(t))
ok(csv('\uFEFFa;b\r\n"1,5";"x ""y"";z"\r\n').abas[0].linhas[1].join('|') === '1,5|x "y";z' && csv('a,b\n1.5,2').abas[0].linhas[1][0] === '1.5' && csv('a\tb\n1\t2').abas[0].linhas[1][1] === '2', 'ponto e vírgula, vírgula, tabulação, aspas e BOM')
ok(lerCsv(Buffer.from('preço;telhado\n1;cerâmico', 'latin1')).abas[0].linhas[0][0] === 'preço', 'CSV antigo do Excel (Windows) mantém o acento')
const falhaCsv = (b0) => { try { lerCsv(b0); return null } catch (e) { return e.codigo } }
ok(falhaCsv(Buffer.from('a;b\0')) === 'CSV_INVALIDO' && falhaCsv(Buffer.from('só um texto')) === 'CSV_INVALIDO' && falhaCsv(Buffer.from('a;"b\n1;2')) === 'CSV_INVALIDO' && falhaCsv(Buffer.from('a;b\n'.repeat(6000))) === 'CSV_GRANDE', 'binário, sem tabela, aspas abertas e grande demais: recusa')
const torto = csv('tipo,kwp,preco\nstring,5,5,9000')
ok(/mais colunas/.test(lerLista(torto.abas, [{ nome: 'CSV', usar: true, cabecalho: 0, colunas: { tipo: 0, kwp: 1, preco: 2 }, fixos: {} }]).erros[0].motivos[0]), 'vírgula decimal em CSV separado por vírgula: erro, não preço trocado')
ok(!validarFvPadroes({ lista_kit: 'sim' }).ok && validarFvPadroes({ lista_kit: true }).ok && classificarProjetosFV({ method: 'POST', path: '/listas-kit' }).chaves[0] === 'fv.comercial' && classificarProjetosFV({ method: 'GET', path: '/1/kits-de-lista' }).chaves[0] === 'fv.comercial', 'chave só liga/desliga; tudo é do Comercial')

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
let servidor
try {
  const { ProjetoFV } = await import('../../models/ProjetoFV.js'); const { EmpresaConfig } = await import('../../models/EmpresaConfig.js')
  const { Cliente } = await import('../../models/Cliente.js'); await import('../../models/Local.js')
  const { ListaKit } = await import('../../models/ListaKit.js'); const { CotacaoMaterial } = await import('../../models/CotacaoMaterial.js')
  const { RespostaKit } = await import('../../models/RespostaKit.js'); const { Equipamento } = await import('../../models/Equipamento.js')
  const { default: rotas } = await import('../../routes/projetosFV.js')
  await Promise.all([ListaKit, CotacaoMaterial, RespostaKit, ProjetoFV, EmpresaConfig].map((m) => m.init()))
  const EMP = new mongoose.Types.ObjectId(); const OUTRA = new mongoose.Types.ObjectId()
  const app = express(); app.use(express.json())
  app.use((req, _res, next) => { const e = req.get('x-empresa'); if (e) req.auth = { empresa_id: e, email: 'teste@local.test', perfil: 'administrador' }; next() })
  app.use('/api/projetos-fv', rotas)
  servidor = await new Promise((r) => { const s = app.listen(0, () => r(s)) })
  const B = `http://127.0.0.1:${servidor.address().port}/api/projetos-fv`
  const pedir = async (metodo, caminho, corpo, empresa = EMP) => {
    const fd = corpo instanceof FormData
    const r = await fetch(B + caminho, { method: metodo, headers: { 'x-empresa': String(empresa), ...(corpo && !fd ? { 'content-type': 'application/json' } : {}) }, body: fd ? corpo : corpo ? JSON.stringify(corpo) : undefined })
    return { s: r.status, b: await r.json() }
  }
  const chaves = (x) => EmpresaConfig.updateOne({ chave: 'default' }, { $set: Object.fromEntries(Object.entries(x).map(([k, y]) => [`fv_padroes.${k}`, y])) }, { upsert: true })
  const cli = await Cliente.create({ nome: 'Maria Segredo', email: 'maria@exemplo.test', empresa_id: EMP })
  const p = await ProjetoFV.create({ nome: 'Casa Segredo', clienteId: cli._id, empresa_id: EMP, dimensionamento: { potencia_kwp: 4.8 }, local_instalacao: { tipo: 'Cerâmico', descricao: '', apoio: 'madeira' },
    equipamentos: { paineis: [], inversor: {}, estrutura: { tipo: 'Cerâmico', descricao: '' } }, fatura_extracao: { tipo_ligacao: 'Trifásico', concessionaria: 'COSERN' }, localizacao: { cidade: 'Mossoró', estado: 'RN' } })
  await Equipamento.create({ tipo: 'modulo', fabricante: 'Jinko', modelo: 'J-500', especificacoes: { potencia_w: 500, voc: 50, vmpp: 42, isc: 13, impp: 12, coef_temp_voc: -0.25, coef_temp_pmax: -0.29 } })
  await Equipamento.create({ tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN-5K-G', especificacoes: { potencia_kw: 5, n_mppts: 1, entradas_por_mppt: [1], tensao_max_entrada: 1000, tensao_mppt_min: 140, tensao_mppt_max: 900, corrente_max_por_mppt: 20, corrente_isc_max: 30, fases: 3, tensao_ac: '380', frequencia_hz: 60, tipo_topologia: 'STRING', tensao_partida: 160, corrente_ac_saida: 8 } })
  const nEq = await Equipamento.countDocuments()

  secao('5 · Chave desligada')
  await chaves({ cotacao_kit: true })
  const d1 = (await pedir('POST', '/distribuidores', { nome: 'Fotus', whatsapp: '84999990001', topologias: ['string', 'micro'] })).b.distribuidor
  ok((await pedir('GET', '/listas-kit')).s === 404 && (await pedir('GET', `/${p._id}/kits-de-lista`)).s === 404 && !('lista_kit' in ((await pedir('GET', `/${p._id}`)).b.recursos ?? {})), 'desligada: rotas não existem e o projeto não muda')
  await chaves({ lista_kit: true, cotacao_kit: false }); ok((await pedir('GET', '/listas-kit')).s === 404, 'sem a cotação de kit, a lista também não vale')
  await chaves({ cotacao_kit: true })
  ok((await pedir('GET', `/${p._id}`)).b.recursos.lista_kit === true && (await pedir('GET', '/listas-kit')).b.listas.length === 0, 'ligada')

  secao('6 · Importar, prévia e publicar')
  const enviar = (buf, { dist = d1._id, escopo = '', empresa = EMP, nome = 'lista.xlsx' } = {}) => { const f = new FormData(); f.append('distribuidor_id', dist); f.append('escopo', escopo); f.append('arquivo', new Blob([buf]), nome); return pedir('POST', '/listas-kit', f, empresa) }
  const futuro = somarDias(hojeEmFortaleza(), 20); const passado = somarDias(hojeEmFortaleza(), -1)
  const lin = (qtd, preco, x = {}) => TIT.map((c) => ({ tipo: 'string', marca_inversor: 'Deye', modelo_inversor: 'SUN-5K-G', qtd_inversor: 1, marca_modulo: 'Jinko', modelo_modulo: 'J-500', potencia_modulo_wp: 500, qtd_modulos: qtd, kwp: qtd / 2, tipo_telhado: 'Cerâmico', fases: 'trifásico', tensao: 380, preco, uf: 'RN', validade: futuro.split('-').reverse().join('/'), ...x })[c])
  const i1 = await enviar(xlsx({ Kits: [TIT, lin(8, 8000), lin(10, { f: 'A1*2', v: 9000 }), lin(12, 'R$ 11.500,00', { validade: passado.split('-').reverse().join('/') })] }))
  ok(i1.s === 200 && i1.b.abas.length === 1 && i1.b.abas[0].mapa.usar && i1.b.escopo === 'Geral' && !JSON.stringify(i1.b).includes('dados'), 'XLSX oficial: abre e sugere as colunas', i1.b)
  const mapaDe = (r) => r.b.abas.map((a) => a.mapa)
  ok((await pedir('POST', `/listas-kit/${i1.b.lista_id}/publicar`, {})).b.codigo === 'SEM_PREVIA', 'não publica sem prévia')
  const pv = await pedir('PUT', `/listas-kit/${i1.b.lista_id}/previa`, { abas: mapaDe(i1) })
  ok(pv.b.resumo.validas === 3 && pv.b.resumo.erros === 0 && pv.b.vencidos === 1 && pv.b.kits[1].preco === 9000 && (await pedir('GET', '/listas-kit')).b.listas.length === 0, 'prévia mostra os kits, o vencido e o resultado da fórmula; nada publicado ainda', pv.b)
  ok((await pedir('PUT', `/listas-kit/${i1.b.lista_id}/previa`, { abas: mapaDe(i1) }, OUTRA)).s === 404 && (await pedir('POST', `/listas-kit/${i1.b.lista_id}/publicar`, {}, OUTRA)).s === 404 && (await enviar(Buffer.from('a;b'), { empresa: OUTRA })).s === 404, 'outra empresa não vê nem usa')
  const pubs = await Promise.all([1, 2, 3].map(() => pedir('POST', `/listas-kit/${i1.b.lista_id}/publicar`, {})))
  ok(pubs.every((x) => x.s === 200 && x.b.versao === 1) && (await ListaKit.countDocuments({ estado: 'publicada' })) === 1, 'três toques publicam uma versão só', pubs.map((x) => x.b))
  ok(!(await ListaKit.findById(i1.b.lista_id).select('+dados').lean()).dados, 'publicada guarda os kits, não o arquivo')

  const buscar = async (q = '') => (await pedir('GET', `/${p._id}/kits-de-lista${q}`)).b
  const r1 = await buscar('?telhado=Cerâmico&fases=trifásica&tensao_v=380&uf=RN')
  ok(r1.kwp === 4.8 && r1.resultados[0].acima[0].kwp === 5 && r1.resultados[0].acima[0].preco === 9000 && r1.resultados[0].abaixo[0].preco === 8000 && r1.vencidos === 1, 'busca no projeto: 5 kWp acima, 4 kWp abaixo, vencido fora', r1)

  for (const [nome, buf] of [['PDF', await pdf(['x'])], ['macro', xlsx({ A: [['x']] }, { 'xl/vbaProject.bin': 'm' })], ['xls antigo', Buffer.from('d0cf11e0a1b11ae1', 'hex')], ['vazio', Buffer.alloc(0)], ['lixo', Buffer.from('PK\x03\x04xx')]]) ok((await enviar(buf)).s >= 400, `recusa ${nome}`)
  const i2 = await enviar(xlsx({ Kits: [TIT, lin(10, '9.500'), lin(8, 'consulte')] }))
  ok(mapaDe(i2)[0].origem === 'salvo', 'segunda importação: colunas já vêm do que foi confirmado')
  const pv2 = await pedir('PUT', `/listas-kit/${i2.b.lista_id}/previa`, { abas: mapaDe(i2) })
  ok(pv2.b.resumo.validas === 0 && pv2.b.erros.length === 2 && (await pedir('POST', `/listas-kit/${i2.b.lista_id}/publicar`, { sem_erros: true })).b.codigo === 'SEM_KIT_VALIDO' && (await buscar()).resultados[0].acima[0].preco === 9000, 'ACEITE: importação com erro não altera a lista em uso')
  const i3 = await enviar(xlsx({ Kits: [TIT, lin(10, 7777), lin(8, 'consulte')] })); await pedir('PUT', `/listas-kit/${i3.b.lista_id}/previa`, { abas: mapaDe(i3) })
  ok((await pedir('POST', `/listas-kit/${i3.b.lista_id}/publicar`, {})).b.codigo === 'TEM_ERROS' && (await buscar()).resultados[0].acima[0].preco === 9000, 'parte com erro: só publica com o "sim"')

  secao('7 · Usar o kit; lista nova não mexe')
  const usar = (x = {}) => pedir('POST', `/${p._id}/kits-de-lista/usar`, { lista_id: i1.b.lista_id, aba: 'Kits', linha: 3, ...x })
  ok((await usar()).s === 404, 'sem a chave da resposta, não dá para usar direto'); await chaves({ resposta_kit: true })
  const us = await Promise.all([usar(), usar()])
  const resp = us[0].b.respostas?.[0]
  ok(us.every((x) => x.s === 200) && us[0].b.resposta_id === us[1].b.resposta_id && us[1].b.respostas.length === 1 && resp.origem === 'lista' && resp.estado === 'em_conferencia', 'dois toques: uma proposta só, para conferir', us.map((x) => x.b.erro ?? x.b.respostas?.length))
  ok(resp.dados.valor_kit === 9000 && resp.dados.frete === null && resp.dados.validade_em === futuro && resp.dados.modulos[0].equipamento_id && resp.dados.inversores[0].equipamento_id && /versão 1, aba Kits, linha 3/.test(resp.dados.observacao) && resp.falta.length === 0, 'valores copiados, frete "não informado", ficha ligada, origem anotada', resp)
  const ct = await CotacaoMaterial.findOne({ tipo: 'kit_fv' }).lean()
  ok(!/Maria|Segredo/.test(ct.kit.mensagem) && /5 kWp/.test(ct.kit.mensagem) && ct.kit.estado === 'respondido', 'mensagem de confirmação sem dado do cliente', ct.kit.mensagem)
  ok((await usar({ linha: 4 })).b.codigo === 'KIT_VENCIDO' && (await usar({ linha: 99 })).b.codigo === 'LISTA_MUDOU' && (await usar({ lista_id: { $ne: 1 } })).b.codigo === 'LISTA_MUDOU', 'vencido, linha inexistente e id malicioso: recusa')
  const acao = (a, corpo) => pedir('POST', `/${p._id}/cotacoes-kit/respostas/${resp._id}/${a}`, corpo)
  const ap = await acao('aprovar', { dados: resp.dados, confirmou: [] }); const ap2 = await acao('aplicar', { confirmou: [] })
  ok(ap.s === 200 && ap2.s === 200 && ap2.b.situacao.liberado, 'aprova e vira opção dimensionada', [ap.b.erro, ap2.b.erro, ap2.b.situacao])
  const foto = async () => JSON.stringify([(await ProjetoFV.findById(ap2.b.opcao_id).lean()).kit_cotado, (await RespostaKit.findById(resp._id).lean()).dados])
  const antes = await foto()
  const pub3 = await pedir('POST', `/listas-kit/${i3.b.lista_id}/publicar`, { sem_erros: true })
  ok(pub3.b.versao === 2 && pub3.b.listas.length === 1 && pub3.b.listas[0].versao === 2 && (await buscar()).resultados[0].acima[0].preco === 7777 && (await buscar()).resultados[0].abaixo.length === 0, 'versão 2 entra no lugar da 1, inteira')
  ok(await foto() === antes && /"valor_r":9000/.test(antes), 'ACEITE: o que foi orçado não muda com a lista nova')
  ok((await usar()).b.codigo === 'LISTA_MUDOU', 'kit de lista trocada não pode ser usado')

  secao('8 · Várias abas, escopo, CSV e retirada')
  const cab = ['Inversor', 'Qtd placas', 'Potência placa', 'Valor']
  const i4 = await enviar(xlsx({ 'String Solplanet': [['Tabela'], [], cab, ['ASW5000', 10, 500, 8500]], Micro: [cab, ['BDM-800', 10, 500, 9900]], Avisos: [['Frete por conta do cliente', 'x']] }), { escopo: 'Solplanet e NEP' })
  const m4 = mapaDe(i4)
  ok(m4[0].cabecalho === 2 && m4[0].fixos.tipo === 'string' && m4[1].fixos.tipo === 'micro' && m4[2].usar === false, 'cada aba com a sua sugestão', m4)
  m4[0].fixos.marca_inversor = 'Solplanet'; m4[1].fixos.marca_inversor = 'NEP'
  const pv4 = await pedir('PUT', `/listas-kit/${i4.b.lista_id}/previa`, { abas: m4, valida_ate: futuro })
  ok(pv4.b.kits.length === 2 && pv4.b.kits[0].marca_inversor === 'Solplanet' && pv4.b.kits[1].tipo === 'micro' && pv4.b.kits[0].vale_ate === futuro && (await pedir('PUT', `/listas-kit/${i4.b.lista_id}/previa`, { abas: m4, valida_ate: '2027-02-31' })).s === 400, 'marca e tipo por aba, validade da lista inteira', pv4.b)
  const pub4 = await pedir('POST', `/listas-kit/${i4.b.lista_id}/publicar`, {})
  const todos = (await buscar('?tipo=micro&uf=RN')).resultados[0]
  ok(pub4.b.versao === 1 && pub4.b.listas.length === 2 && todos.acima[0].marca_inversor === 'NEP' && todos.acima[0].confirmar.join() === 'telhado,fases,tensão,UF', 'outro escopo convive com o primeiro; vazio pede confirmação', todos)
  const i5 = await enviar(xlsx({ 'String Solplanet': [cab, ['ASW5000', 10, 500, 8400]], Micro: [[...cab].reverse(), [9800, 500, 10, 'BDM-800']] }), { escopo: 'solplanet E nep' })
  ok(mapaDe(i5).every((m) => m.origem === 'salvo') && mapaDe(i5)[1].colunas.preco === 0 && mapaDe(i5)[0].fixos.marca_inversor === 'Solplanet', 'mês seguinte: abas e colunas já vêm prontas', mapaDe(i5))
  const i6 = await enviar(Buffer.from(`${TIT.join(';')}\n${lin(10, 'R$ 9.100,00').join(';')}\n`), { escopo: 'CSV', nome: 'x.csv' })
  ok((await pedir('PUT', `/listas-kit/${i6.b.lista_id}/previa`, { abas: mapaDe(i6) })).b.kits?.[0].preco === 9100, 'CSV no mesmo modelo', i6.b)
  const ret = await pedir('POST', `/listas-kit/${i3.b.lista_id}/retirar`, {})
  ok(ret.b.listas.length === 1 && (await buscar('?tipo=string')).resultados.every((x) => x.acima.every((y) => y.escopo !== 'Geral')) && (await pedir('POST', `/listas-kit/${i3.b.lista_id}/retirar`, {})).s === 404, 'retirada sai da busca e a versão velha não volta')
  const corr = await Promise.all([11, 12, 13, 14].map(async (q) => { const i = await enviar(xlsx({ Kits: [TIT, lin(q, q * 1000)] }), { escopo: 'Corrida' }); await pedir('PUT', `/listas-kit/${i.b.lista_id}/previa`, { abas: mapaDe(i) }); return pedir('POST', `/listas-kit/${i.b.lista_id}/publicar`, {}) }))
  ok(corr.every((x) => x.s === 200) && corr.map((x) => x.b.versao).sort().join() === '1,2,3,4' && (await pedir('GET', '/listas-kit')).b.listas.filter((l) => l.escopo === 'Corrida').length === 1, 'quatro publicações juntas: quatro versões, uma em uso', corr.map((x) => x.b.erro ?? x.b.versao))
  for (let i = 0; i < 12; i++) await enviar(Buffer.from(`a;b\n1;${i}`), { escopo: `r${i}` })
  ok(await ListaKit.countDocuments({ estado: 'rascunho' }) <= 10 && await ListaKit.countDocuments({ estado: 'publicada' }) === 7, 'rascunhos esquecidos não se acumulam; publicadas ficam')
  ok(await Equipamento.countDocuments() === nEq, 'nenhum equipamento foi criado no catálogo')
  await chaves({ lista_kit: false }); ok((await pedir('GET', `/${p._id}/kits-de-lista`)).s === 404, 'desligou: some')
} catch (e) { falhas++; console.error('✗ FALHOU', e) } finally { servidor?.close(); await mongoose.disconnect(); await mongod.stop() }
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0)
