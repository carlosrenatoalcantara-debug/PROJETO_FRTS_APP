import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('../api/agregadosFvApi', () => ({ obterMemorialCalculo: vi.fn() }))
import * as api from '../api/agregadosFvApi'
import MemorialCalculo from '../componentes/MemorialCalculo'

const memorial = (x = {}) => ({
  situacao: 'completo', impedimento: null,
  identificacao: { cliente: 'Cliente Fictício', tipo: 'Ampliação', topologia: 'Microinversores', potencia_cc_kwp: 14.88, potencia_ca_kw: 13.5,
    responsavel_tecnico: { nome: 'Técnico', registro: 'CFT 000/RN', documento: 'TRT' } },
  premissas: [{ rotulo: 'Temperatura mínima de projeto', valor: '14', unidade: '°C' }],
  secoes: [{ id: 'integrado-ca', titulo: 'Sistema completo — lado CA (todos os arranjos)', linhas: [
    { rotulo: 'Circuito geral (junção → padrão de entrada)', formula: 'Ib = fase mais carregada', calculo: '40,92 × 1,05 = 42,97 A',
      valor: 'disjuntor 50 A · cabo 10 mm²', conforme: true },
  ] }],
  ampliacao: { por_fase: [{ fase: 'L1', existente_a: 20.46, novo_a: 0, total_a: 20.46 }, { fase: 'L3', existente_a: 0, novo_a: 20.46, total_a: 20.46 }] },
  lacunas: [], conclusao: { conferidos: 1, conformes: 1, nao_conformes: [], resumo: { disjuntor_ac_a: 50, cabo_ac_mm2: '10', corrente_ac_a: 40.92 } },
  ...x,
})

beforeEach(() => { api.obterMemorialCalculo.mockReset() })

describe('MemorialCalculo (Engenharia)', () => {
  it('mostra o que o servidor montou: cálculo, resultado, critério e carga por fase', async () => {
    api.obterMemorialCalculo.mockResolvedValue({ memorial: memorial() })
    render(<MemorialCalculo projetoId="p1" />)
    expect(await screen.findByText('40,92 × 1,05 = 42,97 A')).toBeTruthy()
    expect(screen.getByText('disjuntor 50 A · cabo 10 mm²')).toBeTruthy()
    expect(screen.getByText('OK')).toBeTruthy()
    expect(screen.getByLabelText("Carga por fase").textContent).toContain("L3")
    expect(screen.getByText(/CFT 000\/RN \(TRT\)/)).toBeTruthy()
    expect(api.obterMemorialCalculo).toHaveBeenCalledWith('p1')
  })

  it('impedido: mostra o motivo e não deixa imprimir', async () => {
    api.obterMemorialCalculo.mockResolvedValue({ memorial: memorial({ situacao: 'impedido', secoes: [], conclusao: null, ampliacao: null,
      impedimento: { codigo: 'DADOS_EQUIPAMENTO_FALTANDO', motivo: 'Faltam dados na ficha do inversor.' } }) })
    render(<MemorialCalculo projetoId="p1" />)
    expect(await screen.findByText('Faltam dados na ficha do inversor.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Imprimir' }).disabled).toBe(true)
  })

  it('não conforme aparece na conclusão', async () => {
    api.obterMemorialCalculo.mockResolvedValue({ memorial: memorial({ situacao: 'nao_conforme',
      conclusao: { conferidos: 2, conformes: 1, nao_conformes: ['Voc máximo'], resumo: {} } }) })
    render(<MemorialCalculo projetoId="p1" />)
    expect(await screen.findByText('Há item não conforme')).toBeTruthy()
    expect(screen.getByText('Voc máximo')).toBeTruthy()
  })
})
