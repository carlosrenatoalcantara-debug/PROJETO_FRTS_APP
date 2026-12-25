import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

// Arquivo próprio: o serviço de cifra guarda a chave em memória, então o caso
// "sem ENCRYPTION_KEY" só é real num processo que começa sem ela.
delete process.env.ENCRYPTION_KEY
const { AtivoEquipamento } = await import('../../src/models/AtivoEquipamento.js')
const { descriptografar } = await import('../../src/services/ativoSeguranca.js')

test('senha antiga em claro sem ENCRYPTION_KEY não impede salvar; senha nova é recusada', async () => {
  const mongod = await MongoMemoryServer.create()
  try {
    await mongoose.connect(mongod.getUri(), { autoIndex: false })
    const _id = new mongoose.Types.ObjectId()
    await AtivoEquipamento.collection.insertOne({
      _id, empresa_id: new mongoose.Types.ObjectId(), projeto_id: new mongoose.Types.ObjectId(),
      tipo: 'inversor', conectividade: { senha_wifi: 'fixture-legado' },
    })
    const gravada = async () => (await AtivoEquipamento.collection.findOne({ _id })).conectividade.senha_wifi

    const semChave = await AtivoEquipamento.findById(_id)
    semChave.observacoes = 'medição'
    await semChave.save()
    assert.equal(await gravada(), 'fixture-legado')
    semChave.conectividade.senha_wifi = 'fixture-nova'
    await assert.rejects(semChave.save(), /ENCRYPTION_KEY/)
    assert.equal(await gravada(), 'fixture-legado')

    process.env.ENCRYPTION_KEY = 'a'.repeat(64)
    const comChave = await AtivoEquipamento.findById(_id)
    comChave.observacoes = 'outra'
    await comChave.save()
    assert.equal(descriptografar(await gravada(), _id), 'fixture-legado')
  } finally {
    await mongoose.disconnect()
    await mongod.stop()
  }
})
