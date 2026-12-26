/**
 * alertasEnxutos.check.js — 2026-12-26 (auditoria, etapa 4)
 *
 *   1. `/api/alertcenter` responde (estava em 500 por falta de import) e só
 *      mostra alertas da organização de quem pergunta;
 *   2. ler só os campos necessários gera EXATAMENTE os mesmos alertas que ler
 *      os documentos inteiros;
 *   3. a lista por partes mantém o total e põe o mais grave primeiro;
 *   4. `/engenharia?resumo=1` traz os mesmos equipamentos e vereditos, sem o peso.
 *
 *   node backend/src/controllers/__checks__/alertasEnxutos.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

import rotasAlertas, { calcularAlertas, CAMPOS_ALERTA } from '../../routes/alertcenter.js'
import rotasEquipamentos from '../../routes/equipamentos.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
const id = () => new mongoose.Types.ObjectId()
const empresa_id = id()
const outra = id()
const dia = 86400000
const em = (d) => new Date(Date.now() + d * dia)
const carimbo = { createdAt: em(-20), updatedAt: em(-10) }
const peso = 'x'.repeat(20000)
// Inserção direta: reproduz o que há no banco, inclusive campos antigos fora do modelo.
const col = (m) => mongoose.model(m).collection

const inv = id(), tri = id(), mod = id(), bloq = id(), pend = id()
await col('Equipamento').insertMany([
  { _id: inv, tipo: 'inversor', fabricante: 'Marca A', modelo: 'I-5', especificacoes: { potencia_kw: 5, fases: 1, mppts: 2, tensao_max_entrada: 600, tensao_mppt_min: 80, tensao_mppt_max: 550, corrente_max_por_mppt: 16, corrente_isc_max: 20, eficiencia: 97 }, specs_canonicas: { potencia_kw: 5 },
    aprovacao_tecnica: { status: 'aprovado' }, certificacao: { inmetro: { numero: '123/2024' }, normas_iec: [{ norma: 'IEC 62116' }] },
    documentos_tecnicos: [{ tipo: 'datasheet', nome: 'ficha', conteudo_base64: peso }], fonte_dados: { potencia_kw: { fonte: 'pdf', texto: peso } }, ativo: true, utilizavel_em_projeto: true, ...carimbo },
  { _id: tri, tipo: 'inversor', fabricante: 'Marca T', modelo: 'T-20', especificacoes: { potencia_kw: 20, fases: 3, certificacoes: 'IEC 62109, IEC 62116' },
    aprovacao_tecnica: { status: 'aprovado' }, ficha_pdf: { caminho: 'Forte Solar/x.pdf' }, documentos_tecnicos: [{ tipo: 'iec', norma: 'IEC 62116', pdf: { caminho: peso } }], ativo: true, utilizavel_em_projeto: false, ...carimbo },
  { _id: mod, tipo: 'modulo', fabricante: 'Marca B', modelo: 'M-600', especificacoes: { potencia_wp: 600, voc: 50, isc: 14, vmpp: 42, imp: 13, garantia_produto: 12 },
    aprovacao_tecnica: { status: 'aprovado' }, datasheet_original: { hash: 'abc', conteudo_base64: peso }, ficha_fabricante: { texto: peso }, ativo: true, utilizavel_em_projeto: true, ...carimbo },
  { _id: bloq, tipo: 'inversor', fabricante: 'Marca C', modelo: 'I-9', especificacoes: {}, aprovacao_tecnica: { status: 'bloqueado', motivo: 'sem ficha' }, ativo: true, utilizavel_em_projeto: false, ...carimbo },
  { _id: pend, tipo: 'modulo', fabricante: 'Marca D', modelo: 'M-1', especificacoes: {}, aprovacao_tecnica: { status: 'pendente' }, validacao: { historico: [{ observacao: peso }] }, ativo: true, utilizavel_em_projeto: true, ...carimbo },
])
await col('Tecnico').insertMany([
  { nome: 'RT vencido', validade_carteira_profissional: em(-5), empresa_id, foto: peso },
  { nome: 'RT 20 dias', validade_carteira_profissional: em(20), empresa_id },
  { nome: 'RT 60 dias', validade_carteira_profissional: em(60), empresa_id },
  { nome: 'RT inativo', ativo: false, validade_carteira_profissional: em(-5), empresa_id },
  { nome: 'RT DA OUTRA', validade_carteira_profissional: em(-5), empresa_id: outra },
])
await col('DocumentoTecnico').insertMany([
  { tipo: 'datasheet', nome: 'guardado', hash_sha256: 'h1', empresa_id, metadados: { texto: peso }, ...carimbo },
  { tipo: 'certificado', nome: 'vencido', hash_sha256: 'h2', validade: em(-3), empresa_id, ...carimbo },
  { tipo: 'manual', nome: 'sem arquivo', empresa_id, ...carimbo },
])
const p1 = id(), p2 = id(), p3 = id(), p4 = id(), p5 = id()
await col('ProjetoFV').insertMany([
  { _id: p1, nome: 'P1 sem RT', empresa_id, status: 'rascunho', proposta_aceite: { aceita: true, assinatura: peso }, fatura_extracao: { texto: peso }, equipamentos: { paineis: [{ equipamento_id: mod, modelo: 'M-600' }], inversor: { equipamento_id: inv } },
    homologacao: { concessionaria: 'COSERN', checklist_documentos: { art: true }, folha: { pedido_comercial: { em: em(-2), por: 'x', motivo: 'CPF', itens: ['cpf'] } } }, ...carimbo },
  { _id: p2, nome: 'P2 congelado', empresa_id, tecnico_principal_id: id(), governanca: { freeze_status: 'CONGELADO', congelado_em: em(-8), snapshot_financeiro: { texto: peso } }, equipamentos: { paineis: [{ _id: mod }], inversor: { _id: bloq } },
    homologacao: { status_homologacao: 'em_preparacao' }, ...carimbo },
  { _id: p3, nome: 'P3 legado', empresa_id, tecnico_id: id(), legacy: true, legacy_motivos: ['importado'], governanca: { comercial: { workflow_status: 'ASSINADO' }, snapshot_responsavel_tecnico: { nome: 'RT' }, snapshot_empresa: { concessionaria: 'COSERN', logo: peso } }, ...carimbo },
  { _id: p4, nome: 'P4 excluido', empresa_id, excluido: true, ...carimbo },
  { _id: p5, nome: 'P5 arquivado', empresa_id, status_display: 'ARQUIVADO', ...carimbo },
  { nome: 'P6 rascunho', empresa_id, status: 'rascunho', equipamentos: { paineis: [{ equipamento_id: mod }], inversor: { equipamento_id: tri } }, ...carimbo },
  { nome: 'P7 trifasico', empresa_id, tecnico_id: id(), proposta_aceite: { aceita: true }, equipamentos: { paineis: [], inversor: { equipamento_id: tri } }, ...carimbo },
  { nome: 'PROJETO DA OUTRA', empresa_id: outra, proposta_aceite: { aceita: true }, ...carimbo },
])
await col('UnidadeBeneficiaria').insertMany([
  { projetoId: p1, tipoRateio: 'percentual', valor: 60, titular: 'T', empresa_id },
  { projetoId: p1, tipoRateio: 'percentual', valor: 30, empresa_id },
  { projetoId: p1, tipoRateio: 'percentual', valor: 10, ativa: false, empresa_id },
])
await col('FaturaEnergia').insertMany([
  { origem: { tipo: 'PDF', arquivo_nome: 'a.pdf' }, flags: { historico_incompleto: true, grupo_a: true }, historico_consumo: [{ kwh: 1 }], analise: { texto: peso },
    alertas: [{ campo: 'consumo', mensagem: 'fora da faixa', severidade: 'aviso' }], empresa_id, ...carimbo },
  { origem: { tipo: 'PDF' }, unidade_consumidora: { numero_uc: { valor: '1' } }, flags: { grupo_a: true }, grupo_a: { demanda_contratada: { valor: 70 } }, empresa_id, ...carimbo },
])

const reqDe = (e) => ({ auth: { empresa_id: e, email: 'check@fv' }, query: {}, headers: {}, socket: {} })

secao('1 · mesmos alertas lendo menos')
const enxuto = await calcularAlertas(reqDe(empresa_id))
const completo = await calcularAlertas(reqDe(empresa_id), {})
ok(enxuto.length > 15 && JSON.stringify(enxuto) === JSON.stringify(completo), `${enxuto.length} alertas idênticos aos da leitura completa`)
const tipos = new Set(enxuto.map((a) => a.id.split(':')[0]))
const esperados = ['rt_vencido', 'rt_30d', 'rt_90d', 'cat_bloqueado', 'cat_pendente', 'cat_sem_datasheet', 'cat_incompleto',
  'doc_vencido', 'doc_ausente', 'proj_sem_rt', 'proj_legacy', 'proj_sem_snap_rt', 'proj_rateio', 'fat_ocr', 'fat_hist', 'fat_demanda', 'fat_int',
  'homolog_pedido_comercial', 'homolog_cert', 'homolog_cert_confirmar', 'homolog_pendente']
const semCobertura = esperados.filter((t) => !tipos.has(t))
ok(semCobertura.length === 0, `todos os tipos de alerta exercitados${semCobertura.length ? ` — faltou ${semCobertura}` : ''}`)
ok(enxuto.filter((a) => a.id.startsWith('doc_ausente')).length === 1, 'documento guardado (hash_sha256) não aparece mais como ausente')
ok(!enxuto.some((a) => a.titulo.includes('P4')), 'projeto excluído não gera alerta')
ok(!enxuto.some((a) => /P6/.test(a.titulo) && /sem_rt|homolog_cert/.test(a.id)), 'rascunho não é cobrado de RT nem de certificação')
ok(!enxuto.some((a) => a.id === `cat_sem_datasheet:${tri}`), 'ficha no OneDrive conta como datasheet')
// O teste só vale se tirar um campo de fato mudar o resultado.
const semCampo = await calcularAlertas(reqDe(empresa_id), { ...CAMPOS_ALERTA, projetos: CAMPOS_ALERTA.projetos.replace('governanca.freeze_status ', '') })
ok(JSON.stringify(semCampo) !== JSON.stringify(completo), 'a comparação acusa campo que falte')

const app = express()
app.use(express.json())
let quem = empresa_id
app.use((req, _r, n) => { req.auth = quem ? { empresa_id: quem, email: 'check@fv' } : {}; n() })
app.use('/api/alertcenter', rotasAlertas)
app.use('/api/equipamentos', rotasEquipamentos)
const servidor = http.createServer(app)
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${servidor.address().port}/api`
const ler = async (u, o) => { const r = await fetch(base + u, o); return { status: r.status, corpo: await r.json() } }

secao('2 · rota dos alertas')
const r1 = await ler('/alertcenter')
ok(r1.status === 200 && r1.corpo.total === enxuto.length, `GET / responde 200 com ${r1.corpo.total} alertas`)
ok(!JSON.stringify(r1.corpo).includes('DA OUTRA'), 'nada da outra organização')
quem = outra
const r2 = await ler('/alertcenter')
ok(r2.status === 200 && JSON.stringify(r2.corpo).includes('PROJETO DA OUTRA') && !JSON.stringify(r2.corpo).includes('P1 sem RT'), 'a outra organização vê só os dela (memória curta separada)')
quem = empresa_id
const pag = (await ler('/alertcenter?limite=3')).corpo
ok(pag.itens.length === 3 && pag.total === enxuto.length, 'por partes: 3 itens, total real')
const ordem = r1.corpo.itens.map((a) => ['critico', 'erro', 'aviso', 'info'].indexOf(a.severidade))
ok(ordem[0] === 0 && ordem.every((n, i) => i === 0 || n >= ordem[i - 1]), 'do mais grave para o menos grave')
const alvo = pag.itens[0].id
const res = await ler('/alertcenter/resolver', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alert_id: alvo, origem: 'rt' }) })
ok(res.status === 200 && res.corpo.sucesso, 'resolver um alerta grava')
const r3 = (await ler('/alertcenter')).corpo
ok(r3.total === enxuto.length - 1 && !r3.itens.some((a) => a.id === alvo), 'o resolvido sai dos abertos')
ok((await ler('/alertcenter?status=resolvido')).corpo.itens[0]?.id === alvo, 'e aparece nos resolvidos')
ok((await ler('/alertcenter/kpis')).corpo.kpis.total_ativos === enxuto.length - 1, 'contadores acompanham')

secao('3 · catálogo do projeto')
for (const q of ['?tipo=inversor', '?tipo=modulo', '?tipo=modulo&incluir_bloqueados=true']) {
  const cheio = (await ler(`/equipamentos/engenharia${q}`)).corpo
  const leve = (await ler(`/equipamentos/engenharia${q}&resumo=1`)).corpo
  const campos = ['_id', 'tipo', 'subtipo', 'fabricante', 'modelo', 'especificacoes', 'specs_canonicas', 'utilizavel_em_projeto', 'bloqueio_engenharia']
  const so = (l) => JSON.stringify(l.map((e) => campos.map((k) => e[k] ?? null)))
  ok(leve.total > 0 && cheio.total === leve.total && so(cheio.equipamentos) === so(leve.equipamentos), `${q}: mesmos ${leve.total} equipamentos, dados e bloqueios`)
  ok(!JSON.stringify(leve).includes('xxxx'), `${q}: sem ficha, histórico nem proveniência`)
}

servidor.close()
await mongoose.disconnect()
await mongod.stop()
console.log(falhas ? `\n✗ ${falhas} falha(s)` : '\n✓ tudo certo')
process.exit(falhas ? 1 : 0)
