import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Baterias from '../pages/Baterias'
import Safira from '../pages/Safira'

/** Baterias (2027-01-01): mesmos campos da Safira, nomes antigos lidos, cadastro por ficha. */
const ANTIGA = { _id: 'b1', tipo: 'bateria', fabricante: 'Dyness', modelo: 'DL5.0C', especificacoes: { capacidade_kwh: 5.12, voltagem: 51.2, tipo_quimica: 'LiFePO4', poder_ciclos: 6000, corrente_max: 100 } }
const NOVA = { _id: 'b2', tipo: 'bateria', fabricante: 'Enolt', modelo: 'W5-E6', especificacoes: { capacidade_kwh: 5.12, tensao_nominal_v: 51.2, corrente_descarga_max_a: 100 } }
const resp = (corpo, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(corpo) })
const abrir = (rota = '/equipamentos/baterias') => render(<MemoryRouter initialEntries={[rota]}><Baterias /></MemoryRouter>)

beforeEach(() => {
  vi.restoreAllMocks()
  global.fetch = vi.fn((url, op = {}) => (op.method ? resp({ ok: true }) : resp({ equipamentos: [ANTIGA, NOVA] })))
})

describe('Baterias', () => {
  it('mostra cadastro antigo e novo com os mesmos dados', async () => {
    abrir()
    expect(await screen.findByText('Dyness — DL5.0C')).toBeTruthy()
    expect(screen.getAllByText('51,2 V')).toHaveLength(2)
    expect(screen.getByText('6.000 ciclos')).toBeTruthy()
    fireEvent.click(screen.getAllByTitle('Ver todos os dados')[0])
    expect(screen.getByText('Cadastro antigo')).toBeTruthy()
  })

  it('?editar=id abre a edição; salvar troca o nome antigo pelo novo e mantém o resto', async () => {
    abrir('/equipamentos/baterias?editar=b1')
    expect(await screen.findByText('Editar Bateria')).toBeTruthy()
    const campo = document.getElementById('campo-bateria-tensao_nominal_v')
    expect(campo.value).toBe('51.2')
    fireEvent.change(campo, { target: { value: '48' } })
    fireEvent.click(screen.getByText('Salvar'))
    await waitFor(() => {
      const put = global.fetch.mock.calls.find(([, o]) => o?.method === 'PUT')
      expect(put[0]).toBe('/api/equipamentos/b1')
      const e = JSON.parse(put[1].body).especificacoes
      expect(e.tensao_nominal_v).toBe(48)
      expect('voltagem' in e).toBe(false)
      expect(e.capacidade_kwh).toBe(5.12)
      expect(e.corrente_max).toBe(100)
    })
  })

  it('cadastrar por ficha leva à Safira com "Bateria" já escolhida', async () => {
    abrir()
    const href = (await screen.findByText(/Cadastrar por ficha/, { selector: 'a' })).getAttribute('href')
    expect(href).toBe('/equipamentos/safira?ficha=bateria')
    global.fetch = vi.fn((url) => resp(url.includes('/propostas') ? { ok: true, propostas: [] } : { ok: true, rodando: false }))
    const { container } = render(<MemoryRouter initialEntries={[href]}><Safira /></MemoryRouter>)
    await waitFor(() => expect([...container.querySelectorAll('select')].some((s) => s.value === 'bateria')).toBe(true))
  })
})
