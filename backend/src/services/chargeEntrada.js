/**
 * chargeEntrada.js — Forte Charge: entrada única de arquivos. Reconhece cada um pelo CONTEÚDO
 * (CSV e PDF do Clube Charger, conta de luz) e grava sozinha só o que não deixa dúvida:
 *   recargas — estação cadastrada, totais que batem e nenhuma já gravada com outro valor;
 *   conta    — unidade de um único local, soma igual ao total, sem aviso e mês ainda sem conta.
 * Tudo dentro de UM condomínio: arquivo ou recarga de outro não é gravado nem mostrado.
 * O resto volta como "conferir". Fechar o mês continua sendo decisão de uma pessoa.
 */
import { ChargeFatura, ChargeLocal } from '../models/Charge.js'
import { cifrar } from '../security/cifraCampo.js'
import { lerFaturaFechamento } from '../dominio/charge/faturaFechamento.js'
import { ErroArquivo } from '../dominio/charge/relatorioPlataforma.js'
import { guardarDocumento } from './chargePasta.js'
import { confirmarFatura, ErroCharge, importar, sha, textoDoPdf, ucConfere } from './chargeService.js'

const ehPdf = (b) => b.subarray(0, 5).toString('latin1') === '%PDF-'
const deRegra = (e) => { if (e instanceof ErroCharge || e instanceof ErroArquivo) return e.message; throw e }

/** O que vem na conta preenche o cadastro, sem trocar o que já está lá. */
async function completarCadastro(id, f) {
  const [uc, outro] = f.uc
  // Unidade digitada com o número do cliente: os dois números vão para o campo certo, nenhum se perde.
  if (outro) {
    const l = await ChargeLocal.findById(id).select('uc codigo_cliente').lean()
    if (l.uc.replace(/\D/g, '') === outro && !l.codigo_cliente) await ChargeLocal.updateOne({ _id: id, uc: l.uc }, { $set: { uc, codigo_cliente: outro } })
  }
  for (const k of ['titular_nome', 'endereco', 'classificacao', 'fornecimento']) if (f[k]) await ChargeLocal.updateOne({ _id: id, [k]: { $in: ['', null] } }, { $set: { [k]: f[k] } })
  if (f.titular_documento) await ChargeLocal.updateOne({ _id: id, titular_documento: null }, { $set: { titular_documento: cifrar(f.titular_documento) } })
  if (outro) await ChargeLocal.updateOne({ _id: id, codigo_cliente: { $in: ['', null] }, uc: { $ne: outro } }, { $set: { codigo_cliente: outro } })
  return (await ChargeLocal.findById(id).select('uc').lean()).uc
}

async function receberConta(empresa, aqui, locais, { nome, buffer, texto }, usuario) {
  const f = lerFaturaFechamento(texto)
  if (!f.distribuidora) return { arquivo: nome, tipo: 'desconhecido', situacao: 'erro', texto: 'Não é conta da Cosern ou da Enel nem relatório do Clube Charger.' }
  const base = { arquivo: nome, tipo: 'conta', mes: f.referencia }
  const donos = locais.filter((l) => ucConfere(l, f.uc))
  if (donos.length !== 1) return { ...base, situacao: 'conferir', texto: donos.length ? 'Mais de um local usa esta unidade consumidora.' : `Nenhum local cadastrado com a unidade consumidora ${f.uc[0] ?? '(não lida)'}.` }
  if (String(donos[0]._id) !== String(aqui._id)) return { ...base, situacao: 'conferir', texto: `Esta conta é de ${donos[0].nome}. Abra esse condomínio para carregar.` }
  const local = { _id: donos[0]._id, nome: donos[0].nome }
  const ucAtual = await completarCadastro(local._id, f)
  const conferir = (motivo) => ({ ...base, local, situacao: 'conferir', texto: motivo })
  if (!f.referencia || !f.soma_confere || !(f.kwh_faturado > 0) || f.avisos.length) return conferir(f.avisos.join(' ') || 'Não li todos os valores.')
  const hash = sha(buffer)
  const atual = await ChargeFatura.findOne({ empresa_id: empresa, local_id: local._id, referencia: f.referencia }).lean()
  /** O PDF vai para a pasta do condomínio; se não couber, a conta vale assim mesmo e a pessoa fica sabendo. */
  const guardar = async () => {
    try { await guardarDocumento({ empresa, local_id: local._id, tipo: 'conta', referencia: f.referencia, nome: 'conta.pdf', buffer, usuario }); return '' } catch (e) { return ` O PDF não foi guardado: ${deRegra(e)}` }
  }
  if (atual) {
    const igual = atual.arquivo_hash === hash || (atual.total === f.total && atual.kwh_faturado === f.kwh_faturado)
    return igual ? { ...base, local, situacao: 'ja_estava', texto: `Esta conta já estava gravada.${await guardar()}` } : conferir('O mês já tem outra conta gravada. Para trocar, use Enviar conta em PDF.')
  }
  await confirmarFatura(empresa, local._id, { ...f, uc: ucAtual, arquivo_hash: hash }, usuario, { automatica: true })
  const falha = await guardar()
  return { ...base, local, situacao: 'gravado', total: f.total, kwh: f.kwh_faturado, ...(falha ? { texto: `Conta gravada.${falha}` } : {}) }
}

