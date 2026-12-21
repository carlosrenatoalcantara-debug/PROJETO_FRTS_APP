/** pontoConfirmado.check.js — foto só com o local confirmado. Dados FICTÍCIOS. */
import { pontoDaFoto, carimbarPonto } from '../projeto/pontoConfirmado.js'
import { localizacaoDoGrupo } from '../necessidade/index.js'
import { fotoDoLocal } from '../../services/fotoDoLocalService.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const loc = { endereco_completo: 'Rua A, 1', latitude: -5, longitude: -35 }
const p = { latitude: -5, longitude: -35, zoom: 20 }
const agora = new Date('2026-12-20')

ok(pontoDaFoto(loc) === null, 'sem confirmação: sem foto')
ok(pontoDaFoto({ ...loc, ponto_confirmado: p }) === null, 'ponto sem carimbo do servidor não vale')
const c = carimbarPonto({ antes: loc, depois: { ...loc, ponto_confirmado: { ...p, confirmado_por: 'forjado', confirmado_em: '2000' } }, por: 'op@exemplo', agora })
ok(c.confirmado_por === 'op@exemplo' && c.confirmado_em === agora, 'quem e quando vêm do servidor')
const gravado = { ...loc, ponto_confirmado: c }
ok(pontoDaFoto(gravado)?.zoom === 20, 'confirmado: tem foto')
ok(pontoDaFoto({ ...gravado, latitude: -6 }) === null, 'coordenada mudou: sem foto')
ok(pontoDaFoto({ ...gravado, ponto_confirmado: { ...c, zoom: 3 } }).zoom === 16, 'zoom limitado')
ok(carimbarPonto({ antes: gravado, depois: { ...gravado, irradiancia_kwh_kwp_dia: 5 }, por: 'outro' }) === c, 'salvar outra coisa mantém o carimbo')
ok(carimbarPonto({ antes: gravado, depois: { ...gravado, endereco_completo: 'Rua B, 2' } }) === null, 'endereço trocado derruba a confirmação')
ok(carimbarPonto({ antes: { ...gravado, endereco_completo: null }, depois: { ...gravado } }) === c, 'preencher endereço vazio não derruba')
ok(carimbarPonto({ antes: gravado, depois: { ...gravado, ponto_confirmado: null } }) === null, 'tirar a foto')
ok(localizacaoDoGrupo(gravado).ponto_confirmado === c && localizacaoDoGrupo({ ...loc, ponto_confirmado: null }).ponto_confirmado === null,
  'vale para as outras opções, inclusive ao tirar')
const doc = new ProjetoFV({ nome: 'x', localizacao: gravado })
ok(doc.toObject().localizacao.ponto_confirmado.zoom === 20, 'o modelo guarda o ponto')
ok(new ProjetoFV({ nome: 'x', localizacao: loc }).toObject().localizacao.ponto_confirmado === null, 'projeto antigo: null')

// Serviço da foto, sem rede.
const aviso = console.warn; const avisos = []; console.warn = (...a) => avisos.push(a.join(' '))
const resp = (tipo, extra = {}, status = 200) => async (u) => { resp.url = String(u); return new Response(new Uint8Array([1, 2]), { status, headers: { 'content-type': tipo, ...extra } }) }
ok(await fotoDoLocal(p, { chave: '' }) === null, 'sem chave: sem foto')
ok(await fotoDoLocal(null, { chave: 'K' }) === null, 'sem ponto: nem consulta')
ok((await fotoDoLocal(p, { chave: 'K', buscar: resp('image/jpeg') }))?.length === 2 && /zoom=20/.test(resp.url), 'imagem devolvida')
ok(await fotoDoLocal(p, { chave: 'K', buscar: resp('image/jpeg', { 'x-staticmap-api-warning': 'x' }) }) === null, 'imagem com aviso é recusada')
ok(await fotoDoLocal(p, { chave: 'K', buscar: resp('text/plain', {}, 403) }) === null, 'chave recusada: sem foto')
ok(await fotoDoLocal(p, { chave: 'SEGREDO', buscar: async (u) => { throw new Error(String(u)) } }) === null, 'rede fora: sem foto')
console.warn = aviso
ok(!avisos.join().includes('SEGREDO'), 'chave nunca vai para o log')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
