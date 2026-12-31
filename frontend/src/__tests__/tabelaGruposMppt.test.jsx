import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import TabelaGruposMppt, { linhasDoValor } from '../components/equipamentos/TabelaGruposMppt'

/** 2026-12-31: MPPTs um por linha, no lugar da frase "1×2 25 A / Isc 32 A + …". */
const TEXTO = '1×2 25 A / Isc 32 A + 1×1 12,5 A / Isc 16 A'
const GRUPOS = [
  { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 },
  { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: 16 },
]

describe('linhasDoValor', () => {
  it('texto antigo e lista dão as mesmas linhas, uma por MPPT', () => {
    expect(linhasDoValor(TEXTO)).toEqual(linhasDoValor(GRUPOS))
    expect(linhasDoValor([{ mppts: 3, strings_por_mppt: 2, corrente_max_mppt: 16, isc_max_mppt: 20 }])).toHaveLength(3)
  })
  it('ilegível ou vazio → null', () => {
    expect(linhasDoValor('bobagem')).toBeNull()
    expect(linhasDoValor(null)).toBeNull()
  })
})

describe('TabelaGruposMppt', () => {
  it('mostra cada MPPT na sua linha, com o Isc dele', () => {
    render(<TabelaGruposMppt valor={TEXTO} />)
    const l2 = document.querySelector('[data-mppt="2"]')
    expect(l2.textContent).toContain('12,5 A')
    expect(l2.textContent).toContain('16 A')
    expect(document.querySelector('[data-mppt="1"]').textContent).toContain('32 A')
  })

  it('destaca só a célula que a ficha muda e diz o valor do cadastro', () => {
    const cadastro = [{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 }]
    render(<TabelaGruposMppt valor={GRUPOS} referencia={cadastro} />)
    const mudadas = [...document.querySelectorAll('[data-mudou]')].map((td) => td.closest('tr').dataset.mppt + ':' + td.cellIndex)
    expect(mudadas).toEqual(['2:1', '2:2', '2:3'])
    expect(document.querySelector('[data-mppt="1"] [data-mudou]')).toBeNull()
  })

  it('MPPT do cadastro que a ficha não tem aparece marcado', () => {
    render(<TabelaGruposMppt valor={[GRUPOS[0]]} referencia={GRUPOS} />)
    expect(screen.getByText('a ficha não tem este MPPT')).toBeTruthy()
  })

  it('editar o Isc de um MPPT emite grupos; vazio vira lacuna, não número', () => {
    const aoMudar = vi.fn()
    render(<TabelaGruposMppt valor={GRUPOS} editavel aoMudar={aoMudar} />)
    fireEvent.change(screen.getByLabelText('MPPT 2 Isc máx.'), { target: { value: '15,6' } })
    expect(aoMudar).toHaveBeenLastCalledWith([GRUPOS[0], { ...GRUPOS[1], isc_max_mppt: 15.6 }])
    fireEvent.change(screen.getByLabelText('MPPT 2 Isc máx.'), { target: { value: '' } })
    expect(aoMudar.mock.lastCall[0][1].isc_max_mppt).toBeNull()
  })

  it('MPPTs iguais voltam a ser um grupo; remover e + MPPT', () => {
    const aoMudar = vi.fn()
    render(<TabelaGruposMppt valor={GRUPOS} editavel aoMudar={aoMudar} />)
    fireEvent.click(screen.getByLabelText('Remover MPPT 2'))
    expect(aoMudar).toHaveBeenLastCalledWith([GRUPOS[0]])
    fireEvent.click(screen.getByText('+ MPPT'))
    expect(aoMudar).toHaveBeenLastCalledWith([{ ...GRUPOS[0], mppts: 2 }])
  })

  it('letra não entra; strings só inteiro; zero strings acusa erro', () => {
    const aoMudar = vi.fn()
    render(<TabelaGruposMppt valor={GRUPOS} editavel aoMudar={aoMudar} />)
    const s1 = screen.getByLabelText('MPPT 1 Strings')
    fireEvent.change(s1, { target: { value: 'a' } })
    fireEvent.change(s1, { target: { value: '1,5' } })
    expect(s1.value).toBe('2')
    expect(aoMudar).not.toHaveBeenCalled()
    fireEvent.change(s1, { target: { value: '0' } })
    expect(screen.getByRole('alert').textContent).toMatch(/strings por MPPT/)
  })

  it('valor trocado por fora recarrega; a própria edição não é apagada', () => {
    function Pai() {
      const [v, setV] = useState(GRUPOS)
      return <>
        <button onClick={() => setV([{ mppts: 4, strings_por_mppt: 1, corrente_max_mppt: 16, isc_max_mppt: 20 }])}>ficha</button>
        <TabelaGruposMppt valor={v} editavel aoMudar={(g) => setV(g)} />
      </>
    }
    render(<Pai />)
    fireEvent.change(screen.getByLabelText('MPPT 1 Corrente máx.'), { target: { value: '25,' } })
    expect(screen.getByLabelText('MPPT 1 Corrente máx.').value).toBe('25,')
    fireEvent.click(screen.getByText('ficha'))
    expect(document.querySelectorAll('[data-mppt]')).toHaveLength(4)
  })
})
