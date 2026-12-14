import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

/** Entrega (2026-12-08): obra, comissionamento e As-Built numa página. */
const api = vi.hoisted(() => ({
  obterEntrega: vi.fn(), salvarExecucaoObra: vi.fn(), comissionarAtivoObra: vi.fn(), emitirAsBuilt: vi.fn(), obterDocumentoTecnico: vi.fn(), reabrirListaObra: vi.fn(), pdfDoAsBuilt: vi.fn(),
}))
vi.mock('../api/agregadosFvApi', () => api)
const pasta = vi.hoisted(() => ({ salvar: vi.fn() }))
vi.mock('../utils/pastaClienteOneDrive', () => ({ salvarArquivosNaPastaDoProjeto: pasta.salvar }))
import EtapaExecucao from '../paginas/etapas/EtapaExecucao'

const estado = (over = {}) => ({
  execucao: null, executivo: { revisao: 1, emitido_em: '2026-12-07' }, envios: 1,
  conversores: [
    { _id: 'a1', codigo: 'INV-01', tipo: 'inversor', fabricante: 'Fictícia', modelo: 'INV-5K', numero_serie: 'SN1', logger_id: 'LG1', senha_definida: true, status: 'instalado', medicao: null },
    { _id: 'a2', codigo: 'MIC-01', tipo: 'microinversor', fabricante: 'Fictícia', modelo: 'MIC-2000', numero_serie: null, logger_id: null, senha_definida: false, status: 'planejado', medicao: null },
  ],
  modulos: [{ fabricante: 'Fictícia', modelo: 'MOD-600', quantidade: 10 }],
  resumo: { conversores: 2, com_serie: 1, comissionados: 0 },
  pendencias_asbuilt: ['Sem número de série: MIC-01.', 'Sem comissionamento: INV-01, MIC-01.'],
  asbuilts: [],
  ...over,
})
const montar = (foco) => render(
  <MemoryRouter initialEntries={['/fv/projetos/p1/execucao']}>
    <Routes><Route path="/fv/projetos/:id/execucao" element={<EtapaExecucao foco={foco} />} /></Routes>
  </MemoryRouter>,
)

beforeEach(() => { for (const f of Object.values(api)) f.mockReset(); pasta.salvar.mockReset() })

