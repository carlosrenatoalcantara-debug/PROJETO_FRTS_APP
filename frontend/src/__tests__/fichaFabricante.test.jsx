import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import EdicaoInversor from '../components/equipamentos/EdicaoInversor'
import { compararComFicha, aplicarFicha, mesmoValor, SITUACAO } from '../components/equipamentos/fichaFabricante'

/** Pedido de 2026-11-29: "Completar" do micro busca os dados na ficha do fabricante (AE). */
const MICRO = {
  _id: 'm1', tipo: 'inversor', fabricante: 'Fabricante X', modelo: 'MIC-2000',
  fonte_dados: { potencia_kw: { fonte: 'manual', confianca: 100 } },
  especificacoes: { potencia_kw: 2.0, subtipo: 'microinversor', tipo_topologia: 'MICRO', corrente_isc_max: 20 },
}
const FICHA = { potencia_kw: 2.0, corrente_isc_max: 25, entradas: 4, modulos_por_entrada: 1, eficiencia_maxima: 140 }
const resposta = (corpo, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(corpo) })

beforeEach(() => { global.fetch = vi.fn() })

describe('comparação com a ficha', () => {
  const linhas = compararComFicha('inversor', MICRO.especificacoes, FICHA, { micro: true })
  const por = (k) => linhas.find((l) => l.campo.key === k)

  it('classifica novo / confere / diverge e descarta valor fora da faixa física', () => {
    expect(por('entradas').situacao).toBe(SITUACAO.NOVO)
    expect(por('potencia_kw').situacao).toBe(SITUACAO.CONFERE)
    expect(por('corrente_isc_max').situacao).toBe(SITUACAO.DIVERGE)
    expect(por('eficiencia_maxima')).toBeUndefined()
  })

  it('novo vem marcado, divergência desmarcada', () => {
    expect(por('entradas').marcado).toBe(true)
    expect(por('corrente_isc_max').marcado).toBe(false)
  })

  it('aplica só o marcado e devolve só a proveniência nova', () => {
    const r = aplicarFicha(MICRO.especificacoes, linhas, { url: null, modelo: 'MIC-2000', em: '2026-11-29T00:00:00.000Z' })
    expect(r.especificacoes.entradas).toBe(4)
    expect(r.especificacoes.corrente_isc_max).toBe(20)
    expect(Object.keys(r.fonte).sort()).toEqual(['entradas', 'modulos_por_entrada'])
    expect(r.fonte.entradas).toMatchObject({ fonte: 'ficha_fabricante', modelo_datasheet: 'MIC-2000' })
  })

  it('tolerância numérica pequena e texto sem caixa', () => {
    expect(mesmoValor(97.5, '97.52')).toBe(true)
    expect(mesmoValor(20, 25)).toBe(false)
    expect(mesmoValor('220 V', '220 v')).toBe(true)
  })
})

describe('modal Editar Inversor', () => {
  it('sem ficha guardada: pede o PDF; com a ficha, aplica e o Salvar envia só a proveniência nova', async () => {
    fetch
      .mockReturnValueOnce(resposta({ ok: false, codigo: 'SEM_FICHA', erro: 'Anexe o PDF da ficha.' }, 422))
      .mockReturnValueOnce(resposta({
        ok: true, origem: 'pdf_enviado', url: null, variantes: ['MIC-2000'], modelo_ficha: 'MIC-2000', especificacoes: FICHA,
      }))
      .mockReturnValueOnce(resposta({ _id: 'm1' }))
    const onSalvar = vi.fn()
    render(<EdicaoInversor inversor={MICRO} onClose={() => {}} onSalvar={onSalvar} />)

    fireEvent.click(screen.getByRole('button', { name: /Buscar na ficha do fabricante/ }))
    expect(await screen.findByText('Anexe o PDF da ficha.')).toBeTruthy()
    expect(fetch.mock.calls[0][0]).toBe('/api/equipamentos/m1/ficha')

    const pdf = new File(['%PDF-1.7'], 'ficha.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByLabelText('PDF da ficha técnica'), { target: { files: [pdf] } })
    fireEvent.click(screen.getByRole('button', { name: 'Ler ficha' }))
    expect(await screen.findByLabelText(/Aceitar Nº de entradas/)).toBeTruthy()
    expect(fetch.mock.calls[1][1].body.get('pdf')).toBeTruthy()
    expect(screen.getByLabelText(/Aceitar Corrente ISC/).checked).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /Aplicar 2 ao formulário/ }))
    expect(screen.getByRole('status').textContent).toMatch(/2 campo/)
    expect(fetch).toHaveBeenCalledTimes(2) // aplicar não grava

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(onSalvar).toHaveBeenCalled())
    const corpo = JSON.parse(fetch.mock.calls[2][1].body)
    expect(corpo.especificacoes.entradas).toBe(4)
    expect(corpo.especificacoes.corrente_isc_max).toBe(20)
    expect(Object.keys(corpo.fonte_dados).sort()).toEqual(['entradas', 'modulos_por_entrada'])
  })

  it('ficha de família ambígua: operador escolhe a variante', async () => {
    fetch
      .mockReturnValueOnce(resposta({ ok: true, origem: 'datasheet_do_catalogo', variantes: ['MIC-1600', 'MIC-2000X'], especificacoes: null, motivo: 'Escolha qual é.' }))
      .mockReturnValueOnce(resposta({ ok: true, origem: 'datasheet_do_catalogo', variantes: ['MIC-1600', 'MIC-2000X'], modelo_ficha: 'MIC-2000X', especificacoes: FICHA }))
    render(<EdicaoInversor inversor={MICRO} onClose={() => {}} onSalvar={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Buscar na ficha do fabricante/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'MIC-2000X' }))
    await screen.findByLabelText(/Aceitar Nº de entradas/)
    expect(fetch.mock.calls[1][1].body.get('variante')).toBe('MIC-2000X')
  })

  it('sem nada da ficha aplicado, o Salvar não envia fonte_dados', async () => {
    fetch.mockReturnValueOnce(resposta({ _id: 'm1' }))
    const onSalvar = vi.fn()
    render(<EdicaoInversor inversor={MICRO} onClose={() => {}} onSalvar={onSalvar} />)
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(onSalvar).toHaveBeenCalled())
    expect('fonte_dados' in JSON.parse(fetch.mock.calls[0][1].body)).toBe(false)
  })
})
