import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import AlertaCompacto from '../components/ui/AlertaCompacto'
import { corDaMarca } from '../contexts/EmpresaContext'

describe('Rediagramação 2026-12-16', () => {
  it('alerta compacto: uma linha; detalhes abrem no clique', () => {
    render(<AlertaCompacto resumo="2 dados ausentes">Preencha a ficha do módulo.</AlertaCompacto>)
    const botao = screen.getByRole('button', { name: /2 dados ausentes/ })
    expect(botao.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('Preencha a ficha do módulo.').closest('[hidden]')).not.toBeNull()
    fireEvent.click(botao)
    expect(botao.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Preencha a ficha do módulo.').closest('[hidden]')).toBeNull()
  })
  it('alerta sem detalhe: só o resumo, botão inerte', () => {
    render(<AlertaCompacto resumo="Aviso curto">{null}</AlertaCompacto>)
    expect(screen.getByRole('button', { name: /Aviso curto/ }).disabled).toBe(true)
    // sem detalhe, o resumo é a mensagem inteira: não pode ser cortado
    expect(screen.getByText('Aviso curto').className).not.toMatch(/truncate/)
  })
  it('cores padrão antigas viram as da logo; cor escolhida é mantida', () => {
    expect(corDaMarca('#F97316')).toBe('#48887b')
    expect(corDaMarca('#0f172a')).toBe('#1f3d39')
    expect(corDaMarca('#3b82f6')).toBe('#3b82f6')
    expect(corDaMarca(null)).toBe(null)
  })
})