async function receberRelatorio(empresa, aqui, { nome, buffer }, csvs, usuario) {
  const base = { arquivo: nome, tipo: 'recargas' }
  if (csvs.length !== 1) return [{ ...base, situacao: 'conferir', texto: csvs.length ? 'Envie só um CSV por vez.' : 'Falta o CSV de recargas, que traz telefone e término.' }]
  const dados = { empresa, local_id: aqui._id, csv: csvs[0].buffer, pdf: buffer, usuario }
  const previa = await importar(dados)
  const novas_estacoes = previa.estacoes_sem_cadastro.map((e) => ({ ...base, situacao: 'conferir', texto: `A estação "${e}" não está cadastrada. Se for um carregador de ${aqui.nome}, inclua em Editar local e carregue de novo.` }))
  if (!previa.estacoes.length) return [{ ...base, situacao: 'conferir', texto: `O relatório não tem recargas de ${aqui.nome}.` }, ...novas_estacoes]
  const conhecidas = previa.estacoes.filter((e) => e.local)
  const mudou = conhecidas.some((e) => e.alteradas)
  if (conhecidas.length && !mudou) await importar({ ...dados, gravar: true })
  const mesFinal = previa.periodo.ate.slice(0, 7)
  const soCsv = (e) => e.so_no_csv.filter((r) => r.mes <= mesFinal).length   // o CSV traz um dia do mês seguinte
  return [...previa.estacoes.filter((e) => e.totais.recargas || soCsv(e)).map((e) => ({
    ...base, periodo: previa.periodo, local: e.local, carregador: e.carregador, recargas: e.totais.recargas, kwh: e.totais.kwh, sem_termino: e.sem_termino.length,
    ...(!e.totais.recargas ? { situacao: 'conferir', texto: `${soCsv(e)} recarga(s) só no CSV, fora da conta.` }
      : mudou ? { situacao: 'conferir', texto: 'Há recarga já gravada com outro valor. Nada foi alterado.' }
        : { situacao: e.novas ? 'gravado' : 'ja_estava' }),
  })), ...novas_estacoes]
}

/** Um arquivo com problema não impede os outros. */
export async function receberArquivos({ empresa, local_id, arquivos, usuario }) {
  if (!arquivos?.length) throw new ErroCharge(400, 'FALTA_ARQUIVO', 'Envie ao menos um arquivo.')
  const locais = await ChargeLocal.find({ empresa_id: empresa, ativo: { $ne: false } }).select('nome uc').lean()
  const aqui = locais.find((l) => String(l._id) === String(local_id ?? ''))
  if (!aqui) throw new ErroCharge(404, 'LOCAL_NAO_ENCONTRADO', 'Escolha o condomínio.')
  const [csvs, relatorios, contas, itens] = [[], [], [], []]
  for (const { nome, buffer } of arquivos) {
    try {
      if (!ehPdf(buffer)) {
        if (/\.csv$/i.test(nome)) csvs.push({ nome, buffer })
        else itens.push({ arquivo: nome, tipo: 'desconhecido', situacao: 'erro', texto: 'Envie PDF ou CSV.' })
        continue
      }
      const texto = await textoDoPdf(buffer)
      ;(/Detalhamento das recargas/.test(texto) ? relatorios : contas).push({ nome, buffer, texto })
    } catch (e) { itens.push({ arquivo: nome, tipo: 'desconhecido', situacao: 'erro', texto: deRegra(e) }) }
  }
  for (const r of relatorios) {
    try { itens.push(...await receberRelatorio(empresa, aqui, r, csvs, usuario)) } catch (e) { itens.push({ arquivo: r.nome, tipo: 'recargas', situacao: 'erro', texto: deRegra(e) }) }
  }
  if (!relatorios.length) for (const c of csvs) itens.push({ arquivo: c.nome, tipo: 'recargas', situacao: 'conferir', texto: 'Falta o PDF de resultados, que traz início e valores.' })
  for (const c of contas) {
    try { itens.push(await receberConta(empresa, aqui, locais, c, usuario)) } catch (e) { itens.push({ arquivo: c.nome, tipo: 'conta', situacao: 'erro', texto: deRegra(e) }) }
  }
  return { itens }
}
