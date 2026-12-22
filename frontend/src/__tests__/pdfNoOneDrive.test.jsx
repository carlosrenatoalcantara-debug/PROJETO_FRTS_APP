import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import PdfNoOneDrive from '../components/equipamentos/PdfNoOneDrive'

describe('PdfNoOneDrive (2026-12-22)', () => {
  it('sem PDF guardado não mostra nada', () => {
    const { container } = render(<PdfNoOneDrive fichaPdf={null} />)
    expect(container.textContent).toBe('')
  })
  it('mostra o caminho no formato do Windows e copia', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.assign(navigator, { clipboard: { writeText } })
    render(<PdfNoOneDrive fichaPdf={{ caminho: 'Forte Solar/Catálogo/Fichas/Módulos/Jinko/JKM460M-60HL4-V.pdf', url: 'https://x.example/a.pdf' }} />)
    const esperado = 'OneDrive\\Forte Solar\\Catálogo\\Fichas\\Módulos\\Jinko\\JKM460M-60HL4-V.pdf'
    expect(screen.getByTestId('pdf-onedrive').textContent).toContain(esperado)
    fireEvent.click(screen.getByText('copiar caminho'))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(esperado))
    expect(await screen.findByText('copiado')).toBeTruthy()
    expect(screen.getByText('link de origem').getAttribute('href')).toBe('https://x.example/a.pdf')
  })
})
