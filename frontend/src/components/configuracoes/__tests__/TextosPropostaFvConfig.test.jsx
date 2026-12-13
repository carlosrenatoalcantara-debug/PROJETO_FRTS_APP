import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const buscar = vi.fn()
const salvar = vi.fn()
vi.mock('../../../services/textosPropostaApi', () => ({
  buscarTextosProposta: (...a) => buscar(...a),
  salvarTextosProposta: (...a) => salvar(...a),
}))

import TextosPropostaFvConfig from '../TextosPropostaFvConfig'

const padrao = {
  secoes: [
    { id: 'kit', grupo: 'condicoes', titulo: 'Kit de equipamentos' },
    { id: 'gerais', grupo: 'condicoes', titulo: 'Condições gerais e ressalvas' },
  ],
  marcadores: { distribuidora: 'Distribuidora', pagamento: 'Pagamento' },
  textos: { kit: 'Texto padrão do kit.', gerais: 'Aprovação da {distribuidora}.' },
  valores: {
    pagamento: { entrada_r: 1000, marcos: [{ descricao: 'na entrega', pct: 50 }, { descricao: 'na conclusão', pct: 50 }] },
    garantia_servico: '1 ano',
  },
}

beforeEach(() => {
  buscar.mockReset().mockResolvedValue({ padrao, gravado: {} })
  salvar.mockReset().mockResolvedValue({})
})

const abrir = async () => {
  render(<TextosPropostaFvConfig />)
  await screen.findByLabelText('Kit de equipamentos')
}

describe('Configurações — textos da proposta FV', () => {
  it('sem nada gravado: mostra o texto padrão e marca "padrão"', async () => {
    await abrir()
    expect(screen.getByLabelText('Kit de equipamentos').value).toBe('Texto padrão do kit.')
    expect(screen.getAllByText('· padrão').length).toBe(2)
  })

  it('só grava a seção que difere do padrão', async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText('Kit de equipamentos'), { target: { value: 'Texto da empresa.' } })
    expect(screen.getByText('· personalizado')).toBeTruthy()
    fireEvent.click(screen.getByText('Salvar textos'))
    await waitFor(() => expect(salvar).toHaveBeenCalledTimes(1))
    const enviado = salvar.mock.calls[0][0]
    expect(enviado.secoes).toEqual({ kit: 'Texto da empresa.' })
    expect(enviado.pagamento).toEqual({
      entrada_r: 1000,
      marcos: [{ descricao: 'na entrega', pct: 50 }, { descricao: 'na conclusão', pct: 50 }],
    })
    expect(enviado.garantia_servico).toBe('1 ano')
    expect(await screen.findByText('Textos salvos.')).toBeTruthy()
  })

  it('"Voltar ao texto padrão" restaura e deixa de gravar a seção', async () => {
    buscar.mockResolvedValue({ padrao, gravado: { secoes: { kit: 'Texto da empresa.' } } })
    await abrir()
    expect(screen.getByText('· personalizado')).toBeTruthy()
    fireEvent.click(screen.getByText('Voltar ao texto padrão'))
    expect(screen.getByLabelText('Kit de equipamentos').value).toBe('Texto padrão do kit.')
    fireEvent.click(screen.getByText('Salvar textos'))
    await waitFor(() => expect(salvar).toHaveBeenCalled())
    expect(salvar.mock.calls[0][0].secoes).toEqual({})
  })

  it('etapas que não somam 100% bloqueiam o salvamento e explicam', async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText('Percentual da etapa 1'), { target: { value: '60' } })
    expect(screen.getByRole('alert').textContent).toMatch(/somam 110%/)
    expect(screen.getByText('Salvar textos').disabled).toBe(true)
  })

  it('erro do servidor aparece na tela', async () => {
    salvar.mockRejectedValue(new Error('textos_proposta_fv: seção "kit" usa o marcador desconhecido {x}.'))
    await abrir()
    fireEvent.click(screen.getByText('Salvar textos'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/marcador desconhecido/)
  })
})
