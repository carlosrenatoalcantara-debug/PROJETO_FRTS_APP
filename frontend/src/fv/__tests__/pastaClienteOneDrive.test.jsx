import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import PastaClienteOneDrive from '../componentes/PastaClienteOneDrive'

const api = vi.hoisted(() => ({ obterPastaClienteHomologacao: vi.fn() }))
vi.mock('../api/agregadosFvApi', () => api)

describe('PastaClienteOneDrive', () => {
  it('mostra o caminho ano › cliente › concessionária › assunto (protocolo)', async () => {
    api.obterPastaClienteHomologacao.mockResolvedValue({ ok: true, faltando: [], solicitacao: 'Homologação (2600000001)',
      concessionaria: 'Cosern', caminho_cliente: '2026/Fulano - 11144477735', caminho_projeto: '2026/Fulano - 11144477735/Casa',
      caminho_solicitacao: '2026/Fulano - 11144477735/Casa/Cosern/Homologação (2600000001)' })
    render(<PastaClienteOneDrive projetoId="p1" />)
    expect(await screen.findByText('2026 › Fulano - 11144477735 › Casa › Cosern › Homologação (2600000001)')).toBeTruthy()
  })
  it('sem CPF/CNPJ avisa o que falta e não oferece criar', async () => {
    api.obterPastaClienteHomologacao.mockResolvedValue({ ok: false, faltando: ['cpf_cnpj'] })
    render(<PastaClienteOneDrive projetoId="p1" />)
    expect(await screen.findByText(/faltam CPF\/CNPJ/)).toBeTruthy()
    expect(screen.queryByText('Criar pastas')).toBeNull()
  })
})
