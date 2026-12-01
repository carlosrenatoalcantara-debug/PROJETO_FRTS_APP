import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * Página do cliente (2026-12-01): o PDF do que foi enviado e, no fim, o termo
 * de aceite. Aceitar exige escolher a opção e confirmar a leitura.
 */
vi.mock('react-router-dom', () => ({ useParams: () => ({ token: 'tok1' }) }))
import PropostaFVPublica, { resumoDaOpcao } from '../../pages/PropostaFVPublica'

const O1 = { projeto_ref: 'p1', opcao_rotulo: 'Opção 01', potencia_kwp: 9.2, valor_total_r: 31680,
  topologia: 'micro', modulos: [{ marca: 'Renesola', modelo: 'RS6', quantidade: 16 }] }
const O2 = { projeto_ref: 'p2', opcao_rotulo: 'Opção 02', potencia_kwp: 9.28, valor_total_r: 30000 }
const resposta = (corpo, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 409, json: () => Promise.resolve(corpo) })

let leitura
beforeEach(() => {
  leitura = { sucesso: true, snapshot: { opcoes: [O1, O2], cliente: { nome: 'Rhanna' } }, aceita: null }
  global.fetch = vi.fn((url, init) => (init?.method === 'POST'
    ? resposta({ sucesso: true })
    : resposta(leitura)))
})

describe('PropostaFVPublica', () => {
  it('1 · mostra o PDF do envio (por token) e o termo de aceite no fim', async () => {
    render(<PropostaFVPublica />)
    await waitFor(() => expect(screen.getByTestId('termo-de-aceite')).toBeTruthy())
    expect(screen.getByTestId('pdf-proposta').getAttribute('src')).toBe('/api/publico/proposta-fv/tok1/pdf')
    expect(screen.getByTestId('abrir-pdf').getAttribute('href')).toBe('/api/publico/proposta-fv/tok1/pdf')
    const pdf = screen.getByTestId('pdf-proposta')
    const termo = screen.getByTestId('termo-de-aceite')
    expect(pdf.compareDocumentPosition(termo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('2 · aceitar exige opção e confirmação de leitura; envia a opção escolhida', async () => {
    render(<PropostaFVPublica />)
    await waitFor(() => expect(screen.getByText('Aceitar a proposta')).toBeTruthy())
    const botao = screen.getByText('Aceitar a proposta')
    expect(botao.disabled).toBe(true)
    fireEvent.click(screen.getByDisplayValue('p2'))
    expect(botao.disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/Li a proposta/))
    expect(botao.disabled).toBe(false)
    fireEvent.click(botao)
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/publico/proposta-fv/tok1/aceitar',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ projeto_ref: 'p2' }) })))
  })

  it('3 · envio de uma opção só: já vem escolhida', async () => {
    leitura.snapshot.opcoes = [O1]
    render(<PropostaFVPublica />)
    await waitFor(() => expect(screen.getByDisplayValue('p1').checked).toBe(true))
    expect(screen.queryByDisplayValue('p2')).toBe(null)
  })

  it('4 · já aceita: mostra a escolha, sem botão', async () => {
    leitura.aceita = { projeto_ref: 'p1', opcao_rotulo: 'Opção 01', aceita_em: '2026-12-01T10:00:00Z' }
    render(<PropostaFVPublica />)
    await waitFor(() => expect(screen.getByText(/Proposta aceita/)).toBeTruthy())
    expect(screen.queryByText('Aceitar a proposta')).toBe(null)
  })

  it('5 · erro do servidor no aceite aparece', async () => {
    global.fetch = vi.fn((url, init) => (init?.method === 'POST'
      ? resposta({ erro: 'Esta opção não constava da proposta enviada ao cliente.' }, false)
      : resposta(leitura)))
    render(<PropostaFVPublica />)
    await waitFor(() => expect(screen.getByText('Aceitar a proposta')).toBeTruthy())
    fireEvent.click(screen.getByDisplayValue('p1'))
    fireEvent.click(screen.getByLabelText(/Li a proposta/))
    fireEvent.click(screen.getByText('Aceitar a proposta'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/não constava/))
  })

  it('6 · resumo curto da opção', () => {
    expect(resumoDaOpcao(O1).replace(/ /g, ' '))
      .toBe('9,2 kWp · 16 × Renesola RS6 · Microinversores · R$ 31.680,00')
  })
})
