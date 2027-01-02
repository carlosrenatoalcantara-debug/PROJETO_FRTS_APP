import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/** P1-COT-LISTA-01 — tabela de preços do distribuidor, pela tela. */
const api = vi.hoisted(() => Object.fromEntries(['listarCotacoesKit', 'listarRespostasKit', 'listarListasKit', 'buscarKitsDeLista', 'importarListaKit', 'previaListaKit', 'publicarListaKit', 'retirarListaKit', 'usarKitDeLista'].map((k) => [k, vi.fn()])))
let projetoAtual
vi.mock('../providers/ProjetoProvider', () => { const c = () => ({ projetoId: 'p1', projeto: projetoAtual, recarregar: () => {}, acoes: {} }); return { useProjeto: c, useProjetoOpcional: c } })
vi.mock('../api/agregadosFvApi', async (orig) => ({ ...(await orig()), ...Object.fromEntries(Object.keys(api).map((k) => [k, (...a) => api[k](...a)])) }))
import CotarKit from '../componentes/CotarKit'

const PROJETO = { _id: 'p1', recursos: { cotacao_kit: true, resposta_kit: true, lista_kit: true }, dimensionamento: { potencia_kwp: 4.8 }, local_instalacao: { tipo: 'Cerâmico', descricao: '', apoio: 'madeira' },
  fatura_extracao: { tipo_ligacao: 'Trifásico', tensao_v: 380 }, localizacao: { cidade: 'Mossoró', estado: 'RN' } }
const LISTA = { _id: 'l1', distribuidor: { _id: 'd1', nome: 'Fotus' }, escopo: 'Geral', versao: 2, kits: 40, publicada_em: '2027-01-02T12:00:00Z', valida_ate: null }
const kit = (x) => ({ lista_id: 'l1', aba: 'Kits', linha: 3, escopo: 'Geral', versao: 2, tipo: 'string', kwp: 5, preco: 9000, r_wp: 1.8, qtd_modulos: 10, marca_modulo: 'Jinko', modelo_modulo: 'J500', potencia_modulo_wp: 500, qtd_inversor: 1, marca_inversor: 'Deye', modelo_inversor: 'S5', vale_ate: '2027-02-01', sem_validade: true, confirmar: [], escrito: {}, ...x })
const busca = (x = {}) => ({ kwp: 4.8, vencidos: 0, fora: 0, resultados: [{ distribuidor: LISTA.distribuidor, acima: [kit()], abaixo: [kit({ linha: 2, kwp: 4, preco: 8000, r_wp: 2 })] }], ...x })
const abrir = () => render(<MemoryRouter><CotarKit /></MemoryRouter>)

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset()); projetoAtual = PROJETO
  api.listarCotacoesKit.mockResolvedValue({ distribuidores: [{ _id: 'd1', nome: 'Fotus', whatsapp: '5584', topologias: ['string'], ufs: [], marcas: [] }], pedidos: [] })
  api.listarRespostasKit.mockResolvedValue({ respostas: [] }); api.listarListasKit.mockResolvedValue({ listas: [LISTA] }); api.buscarKitsDeLista.mockResolvedValue(busca())
})