describe('Entrega', () => {
  it('mostra a revisão do Executivo, o resumo e o que falta para o As-Built', async () => {
    api.obterEntrega.mockResolvedValue(estado())
    montar()
    expect(await screen.findByText(/1 de 2 com número de série/)).toBeTruthy()
    expect(screen.getByText('Rev 01')).toBeTruthy()
    expect(screen.getByLabelText('Falta para o As-Built').textContent).toMatch(/MIC-01/)
    expect(screen.getByText(/Emitir As-Built/).closest('button').disabled).toBe(true)
    expect(screen.getByText('registre a série antes')).toBeTruthy()
  })

  it('comissiona com a medição e recarrega', async () => {
    api.obterEntrega.mockResolvedValue(estado())
    api.comissionarAtivoObra.mockResolvedValue({ status: 'operacional' })
    montar()
    fireEvent.click(await screen.findByText('comissionar'))
    fireEvent.change(screen.getByLabelText('Voc (V)'), { target: { value: '412' } })
    fireEvent.change(screen.getByLabelText('Iac (A)'), { target: { value: '21,5' } })
    fireEvent.click(screen.getByText('Gravar comissionamento'))
    await waitFor(() => expect(api.comissionarAtivoObra).toHaveBeenCalledWith('p1', 'a1', { voc: '412', iac: '21,5', observacao: '' }))
    await waitFor(() => expect(api.obterEntrega).toHaveBeenCalledTimes(2))
  })

  it('início = 1º envio (só leitura); salva conclusão e observação', async () => {
    api.obterEntrega.mockResolvedValue(estado({ execucao: { inicio_em: '2026-12-03T12:00:00Z' } }))
    api.salvarExecucaoObra.mockResolvedValue({})
    montar()
    expect((await screen.findByLabelText('Início da obra')).textContent).toBe('03/12/2026')
    fireEvent.change(screen.getByLabelText('Conclusão da obra'), { target: { value: '2026-12-09' } })
    fireEvent.click(screen.getByText('Salvar'))
    await waitFor(() => expect(api.salvarExecucaoObra).toHaveBeenCalledWith('p1', { conclusao_em: '2026-12-09', observacoes: '' }))
    expect(await screen.findByText('Salvo.')).toBeTruthy()
  })

  it('lista da obra: previsto × usado e reabrir com motivo', async () => {
    api.obterEntrega.mockResolvedValue(estado({ lista_obra: {
      itens: [{ id: 'p1', origem: 'projeto', descricao: 'Cabo 6mm²', unidade: 'm', qtd_projeto: 25, qtd_real: 30 },
        { id: 'a1', origem: 'adicionado', descricao: 'Curva 3/4"', unidade: 'pç', qtd_projeto: null, qtd_real: 1, valor_unitario: 4.9 }],
      fechada: { em: '2026-12-08T15:00:00Z', por: 'campo:Zé', hash: 'h' }, resumo: { alterados: 1, adicionados: 1, total_valor: 4.9 } } }))
    api.reabrirListaObra.mockResolvedValue({})
    vi.spyOn(window, 'prompt').mockReturnValue('faltou disjuntor')
    montar()
    expect(await screen.findByText(/Fechada em .* por Zé/)).toBeTruthy()
    expect(screen.getByText('30 m')).toBeTruthy()
    expect(screen.getByText('(acrescentado)')).toBeTruthy()
    fireEvent.click(screen.getByText('Reabrir para o instalador'))
    await waitFor(() => expect(api.reabrirListaObra).toHaveBeenCalledWith('p1', 'faltou disjuntor'))
  })

  it('tudo pronto: emite o As-Built', async () => {
    const pronto = estado({ pendencias_asbuilt: [], resumo: { conversores: 2, com_serie: 2, comissionados: 2 } })
    api.obterEntrega.mockResolvedValue(pronto)
    api.emitirAsBuilt.mockResolvedValue({ documento: { _id: 'd1', revisao: 0 } })
    montar('asbuilt')
    const botao = (await screen.findByText('Emitir As-Built (Rev 00)')).closest('button')
    expect(botao.disabled).toBe(false)
    fireEvent.click(botao)
    await waitFor(() => expect(api.emitirAsBuilt).toHaveBeenCalledWith('p1'))
  })

  it('erro do servidor aparece', async () => {
    api.obterEntrega.mockRejectedValue(new Error('Projeto não encontrado'))
    montar()
    expect((await screen.findByRole('alert')).textContent).toMatch(/não encontrado/)
  })

  it('As-Built na pasta: só depois de emitido; grava o PDF e as fotos (fotos nunca vão ao sistema)', async () => {
    api.obterEntrega.mockResolvedValue(estado({ pendencias_asbuilt: [], asbuilts: [{ _id: 'd1', revisao: 0, emitido_em: '2026-12-11', por: 'Eng', executivo_revisao: 1 }] }))
    api.pdfDoAsBuilt.mockResolvedValue(new Blob(['%PDF-x']))
    pasta.salvar.mockResolvedValue(['2026/Fulano - 11144477735/Casa/As-Built Rev 00.pdf'])
    montar()
    fireEvent.click(await screen.findByText(/Salvar As-Built \(Rev 00\) na pasta do projeto/))
    await waitFor(() => expect(pasta.salvar).toHaveBeenCalledTimes(1))
    expect(pasta.salvar.mock.calls[0][1][0].nome).toBe('As-Built Rev 00.pdf')
    expect(await screen.findByText(/1 arquivo\(s\) em 2026\/Fulano - 11144477735\/Casa/)).toBeTruthy()

    const foto = new File(['x'], 'fachada.jpg', { type: 'image/jpeg' })
    fireEvent.change(screen.getByLabelText('Fotos da instalação'), { target: { files: [foto] } })
    pasta.salvar.mockResolvedValue(['2026/Fulano - 11144477735/Casa/As-Built foto - fachada.jpg'])
    fireEvent.click(await screen.findByText(/Gravar 1 foto\(s\) na pasta do projeto/))
    await waitFor(() => expect(pasta.salvar).toHaveBeenCalledTimes(2))
    expect(pasta.salvar.mock.calls[1][1][0].nome).toBe('As-Built foto - fachada.jpg')
    expect(api.salvarExecucaoObra).not.toHaveBeenCalled()
  })
  it('sem As-Built emitido não oferece salvar na pasta', async () => {
    api.obterEntrega.mockResolvedValue(estado())
    montar()
    await screen.findByText(/1 de 2 com número de série/)
    expect(screen.queryByText(/na pasta do projeto/)).toBeNull()
  })
})
