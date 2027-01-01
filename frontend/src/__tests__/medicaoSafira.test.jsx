import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import MedicaoSafira from '../components/equipamentos/MedicaoSafira'
import FichaAproximada from '../components/equipamentos/FichaAproximada'
import { fichasAproximadas } from '../fv/composicao'

const resp = (corpo, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(corpo) })
const TRAVADO = { modulo: { liberado: false, motivo: 'Falta a medição completa.' }, inversor: { liberado: false, motivo: 'Falta a medição completa.' } }
const servir = (estado) => { global.fetch = vi.fn((url, op = {}) => (op.method ? resp({ ok: true }, 202) : resp({ ok: true, rodando: false, ultima: null, completa: null, fichas: 24, testada: false, custo_previsto: null, liberado: TRAVADO, chave: { ligada: false }, ...estado }))) }
beforeEach(() => { vi.restoreAllMocks() })

describe('Medição de acerto da Safira', () => {
  it('antes de tudo: só o teste pequeno, e a aprovação automática travada', async () => {
    servir({})
    render(<MedicaoSafira />)
    fireEvent.click(await screen.findByText('Testar com 4 fichas'))
    await waitFor(() => expect(JSON.parse(global.fetch.mock.calls.find(([, o]) => o?.method === 'POST')[1].body)).toEqual({ amostra: true }))
    expect(screen.getByRole('checkbox').disabled).toBe(true)
  })

  it('depois do teste mostra o custo antes de ler todas', async () => {
    servir({ testada: true, custo_previsto: 0.48 })
    render(<MedicaoSafira />)
    expect(await screen.findByText(/Custo estimado: R\$\s0,48/)).toBeTruthy()
    expect(screen.getByText('Medir as 24 fichas')).toBeTruthy()
  })

  it('mostra o acerto, o erro com o valor certo e deixa ligar', async () => {
    const m = { status: 'concluida', em: '2027-01-02T12:00:00Z', resumo: { fichas: 24, lidas: 24, valores: 216, acertos: 215, erros: 1, faltaram: 0, erros_silenciosos: 1, acerto_pct: 99.5 },
      casos: [{ fabricante: 'Deye', modelo: 'SUN-75K', url: 'https://x/a.pdf', campos: [{ key: 'n_mppts', label: 'MPPTs', lido: 2, certo: '4', resultado: 'erro' }] }] }
    servir({ testada: true, custo_previsto: 0, ultima: m, completa: m, liberado: { modulo: { liberado: true, motivo: 'ok' }, inversor: { liberado: false, motivo: 'errou' } } })
    render(<MedicaoSafira />)
    expect(await screen.findByText('99,5% de acerto')).toBeTruthy()
    expect(screen.getByText(/li 2, o certo é 4/)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox'))
    await waitFor(() => expect(global.fetch.mock.calls.some(([u, o]) => u === '/api/safira/aprovacao-automatica' && JSON.parse(o.body).ligada === true)).toBe(true))
  })
})

describe('Ficha aproximada', () => {
  it('marca no cadastro na hora; erro do servidor não muda a marca', async () => {
    global.fetch = vi.fn(() => resp({ ok: true, ficha_aproximada: { modelo_da_ficha: 'ZXMR', por: 'x' } }))
    render(<FichaAproximada equipamento={{ _id: 'e1' }} />)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(await screen.findByText(/homologação fica bloqueada/)).toBeTruthy()
    global.fetch = vi.fn(() => resp({ ok: false, erro: 'caiu' }, 500))
    fireEvent.click(screen.getByRole('checkbox'))
    expect(await screen.findByText('caiu')).toBeTruthy()
    expect(screen.getByRole('checkbox').checked).toBe(true)
  })

  it('o projeto lista só os equipamentos escolhidos que têm a marca', () => {
    const cat = { modulos: [{ _id: 'm1', fabricante: 'ZN', modelo: 'A', ficha_aproximada: {} }, { _id: 'm2', fabricante: 'ZN', modelo: 'B', ficha_aproximada: {} }], inversores: [{ _id: 'i1', fabricante: 'D', modelo: 'C' }] }
    expect(fichasAproximadas({ paineis: [{ equipamento_id: 'm1' }, { equipamento_id: 'm1' }], inversores: [{ equipamento_id: 'i1' }] }, cat)).toEqual(['ZN A'])
    expect(fichasAproximadas(null, null)).toEqual([])
  })
})
