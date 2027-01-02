import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ token: 'tok' }) }))
import { EmpresaProvider, useEmpresa } from '../EmpresaContext'

const CHAVE = 'forte_solar_empresa_v1'
function Mostra() {
  const { empresa, carregado } = useEmpresa()
  return <p data-testid="x">{carregado ? 'lido' : 'lendo'}:{empresa.nomeFantasia}:{empresa.dadosBancarios.length}</p>
}
const montar = (config) => {
  global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ sucesso: true, config }) }))
  render(<EmpresaProvider><Mostra /></EmpresaProvider>)
}

describe('contas bancárias e CPF do representante guardados no navegador', () => {
  beforeEach(() => {
    cleanup()
    localStorage.setItem(CHAVE, JSON.stringify({ nomeFantasia: 'Antiga', representanteCpf: 'CPF-SECRETO', dadosBancarios: [{ conta: 'CONTA-SECRETA' }] }))
  })

  it('servidor não manda o campo: a cópia local é apagada', async () => {
    montar({ empresa_config: { nomeFantasia: 'Nova' } })
    await waitFor(() => expect(screen.getByTestId('x').textContent).toBe('lido:Nova:0'))
    expect(localStorage.getItem(CHAVE)).not.toMatch(/CONTA-SECRETA|CPF-SECRETO/)
  })

  it('servidor manda as contas: seguem disponíveis', async () => {
    montar({ empresa_config: { nomeFantasia: 'Nova' }, dados_bancarios: [{ conta: '1' }, { conta: '2' }] })
    await waitFor(() => expect(screen.getByTestId('x').textContent).toBe('lido:Nova:2'))
  })
})
