import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

/** P1-COT-RESP-01 — resposta do distribuidor, pela tela. */
const api = vi.hoisted(() => ({
  listarCotacoesKit: vi.fn(), listarRespostasKit: vi.fn(), novoLinkKit: vi.fn(), anexarRespostaKit: vi.fn(), digitarRespostaKit: vi.fn(),
  acaoNaRespostaKit: vi.fn(), planilhaDaRespostaKit: vi.fn(), mudarEstadoCotacaoKit: vi.fn(),
}))
let projetoAtual
const recarregar = vi.fn()
vi.mock('../providers/ProjetoProvider', () => {
  const ctx = () => ({ projetoId: 'p1', projeto: projetoAtual, recarregar, acoes: {} })
  return { useProjeto: ctx, useProjetoOpcional: ctx }
})
vi.mock('../api/agregadosFvApi', async (orig) => ({ ...(await orig()), ...Object.fromEntries(Object.keys(api).map((k) => [k, (...a) => api[k](...a)])) }))

import CotarKit from '../componentes/CotarKit'
import KitPublico from '../../pages/KitPublico'

const PROJETO = {
  _id: 'p1', nome: 'Maria Segredo', recursos: { cotacao_kit: true, resposta_kit: true }, dimensionamento: { potencia_kwp: 9.76 },
  local_instalacao: { tipo: 'Cerâmico', descricao: '', apoio: 'madeira' }, fatura_extracao: { tipo_ligacao: 'Trifásico', tensao_v: 380 }, localizacao: { cidade: 'Mossoró', estado: 'RN' },
}
const pedido = (x = {}) => ({ _id: 'k1', codigo: 'KIT-1001-A', estado: 'rascunho', criado_em: '2027-01-02T12:00:00Z', distribuidor: { _id: 'd1', nome: 'Fotus' },
  requisitos: { kwp: 9.76 }, topologias: ['string'], kwp_min: null, kwp_max: null, marca: null, aceita_equivalente: true, mensagem: 'Olá', whatsapp: 'https://wa.me/55?text=velho', mudou: [], ...x })
const resposta = (x = {}) => ({ _id: 'r1', cotacao_id: 'k1', codigo: 'KIT-1001-A', distribuidor: 'Fotus', versao: 1, parte: 1, origem: 'link', estado: 'em_conferencia', motivo: null, recebida_em: new Date().toISOString(), atual: true,
  arquivo: { ext: 'pdf', nome: 'KIT-1001-A-abc.pdf', paginas: 2, url: '/api/publico/arquivo-kit/x' },
  dados: { topologia: 'string', modulos: [{ marca: 'Jinko', modelo: 'JKM610', potencia_wp: 610, quantidade: 16, equipamento_id: 'a'.repeat(24), catalogo: 'Jinko JKM610' }], inversores: [{ marca: 'Nova', modelo: 'X-7K', potencia_kw: 7.5, quantidade: 1, equipamento_id: null, catalogo: null, parecidos: [{ id: 'b'.repeat(24), nome: 'Nova X-7K-G2', marca: 'Nova', modelo: 'X-7K-G2', potencia: 7.5 }] }],
    estrutura: true, cabos: true, protecoes: null, kwp_informado: 9.76, valor_kit: 12345.6, frete: null, total: null, prazo_dias: 7, validade_em: '2099-01-10', emitido_em: null, numero: null, observacao: null },
  origens: { valor_kit: { pagina: 2, trecho: 'Valor do kit 12.345,60' } }, lidos: [], contas: { kwp: 9.76, valor: 12345.6, frete_em_aberto: true, r_wp: 1.26, faltantes: [], nao_informados: ['Proteções'] }, avisos: [], falta: [], confirmar: [], sem_cadastro: ['Nova X-7K'], aprovada_em: null, aplicada: null, ...x })

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset()); recarregar.mockReset()
  api.listarCotacoesKit.mockResolvedValue({ distribuidores: [], pedidos: [pedido()] })
  api.listarRespostasKit.mockResolvedValue({ respostas: [] })
  projetoAtual = PROJETO
})
const abrir = () => render(<MemoryRouter><CotarKit /></MemoryRouter>)

