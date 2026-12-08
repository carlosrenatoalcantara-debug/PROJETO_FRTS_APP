/**
 * enderecoNovoProjeto.check.js — 2026-12-08
 *
 * 1º projeto = endereço/UC do cliente; projeto novo depois = endereço/UC
 * NOVOS (conta de energia); mesmo endereço = ampliação do original. Caso
 * Brigita: mesmo CPF, Rua da Mata (existente) e Rua da Albacora (nova).
 *
 *   node backend/src/dominio/__checks__/enderecoNovoProjeto.check.js
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { enderecoDoNovoProjeto, enderecosDoCliente, contaParaCadastro, enderecoJaUsado } from '../projeto/enderecoDoNovoProjeto.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const tenta = (f) => { try { f(); return null } catch (e) { return e } }
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

const cliente = { nome: 'Fictícia', endereco_completo: 'Rua do Cadastro, 1', cidade: 'Natal', estado: 'rn', numero_cliente: '111', distribuidora: 'COSERN' }
const mata = { _id: 'p1', nome: 'Usina Mata', fatura_extracao: { numero_cliente: '700123', concessionaria: 'COSERN', tipo_ligacao: 'Monofásico', consumo_mensal_kwh: 300 },
  localizacao: { endereco_completo: 'Rua da Mata, 10', cidade: 'Natal', estado: 'RN', latitude: -5.8, longitude: -35.2 } }
const opcaoMata = { _id: 'p2', nome: 'Usina Mata (opção B)', fatura_extracao: { numero_cliente: '700.123' }, localizacao: { endereco_completo: 'Rua da Mata, 10' } }
const vazio = { _id: 'p3', nome: 'Rascunho' }

// Lista "mesmo endereço"
const lista = enderecosDoCliente([mata, opcaoMata, vazio])
ok(lista.length === 1 && lista[0].uc === '700123' && lista[0].projeto_id === 'p1', 'mesma UC (opções da proposta) aparece uma vez; projeto sem endereço não aparece')

// Mesmo endereço num projeto NOVO: recusa — é ampliação
ok(tenta(() => enderecoDoNovoProjeto({ origem: 'projeto' }))?.codigo === 'USE_AMPLIACAO', 'novo projeto copiando endereço de outro: recusa (é ampliação)')
ok(enderecoJaUsado({ fatura: { numero_cliente: '700-123' } }, lista)?.projeto_id === 'p1', 'UC já usada (com pontuação diferente): detecta')
ok(enderecoJaUsado({ fatura: { numero_cliente: '700999' }, localizacao: { endereco_completo: 'Rua da Mata, 10' } }, lista) === null, 'UC diferente no mesmo endereço: projeto diferente')
ok(enderecoJaUsado({ localizacao: { endereco_completo: 'rua da  MATA 10' } }, [{ projeto_id: 'x', uc: null, endereco: 'Rua da Mata, 10' }])?.projeto_id === 'x', 'sem UC: mesmo endereço (normalizado) detecta')
ok(enderecoJaUsado({ localizacao: { endereco_completo: 'Rua da Mata, 12' } }, [{ projeto_id: 'x', uc: null, endereco: 'Rua da Mata, 10' }]) === null, 'mesma rua, outro número: endereço novo')

// Outro endereço: conta de energia (Brigita, Rua da Albacora)
const conta = { numeroCliente: '700999', endereco: 'Rua da Albacora, 55', cidade: 'Natal', estado: 'RN', cep: '59000-000', distribuidora: 'COSERN', tipoLigacao: 'Trifásico', mediaAnual: 450 }
const r2 = enderecoDoNovoProjeto({ origem: 'conta', conta, cliente })
ok(r2.fatura.numero_cliente === '700999' && r2.localizacao.endereco_completo === 'Rua da Albacora, 55' && r2.fatura.tipo_ligacao === 'Trifásico' && r2.fatura.consumo_mensal_kwh === 450,
  'outra conta: UC, endereço, ligação e consumo da conta nova')
ok(r2.localizacao.endereco_completo !== cliente.endereco_completo && r2.fatura.numero_cliente !== cliente.numero_cliente, 'outra conta: nada do cadastro do cliente vaza')
ok(enderecoDoNovoProjeto({ origem: 'conta', conta: { numero_cliente: '123', endereco_completo: 'Rua X, 2' } }).fatura.numero_cliente === '123', 'digitado à mão (snake_case) também vale')
ok(tenta(() => enderecoDoNovoProjeto({ origem: 'conta', conta: { cidade: 'Natal' } }))?.codigo === 'CONTA_VAZIA', 'conta sem UC nem endereço: recusa')
ok(contaParaCadastro({ endereco: 'A' }).endereco_completo === 'A', 'conta → formato do cadastro')

// Padrão antigo (sem escolha): cadastro do cliente
const r3 = enderecoDoNovoProjeto({ cliente })
ok(r3.fatura.numero_cliente === '111' && r3.localizacao.estado === 'RN', 'sem escolha: cadastro do cliente (chamadores antigos)')
ok(tenta(() => enderecoDoNovoProjeto({ origem: 'obra' }))?.codigo === 'ORIGEM_INVALIDA', 'origem desconhecida: recusa')

// Controller: projeto de origem precisa ser do MESMO cliente
const ctrl = readFileSync(path.join(RAIZ, 'backend/src/controllers/projetosFVController.js'), 'utf8')
ok(/ENDERECO_JA_TEM_PROJETO/.test(ctrl) && /INFORME_NOVO_ENDERECO/.test(ctrl), 'controller: recusa UC já usada e "endereço do cliente" depois do 1º projeto')
ok(/req\.body\?\.nome/.test(ctrl.slice(ctrl.indexOf('export const ampliarProjetoFV'))), 'ampliação aceita o nome do formulário')
const rotas = readFileSync(path.join(RAIZ, 'backend/src/routes/projetosFV.js'), 'utf8')
ok(rotas.indexOf("'/enderecos'") > -1 && rotas.indexOf("'/enderecos'") < rotas.indexOf("router.get('/:id'"), 'rota /enderecos antes de /:id')

// Documentos leem o endereço DO PROJETO (cliente com várias usinas)
const memorial = readFileSync(path.join(RAIZ, 'backend/src/utils/gerarMemorialDescritivo.js'), 'utf8')
ok(/Endereço da instalação/.test(memorial) && /numeroDaUC\(\{ projeto, cliente \}\)/.test(memorial) && !/ou\(cliente\?\.cep\)/.test(memorial), 'unifilar: endereço, CEP e UC da instalação vêm do projeto')
const prop = readFileSync(path.join(RAIZ, 'backend/src/dominio/proposta/documentoProposta.js'), 'utf8')
ok(/lc\.endereco_completo \?\? fe\?\.endereco/.test(prop), 'proposta: endereço da instalação do projeto antes da fatura')
const ctt = readFileSync(path.join(RAIZ, 'backend/src/dominio/templates/documentoContrato.js'), 'utf8')
ok(/\['Endereço da UC', valores\['obra\.endereco_completo'\]\]/.test(ctt), 'contrato: endereço da UC = endereço da obra (projeto)')
ok(/'numero_cliente',\s+\/\/ UC da instalação/.test(ctrl), 'tela Projeto pode corrigir a UC (etapa fatura)')

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
