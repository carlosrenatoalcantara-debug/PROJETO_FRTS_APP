import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  descriptografar,
  estaCriptografado,
  protegerSenhaWifi,
  sanitizarAtivo,
} from '../../src/services/ativoSeguranca.js'
import { scanEtiqueta } from '../../src/controllers/ativosController.js'
import { aplicarEscopo, ErroTenantAusente } from '../../src/dominio/tenancy/index.js'

process.env.ENCRYPTION_KEY = 'a'.repeat(64)

test('senha Wi-Fi é cifrada e proteção de gravação é idempotente', () => {
  const idAtivo = 'fixture-asset-id'
  const textoSintetico = 'fixture-secret-never-real'
  const cifrada = protegerSenhaWifi(textoSintetico, idAtivo)

  assert.equal(estaCriptografado(cifrada), true)
  assert.equal(descriptografar(cifrada, idAtivo), textoSintetico)
  assert.equal(protegerSenhaWifi(cifrada, idAtivo), cifrada)
  assert.equal(protegerSenhaWifi('', idAtivo), null)
})

test('serialização de ativo omite segredo legado ou cifrado sem mutar o original', () => {
  for (const senha of ['fixture-legacy-secret', protegerSenhaWifi('fixture-secret-never-real', 'asset-2')]) {
    const ativo = { conectividade: { wifi_ssid: 'fixture-network', senha_wifi: senha } }
    const serializado = sanitizarAtivo(ativo)

    assert.equal(Object.hasOwn(serializado.conectividade, 'senha_wifi'), false)
    assert.equal(serializado.conectividade.senha_definida, true)
    assert.equal(JSON.stringify(serializado).includes(senha), false)
    assert.equal(ativo.conectividade.senha_wifi, senha)
  }
})

test('leitura da etiqueta devolve a senha a quem a enviou, sem o texto bruto', async () => {
  const req = { body: { texto: 'S/N: FIXTURE123456\nSSID: fixture-net\nPassword: fixture-pass' } }
  let resposta
  const res = { status() { return this }, json(v) { resposta = v } }
  await scanEtiqueta(req, res)
  assert.equal(resposta.campos.wifi_senha, 'fixture-pass')
  assert.equal(Object.hasOwn(resposta, 'texto_bruto'), false)
})

test('rotas gerais aplicam cifragem e sanitização; modelo protege todo save', async () => {
  const controller = await readFile(new URL('../../src/controllers/ativosController.js', import.meta.url), 'utf8')
  const model = await readFile(new URL('../../src/models/AtivoEquipamento.js', import.meta.url), 'utf8')
  const server = await readFile(new URL('../../src/server.js', import.meta.url), 'utf8')

  assert.match(controller, /itens:\s*itens\.map\(sanitizarAtivo\)/)
  assert.match(controller, /item:\s*sanitizarAtivo\(ativo\)/)
  assert.match(controller, /protegerSenhaWifi\(doc\.conectividade\.senha_wifi,\s*doc\._id\)/)
  assert.match(controller, /protegerSenhaWifi\(senhaRecebida,\s*ativo\._id\)/)
  assert.match(model, /AtivoEquipamentoSchema\.pre\('save',[\s\S]*?protegerSenhaWifi\(valor,\s*this\._id\)/)
})

test('escopo de tenant sempre usa a organização autenticada e falha sem tenant', () => {
  const filtro = aplicarEscopo({ _id: 'fixture-asset', empresa_id: 'tenant-b' }, { auth: { empresa_id: 'tenant-a' } })
  assert.equal(filtro.empresa_id, 'tenant-a')
  assert.throws(() => aplicarEscopo({ _id: 'fixture-asset' }, { auth: {} }), ErroTenantAusente)
})
