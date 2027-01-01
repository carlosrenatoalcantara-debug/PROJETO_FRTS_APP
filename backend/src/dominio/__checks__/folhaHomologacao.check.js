/**
 * folhaHomologacao.check.js — 2026-12-05
 *
 *   1. decimal → graus/minutos/segundos (sinal, arredondamento 59,999…);
 *   2. validação: campo desconhecido, número fora da faixa, opção inválida, '' apaga;
 *   3. motivo: sugerido (ampliação = 3; com UC = 2; sem = 1); sem escolha só
 *      mostra a identificação; cada motivo mostra os blocos certos;
 *   4. falta = obrigatório sem valor; CNAE só para CNPJ; modalidade derivada;
 *   5. rotas GET/PUT /folha: grava mesclando, '' remove, 400 inválido, outro tenant 404.
 *
 *   node backend/src/dominio/__checks__/folhaHomologacao.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { paraGMS, validarDadosFolha, motivoSugerido, montarFolha, separarEndereco, modalidadeSugerida, disjuntorCaSugerido, documentoValido, formatarDocumento, tensaoPortal, classificarGeracao } from '../homologacao/folhaHomologacao.js'
import { CATEGORIAS_COSERN, categoriaSugerida, bitolaDaTabela, potenciaDisponivelKw } from '../homologacao/padraoEntradaCosern.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// ── 1. GMS ──────────────────────────────────────────────────────────────────
const g = paraGMS(-5.795033)
ok(g.graus === -5 && g.minutos === 47 && Math.abs(g.segundos - 42.12) < 0.01, `-5,795033 → -5° 47' 42,12" (${JSON.stringify(g)})`)
const h = paraGMS(-35.2099999999)
ok(h.graus === -35 && h.minutos === 12 && h.segundos === 36, `arredonda sem 60" (${JSON.stringify(h)})`)
ok(paraGMS(null) === null && paraGMS('x') === null && paraGMS(200) === null, 'inválido → null')

// ── 2. Validação ────────────────────────────────────────────────────────────
ok(!validarDadosFolha({ xyz: 1 }).ok, 'campo desconhecido recusado')
ok(!validarDadosFolha({ fator_potencia: 1.5 }).ok && !validarDadosFolha({ disjuntor_entrada_a: 'abc' }).ok, 'número fora da faixa / não numérico recusado')
ok(!validarDadosFolha({ motivo: 'outro' }).ok && !validarDadosFolha({ data_implantacao: '05/12/2026' }).ok, 'opção e data inválidas recusadas')
const v = validarDadosFolha({ fator_potencia: '0,92', uc_numero: ' 12 ', uc_bairro: '', motivo: 'ligacao_nova' })
ok(v.ok && v.dados.fator_potencia === 0.92 && v.dados.uc_numero === '12' && v.dados.uc_bairro === null, 'vírgula decimal, trim, vazio = apagar')

// ── 3. Motivo e blocos ──────────────────────────────────────────────────────
ok(motivoSugerido({ tipo_projeto: 'ampliacao' }) === 'modificacao_projeto', 'ampliação sugere 3')
ok(motivoSugerido({ fatura_extracao: { codigo_instalacao: '7000' } }) === 'modificacao_contratual_conexao', 'UC existente sugere 2')
ok(motivoSugerido({}) === 'ligacao_nova', 'sem UC sugere 1')

const PROJ = {
  fatura_extracao: { nome: 'Titular Teste', cpf_cnpj: '123.456.789-01', classificacao: 'Residencial', subgrupo: 'B1',
    tipo_ligacao: 'monofasico', cidade: 'Natal', cep: '59000-000', codigo_instalacao: '7000' },
  localizacao: { latitude: -5.795033, longitude: -35.21 },
}
const CLI = { email: 'cliente@teste.invalid', telefone: '84 9 0000-0000' }
const EMP = { empresa_config: { razaoSocial: 'Empresa Teste', telefone: '84 0000-0000', email: 'emp@teste.invalid' } }
const sem = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP })
ok(sem.motivo === null && sem.blocos.length === 1 && sem.faltando.some((f) => f.chave === 'motivo'), 'sem motivo: só identificação, motivo falta')
const f1 = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: 'modificacao_contratual_conexao' } })
ok(f1.blocos.map((b) => b.chave).join() === 'analise,identificacao,titular,unidade,coordenadas,geracao,equipamentos,uc,solicitante', 'motivo 2: blocos na ordem do portal (sem compensação sem beneficiária)')
const campo = (f, k) => f.blocos.flatMap((b) => b.campos).find((x) => x.chave === k)
ok(campo(f1, 'documento').valor === '12345678901' && !campo(f1, 'tipo_documento') && !campo(f1, 'documento').nota, 'documento só dígitos; sem quadro de tipo nem nota')
ok(!campo(f1, 'cnae_codigo'), 'CPF: sem CNAE')
ok(campo(f1, 'latitude').valor === `-5° 47' 42"` && campo(f1, 'latitude').partes.map((x) => x.valor).join('|') === '-5|47|42',
  'coordenadas em inteiros (listas do portal), graus/min/seg copiáveis')
const arred = montarFolha({ projeto: { localizacao: { latitude: -5.99999, longitude: -35.2 } }, dados: { motivo: 'ligacao_nova' } })
ok(campo(arred, 'latitude').partes.map((x) => x.valor).join('|') === '-6|0|0', '59,96 seg arredonda para -6 0 0 (vai um)')
ok(campo(f1, 'tensao_atendimento').valor === '380/220V' && campo(f1, 'tensao_atendimento').origem === 'derivado', 'monofásico sem tensão → 220 V derivado')
ok(campo(f1, 'nivel_tensao').valor === 'Baixa tensão' && campo(f1, 'modalidade').valor === 'Compensação Local', 'B1 = baixa; sem beneficiária = compensação local')
ok(campo(f1, 'fator_potencia').valor === '0,92' && campo(f1, 'fator_potencia').origem === 'padrao', 'fator de potência 0,92 pré-preenchido')
// UC já ligada (motivo 2): a carga é a REAL da unidade, que o portal traz; a tabela não a sugere.
ok(campo(f1, 'categoria_padrao').valor === 'M2' && campo(f1, 'disjuntor_entrada_a').valor === '40'
  && campo(f1, 'carga_instalada_kw').valor === null && campo(f1, 'carga_instalada_kw').acao === 'portal', 'UC existente: M2, disjuntor 40 A; carga NÃO sugerida (vem do portal)')
const fLN = montarFolha({ projeto: { fatura_extracao: { tipo_ligacao: 'Monofásico', subgrupo: 'B1' } }, dados: { motivo: 'ligacao_nova' } })
ok(campo(fLN, 'carga_instalada_kw').valor === '10' && campo(fLN, 'carga_instalada_kw').origem === 'tabela', 'ligação nova: carga 10 kW = máximo da categoria M2 (tabela)')
ok(campo(f1, 'ramal_tipo').valor === 'Aéreo' && campo(f1, 'ramal_bitola_mm2').valor === '10' && !f1.faltando.some((x) => x.chave === 'carga_instalada_kw'),
  'ramal aéreo por padrão; M2 → bitola 10 mm² (prática Cosern)')

// Rhanna-like: endereço na localização, subgrupo/classe trocados, "Monofásico 220V".
const R = montarFolha({ potenciaCaKw: 9.5, dados: { motivo: 'ligacao_nova' }, projeto: {
  fatura_extracao: { subgrupo: 'Residencial', classificacao: 'B1', tipo_ligacao: 'Monofásico 220V' },
  localizacao: { endereco_completo: 'RUA TESTE DAS FLORES 299 AP-301', cep: '59000-000', cidade: 'Natal', latitude: -5.8, longitude: -35.2 },
} })
ok(campo(R, 'classe').valor === 'Residencial' && campo(R, 'subgrupo').valor === 'B1', 'subgrupo e classe trocados na extração: corrigidos')
ok(campo(R, 'uc_logradouro').valor === 'RUA TESTE DAS FLORES' && campo(R, 'uc_numero').valor === '299' && campo(R, 'uc_complemento').valor === 'AP-301',
  'endereço da localização separado em logradouro/número/complemento')
ok(campo(R, 'uc_cep').valor === '59000-000' && campo(R, 'uc_cidade').valor === 'Natal', 'CEP e cidade da localização')
ok(campo(R, 'tensao_atendimento').valor === '380/220V' && campo(R, 'tensao_atendimento').origem === 'sistema' && campo(R, 'tipo_conexao').valor === 'Monofásica',
  '"Monofásico 220V" → monofásico, 220 V')
ok(campo(R, 'categoria_padrao').valor === 'M3' && campo(R, 'disjuntor_entrada_a').valor === '63' && campo(R, 'carga_instalada_kw').valor === '15',
  'usina 9,5 kW não cabe no M2 (8,8 kW): M3, 63 A, 15 kW')
const ajust = montarFolha({ potenciaCaKw: 9.5, dados: { motivo: 'ligacao_nova', categoria_padrao: 'T7', disjuntor_entrada_a: 50 },
  projeto: { fatura_extracao: { tipo_ligacao: 'trifasico' } } })
ok(campo(ajust, 'carga_instalada_kw').valor === '75' && campo(ajust, 'disjuntor_entrada_a').valor === '50' && campo(ajust, 'disjuntor_entrada_a').origem === 'folha',
  'categoria escolhida dá a carga; disjuntor ajustado pela Alice prevalece')
ok(separarEndereco('Rua X, 123, Centro').bairro === 'Centro' && separarEndereco('Av. Y, 45 - Bloco B, Lagoa Nova').complemento === 'Bloco B',
  'endereço com vírgulas: número, complemento, bairro')
ok(categoriaSugerida({ fases: 2 }).categoria === null && categoriaSugerida({ fases: 3, potenciaCaKw: 30 }).categoria.chave === 'T8',
  'bifásico sem categoria; tri 30 kW → T8 (32,9 kW)')
ok(categoriaSugerida({ fases: 1, potenciaCaKw: 20 }).motivo.includes('passa do padrão'), 'usina maior que o padrão: avisa')
const cat = (k) => CATEGORIAS_COSERN.find((c) => c.chave === k)
ok(['M2', 'M3', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'].map((k) => bitolaDaTabela(cat(k))).join() === '10,16,10,10,16,16,25,35,50',
  'aéreo: M2 10, M3 16, T6/T7 10, T8/T9 16, T10+ tabela')
ok(bitolaDaTabela(cat('T12'), { isolacao: 'pvc_cobre' }) === 70 && bitolaDaTabela(cat('T10'), { ramalTipo: 'subterraneo' }) === 25,
  'T12 PVC 70; subterrâneo pela coluna subterrâneo')
const f6 = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: 'lista_compensacao' },
  beneficiarias: [{ contaContrato: '7001', titular: 'B', tipoRateio: 'percentual', valor: 40 }] })
ok(f6.blocos.map((b) => b.chave).join() === 'identificacao,titular,unidade,compensacao,solicitante' && campo(f6, 'benef_1').valor === '7001 · B · 40%' && campo(f6, 'tipo_compensacao').valor === 'Porcentagem', 'motivo 6: lista de compensação')
ok(campo(f6, 'modalidade').valor === null && campo(f6, 'modalidade').acao === 'portal', 'motivo 6: modalidade travada no portal e não inventada')
const pj = montarFolha({ projeto: { fatura_extracao: { cpf_cnpj: '12345678000199' } }, dados: { motivo: 'email_fatura' } })
ok(!!campo(pj, 'cnae_codigo'), 'CNPJ: CNAE aparece')

ok(montarFolha({ projeto: {} }).bloqueios.some((b) => b.codigo === 'SEM_DOCUMENTO') && !f1.bloqueios.length, 'sem CPF/CNPJ: bloqueio; com CPF: livre')
const bi = montarFolha({ projeto: { fatura_extracao: { cpf_cnpj: '12345678901', tipo_ligacao: 'Bifásico' } }, dados: { motivo: 'ligacao_nova' } })
ok(bi.bloqueios.some((b) => b.codigo === 'BIFASICO') && campo(bi, 'categoria_padrao').valor === null, 'bifásico: Cosern não trabalha; sem categoria')
const { detectarAlertasHomologacao } = await import('../../utils/alertcenter/alertDetectors.js')
const al = detectarAlertasHomologacao([
  { _id: 'a', nome: 'P1', homologacao: { folha: { pedido_comercial: { em: new Date(), textos: ['Falta o CPF'], atendido_em: null } } } },
  { _id: 'b', nome: 'P2', homologacao: { folha: { pedido_comercial: { em: new Date(), textos: ['x'], atendido_em: new Date() } } } },
])
ok(al.length === 1 && al[0].severidade === 'erro' && /CPF/.test(al[0].descricao), 'alerta só para pedido aberto')

// ── 5. Rotas ────────────────────────────────────────────────────────────────
const { default: rotas } = await import('../../routes/homologacao.js')
const { ProjetoFV } = await import('../../models/ProjetoFV.js')
const { EmpresaConfig } = await import('../../models/EmpresaConfig.js')
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const tenant = new mongoose.Types.ObjectId()
const pid = new mongoose.Types.ObjectId()
await ProjetoFV.collection.insertOne({ _id: pid, empresa_id: tenant, ...PROJ })
await EmpresaConfig.collection.insertOne({ chave: 'default', ...EMP })
let auth = { id: 'u1', nome: 'Alice', empresa_id: tenant }
const app = express()
app.use(express.json())
app.use((req, _r, n) => { req.auth = auth; n() })
app.use('/p/:projetoId/homologacao', rotas)
const srv = http.createServer(app)
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${srv.address().port}/p/${pid}/homologacao/folha`
const req = async (m, corpo) => {
  const r = await fetch(base, { method: m, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined })
  return { s: r.status, b: await r.json() }
}
let r = await req('GET')
ok(r.s === 200 && r.b.motivo === null && r.b.motivo_sugerido === 'modificacao_contratual_conexao' && r.b.motivos.length === 7, 'GET: sem motivo, sugestão e 7 opções')
r = await req('PUT', { dados: { motivo: 'modificacao_contratual_conexao', disjuntor_entrada_a: 50, uc_bairro: 'Centro' } })
ok(r.s === 200 && r.b.motivo === 'modificacao_contratual_conexao' && r.b.atualizado_por === 'Alice', 'PUT grava motivo e autor')
r = await req('PUT', { dados: { fator_potencia: 0.92, uc_bairro: '' } })
const doc = await ProjetoFV.findById(pid).lean()
ok(doc.homologacao.folha.dados.disjuntor_entrada_a === 50 && doc.homologacao.folha.dados.fator_potencia === 0.92
  && !('uc_bairro' in doc.homologacao.folha.dados), 'PUT mescla; vazio remove')
ok((await req('PUT', { dados: { fator_potencia: 3 } })).s === 400, 'inválido: 400')
ok((await req('PUT', { dados: { documento: '111.111.111-11' } })).s === 400 && (await req('PUT', { dados: { documento: '529.982.247-20' } })).s === 400,
  'CPF com dígito errado: 400')
r = await req('PUT', { dados: { documento: '529.982.247-25' } })
ok(r.s === 200 && r.b.dados.documento === '52998224725' && !r.b.bloqueios.some((b) => b.codigo === 'SEM_DOCUMENTO'), 'CPF válido digitado: grava e desbloqueia')
await req('PUT', { dados: { documento: null } })
ok((await fetch(base + '/pedido-comercial', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status === 409,
  'com CPF: nada a pedir (409)')
await ProjetoFV.updateOne({ _id: pid }, { $unset: { 'fatura_extracao.cpf_cnpj': 1 } })
let rp = await fetch(base + '/pedido-comercial', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ observacao: 'urgente' }) })
let bp = await rp.json()
ok(rp.status === 200 && bp.pedido_comercial.codigos.includes('SEM_DOCUMENTO') && bp.pedido_comercial.por === 'Alice' && !bp.pedido_comercial.atendido_em,
  'pedido ao comercial registrado')
ok((await ProjetoFV.findById(pid).lean()).homologacao.folha.dados.disjuntor_entrada_a === 50, 'pedido não apaga a folha')
await ProjetoFV.updateOne({ _id: pid }, { $set: { 'fatura_extracao.cpf_cnpj': '12345678901' } })
r = await req('GET')
ok(!!r.b.pedido_comercial.atendido_em && !!(await ProjetoFV.findById(pid).lean()).homologacao.folha.pedido_comercial.atendido_em,
  'CPF completado: pedido atendido (alerta some)')
// UC: fonte única no projeto (22/12). Digitada na folha grava na conta do projeto e sai da folha.
await ProjetoFV.updateOne({ _id: pid }, { $set: { 'fatura_extracao.numero_cliente': '1111111111' } })
r = await req('PUT', { dados: { uc_codigo: '2222.222.222-2' } })
let pd = await ProjetoFV.findById(pid).lean()
ok(r.s === 200 && pd.fatura_extracao.numero_cliente === '22222222222' && !('uc_codigo' in pd.homologacao.folha.dados)
  && campo(r.b, 'uc_codigo').valor === '22222222222' && !campo(r.b, 'uc_codigo').divergente_do_projeto,
  'UC digitada na folha grava no projeto e não fica cópia na folha')
await ProjetoFV.updateOne({ _id: pid }, { $set: { 'fatura_extracao.numero_cliente': '333.333.333-33' } })
ok(campo((await req('GET')).b, 'uc_codigo').valor === '33333333333', 'correção posterior no Projeto aparece na folha (herda)')
// Folha antiga com cópia da UC: diverge do projeto → a tela oferece "usar o do projeto".
await ProjetoFV.updateOne({ _id: pid }, { $set: { 'homologacao.folha.dados.uc_codigo': '1212121212' } })
let cu = campo((await req('GET')).b, 'uc_codigo')
ok(cu.valor === '1212121212' && cu.divergente_do_projeto === true && cu.valor_projeto === '33333333333', 'cópia antiga diferente do projeto: marcada, com o valor do projeto')
r = await req('PUT', { dados: { uc_codigo: null } })
cu = campo(r.b, 'uc_codigo')
ok(cu.valor === '33333333333' && !cu.divergente_do_projeto, '"usar o do projeto" (null) apaga a cópia e volta a herdar')
await ProjetoFV.updateOne({ _id: pid }, { $set: { 'homologacao.folha.dados.uc_codigo': '333.333.333-33' } })
ok(!campo((await req('GET')).b, 'uc_codigo').divergente_do_projeto, 'mesma UC com outra pontuação: não é divergência')
// Projeto congelado: a UC não muda no projeto; fica na folha como antes (e aparece a divergência).
await ProjetoFV.updateOne({ _id: pid }, { $set: { 'governanca.freeze_status': 'CONGELADO', 'homologacao.folha.dados': { motivo: 'modificacao_contratual_conexao' } } })
r = await req('PUT', { dados: { uc_codigo: '4444444444' } })
pd = await ProjetoFV.findById(pid).lean()
ok(r.s === 200 && pd.fatura_extracao.numero_cliente === '333.333.333-33' && pd.homologacao.folha.dados.uc_codigo === '4444444444'
  && campo(r.b, 'uc_codigo').divergente_do_projeto === true, 'congelado: projeto intocado, UC só na folha, divergência visível')
await ProjetoFV.updateOne({ _id: pid }, { $unset: { 'governanca.freeze_status': 1, 'homologacao.folha.dados.uc_codigo': 1 } })
// Sugestão de tabela/padrão trocada pelo operador não é "divergência do projeto".
ok(!campo((await req('GET')).b, 'disjuntor_entrada_a')?.divergente_do_projeto, 'valor da tabela trocado: sem aviso de divergência')
auth = { id: 'u2', empresa_id: new mongoose.Types.ObjectId() }
ok((await req('GET')).s === 404 && (await req('PUT', { dados: { uc_numero: '1' } })).s === 404, 'outro tenant: 404')

srv.close()
await mongoose.disconnect()
await mongo.stop()

{
  const v = validarDadosFolha({ uc_codigo: '2215.057.032-0' })
  ok(v.ok && v.dados.uc_codigo === '22150570320', 'código da UC: tira pontuação, fica só número')
  ok(!validarDadosFolha({ uc_codigo: 'abc' }).ok, 'código da UC sem dígito é recusado')
  ok(!validarDadosFolha({ uc_codigo: '1234567890123456' }).ok, 'código da UC com mais de 15 dígitos é recusado')
  const f2 = montarFolha({ projeto: { fatura_extracao: { codigo_instalacao: '7000-123.45' } }, dados: { motivo: 'modificacao_contratual_conexao' } })
  ok(campo(f2, 'uc_codigo')?.valor === '700012345', 'motivo 2: código da UC vem da fatura, só dígitos')
  const f1n = montarFolha({ projeto: { fatura_extracao: { codigo_instalacao: '7000' } }, dados: { motivo: 'ligacao_nova' } })
  ok(campo(f1n, 'uc_codigo') && campo(f1n, 'uc_codigo').obrigatorio === false, 'ligação nova: conta contrato aparece, mas não é obrigatória')
}

{
  // Ação por campo: com UC existente, o portal traz endereço/classe/subgrupo/coordenadas.
  const m2 = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: 'modificacao_contratual_conexao' } })
  ok(campo(m2, 'uc_logradouro').acao === 'portal' && campo(m2, 'latitude').acao === 'portal' && campo(m2, 'fator_potencia').acao === 'conferir',
    'motivo 2: endereço/coordenadas = portal preenche; FP = conferir')
  const m1 = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: 'ligacao_nova' } })
  ok(campo(m1, 'uc_logradouro').acao !== 'portal', 'ligação nova: endereço não vem do portal')
  ok(!m2.faltando.some((f) => ['uc_complemento', 'latitude'].includes(f.chave)), 'o que o portal traz não conta como falta')
  ok(campo(m2, 'data_implantacao').obrigatorio === false, 'data de implantação é opcional')
  // Modalidade
  ok(modalidadeSugerida({ beneficiarias: [] }).chave === 'compensacao_local', 'sem beneficiária → compensação local')
  ok(modalidadeSugerida({ beneficiarias: [{ cpf_cnpj: '123.456.789-01' }], docTitular: '12345678901' }).chave === 'autoconsumo_remoto', 'mesmo CPF → autoconsumo remoto')
  ok(modalidadeSugerida({ beneficiarias: [{ cpf_cnpj: '999' }], docTitular: '12345678901' }).chave === 'geracao_compartilhada', 'outro CPF → geração compartilhada (conferir)')
  ok(modalidadeSugerida({ beneficiarias: [{ cpf_cnpj: null }], docTitular: '12345678901' }).chave === null, 'beneficiária sem documento → sem sugestão')
  ok(modalidadeSugerida({ beneficiarias: [{ modalidade_gd: 'condominio' }] }).chave === 'multiplas_ucs', 'condomínio → múltiplas UCs')
  // Grupo A: tabela BT não se aplica.
  const gA = montarFolha({ projeto: { fatura_extracao: { subgrupo: 'A4', tipo_ligacao: 'Trifásico', tensao_v: 13800, cpf_cnpj: '24498359000107' } },
    dados: { motivo: 'modificacao_contratual_conexao' } })
  ok(!campo(gA, 'categoria_padrao') && campo(gA, 'disjuntor_entrada_a').valor === null && campo(gA, 'carga_instalada_kw').valor === null
    && campo(gA, 'nivel_tensao').valor === 'Média tensão' && campo(gA, 'tensao_atendimento').valor === '13800V' && gA.padrao_entrada.grupo_a,
    'grupo A: sem categoria/disjuntor/carga da tabela BT; média tensão 13800V')
}

{
  // Equipamentos da geração (composição do projeto).
  const comp = { modulos: [{ marca: 'Trina Solar', modelo: 'TSM-645', quantidade: 10, potencia_w: 645 }],
    inversores: [{ marca: 'GOODWE', modelo: 'GW12K-DT', quantidade: 1, potencia_kw: 12, fases: 'trifasico' }] }
  const fe = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: 'ligacao_nova' }, composicao: comp })
  ok(fe.blocos.some((b) => b.chave === 'equipamentos'), 'bloco equipamentos nos motivos 1–3')
  ok(campo(fe, 'modulo_1').partes.map((x) => x.valor).join('|') === 'Trina Solar|TSM-645|0,645|10', 'módulo: fabricante, modelo, kWp unitária, quantidade copiáveis')
  ok(campo(fe, 'inversor_conexao').valor === 'Trifásica', 'inversor trifásico')
  // 12 kW tri: 18,23 A + 5 % = 19,14 → 20 A (regra do RT)
  ok(campo(fe, 'protecao_ca_a').valor === '20' && campo(fe, 'protecao_ca_a').acao === 'conferir', 'disjuntor CA sem unifilar: saída + 5 % = 20 A (conferir)')
  const fu = montarFolha({ projeto: PROJ, cliente: CLI, dados: { motivo: 'ligacao_nova' }, composicao: comp,
    protecaoCa: { disjuntor_a: 40, corrente_a: 30.69 } })
  ok(campo(fu, 'protecao_ca_a').valor === '40' && /unifilar do projeto: 30,69 A \+ 5 %/.test(campo(fu, 'protecao_ca_a').nota),
    'disjuntor CA = o do unifilar do projeto (caso Rhanna: 30,69 A → 40 A)')
  ok(campo(fe, 'protecao_cc_tipo').valor === 'Integrada ao inversor' && campo(fe, 'protecao_cc_a').acao === 'preencher', 'CC: integrada; corrente a preencher')
  ok(disjuntorCaSugerido({ potenciaKw: 5, fases: 1 }) === 25 && disjuntorCaSugerido({ potenciaKw: 0, fases: 1 }) === null
    && disjuntorCaSugerido({ potenciaKw: 5, fases: null }) === null, 'disjuntor mono 5 kW (22,7 A + 5 %) = 25 A; sem dado = nada')
  const semEq = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: 'ligacao_nova' } })
  ok(semEq.faltando.some((f) => f.chave === 'inversor_1'), 'sem inversor no projeto: falta')
  ok(!montarFolha({ projeto: PROJ, dados: { motivo: 'desconexao' }, composicao: comp }).blocos.some((b) => b.chave === 'equipamentos'), 'desconexão: sem equipamentos')
}

ok(documentoValido('52998224725') && documentoValido('11.222.333/0001-81') && !documentoValido('11111111111') && !documentoValido('123'),
  'validação de CPF/CNPJ pelos dígitos verificadores')
ok(formatarDocumento('52998224725') === '529.982.247-25' && formatarDocumento('11222333000181') === '11.222.333/0001-81', 'máscara do documento')

{
  // Correntes do cadastro do inversor; lista de compensação do cadastro de beneficiárias.
  const comp = { modulos: [], inversores: [{ marca: 'G', modelo: 'X', quantidade: 1, potencia_kw: 12, fases: 3, equipamento_id: 'e1' }] }
  const fc = montarFolha({ projeto: PROJ, cliente: CLI, dados: { motivo: 'ligacao_nova' }, composicao: comp,
    catalogoInversores: { e1: { corrente_max_por_mppt: 16, corrente_ac_saida: 30 } } })
  ok(campo(fc, 'protecao_cc_a').valor === '16' && campo(fc, 'protecao_cc_a').acao === 'conferir', 'corrente CC do cadastro do inversor (16 A)')
  // Portal: "Corrente proteção CC" = do DISPOSITIVO. String box com fusível → o fusível; nunca a soma dos MPPTs.
  const cat16 = { e1: { corrente_max_por_mppt: 16, corrente_max_entrada: 48, corrente_ac_saida: 30 } }
  const sb = montarFolha({ projeto: PROJ, cliente: CLI, dados: { motivo: 'ligacao_nova', protecao_cc_tipo: 'string_box' }, composicao: comp,
    catalogoInversores: cat16, protecaoCc: { tipo: 'string_box', fusivel_a: 15 } })
  ok(campo(sb, 'protecao_cc_a').valor === '15', `string box com fusível gPV: corrente do fusível (${campo(sb, 'protecao_cc_a').valor})`)
  const sbSem = montarFolha({ projeto: PROJ, cliente: CLI, dados: { motivo: 'ligacao_nova', protecao_cc_tipo: 'string_box' }, composicao: comp,
    catalogoInversores: cat16, protecaoCc: { tipo: 'string_box', fusivel_a: null } })
  ok(campo(sbSem, 'protecao_cc_a').valor === '16', 'string box sem fusível (dispensado): limite por MPPT')
  const integ = montarFolha({ projeto: PROJ, cliente: CLI, dados: { motivo: 'ligacao_nova' }, composicao: comp,
    catalogoInversores: cat16, protecaoCc: { tipo: 'integrada', fusivel_a: 15 } })
  ok(campo(integ, 'protecao_cc_a').valor === '16', 'integrada: limite por MPPT (16), não a soma (48) nem o fusível')
  ok(campo(fc, 'protecao_ca_a').valor === '32', 'disjuntor CA pela corrente de saída do cadastro: 30 A + 5 % = 31,5 → 32 A')
  const pr = montarFolha({ projeto: PROJ, cliente: CLI, dados: { motivo: 'lista_compensacao' }, beneficiarias: [
    { contaContrato: '7002', tipoRateio: 'prioridade', valor: 2 }, { contaContrato: '7001', tipoRateio: 'prioridade', valor: 1 }] })
  ok(campo(pr, 'tipo_compensacao').valor === 'Prioridade' && campo(pr, 'benef_1').rotulo === '1ª prioridade' && campo(pr, 'benef_1').valor === '7001',
    'prioridade: tipo e ordem do cadastro')
  const parte = (f, k, r) => campo(f, k).partes.find((p) => p.rotulo === r)?.valor ?? null
  ok(parte(pr, 'benef_1', 'prioridade') === '2' && parte(pr, 'benef_2', 'prioridade') === '3' && /CPF\/CNPJ/.test(campo(pr, 'benef_1').nota ?? ''),
    'portal: prioridade da beneficiária começa em 2 (geradora é 1); sem CPF/CNPJ avisa')
  const pd = montarFolha({ projeto: PROJ, cliente: CLI, dados: { motivo: 'lista_compensacao' }, beneficiarias: [
    { contaContrato: '7001', tipoRateio: 'percentual', valor: 100, cpf_cnpj: '111.444.777-35' }] })
  ok(parte(pd, 'benef_1', 'cpf/cnpj') === '11144477735' && campo(pd, 'benef_1').nota === null, 'portal: CPF/CNPJ da beneficiária vai na folha (só dígitos)')
  const pc = montarFolha({ projeto: PROJ, cliente: CLI, dados: { motivo: 'lista_compensacao' }, beneficiarias: [
    { contaContrato: '7001', tipoRateio: 'percentual', valor: 60 }, { contaContrato: '7002', tipoRateio: 'percentual', valor: 30 }] })
  ok(campo(pc, 'tipo_compensacao').valor === 'Porcentagem' && /90%/.test(campo(pc, 'tipo_compensacao').nota ?? ''), 'porcentagem: avisa quando não soma 100%')
}

ok(tensaoPortal(220) === '380/220V' && tensaoPortal(380) === '380/220V' && tensaoPortal(127) === '220/127V' && tensaoPortal(13800, true) === '13800V'
  && tensaoPortal(null) === null, 'tensão no formato do portal (380/220V)')

{
  const fx = montarFolha({ projeto: {}, cliente: { endereco_completo: 'RUA DO CLIENTE 1', cep: '59000-000', cidade: 'Natal' }, dados: { motivo: 'ligacao_nova' } })
  ok(campo(fx, 'uc_logradouro').valor === null && campo(fx, 'uc_cep').valor === null && campo(fx, 'uc_cidade').valor === null,
    'endereço do cadastro do cliente nunca vira endereço da instalação')
}

{
  // Análise de acesso (nota da Alice: T6 → 19,38 kW).
  ok(potenciaDisponivelKw(CATEGORIAS_COSERN.find((c) => c.chave === 'T6')) === 19.38, 'T6 disponibiliza 19,38 kW (FP 0,92, como a Cosern)')
  ok(classificarGeracao(13.5).classe === 'Microgeração' && classificarGeracao(13.5).garantia === false
    && classificarGeracao(600).classe === 'Minigeração' && classificarGeracao(600).garantia === true, 'micro/mini e garantia > 500 kW')
  const an = montarFolha({ projeto: { fatura_extracao: { tipo_ligacao: 'Trifásico', subgrupo: 'B1' } }, potenciaCaKw: 13.5,
    dados: { motivo: 'modificacao_contratual_conexao', categoria_padrao: 'T6' } })
  ok(campo(an, 'an_potencia_disponibilizada').valor === '19,38' && campo(an, 'an_aumento_carga').valor === 'Não', 'T6 comporta 13,5 kW: sem aumento')
  const au = montarFolha({ projeto: { fatura_extracao: { tipo_ligacao: 'Trifásico', subgrupo: 'B1' } }, potenciaCaKw: 25,
    dados: { motivo: 'modificacao_contratual_conexao', categoria_padrao: 'T6' } })
  ok(/^Sim: pedir junto, padrão T8/.test(campo(au, 'an_aumento_carga').valor) && au.padrao_entrada.aumento_carga === 'T8', '25 kW no T6: aumento de carga para T8')
}

{
  // Equipamentos como o portal Cosern (13/12/2026): potência unitária e total, inversor × micro.
  const comp = { modulos: [{ marca: 'Trina Solar', modelo: 'TSM-645', quantidade: 10, potencia_w: 645 }],
    inversores: [{ marca: 'GOODWE', modelo: 'GW12K-DT', quantidade: 2, potencia_kw: 12, fases: 'trifasico' }] }
  const fe = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: 'ligacao_nova' }, composicao: comp })
  ok(campo(fe, 'inversor_1').partes.some((x) => x.rotulo === 'potência unitária (kW)' && x.valor === '12'), 'inversor: potência unitária (kW) copiável')
  ok(campo(fe, 'inversor_qtd').valor === '2' && campo(fe, 'inversor_kw_total').valor === '24', 'inversores: quantidade 2 e potência total 24 kW')
  ok(campo(fe, 'modulos_qtd').valor === '10' && campo(fe, 'modulos_kwp_total').valor === '6,45', 'módulos: quantidade 10 e potência total 6,45 kWp')
  const sem = montarFolha({ projeto: PROJ, dados: { motivo: 'ligacao_nova' },
    composicao: { modulos: comp.modulos, inversores: [{ marca: 'X', modelo: 'Y', quantidade: 1, potencia_kw: null }] } })
  ok(campo(sem, 'inversor_kw_total').valor === null && sem.faltando.some((x) => x.chave === 'inversor_kw_total'),
    'inversor sem potência no cadastro: total NÃO é inventado e aparece como falta')
  const mix = montarFolha({ projeto: PROJ, dados: { motivo: 'ligacao_nova' },
    composicao: { modulos: comp.modulos, inversores: [
      { marca: 'A', modelo: 'S1', quantidade: 1, potencia_kw: 5, fases: 'trifasico' },
      { marca: 'NEP', modelo: 'BDM', quantidade: 3, potencia_kw: 2, fases: 1, tipo: 'micro' }] } })
  ok(campo(mix, 'inversor_kw_total').valor === '5' && campo(mix, 'micro_kw_total').valor === '6' && campo(mix, 'micro_1').partes.some((x) => x.rotulo === 'fase' && x.valor === 'Monofásica'),
    'inversor e micro inversor são seções separadas (5 kW e 6 kW), micro com fase')
}

{
  // Blocos e campos por motivo, como o passo 1 do portal (13/12/2026).
  const bl = (m, extra = {}) => montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: m }, ...extra })
  const chaves = (f) => f.blocos.map((b) => b.chave).join()
  const benef = [{ contaContrato: '7001', titular: 'B', tipoRateio: 'percentual', valor: 100 }]
  ok(!bl('modificacao_projeto', { beneficiarias: benef }).blocos.some((b) => b.chave === 'compensacao'), 'motivo 3: portal não mostra lista de compensação')
  ok(bl('modificacao_contratual_conexao', { beneficiarias: benef }).blocos.some((b) => b.chave === 'compensacao'), 'motivo 2: mostra lista de compensação')
  ok(chaves(bl('desconexao')) === 'identificacao,titular,unidade,solicitante', 'motivo 4: identificação, titular, modalidade/subgrupo e solicitante')
  ok(chaves(bl('alteracao_modalidade')) === 'identificacao,titular,unidade,solicitante', 'motivo 5: sem dados da UC (o portal não os mostra)')
  ok(chaves(bl('email_fatura')) === 'identificacao,titular,unidade,solicitante', 'motivo 7: modalidade/subgrupo travados à vista')
  const c = (f, k) => f.blocos.flatMap((b) => b.campos).find((x) => x.chave === k)
  ok(!c(bl('desconexao'), 'email_fatura') && !c(bl('desconexao'), 'email_demonstrativos') && c(bl('email_fatura'), 'email_fatura'),
    'motivo 4 não tem e-mail de fatura; motivo 7 tem')
  ok(!c(bl('desconexao'), 'data_implantacao') && !c(bl('alteracao_modalidade'), 'data_implantacao') && c(bl('modificacao_projeto'), 'data_implantacao'),
    'data de implantação só nos motivos 1–3')
  ok(c(bl('desconexao'), 'celular').obrigatorio === false && c(bl('ligacao_nova'), 'celular').obrigatorio === true, 'celular opcional nos motivos 4–7, obrigatório em 1–3')
  ok(c(bl('modificacao_projeto'), 'modalidade').acao === 'portal' && c(bl('modificacao_contratual_conexao'), 'modalidade').acao !== 'portal', 'modalidade travada no motivo 3, editável no 2')
  ok(c(bl('ligacao_nova'), 'tensao_atendimento').acao === 'portal' && c(bl('modificacao_contratual_conexao'), 'tensao_atendimento').acao !== 'portal',
    'ligação nova: fases/tensão vêm travadas do pedido; no motivo 2 são digitadas')
  ok(c(bl('modificacao_contratual_conexao'), 'carga_instalada_kw').acao === 'portal' && c(bl('modificacao_projeto'), 'carga_instalada_kw').valor === null,
    'UC existente: carga instalada vem do portal (real), não da tabela')
}

{
  // Layout do portal: ordem das seções, rótulos e identificadores para o robô (13/12/2026).
  const comp = { modulos: [{ marca: 'Trina Solar', modelo: 'TSM-645', quantidade: 10, potencia_w: 645 }],
    inversores: [{ marca: 'GOODWE', modelo: 'GW12K-DT', quantidade: 1, potencia_kw: 12, fases: 'trifasico' }] }
  const f = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, dados: { motivo: 'ligacao_nova' }, composicao: comp,
    beneficiarias: [{ contaContrato: '7001', titular: 'B', tipoRateio: 'percentual', valor: 100 }] })
  ok(f.blocos.map((b) => b.chave).join() === 'analise,identificacao,titular,unidade,compensacao,coordenadas,geracao,equipamentos,uc,solicitante',
    'ordem do portal: lista de compensação antes das coordenadas')
  const campos = f.blocos.flatMap((b) => b.campos)
  const c = (k) => campos.find((x) => x.chave === k)
  ok(c('carga_instalada_kw').portal_id === 'cargaInstalada' && c('disjuntor_entrada_a').portal_id === 'disjuntor' && c('solicitante_email').portal_id === 'emailSol',
    'campos levam o id do portal (cargaInstalada, disjuntor, emailSol)')
  ok(c('latitude').partes.map((p) => p.portal_id).join() === 'grauLa,minutosLa,segundosLa' && c('longitude').partes[0].portal_id === 'grauLong', 'lat/long: id de graus, minutos e segundos')
  ok(c('modulo_1').portal_escopo === 'linha' && c('modulo_1').partes.find((p) => p.rotulo === 'quantidade').portal_id === 'qtdGer'
    && c('inversor_1').partes.find((p) => p.rotulo === 'potência unitária (kW)').portal_id === 'potKwpModuloInversor', 'linha de equipamento: ids por sufixo')
  ok(c('protecao_ca_a').portal_id === 'protecaoCACadastrado' && c('protecao_ca_a').portal_id_micro === 'MicroInversor_protecaoCACadastrado', 'proteção: id do inversor e do micro')
  ok(f.blocos.find((b) => b.chave === 'identificacao').titulo === 'Identificação da Unidade Consumidora' && f.blocos.find((b) => b.chave === 'titular').titulo === null,
    'títulos do portal; titular e unidade continuam a identificação')
  ok(c('titular').rotulo === 'Nome do titular da conta contrato' && c('disjuntor_entrada_a').rotulo === 'Corrente de interrupção do disjuntor (A)', 'rótulos com o texto do portal')
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')

// ── E-mail do solicitante: cliente → conta do portal (Configurações) → operador ──
{
  const sol = (cli, emp) => montarFolha({ projeto: {}, cliente: cli, empresa: emp, dados: { motivo: 'modificacao_contratual_conexao' } })
    .blocos.find((b) => b.chave === 'solicitante').campos.find((x) => x.chave === 'solicitante_email')
  const conta = { empresa_config: {}, portais_concessionarias: { cosern: { email: 'Conta@Portal.Teste.Invalid' } } }
  const a = sol({ email: 'cliente@teste.invalid' }, conta)
  ok(a.valor === 'cliente@teste.invalid' && a.alternativas.length === 1 && a.alternativas[0] === 'conta@portal.teste.invalid',
    'solicitante: 1º e-mail do cliente, 2ª alternativa a conta do portal')
  const b = sol({}, conta)
  ok(b.valor === 'conta@portal.teste.invalid' && b.alternativas.length === 0, 'sem e-mail do cliente: usa a conta do portal')
  const d = sol({ email: 'conta@portal.teste.invalid' }, conta)
  ok(d.valor === 'conta@portal.teste.invalid' && d.alternativas.length === 0, 'e-mail repetido não vira alternativa')
  const e = sol({}, { empresa_config: { email: 'emp@teste.invalid' } })
  ok(e.valor === null && e.alternativas.length === 0 && /operador/.test(e.nota), 'sem cliente nem conta: vazio e chama o operador (e-mail da empresa não entra)')
}

// ── Ficha aproximada (2027-01-01): para homologar, só o modelo exato ─────────
{
  const eqs = [{ fabricante: 'ZNShine', modelo: 'ZXM6-585', ficha_aproximada: { modelo_da_ficha: 'ZXMR-UHLD132' } }, { fabricante: 'Deye', modelo: 'SUN-5K', ficha_aproximada: null }]
  const b = montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, equipamentosCatalogo: eqs }).bloqueios.find((x) => x.codigo === 'FICHA_APROXIMADA')
  ok(/ZNShine ZXM6-585/.test(b?.texto ?? '') && !/Deye/.test(b.texto), 'ficha aproximada bloqueia e diz qual equipamento')
  ok(!montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, equipamentosCatalogo: [eqs[1]] }).bloqueios.length && !montarFolha({ projeto: PROJ, cliente: CLI, empresa: EMP, equipamentosCatalogo: null }).bloqueios.length, 'sem a marca: livre')
}

process.exit(falhas ? 1 : 0)
