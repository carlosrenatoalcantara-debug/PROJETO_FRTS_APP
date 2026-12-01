import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * Cabeçalho do projeto: seletor das opções do grupo e aviso quando a opção
 * aberta não é a aceita (Baseline/Gate/Unifilar seguem pela aceita).
 */
const listarOpcoes = vi.fn()
vi.mock('../api/agregadosFvApi', () => ({ listarOpcoes: (...a) => listarOpcoes(...a) }))

import { OpcoesDoGrupo, rotaNaOpcao } from '../paginas/ProjetoFluxoLayout'
import { avisarMudancaDeAceite } from '../eventosAceite'

const O1 = { _id: 'p1', opcao_rotulo: 'Opção 01', proposta_aceite: { aceita: true } }
const O3 = { _id: 'p3', opcao_rotulo: 'Opção 03', proposta_aceite: { aceita: false } }

const montar = (rota = '/fv/projetos/p3/gate') => render(
  <MemoryRouter initialEntries={[rota]}>
    <OpcoesDoGrupo projetoId="p3" grupoId="g1" />
  </MemoryRouter>)

beforeEach(() => vi.clearAllMocks())

describe('OpcoesDoGrupo', () => {
  it('1 · na opção não escolhida, avisa e leva à aceita na MESMA etapa', async () => {
    listarOpcoes.mockResolvedValue({ opcoes: [O1, O3], aceita: O1 })
    montar()
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy())
    expect(screen.getByRole('status').textContent).toMatch(/Opção 03.*não foi a escolhida.*Opção 01/)
    expect(screen.getByText('Ir para a Opção 01').getAttribute('href')).toBe('/fv/projetos/p1/gate')
    expect(screen.getByText('Opção 01 ✓ aceita')).toBeTruthy()
  })

  it('2 · sem aceite, só o seletor; sem aviso', async () => {
    listarOpcoes.mockResolvedValue({ opcoes: [{ ...O1, proposta_aceite: { aceita: false } }, O3], aceita: null })
    montar()
    await waitFor(() => expect(screen.getByText('Opção 03')).toBeTruthy())
    expect(screen.queryByRole('status')).toBe(null)
  })

  it('3 · relê quando o aceite muda', async () => {
    listarOpcoes.mockResolvedValue({ opcoes: [O1, O3], aceita: O1 })
    montar()
    await waitFor(() => expect(listarOpcoes).toHaveBeenCalledTimes(1))
    act(() => avisarMudancaDeAceite())
    await waitFor(() => expect(listarOpcoes).toHaveBeenCalledTimes(2))
  })

  it('4 · rota preserva a etapa; fora do fluxo cai na proposta', () => {
    expect(rotaNaOpcao('/fv/projetos/p3/unifilar', 'p3', 'p1')).toBe('/fv/projetos/p1/unifilar')
    expect(rotaNaOpcao('/outra', 'p3', 'p1')).toBe('/fv/projetos/p1/proposta')
  })
})
