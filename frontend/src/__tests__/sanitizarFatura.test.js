import { describe, it, expect } from 'vitest'
import { sanitizarTextoFatura, acharSobras } from '../../../backend/src/dominio/fatura/sanitizarFatura.js'
import { extrairDadosDoTexto } from '../../../backend/src/dominio/fatura/textoFatura.js'
import { FATURA_COSERN_A4_VERDE as F } from '../../../backend/src/dominio/fatura/__fixtures__/faturasSinteticas.js'

describe('sanitizarTextoFatura (LGPD)', () => {
  const r = sanitizarTextoFatura(F)

  it('remove nome, endereço, CEP, documento, UC, medidor, chave e nota', () => {
    for (const s of ['EMPRESA FICTICIA', 'RUA DOS TESTES', 'FICTICIO/AREA', '59000-000', '12.345', '7.654.321', '1111222233', '1234 5678', '123456789 -']) {
      expect(r.texto).not.toContain(s)
    }
  })
  it('mantém distribuidora, cidade/UF, classe e números do leitor', () => {
    expect(r.texto).toContain('COMPANHIA ENERGÉTICA DO RIO GRANDE DO NORTE')
    expect(r.texto).toContain('CIDADE TESTE RN')
    expect(r.texto).toContain('A4 Horo-sazonal Verde')
  })
  it('não deixa sobras e o leitor extrai os mesmos números', () => {
    expect(r.sobras).toEqual([])
    const antes = extrairDadosDoTexto(F)
    const depois = extrairDadosDoTexto(r.texto)
    expect(depois.consumoKwh).toBe(antes.consumoKwh)
    expect(depois.demandaContratadaKw).toBe(antes.demandaContratadaKw)
    expect(depois.grupoA.demandaRealKw).toBe(antes.grupoA.demandaRealKw)
    expect(depois.estado).toBe(antes.estado)
  })
  it('detecta sobra (e-mail e identificador longo) sem devolver o valor', () => {
    const s = acharSobras('contato fulano@x.com\nprotocolo 98765432101234')
    expect(s.map((x) => x.tipo).sort()).toEqual(['email', 'identificador'])
    expect(JSON.stringify(s)).not.toContain('fulano')
  })
  it('opção valores zera kWh e R$ (pessoa física)', () => {
    const v = sanitizarTextoFatura(F, { valores: true })
    expect(v.texto).not.toContain('20.500,00')
    expect(v.texto).toContain('COMPANHIA ENERGÉTICA')
  })
})
