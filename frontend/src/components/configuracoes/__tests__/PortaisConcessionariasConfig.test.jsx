import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const buscar = vi.fn()
const salvar = vi.fn()
vi.mock('../../../services/textosPropostaApi', () => ({
  buscarPortaisConcessionarias: (...a) => buscar(...a),
  salvarPortaisConcessionarias: (...a) => salvar(...a),
}))
import PortaisConcessionariasConfig from '../PortaisConcessionariasConfig'

beforeEach(() => {
  buscar.mockReset().mockResolvedValue({ cosern: { email: 'conta@teste.invalid' } })
  salvar.mockReset().mockResolvedValue({})
})

describe('PortaisConcessionariasConfig', () => {
  it('mostra o e-mail gravado por concessionária e não tem campo de senha', async () => {
    render(<PortaisConcessionariasConfig />)
    expect((await screen.findByLabelText('Cosern')).value).toBe('conta@teste.invalid')
    expect(screen.getByLabelText('Celpe').value).toBe('')
    expect(screen.getByLabelText('Enel CE')).toBeTruthy()
    expect(document.querySelector('input[type=password]')).toBeNull()
  })
  it('grava só o e-mail de cada concessionária', async () => {
    render(<PortaisConcessionariasConfig />)
    fireEvent.change(await screen.findByLabelText('Celpe'), { target: { value: ' outra@teste.invalid ' } })
    fireEvent.click(screen.getByText('Salvar'))
    await waitFor(() => expect(salvar).toHaveBeenCalledWith({
      cosern: { email: 'conta@teste.invalid' }, celpe: { email: 'outra@teste.invalid' }, enel_ce: { email: '' },
    }))
  })
  it('e-mail inválido bloqueia o Salvar', async () => {
    render(<PortaisConcessionariasConfig />)
    fireEvent.change(await screen.findByLabelText('Cosern'), { target: { value: 'sem-arroba' } })
    expect(screen.getByText('E-mail inválido.')).toBeTruthy()
    expect(screen.getByText('Salvar').closest('button').disabled).toBe(true)
  })
})