describe('Listas de preço', () => {
  it('chave desligada: a tela é a de antes', async () => {
    projetoAtual = { ...PROJETO, recursos: { cotacao_kit: true } }
    abrir(); await screen.findByText('Novo pedido de kit')
    expect(screen.queryByText('Kits nas listas de preço')).toBeNull(); expect(api.listarListasKit).not.toHaveBeenCalled()
  })

  it('mostra o de cima e o de baixo, com frete em aberto e filtros do projeto', async () => {
    abrir(); const q = within(await screen.findByTestId('lista-Fotus'))
    expect(q.getByText(/^5 kWp/).textContent).toContain('+0,2 kWp'); expect(q.getByText(/^4 kWp/).textContent).toContain('−0,8 kWp')
    expect(q.getAllByText('frete não informado')).toHaveLength(2); expect(q.getAllByText(/a lista não diz; conto 30 dias/)).toHaveLength(2)
    expect(api.buscarKitsDeLista).toHaveBeenCalledWith('p1', { tipo: '', telhado: 'Cerâmico', fases: 'trifásica', tensao_v: 380, uf: 'RN' })
    fireEvent.change(screen.getByLabelText('Fases'), { target: { value: '' } })
    await waitFor(() => expect(api.buscarKitsDeLista).toHaveBeenLastCalledWith('p1', expect.objectContaining({ fases: '' })))
  })

  it('vazio na lista vira "confirmar com o distribuidor", e mostra o que estava escrito', async () => {
    api.buscarKitsDeLista.mockResolvedValue(busca({ resultados: [{ distribuidor: LISTA.distribuidor, acima: [kit({ confirmar: ['telhado', 'UF'], escrito: { telhado: 'Mini trilho' } })], abaixo: [] }] }))
    abrir(); expect(await screen.findByText('telhado (“Mini trilho”), UF: confirmar com o distribuidor')).toBeTruthy(); expect(screen.getByText('Nenhum.')).toBeTruthy()
  })

  it('sem kit válido: avisa os vencidos e leva ao pedido por WhatsApp', async () => {
    api.buscarKitsDeLista.mockResolvedValue(busca({ resultados: [], vencidos: 12 }))
    abrir(); fireEvent.click(await screen.findByText('Pedir por WhatsApp'))
    expect(screen.getByText(/12 kit\(s\) com preço vencido/)).toBeTruthy(); expect(screen.getByText('Mínimo aceito (kWp)')).toBeTruthy()
  })

  it('usar o kit: entra como proposta para conferir; sem a chave da resposta não há botão', async () => {
    api.usarKitDeLista.mockResolvedValue({ respostas: [], resposta_id: 'r1' })
    const t = abrir(); fireEvent.click((await screen.findAllByText('Usar este kit'))[0])
    await waitFor(() => expect(api.usarKitDeLista).toHaveBeenCalledWith('p1', { lista_id: 'l1', aba: 'Kits', linha: 3 })); expect(await screen.findByText(/Confira e aprove/)).toBeTruthy()
    t.unmount(); projetoAtual = { ...PROJETO, recursos: { cotacao_kit: true, lista_kit: true } }; abrir()
    await screen.findByTestId('lista-Fotus'); expect(screen.queryByText('Usar este kit')).toBeNull()
  })

  it('importa: colunas, prévia com erro, e só publica com o "sim"', async () => {
    api.importarListaKit.mockResolvedValue({ lista_id: 'n1', abas: [{ nome: 'Micro', total: 3, linhas: [['Inversor', 'Preço à vista'], ['BDM', '9.000,00']], mapa: { nome: 'Micro', usar: true, cabecalho: 0, colunas: { modelo_inversor: 0 }, fixos: { tipo: 'micro' }, origem: 'sugestao' } }] })
    api.previaListaKit.mockRejectedValueOnce(Object.assign(new Error('x'), { corpo: { erros: ['Aba "Micro": diga qual coluna é o preço.'] } }))
      .mockResolvedValue({ resumo: { validas: 1, erros: 1, ignoradas: 0 }, vencidos: 0, kits: [{ aba: 'Micro', linha: 2, kwp: 5, preco: 9000, vale_ate: '2027-02-01' }], erros: [{ aba: 'Micro', linha: 3, motivos: ['Preço: vazio.'] }] })
    api.publicarListaKit.mockResolvedValue({ listas: [LISTA] })
    abrir(); fireEvent.click(await screen.findByText('Importar lista de preços'))
    expect(screen.getByText(/a nova substitui a atual/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/^Planilha/), { target: { files: [new File(['x'], 'l.xlsx')] } }); fireEvent.submit(screen.getByText('Abrir planilha').closest('form'))
    const q = within(await screen.findByRole('group', { name: 'Aba Micro' }))
    expect(q.getByLabelText('Tipo (string ou micro): igual na aba toda').value).toBe('micro')
    fireEvent.click(screen.getByText('Ver prévia')); expect(await screen.findByText(/diga qual coluna é o preço/)).toBeTruthy()
    fireEvent.change(q.getByLabelText('Preço'), { target: { value: '1' } }); expect(q.getByText('ex.: 9.000,00')).toBeTruthy()
    fireEvent.click(screen.getByText('Ver prévia')); expect(await screen.findByText('Micro, linha 3:')).toBeTruthy()
    expect(api.previaListaKit.mock.calls[1][1].abas[0].colunas).toEqual({ modelo_inversor: 0, preco: 1 })
    const c = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    fireEvent.click(screen.getByText('Publicar 1 kit')); expect(api.publicarListaKit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Publicar 1 kit')); await waitFor(() => expect(api.publicarListaKit).toHaveBeenCalledWith('n1', true)); c.mockRestore()
  })

  it('mexeu nas colunas depois da prévia: precisa ver de novo', async () => {
    api.importarListaKit.mockResolvedValue({ lista_id: 'n1', abas: [{ nome: 'K', total: 2, linhas: [['a', 'b'], ['1', '2']], mapa: { nome: 'K', usar: true, cabecalho: 0, colunas: {}, fixos: {}, origem: 'sugestao' } }] })
    api.previaListaKit.mockResolvedValue({ resumo: { validas: 0, erros: 1, ignoradas: 0 }, vencidos: 0, kits: [], erros: [{ aba: 'K', linha: 2, motivos: ['x'] }] })
    abrir(); fireEvent.click(await screen.findByText('Importar lista de preços'))
    fireEvent.change(screen.getByLabelText(/^Planilha/), { target: { files: [new File(['x'], 'l.csv')] } }); fireEvent.submit(screen.getByText('Abrir planilha').closest('form'))
    fireEvent.click(await screen.findByText('Ver prévia')); expect(await screen.findByText(/A lista em uso continua a mesma/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Preço'), { target: { value: '0' } }); expect(screen.queryByText(/A lista em uso continua a mesma/)).toBeNull()
  })
})
