/**
 * solicitacaoSite.check.js — formulários do site → e-mail (sem enviar de verdade).
 *
 *   node backend/src/dominio/__checks__/solicitacaoSite.check.js [pasta-para-salvar-html]
 *
 * Dados fictícios.
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import express from 'express'
import { validarSolicitacao, LIMITES } from '../site/solicitacaoSite.js'
import { criarLimitador } from '../../services/limiteSolicitacoesSite.js'
import { templateSolicitacaoEquipe, templateConfirmacaoCliente, templateNotificacaoInterna } from '../../services/emailTemplatesSite.js'
import { processarSolicitacao, notificarEquipe, destinoEquipe, DESTINO_PADRAO } from '../../services/solicitacaoSiteService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const AGORA = Date.parse('2026-12-12T17:05:00Z')

const FV = {
  tipo: 'fotovoltaica',
  cliente: { nome: 'Maria Exemplo da Silva', email: 'Maria@Exemplo.com', telefone: '(84) 99999-0000' },
  entradas: [{ rotulo: 'Cidade', valor: 'Natal/RN' }, { rotulo: 'Consumo mensal', valor: '450 kWh' }, { rotulo: 'Valor da conta', valor: '' }],
  resultado: [{ rotulo: 'Potência estimada', valor: '3,6 kWp' }, { rotulo: 'Geração estimada', valor: '480 kWh/mês' }],
  pagina: 'https://www.fortesolar.com.br/#central-simulacoes',
  iniciado_em: AGORA - 60000,
}

// 1. Validação
const v = validarSolicitacao(FV, { agora: AGORA })
ok(v.ok && !v.robo, 'simulação FV válida')
ok(v.dados.cliente.email === 'maria@exemplo.com' && v.dados.cliente.telefone === '84999990000', 'e-mail minúsculo, telefone em dígitos')
ok(v.dados.entradas.length === 2, 'campo vazio (valor da conta) não entra')
ok(v.dados.recebido_em === '2026-12-12T17:05:00.000Z' && v.dados.origem === 'site', 'data e origem')

const r = (o) => validarSolicitacao({ ...FV, ...o }, { agora: AGORA })
ok(!r({ tipo: 'spam' }).ok, 'tipo desconhecido recusado')
ok(!r({ cliente: { ...FV.cliente, email: 'x@y' } }).ok, 'e-mail inválido recusado')
const semEmail = r({ cliente: { nome: 'João Teste', telefone: '84 3333-0000' } })
ok(semEmail.ok && semEmail.dados.cliente.email === '', 'calculadora sem e-mail aceita (como no site)')
ok(!r({ tipo: 'contato', entradas: [], mensagem: 'Olá, quero visita.', cliente: { nome: 'Ana', telefone: '84999990000' } }).ok, 'contato sem e-mail recusado')
ok(!r({ cliente: { ...FV.cliente, telefone: '123' } }).ok, 'telefone inválido recusado')
ok(!r({ cliente: { ...FV.cliente, nome: 'Compre já www.golpe.ru' } }).ok, 'nome com link recusado')
ok(!r({ entradas: [] }).ok, 'simulação sem dados recusada')
ok(r({ tipo: 'contato', entradas: [], mensagem: 'Quero falar sobre uma usina.', cliente: { nome: 'Ana', email: 'ana@exemplo.com' } }).ok, 'contato só com e-mail aceito')
ok(!r({ tipo: 'contato', entradas: [], mensagem: '' }).ok, 'contato sem mensagem recusado')
ok(r({ site_url: 'http://x' }).robo === true, 'campo invisível preenchido = robô')
ok(r({ iniciado_em: AGORA - 500 }).robo === true, 'enviado em 0,5 s = robô')
const injecao = r({ cliente: { ...FV.cliente, nome: 'Ana\r\nBcc: alvo' } })
ok(injecao.ok && !/[\r\n]/.test(injecao.dados.cliente.nome), 'quebra de linha no nome some (sem injeção de cabeçalho)')
ok(r({ entradas: Array.from({ length: 100 }, (_, i) => ({ rotulo: `c${i}`, valor: 'x'.repeat(999) })) }).dados.entradas.length === LIMITES.itens, 'no máximo 40 linhas, valor cortado')
ok(r({ pagina: 'https://malicioso.com/x' }).dados.pagina === '', 'página de fora do site descartada')
ok(r({ destinatario: 'alvo@x.com', to: 'alvo@x.com' }).dados.to === undefined, 'destinatário enviado pelo site é ignorado')

// 2. Modelos
const eq = templateSolicitacaoEquipe(v.dados, { logoUrl: 'https://exemplo.app/email/logo-forte-solar.png' })
ok(eq.subject === 'Simulação recebida — Simulação fotovoltaica — Maria Exemplo da Silva', 'assunto da equipe')
ok(eq.html.includes('Natal/RN') && eq.html.includes('3,6 kWp') && eq.html.includes('(84) 99999-0000'), 'equipe vê dados, resultado e telefone')
ok(!eq.html.includes('Valor da conta'), 'campo não preenchido não aparece')
ok(eq.html.includes('12/12/2026') && eq.html.includes('14:05'), 'data/hora de Brasília')
const xss = templateSolicitacaoEquipe({ ...v.dados, mensagem: '<script>alert(1)</script>' })
ok(!xss.html.includes('<script>alert') && xss.html.includes('&lt;script&gt;'), 'HTML do visitante escapado')
const conf = templateConfirmacaoCliente({ nome: 'Maria Exemplo', rotulo: 'Simulação fotovoltaica' })
ok(conf.text.startsWith('Olá, Maria.') && conf.text.includes('Recebemos sua solicitação na Forte Solar.') && conf.text.includes('Energia Inteligente para um futuro melhor.'), 'texto da confirmação conforme pedido')
ok(conf.html.includes('Forte <span'), 'sem logo: nome da marca em texto')
const interna = templateNotificacaoInterna({ titulo: 'Proposta aceita', linhas: [{ rotulo: 'Cliente', valor: 'Ana' }], link: 'https://exemplo.app/p/1' })
ok(interna.html.includes('Proposta aceita') && interna.html.includes('https://exemplo.app/p/1'), 'aviso interno genérico')

// 3. Limitador
let t = 0
const lim = criarLimitador(undefined, () => t)
const k = { ip: '1.1.1.1', email: 'a@x.com' }
ok(lim.verificar(k).ok, '1º envio liberado'); lim.registrar(k)
ok(!lim.verificar(k).ok, 'mesmo IP em menos de 20 s bloqueado')
t += 21000; ok(lim.verificar(k).ok, 'depois de 20 s libera'); lim.registrar(k)
t += 21000; lim.registrar(k); t += 21000
ok(!lim.verificar({ ip: '2.2.2.2', email: 'a@x.com' }).ok, '4º envio do mesmo e-mail na hora bloqueado (outro IP)')
let t2 = 0; const lim2 = criarLimitador(undefined, () => t2)
for (let i = 0; i < 40; i++) lim2.registrar({ ip: `ip${i}`, email: `e${i}@x.com` })
ok(!lim2.verificar({ ip: 'novo', email: 'novo@x.com' }).ok, 'teto global de 40/hora')

// 4. Serviço (envio simulado)
const enviados = []
const falso = async (m) => { enviados.push(m); return { enviado: true } }
delete process.env.ZOHO_TO_EMAIL
ok(destinoEquipe() === DESTINO_PADRAO, 'destino padrão renato@')
process.env.ZOHO_TO_EMAIL = 'nao é email'; ok(destinoEquipe() === DESTINO_PADRAO, 'ZOHO_TO_EMAIL inválido cai no padrão'); delete process.env.ZOHO_TO_EMAIL
const res = await processarSolicitacao(v.dados, { enviar: falso })
ok(res.equipe.enviado && res.cliente.enviado && enviados.length === 2, 'equipe e cliente')
ok(enviados[0].to === DESTINO_PADRAO && enviados[0].replyTo === 'maria@exemplo.com', 'equipe com resposta direta ao cliente')
ok(enviados[1].to === 'maria@exemplo.com', 'confirmação vai ao e-mail informado')
const env3 = []
const r3 = await processarSolicitacao(semEmail.dados, { enviar: async (m) => { env3.push(m); return { enviado: true } } })
ok(r3.equipe.enviado && !r3.cliente.enviado && env3.length === 1 && env3[0].replyTo === null, 'sem e-mail: só a equipe recebe, sem reply-to')
ok(templateSolicitacaoEquipe(semEmail.dados).html.includes('retorne pelo telefone'), 'equipe avisada para retornar por telefone')
const soFalha = []
const r2 = await processarSolicitacao(v.dados, { enviar: async (m) => { soFalha.push(m); throw new Error('HTTP 500') } })
ok(!r2.equipe.enviado && !r2.cliente.enviado && soFalha.length === 1, 'equipe falhou: cliente não recebe promessa')
const n = []; await notificarEquipe({ titulo: 'Teste', linhas: [] }, { enviar: async (m) => { n.push(m); return { enviado: true } } })
ok(n[0].to === DESTINO_PADRAO, 'notificarEquipe vai para a equipe')

// 5. Rota (HTTP real, envio desligado: sem ZEPTOMAIL_TOKEN o mailService não envia)
delete process.env.ZEPTOMAIL_TOKEN
const { default: rotas } = await import('../../routes/site.js')
const app = express(); app.set('trust proxy', true); app.use('/api/site', rotas)
const srv = http.createServer(app); await new Promise((r) => srv.listen(0, r))
const base = `http://127.0.0.1:${srv.address().port}/api/site/solicitacoes`
const post = (corpo, origem = 'https://www.fortesolar.com.br') => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origem ? { Origin: origem } : {}) }, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) })
const pre = await fetch(base, { method: 'OPTIONS', headers: { Origin: 'https://www.fortesolar.com.br', 'Access-Control-Request-Method': 'POST' } })
ok(pre.status === 204 && pre.headers.get('access-control-allow-origin') === 'https://www.fortesolar.com.br' && !pre.headers.get('access-control-allow-credentials'), 'preflight do site, sem credenciais')
ok((await post(FV, 'https://malicioso.com')).status === 403, 'outra origem: 403')
ok((await post(FV, null)).status === 403, 'sem Origin (curl/robô): 403')
ok((await post({ tipo: 'x' })).status === 400, 'dados inválidos: 400')
ok((await post('{ruim')).status === 400, 'JSON quebrado: 400')
ok((await post({ ...FV, mensagem: 'x'.repeat(30000) })).status === 413, 'corpo > 20 KB: 413')
const rob = await post({ ...FV, site_url: 'spam' })
ok(rob.status === 200 && (await rob.json()).ok === true, 'robô recebe 200 e nada é enviado')
const semCanal = await post({ ...FV, iniciado_em: Date.now() - 60000 })
ok(semCanal.status === 502, 'canal não configurado: 502 (site cai no WhatsApp)')
ok((await post({ ...FV, iniciado_em: Date.now() - 60000 })).status === 429, 'mesmo IP logo em seguida: 429')
srv.close()

// Amostras para olhar no navegador
const saida = process.argv[2]
if (saida) {
  fs.mkdirSync(saida, { recursive: true })
  const logo = 'https://projeto-frts-app.vercel.app/email/logo-forte-solar.png'
  fs.writeFileSync(path.join(saida, 'equipe-simulacao.html'), templateSolicitacaoEquipe(v.dados, { logoUrl: logo }).html)
  fs.writeFileSync(path.join(saida, 'equipe-orcamento.html'), templateSolicitacaoEquipe(r({ tipo: 'orcamento', mensagem: 'Galpão com 400 m² de telhado.' }).dados, { logoUrl: logo }).html)
  fs.writeFileSync(path.join(saida, 'equipe-contato.html'), templateSolicitacaoEquipe(r({ tipo: 'contato', entradas: [], resultado: [], mensagem: 'Gostaria de uma visita técnica.' }).dados, { logoUrl: logo }).html)
  fs.writeFileSync(path.join(saida, 'cliente-confirmacao.html'), templateConfirmacaoCliente({ nome: 'Maria Exemplo', rotulo: 'Simulação fotovoltaica' }, { logoUrl: logo }).html)
  fs.writeFileSync(path.join(saida, 'interna.html'), templateNotificacaoInterna({ titulo: 'Proposta aceita pelo cliente', introducao: 'O cliente escolheu a opção 2.', linhas: [{ rotulo: 'Cliente', valor: 'Maria Exemplo' }, { rotulo: 'Valor', valor: 'R$ 18.900,00' }], link: 'https://exemplo.app' }, { logoUrl: logo }).html)
  console.log('amostras em', saida)
}

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
