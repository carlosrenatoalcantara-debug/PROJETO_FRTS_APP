import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const salvar = vi.hoisted(() => vi.fn())
vi.mock('../utils/pastaClienteOneDrive', () => ({ salvarNaPastaDoCliente: salvar }))
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: 'p1' }) }))
vi.mock('../providers/ContratoProvider', () => ({ useContrato: () => ({ liberadaPara: () => true, motivoDe: () => null }) }))
vi.mock('../../components/equipamentos/BotaoSafira', () => ({ default: () => null }))
const estado = vi.hoisted(() => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }))
vi.mock('../providers/UnifilarProvider', () => ({
  useUnifilar: () => ({ svg: estado.svg, origem: null, proveniencia: null, lacunas: [], especificacoes: null, impedimento: null,
    snapshot: null, temSnapshot: false, carregando: false, erro: null, gerar: vi.fn() }),
}))
import EtapaUnifilar from '../paginas/etapas/EtapaUnifilar'

describe('Unifilar › Salvar na pasta do cliente', () => {
  it('grava o SVG exibido e mostra onde salvou', async () => {
    salvar.mockResolvedValue('2026/Fulano - 11144477735/Unifilar.svg')
    render(<EtapaUnifilar />)
    fireEvent.click(await screen.findByText('Salvar na pasta do cliente'))
    await waitFor(() => expect(salvar).toHaveBeenCalledWith('p1', 'Unifilar.svg', expect.any(Blob)))
    expect(await screen.findByText(/Salvo em 2026\/Fulano - 11144477735\/Unifilar\.svg/)).toBeTruthy()
  })
  it('sem SVG não oferece o botão', () => {
    estado.svg = null
    render(<EtapaUnifilar />)
    expect(screen.queryByText('Salvar na pasta do cliente')).toBeNull()
  })
})