describe('CotarKit com resposta ligada', () => {
  it('chave desligada: nada de link, anexo ou proposta', async () => {
    projetoAtual = { ...PROJETO, recursos: { cotacao_kit: true } }
    abrir(); expect((await screen.findByText('Enviar no WhatsApp')).getAttribute('href')).toContain('velho')
    expect(screen.queryByText(/^Anexar/)).toBeNull(); expect(screen.queryByText('Digitar resposta')).toBeNull()
    expect(api.listarRespostasKit).not.toHaveBeenCalled()
  })

  it('gera o link e só então oferece o WhatsApp, com a mensagem nova', async () => {
    api.novoLinkKit.mockResolvedValue({ envio: { mensagem: 'Olá link', whatsapp: 'https://wa.me/55?text=novo' } })
    abrir(); fireEvent.click(await screen.findByText('Preparar envio'))
    expect((await screen.findByText('Enviar no WhatsApp')).getAttribute('href')).toContain('novo')
  })

  it('anexa arquivo; grande demais nem sai do telefone', async () => {
    api.anexarRespostaKit.mockResolvedValue({ respostas: [resposta({ estado: 'recebida' })] })
    abrir(); const campo = await screen.findByLabelText('Anexar resposta de Fotus')
    const grande = new File(['x'], 'g.pdf'); Object.defineProperty(grande, 'size', { value: 11 * 1024 * 1024 })
    fireEvent.change(campo, { target: { files: [grande] } }); expect(await screen.findByText('O arquivo passa de 10 MB.')).toBeTruthy()
    expect(api.anexarRespostaKit).not.toHaveBeenCalled()
    fireEvent.change(campo, { target: { files: [new File(['%PDF'], 'k.pdf')] } })
    expect(await screen.findByText('Recebida, na fila de leitura')).toBeTruthy()
  })

  it('anexa vários de uma vez: um por um, e o que falhou não derruba os outros', async () => {
    api.anexarRespostaKit.mockResolvedValueOnce({ respostas: [resposta()] }).mockRejectedValueOnce(new Error('Mande PDF.')).mockResolvedValueOnce({ respostas: [resposta()] })
    abrir(); const campo = await screen.findByLabelText('Anexar resposta de Fotus'); expect(campo.multiple).toBe(true)
    fireEvent.change(campo, { target: { files: ['string.pdf', 'x.exe', 'micro.pdf'].map((n) => new File(['x'], n)) } })
    expect(await screen.findByText(/2 arquivos recebidos/)).toBeTruthy(); expect(screen.getByText('x.exe: Mande PDF.')).toBeTruthy()
    expect(api.anexarRespostaKit.mock.calls.map((c) => c[2].name)).toEqual(['string.pdf', 'x.exe', 'micro.pdf'])
  })

  it('confere: arquivo ao lado, frete "não informado", número ambíguo trava, aprova com o que está na tela', async () => {
    api.listarRespostasKit.mockResolvedValue({ respostas: [resposta()] })
    api.acaoNaRespostaKit.mockResolvedValue({ respostas: [resposta({ estado: 'aprovada' })] })
    abrir(); fireEvent.click(await screen.findByText('Conferir'))
    const q = within(screen.getByRole('region', { name: 'Conferir resposta KIT-1001-A' }))
    expect(q.getByAltText('Página 1 do arquivo recebido').getAttribute('src')).toContain('?pagina=1')
    expect(q.getByTestId('contas-kit').textContent).toMatch(/9,76 kWp · R\$\s12\.345,60 \+ frete não informado/)
    expect(q.getByText(/lido: “Valor do kit 12\.345,60” \(pág\. 2\)/)).toBeTruthy()
    const valor = q.getByDisplayValue('12345,6')
    fireEvent.change(valor, { target: { value: '12.345' } }); expect(q.getByText('Aprovar proposta').disabled).toBe(true)
    fireEvent.change(valor, { target: { value: '12.000,00' } })
    fireEvent.change(q.getByLabelText('Escolher inversor do catálogo'), { target: { value: 'b'.repeat(24) } }); expect(q.getByText('✓ No catálogo: Nova X-7K-G2')).toBeTruthy()
    fireEvent.change(q.getByLabelText('Modelo do módulo'), { target: { value: 'OUTRO' } }); expect(q.queryByText('✓ No catálogo: Jinko JKM610')).toBeNull()
    fireEvent.click(q.getByText('Aprovar proposta'))
    await waitFor(() => expect(api.acaoNaRespostaKit).toHaveBeenCalledWith('p1', 'r1', 'aprovar', expect.objectContaining({ confirmou: [], dados: expect.objectContaining({ valor_kit: '12.000,00' }) })))
    expect(api.acaoNaRespostaKit.mock.calls[0][3].dados.modulos[0].equipamento_id).toBeNull()
  })

  it('vencida: só aprova depois de marcar a confirmação', async () => {
    api.listarRespostasKit.mockResolvedValue({ respostas: [resposta({ dados: { ...resposta().dados, validade_em: '2026-01-10' } })] })
    abrir(); fireEvent.click(await screen.findByText('Conferir'))
    expect(screen.getByText('Aprovar proposta').disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/venceu em 10\/01\/2026/)); expect(screen.getByText('Aprovar proposta').disabled).toBe(false)
  })

  it('a lista relida não apaga o que está sendo digitado', async () => {
    api.listarRespostasKit.mockResolvedValue({ respostas: [resposta()] })
    const t = abrir(); fireEvent.click(await screen.findByText('Conferir'))
    fireEvent.change(screen.getByDisplayValue('12345,6'), { target: { value: '9999' } })
    api.listarRespostasKit.mockResolvedValue({ respostas: [resposta()] }); projetoAtual = { ...PROJETO }
    t.rerender(<MemoryRouter><CotarKit /></MemoryRouter>)
    await waitFor(() => expect(api.listarRespostasKit).toHaveBeenCalledTimes(2)); expect(screen.getByDisplayValue('9999')).toBeTruthy()
  })

  it('central: separa string de micro, não premia incompleta, e só as marcadas viram opção', async () => {
    const d = resposta().dados; const pronta = { estado: 'aprovada', sem_cadastro: [] }
    const um = (id, dist, x) => resposta({ _id: id, distribuidor: dist, codigo: `KIT-${id}`, ...pronta, dados: { ...d, frete: 0, ...x } })
    const todas = [um('s1', 'TVI', { total: 17000, valor_avista: 15000 }), um('s2', 'Ribeiro', { total: 16000 }), um('s3', 'Barata', { total: 9000, estrutura: false }),
      um('m1', 'TVI', { topologia: 'micro', total: 20000 }), resposta({ _id: 'c1', distribuidor: 'Conferir', dados: { ...d, total: 1 } })]
    api.listarRespostasKit.mockResolvedValue({ respostas: todas })
    api.acaoNaRespostaKit.mockImplementation((_p, id) => (id === 'm1' ? Promise.reject(Object.assign(new Error('x'), { corpo: { confirmar: [{ codigo: 'vencida', texto: 'A proposta venceu.' }] } }))
      : Promise.resolve({ respostas: todas.map((r) => (r._id === id ? { ...r, aplicada: { rotulo: 'Opção 01', projeto_id: 'p1' } } : r)), opcao_id: 'p1' })))
    abrir(); const s = within(await screen.findByRole('table', { name: 'Comparativo: string' })); const m = within(screen.getByRole('table', { name: 'Comparativo: microinversor' }))
    const cab = s.getAllByRole('columnheader').map((x) => x.textContent)
    expect(cab[0]).toMatch(/^TVI.*Menor preço por Wp/); expect(cab.filter((x) => /Menor preço/.test(x))).toHaveLength(1)
    expect(cab.find((x) => /Barata/.test(x))).toMatch(/Não compare direto: sem estrutura/); expect(m.getAllByRole('columnheader')).toHaveLength(1)
    expect(s.queryByLabelText(/Escolher Conferir/)).toBeNull()
    expect(screen.getByText('Marque os kits que vão para o cliente').disabled).toBe(true)
    fireEvent.click(s.getByLabelText(/Escolher TVI/)); fireEvent.click(m.getByLabelText(/Escolher TVI/)); fireEvent.click(screen.getByText('Adicionar 2 à proposta do cliente'))
    expect(await screen.findByText(/1 kit entrou na proposta do cliente.*1 proposta precisa da sua confirmação/)).toBeTruthy()
    expect(api.acaoNaRespostaKit.mock.calls.map((c) => [c[1], c[2]])).toEqual([['s1', 'aplicar'], ['m1', 'aplicar']])
    expect(screen.getByText('A proposta venceu.')).toBeTruthy(); expect(screen.getByText('Adicionar 1 à proposta do cliente')).toBeTruthy()
  })

  it('preço novo do mesmo kit: pergunta, e só substitui com o toque', async () => {
    api.listarRespostasKit.mockResolvedValue({ respostas: [resposta({ _id: 'r2', versao: 2, igual: { _id: 'r1', codigo: 'KIT-1001-A', versao: 1, valor: 13000 } })] })
    api.acaoNaRespostaKit.mockResolvedValue({ respostas: [] })
    abrir(); expect(await screen.findByText(/Mesmos equipamentos da 1ª proposta/)).toBeTruthy(); fireEvent.click(screen.getByText('Sim, substituir a antiga'))
    await waitFor(() => expect(api.acaoNaRespostaKit).toHaveBeenCalledWith('p1', 'r2', 'substituir', { antiga_id: 'r1' }))
  })

  it('servidor ainda na versão anterior (sem os campos novos): a tela não quebra', async () => {
    api.listarRespostasKit.mockResolvedValue({ respostas: [resposta(), resposta({ _id: 'r2', distribuidor: 'Bel' })] })
    abrir(); expect(await screen.findByRole('table', { name: 'Comparativo: string' })).toBeTruthy()
  })

  it('compara só as atuais e usa no projeto; motivo da trava aparece', async () => {
    const a = resposta({ estado: 'aprovada' }); const b = resposta({ _id: 'r2', distribuidor: 'Bel', codigo: 'KIT-1001-B', dados: { ...resposta().dados, frete: 0 } })
    api.listarRespostasKit.mockResolvedValue({ respostas: [a, b, resposta({ _id: 'r0', versao: 0, atual: false })] })
    api.acaoNaRespostaKit.mockResolvedValue({ respostas: [a], opcao_id: 'p9', situacao: { liberado: false, motivos: ['Nova X-7K não está no catálogo.'] } })
    abrir(); const tab = within(await screen.findByRole('table', { name: 'Comparativo: string' }))
    expect(tab.getAllByRole('columnheader')).toHaveLength(2); expect(tab.getByText('grátis')).toBeTruthy(); expect(tab.getAllByText('não informado').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('Adicionar à proposta'))
    expect(await screen.findByText(/orçamento ainda não pode sair\. Nova X-7K/)).toBeTruthy(); expect(recarregar).toHaveBeenCalled()
  })

  it('servidor pede confirmação ao usar: mostra o motivo antes', async () => {
    api.listarRespostasKit.mockResolvedValue({ respostas: [resposta({ estado: 'aprovada' })] })
    api.acaoNaRespostaKit.mockRejectedValueOnce(Object.assign(new Error('x'), { corpo: { confirmar: [{ codigo: 'vencida', texto: 'A proposta venceu.' }] } })).mockResolvedValueOnce({ respostas: [] })
    abrir(); fireEvent.click(await screen.findByText('Adicionar à proposta')); fireEvent.click(await screen.findByText('Usar mesmo assim'))
    await waitFor(() => expect(api.acaoNaRespostaKit).toHaveBeenLastCalledWith('p1', 'r1', 'aplicar', { confirmou: ['vencida'] }))
  })
})

