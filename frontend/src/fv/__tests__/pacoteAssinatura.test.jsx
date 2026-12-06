import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * 2026-12-06 — Pacote para assinatura do contrato.
 *  1. gerado: oferece "Registrar envio" e "Assinado em mãos"; o envio leva canal e data;
 *  2. enviado: "Registrar assinatura" com forma e onde está o arquivo;
 *  3. itens da concessionária: marcar assinado manda a lista inteira;
 *  4. desfazer exige motivo.
 */
const api = vi.hoisted(() => ({
  registrarEnvioContrato: vi.fn(), registrarAssinaturaContrato: vi.fn(),
  desfazerPassoContrato: vi.fn(), salvarItensPacote: vi.fn(),
}))
vi.mock('../api/agregadosFvApi', () => api)
const { default: PacoteAssinatura } = await import('../componentes/PacoteAssinatura')

const CANAIS = [{ chave: 'whatsapp', rotulo: 'WhatsApp' }, { chave: 'email', rotulo: 'E-mail' }]
const FORMAS = [{ chave: 'fisica', rotulo: 'Assinatura no papel' }, { chave: 'gov_br', rotulo: 'gov.br' }]
const ITENS = [
  { id: 'procuracao', nome: 'Procuração para a concessionária', assinado: false, assinado_em: null },
  { id: 'formulario_acesso', nome: 'Formulário de solicitação de acesso', assinado: false, assinado_em: null },
]
const doc = (extra = {}) => ({ _id: 'd1', numero: 1, situacao: 'gerado', itens_pacote: ITENS, eventos: [], pacote_completo: false, ...extra })
const tela = (d, onAtualizado = vi.fn()) =>
  render(<PacoteAssinatura projetoId="p1" doc={d} canais={CANAIS} formas={FORMAS} onAtualizado={onAtualizado} />)

beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()) })

describe('PacoteAssinatura', () => {
  it('gerado: registra o envio com canal, destinatário e data', async () => {
    const atualizado = vi.fn()
    api.registrarEnvioContrato.mockResolvedValue({ documento: doc({ situacao: 'enviado' }) })
    tela(doc(), atualizado)
    expect(screen.getByText('Assinado em mãos')).toBeTruthy()
    fireEvent.click(screen.getByText('Registrar envio'))
    fireEvent.change(screen.getByLabelText('Canal de envio'), { target: { value: 'email' } })
    fireEvent.change(screen.getByLabelText('Destinatário'), { target: { value: 'cliente@x.com' } })
    fireEvent.click(screen.getByText('Salvar envio'))
    await waitFor(() => expect(api.registrarEnvioContrato).toHaveBeenCalledWith('p1', 'd1',
      expect.objectContaining({ canal: 'email', destinatario: 'cliente@x.com', em: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })))
    expect(atualizado).toHaveBeenCalledWith(expect.objectContaining({ situacao: 'enviado' }))
  })

  it('enviado: registra a assinatura com forma e arquivo', async () => {
    api.registrarAssinaturaContrato.mockResolvedValue({ documento: doc({ situacao: 'assinado' }) })
    tela(doc({ situacao: 'enviado', envio: { canal: 'whatsapp', em: '2026-12-05T12:00:00Z' } }))
    expect(screen.getByText(/WhatsApp · 05\/12\/2026/)).toBeTruthy()
    fireEvent.click(screen.getByText('Registrar assinatura'))
    fireEvent.change(screen.getByLabelText('Forma de assinatura'), { target: { value: 'gov_br' } })
    fireEvent.change(screen.getByLabelText('Arquivo assinado'), { target: { value: 'OneDrive/RHANNA - doc' } })
    fireEvent.click(screen.getByText('Salvar assinatura'))
    await waitFor(() => expect(api.registrarAssinaturaContrato).toHaveBeenCalledWith('p1', 'd1',
      expect.objectContaining({ forma: 'gov_br', referencia: 'OneDrive/RHANNA - doc' })))
  })

  it('marcar um documento da concessionária manda a lista inteira', async () => {
    api.salvarItensPacote.mockResolvedValue({ documento: doc() })
    tela(doc())
    fireEvent.click(screen.getByLabelText('Assinado: Procuração para a concessionária'))
    await waitFor(() => expect(api.salvarItensPacote).toHaveBeenCalledWith('p1', 'd1', [
      expect.objectContaining({ id: 'procuracao', assinado: true }),
      expect.objectContaining({ id: 'formulario_acesso', assinado: false }),
    ]))
  })

  it('desfazer exige motivo e mostra o erro do servidor', async () => {
    api.desfazerPassoContrato.mockRejectedValue(new Error('Não há passo para desfazer.'))
    tela(doc({ situacao: 'assinado', pacote_completo: true }))
    expect(screen.getByText('Pacote completo')).toBeTruthy()
    fireEvent.click(screen.getByText('Desfazer último passo'))
    expect(screen.getByText('Desfazer').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'marquei errado' } })
    fireEvent.click(screen.getByText('Desfazer'))
    await waitFor(() => expect(api.desfazerPassoContrato).toHaveBeenCalledWith('p1', 'd1', 'marquei errado'))
    expect(await screen.findByText('Não há passo para desfazer.')).toBeTruthy()
  })
})
