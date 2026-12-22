/** pontoConfirmado.check.js — foto só com o local confirmado. Dados FICTÍCIOS. */
import { pontoDaFoto, carimbarPonto, pontoValido, distanciaM, localExigido, pendenciaDoLocal, LOCAL_OBRIGATORIO_DESDE } from '../projeto/pontoConfirmado.js'
import { localizacaoDoGrupo } from '../necessidade/index.js'
import { fotoDoLocal } from '../../services/fotoDoLocalService.js'
import { chavesGoogleMaps } from '../../services/chaveGoogleMapsService.js'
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
ok(pontoDaFoto({ ...gravado, latitude: -6 }) === null, 'coordenada mudou longe: sem foto')
ok(pontoDaFoto({ ...gravado, latitude: -5.001 })?.latitude === -5, 'coordenada a ~110 m: confirmação vale (foto no ponto confirmado)')
ok(Math.abs(distanciaM(-5, -35, -5.0027, -35) - 300) < 5, 'distância: 0,0027° de latitude ≈ 300 m')
ok(pontoValido({ ...gravado, latitude: -5.0025 }) !== null && pontoValido({ ...gravado, latitude: -5.003 }) === null, 'tolerância de 300 m')
ok(pontoDaFoto({ ...gravado, ponto_confirmado: { ...c, zoom: 3 } }).zoom === 16, 'zoom limitado')
ok(carimbarPonto({ antes: gravado, depois: { ...gravado, irradiancia_kwh_kwp_dia: 5 }, por: 'outro' }) === c, 'salvar outra coisa mantém o carimbo')
ok(carimbarPonto({ antes: gravado, depois: { ...gravado, endereco_completo: 'Rua A, 10' } }) === c, 'corrigir o endereço sem mover o ponto mantém a confirmação')
ok(carimbarPonto({ antes: gravado, depois: { ...gravado, endereco_completo: 'Rua A, 10', latitude: -5.002 } }) === c, 'endereço novo a ~220 m: mantém')
ok(carimbarPonto({ antes: gravado, depois: { ...gravado, endereco_completo: 'Rua B, 2', latitude: -5.01 } }) === null, 'endereço novo a ~1 km: derruba')
ok(carimbarPonto({ antes: { ...gravado, endereco_completo: null }, depois: { ...gravado } }) === c, 'preencher endereço vazio não derruba')
ok(c.precisao === 'exato', 'sem precisão informada: exato')
const aprox = carimbarPonto({ antes: loc, depois: { ...loc, ponto_confirmado: { ...p, zoom: 13, precisao: 'aproximado' } }, por: 'op', agora })
ok(aprox.precisao === 'aproximado' && pontoValido({ ...loc, ponto_confirmado: aprox }) !== null, 'aproximado atende a regra')
ok(pontoDaFoto({ ...loc, ponto_confirmado: aprox }) === null, 'aproximado não põe foto no PDF')
ok(carimbarPonto({ antes: { ...loc, ponto_confirmado: aprox }, depois: { ...loc, ponto_confirmado: { ...p, zoom: 13, precisao: 'exato' } }, agora: new Date('2026-12-21') }).precisao === 'exato',
  'aproximado → exato no mesmo ponto é nova confirmação')
ok(pontoValido({ ...loc, ponto_confirmado: { ...c, precisao: undefined } }).precisao === 'exato', 'ponto gravado antes de 22/12 vale como exato')
// Obrigatoriedade (opção A): só projetos criados a partir do corte.
const antigo = { createdAt: new Date(LOCAL_OBRIGATORIO_DESDE.getTime() - 1), localizacao: loc }
const novo = { createdAt: LOCAL_OBRIGATORIO_DESDE, localizacao: loc }
ok(!localExigido(antigo) && localExigido(novo) && !localExigido({}), 'corte por data de criação')
ok(pendenciaDoLocal({ base: antigo }) === null, 'projeto antigo sem ponto: não bloqueia')
ok(pendenciaDoLocal({ base: novo })?.codigo === 'LOCAL_NAO_CONFIRMADO', 'projeto novo sem ponto: bloqueia')
ok(pendenciaDoLocal({ base: { ...novo, localizacao: { ...loc, ponto_confirmado: aprox } } }) === null, 'projeto novo com ponto aproximado: libera')
ok(pendenciaDoLocal({ base: novo, projetos: [{ localizacao: gravado }] }) === null, 'basta uma opção do grupo com o local')
ok(carimbarPonto({ antes: gravado, depois: { ...gravado, ponto_confirmado: null } }) === null, 'tirar a foto')
ok(localizacaoDoGrupo(gravado).ponto_confirmado === c && localizacaoDoGrupo({ ...loc, ponto_confirmado: null }).ponto_confirmado === null,
  'vale para as outras opções, inclusive ao tirar')