describe('Página do distribuidor', () => {
  const pagina = () => render(<MemoryRouter initialEntries={['/kit/abc']}><Routes><Route path="/kit/:token" element={<KitPublico />} /></Routes></MemoryRouter>)
  const resp = (ok, corpo) => Promise.resolve({ ok, status: ok ? 200 : 404, json: () => Promise.resolve(corpo) })
  it('mostra o pedido e envia o arquivo', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation((u, o) => resp(true, o?.method === 'POST' ? { sucesso: true } : { pedido: { empresa: 'Forte Solar', codigo: 'KIT-1001-A', expira_em: '2027-02-01T12:00:00Z', requisitos: { kwp: 9.76, fases: 'trifásica', tensao_v: 380, telhado: { tipo: 'Cerâmico', descricao: '', apoio: 'madeira' } }, topologias: ['string'], kwp_min: 9, kwp_max: null, marca: null, aceita_equivalente: true, cidade: 'Mossoró', uf: 'RN', limite_mb: 10 } }))
    pagina(); expect(await screen.findByText('9,76 kWp (aceito: a partir de 9 kWp)')).toBeTruthy()
    expect(screen.getByText('Enviar orçamento').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Seu orçamento/), { target: { files: [new File(['x'], 'k.pdf')] } }); fireEvent.submit(screen.getByText('Enviar orçamento').closest('form'))
    expect(await screen.findByText(/Recebido: k\.pdf/)).toBeTruthy(); expect(f.mock.calls.at(-1)[0]).toBe('/api/publico/kit/abc/arquivo')
    fireEvent.change(screen.getByLabelText(/Seu orçamento/), { target: { files: [new File(['x'], 'string.pdf'), new File(['y'], 'micro.pdf')] } }); fireEvent.submit(screen.getByText('Enviar orçamento').closest('form'))
    expect(await screen.findByText(/Recebido: k\.pdf, string\.pdf, micro\.pdf/)).toBeTruthy(); expect(f.mock.calls.filter((c) => c[1]?.method === 'POST')).toHaveLength(3); f.mockRestore()
  })
  it('link que não vale mais: só o aviso', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(() => resp(false, { erro: 'Este link não vale mais. Peça um novo a quem enviou.' }))
    pagina(); expect(await screen.findByText(/não vale mais/)).toBeTruthy(); expect(screen.queryByText('Enviar orçamento')).toBeNull(); f.mockRestore()
  })
})
