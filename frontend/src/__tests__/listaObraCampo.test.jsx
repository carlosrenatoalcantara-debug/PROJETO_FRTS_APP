import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ListaObraCampo from '../components/campo/ListaObraCampo'

/** Lista da obra no link do instalador (2026-12-08): ajusta, acrescenta, salva e fecha. */
const inicial = { revisao: 1, fechada: null, itens: [
  { id: 'p1', origem: 'projeto', grupo: 'CA', descricao: 'Cabo 6mm² preto', unidade: 'm', qtd_projeto: 25, qtd_real: 25, valor_unitario: null },
] }
const resposta = (lista) => ({ ok: true, status: 200, json: async () => ({ sucesso: true, lista_obra: lista }) })

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('ListaObraCampo', () => {
  it('muda a quantidade, acrescenta item com valor e salva a lista inteira', async () => {
    const fetchMock = vi.fn(async () => resposta({ ...inicial, itens: [{ ...inicial.itens[0], qtd_real: 30 },
      { id: 'a1', origem: 'adicionado', descricao: 'Curva 3/4"', unidade: 'pç', qtd_projeto: null, qtd_real: 1, valor_unitario: 4.9 }] }))
    vi.stubGlobal('fetch', fetchMock)
    render(<ListaObraCampo token="tk" inicial={inicial} />)
    expect(screen.getByText('Previsto: 25 m')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Quantidade usada de Cabo 6mm² preto'), { target: { value: '30' } })
    fireEvent.click(screen.getByText('+ Acrescentar item'))
    fireEvent.change(screen.getByLabelText('Descrição do item'), { target: { value: 'Curva 3/4"' } })
    fireEvent.change(screen.getByLabelText('Quantidade usada de Curva 3/4"'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Valor de Curva 3/4"'), { target: { value: '4,90' } })
    fireEvent.click(screen.getByText('Salvar lista'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, op] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/publico/campo/tk/lista')
    expect(op.method).toBe('PUT')
    expect(JSON.parse(op.body).itens).toEqual([
      { id: 'p1', descricao: 'Cabo 6mm² preto', unidade: 'm', qtd_real: '30', valor_unitario: '' },
      { descricao: 'Curva 3/4"', unidade: 'un', qtd_real: '1', valor_unitario: '4,90' },
    ])
    expect(await screen.findByText(/Salvo/)).toBeTruthy()
    expect(screen.getByText('acrescentado na obra')).toBeTruthy()
  })

  it('fechar: salva, fecha e trava a edição', async () => {
    const fechada = { ...inicial, fechada: { em: '2026-12-08T15:00:00Z', por: 'campo:Zé', hash: 'h' } }
    const fetchMock = vi.fn(async (url) => resposta(url.endsWith('/fechar') ? fechada : inicial))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<ListaObraCampo token="tk" inicial={inicial} />)
    fireEvent.click(screen.getByText('Terminei: fechar lista'))
    expect(await screen.findByText(/Lista fechada em/)).toBeTruthy()
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/api/publico/campo/tk/lista', '/api/publico/campo/tk/lista/fechar'])
    expect(screen.getByLabelText('Quantidade usada de Cabo 6mm² preto').disabled).toBe(true)
    expect(screen.queryByText('Salvar lista')).toBeNull()
  })

  it('erro do servidor aparece', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ erro: 'A lista já foi fechada. Peça à engenharia para reabrir.' }) })))
    render(<ListaObraCampo token="tk" inicial={inicial} />)
    fireEvent.click(screen.getByText('Salvar lista'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/já foi fechada/)
  })
})