const doc = new ProjetoFV({ nome: 'x', localizacao: gravado })
ok(doc.toObject().localizacao.ponto_confirmado.zoom === 20, 'o modelo guarda o ponto')
ok(new ProjetoFV({ nome: 'x', localizacao: loc }).toObject().localizacao.ponto_confirmado === null, 'projeto antigo: null')
ok(new ProjetoFV({ nome: 'x', localizacao: { ...loc, ponto_confirmado: aprox } }).toObject().localizacao.ponto_confirmado.precisao === 'aproximado', 'o modelo guarda a precisão')

// Serviço da foto, sem rede.
const aviso = console.warn; const avisos = []; console.warn = (...a) => avisos.push(a.join(' '))
const resp = (tipo, extra = {}, status = 200) => async (u) => { resp.url = String(u); return new Response(new Uint8Array([1, 2]), { status, headers: { 'content-type': tipo, ...extra } }) }
const ver = async (pt, o) => fotoDoLocal(pt, o)
ok((await ver(p, { chaves: [] })).situacao === 'sem_chave', 'sem chave: sem foto')
ok((await ver(null, { chaves: ['K'] })).situacao === 'sem_ponto', 'sem ponto: nem consulta')
const boa = await ver(p, { chaves: ['K'], buscar: resp('image/jpeg') })
ok(boa.imagem?.length === 2 && boa.situacao === 'ok' && /zoom=20/.test(resp.url), 'imagem devolvida')
ok((await ver(p, { chaves: ['K'], buscar: resp('image/jpeg', { 'x-staticmap-api-warning': 'x' }) })).imagem === null, 'imagem com aviso é recusada')
ok((await ver(p, { chaves: ['K'], buscar: resp('text/plain', {}, 403) })).situacao === 'recusada', 'chave recusada: sem foto')
const segunda = await ver(p, { chaves: ['RUIM', 'BOA'], buscar: async (u) => (String(u).includes('RUIM') ? resp('text/plain', {}, 403) : resp('image/jpeg'))(u) })
ok(segunda.situacao === 'ok', 'chave recusada: tenta a próxima')
ok((await ver(p, { chaves: ['SEGREDO'], buscar: async (u) => { throw new Error(String(u)) } })).situacao === 'sem_resposta', 'rede fora: sem foto')
const ch = (env, cfg) => chavesGoogleMaps({ empresa_id: 'e1', env, dasConfiguracoes: async () => cfg })
ok((await ch({ GOOGLE_MAPS_STATIC_KEY: 'A' }, 'B')).join() === 'A,B', 'servidor primeiro, Configurações depois')
ok((await ch({}, 'B')).join() === 'B' && (await ch({ GOOGLE_MAPS_API_KEY: 'B' }, 'B')).join() === 'B', 'só Configurações; sem repetir')
ok((await chavesGoogleMaps({ env: {} })).length === 0, 'sem empresa: não lê chave de ninguém')
ok((await ch({ GOOGLEMAP_API_KEY: 'R' }, null)).join() === 'R', 'nome usado no Railway (GOOGLEMAP_API_KEY) também vale')
// Caminho real das Configurações: decifra a chave de quem é da empresa.
const { default: User } = await import('../../models/User.js')
const { ApiKey } = await import('../../models/ApiKey.js')
const { default: EncryptionService } = await import('../../security/encryption.js')
process.env.ENCRYPTION_KEY = 'ab'.repeat(32)
let filtroUsuarios, filtroChave
User.find = (f) => { filtroUsuarios = f; return { select: () => ({ lean: async () => [{ _id: 'u1' }] }) } }
ApiKey.findOne = (f) => { filtroChave = f; return { sort: () => ({ lean: async () => ({ userId: 'u1', encrypted: new EncryptionService().encrypt('DA-TELA', 'u1') }) }) } }
ok((await chavesGoogleMaps({ empresa_id: 'e1', env: {} })).join() === 'DA-TELA', 'chave das Configurações é decifrada')
ok(filtroUsuarios.empresa_id === 'e1' && filtroChave.userId.$in.join() === 'u1' && filtroChave.isActive === true, 'só da própria empresa, e ativa')
ApiKey.findOne = () => { throw new Error('banco fora') }
ok((await chavesGoogleMaps({ empresa_id: 'e1', env: {} })).length === 0, 'falha ao ler: segue sem chave')
console.warn = aviso
ok(!avisos.join().includes('SEGREDO'), 'chave nunca vai para o log')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
