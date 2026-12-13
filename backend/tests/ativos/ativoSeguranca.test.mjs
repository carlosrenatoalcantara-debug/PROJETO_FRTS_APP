import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  descriptografar,
  estaCriptografado,
  protegerSenhaWifi,
  sanitizarAtivo,
  sanitizarCamposEtiqueta,
} from '../../src/services/ativoSeguranca.js'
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

test('resposta de OCR omite a senha e informa somente se foi reconhecida', () => {
  const campos = sanitizarCamposEtiqueta({ numero_serie: 'fixture-serial', wifi_senha: 'fixture-secret-never-real' })
  assert.equal(Object.hasOwn(campos, 'wifi_senha'), false)
  assert.equal(campos.wifi_senha_definida, true)
  assert.equal(JSON.stringify(campos).includes('fixture-secret-never-real'), false)
})

test('rotas gerais aplicam cifragem e sanitização; modelo protege todo save', async () => {
  const controller = await readFile(new URL('../../src/controllers/ativosController.js', import.meta.url), 'utf8')
  const model = await readFile(new URL('../../src/models/AtivoEquipamento.js', import.meta.url), 'utf8')
  const server = await readFile(new URL('../../src/server.js', import.meta.url), 'utf8')

  assert.match(controller, /itens:\s*itens\.map\(sanitizarAtivo\)/)
  assert.match(controller, /item:\s*sanitizarAtivo\(ativo\)/)
  assert.match(controller, /campos:\s*sanitizarCamposEtiqueta\(r\.campos\)/)
  assert.match(controller, /protegerSenhaWifi\(doc\.conectividade\.senha_wifi,\s*doc\._id\)/)
  assert.match(controller, /protegerSenhaWifi\(senhaRecebida,\s*ativo\._id\)/)
  assert.match(model, /AtivoEquipamentoSchema\.pre\('save',[\s\S]*?protegerSenhaWifi\(valor,\s*this\._id\)/)
})

test('escopo de tenant sempre usa a organização autenticada e falha sem tenant', () => {
  const filtro = aplicarEscopo({ _id: 'fixture-asset', empresa_id: 'tenant-b' }, { auth: { empresa_id: 'tenant-a' } })
  assert.equal(filtro.empresa_id, 'tenant-a')
  assert.throws(() => aplicarEscopo({ _id: 'fixture-asset' }, { auth: {} }), ErroTenantAusente)
})
