import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { camposNumericos, classificarCampos, errosDeCampos, obterCamposEditaveis } from '@fortesolar/fv-shared/ai/campos-equipamento'
import EdicaoInversor from '../components/equipamentos/EdicaoInversor'
import ModalNovoModulo from '../components/equipamentos/ModalNovoModulo'

/** 2026-12-22: campo numérico do catálogo só aceita número; texto de propósito fica texto. */
const campo = (tipo, key) => obterCamposEditaveis(tipo).find((c) => c.key === key)
const INV = {
  _id: 'i1', tipo: 'inversor', fabricante: 'Fab', modelo: 'INV-10K',
  especificacoes: { potencia_kw: 10, n_mppts: 2, corrente_max_por_mppt: 16, frequencia_hz: '50/60' },
}
const MOD = { _id: 'm1', tipo: 'modulo', fabricante: 'Fab', modelo: 'M-550', preco_sugerido: 0, especificacoes: { potencia_wp: 550 } }

beforeEach(() => { global.fetch = vi.fn() })

describe('esquema', () => {
  it('corrente máx./MPPT é número (mín. 0); frequência é texto ("50/60")', () => {
    expect(campo('inversor', 'corrente_max_por_mppt')).toMatchObject({ tipo: 'number', min: 0 })
    expect(campo('inversor', 'frequencia_hz').tipo).toBe('text')
    expect(errosDeCampos(classificarCampos('inversor', { corrente_max_por_mppt: '25/12.5' }))[0]).toMatch(/informe um número/)
  })
  it('camposNumericos: só os "number" do tipo; tipo sem esquema → vazio', () => {
    expect(camposNumericos('modulo').map((c) => c.key)).toEqual(expect.arrayContaining(['potencia_wp', 'voc', 'coef_temp_voc']))
    expect(camposNumericos('modulo').map((c) => c.key)).not.toContain('dimensoes')
    expect(camposNumericos('estrutura')).toEqual([])
  })
})

describe('telas', () => {
  it('edição do inversor: "50/60" aparece na caixa de frequência e a corrente é caixa numérica', () => {
    render(<EdicaoInversor inversor={INV} onClose={() => {}} onSalvar={() => {}} />)
    expect(screen.getByLabelText(/^Frequência/).value).toBe('50/60')
    expect(screen.getByLabelText(/Corrente máx.\/MPPT/).type).toBe('number')
  })
  it('módulo: valor fora da faixa física não é salvo', () => {
    const alerta = vi.fn()
    vi.stubGlobal('alert', alerta)
    render(<ModalNovoModulo modulo={MOD} onClose={() => {}} onSalvar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Eficiência (%)'), { target: { value: '250' } })
    fireEvent.click(screen.getByText('Salvar'))
    expect(alerta).toHaveBeenCalledWith(expect.stringMatching(/Eficiência \(%\): máximo 100/))
    expect(global.fetch).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
  it('módulo: recusa do servidor mostra o motivo', async () => {
    const alerta = vi.fn()
    vi.stubGlobal('alert', alerta)
    global.fetch.mockResolvedValue({ ok: false, status: 400, json: () => Promise.resolve({ erro: 'Voc (V): "49 V" não é número.', codigo: 'NUMERO_INVALIDO' }) })
    render(<ModalNovoModulo modulo={MOD} onClose={() => {}} onSalvar={() => {}} />)
    fireEvent.click(screen.getByText('Salvar'))
    await waitFor(() => expect(alerta).toHaveBeenCalledWith('Voc (V): "49 V" não é número.'))
    vi.unstubAllGlobals()
  })
})
