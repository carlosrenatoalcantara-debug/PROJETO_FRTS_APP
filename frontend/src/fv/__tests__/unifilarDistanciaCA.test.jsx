import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../utils/pastaClienteOneDrive', () => ({ salvarNaPastaDoCliente: vi.fn() }))
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: 'p1' }) }))
vi.mock('../providers/ContratoProvider', () => ({ useContrato: () => ({ liberadaPara: () => true, motivoDe: () => null }) }))
vi.mock('../../components/equipamentos/BotaoSafira', () => ({ default: () => null }))
const estado = vi.hoisted(() => ({ esp: null, gerar: null }))
vi.mock('../providers/UnifilarProvider', () => ({
  useUnifilar: () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', origem: null, proveniencia: null, lacunas: [],
    especificacoes: estado.esp, impedimento: null, snapshot: null, temSnapshot: false, carregando: false, erro: null, gerar: estado.gerar }),
}))
import EtapaUnifilar from '../paginas/etapas/EtapaUnifilar'

const q = (x) => ({ limite_pct: 3, secao_criterio_corrente_mm2: 10, ...x })

describe('Unifilar › Distância CA (2026-12-15)', () => {
  beforeEach(() => { estado.gerar = vi.fn() })

  it('sem distância: campo vazio e queda "não avaliada"', () => {
    estado.esp = { cabo_ac_mm2: '10', queda_ca: q({ status: 'nao_avaliada', distancia_m: null, motivo: 'distância CA não informada' }) }
    render(<EtapaUnifilar />)
    expect(screen.getByLabelText('Distância CA (m)').value).toBe('')
    expect(screen.getByText(/não avaliada/)).toBeTruthy()
  })

  it('digitar e sair do campo grava a distância pelo servidor', () => {
    estado.esp = { cabo_ac_mm2: '10', queda_ca: q({ status: 'nao_avaliada', distancia_m: null }) }
    render(<EtapaUnifilar />)
    const campo = screen.getByLabelText('Distância CA (m)')
    fireEvent.change(campo, { target: { value: '40,5' } })
    fireEvent.blur(campo)
    expect(estado.gerar).toHaveBeenCalledWith({ distancia_ca_m: 40.5 })
  })

  it('valor inválido não chama o servidor', () => {
    estado.esp = { cabo_ac_mm2: '10', queda_ca: q({ status: 'nao_avaliada', distancia_m: null }) }
    render(<EtapaUnifilar />)
    const campo = screen.getByLabelText('Distância CA (m)')
    fireEvent.change(campo, { target: { value: '-3' } })
    fireEvent.blur(campo)
    expect(estado.gerar).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/0,1 a 1000/)
  })

  it('cabo redimensionado pela queda aparece explicado', () => {
    estado.esp = { cabo_ac_mm2: '16', queda_ca: q({ status: 'redimensionado', distancia_m: 40, queda_pct: 2.13, queda_criterio_corrente_pct: 3.41, secao_mm2: 16 }) }
    render(<EtapaUnifilar />)
    expect(screen.getByLabelText('Distância CA (m)').value).toBe('40')
    expect(screen.getByText(/cabo CA aumentado para 16 mm²/)).toBeTruthy()
  })
})
