import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import BuscaWebFicha from '../BuscaWebFicha'

describe('BuscaWebFicha', () => {
  it('só adiciona com modelo de 3+ caracteres e manda fabricante + modelo', () => {
    const onAdicionar = vi.fn()
    render(<BuscaWebFicha onAdicionar={onAdicionar} />)
    const [fab, mod] = screen.getAllByRole('textbox')
    const botao = screen.getByRole('button', { name: /buscar na web/i })
    expect(botao.disabled).toBe(true)
    fireEvent.change(fab, { target: { value: ' Trina Solar ' } })
    fireEvent.change(mod, { target: { value: 'TSM-NEG21C.20' } })
    expect(botao.disabled).toBe(false)
    fireEvent.click(botao)
    expect(onAdicionar).toHaveBeenCalledWith({ fabricante: 'Trina Solar', modelo: 'TSM-NEG21C.20' })
    expect(mod.value).toBe('')
  })
  it('desabilitado durante o processamento', () => {
    const onAdicionar = vi.fn()
    render(<BuscaWebFicha onAdicionar={onAdicionar} desabilitado />)
    expect(screen.getByRole('button', { name: /buscar na web/i }).disabled).toBe(true)
  })
})
