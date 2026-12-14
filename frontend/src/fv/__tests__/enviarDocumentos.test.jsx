import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ obterPastaClienteHomologacao: vi.fn(), enviarDocumentosPorEmail: vi.fn() }))
vi.mock('../api/agregadosFvApi', () => api)
import EnviarDocumentos from '../componentes/EnviarDocumentos'
import { linkWhatsAppAviso, listarArquivosDoProjeto } from '../utils/pastaClienteOneDrive'

// jsdom não tem File#arrayBuffer: arquivo falso com o que o código usa.
const arq = (nome, conteudo = 'x') => ({ kind: 'file', getFile: async () => ({ name: nome, size: conteudo.length, arrayBuffer: async () => new TextEncoder().encode(conteudo).buffer }) })
function pasta(filhos) {
  return { kind: 'directory',
    async getDirectoryHandle(n) { const f = filhos[n]; if (!f || f.kind !== 'directory') throw Object.assign(new Error('x'), { name: 'NotFoundError' }); return f },
    async *entries() { for (const [n, h] of Object.entries(filhos)) yield [n, h] } }
}
const arvore = () => pasta({ 2026: pasta({ 'Fulano - 11144477735': pasta({ Casa: pasta({
  'Contrato 1.pdf': arq('Contrato 1.pdf', 'pdf'), 'anotacao.txt': arq('anotacao.txt'),
  Cosern: pasta({ 'Homologação (2600000001)': pasta({ 'Formulário.pdf': arq('Formulário.pdf') }) }),
}) }) }) })

beforeEach(() => {
  api.obterPastaClienteHomologacao.mockReset().mockResolvedValue({ ok: true, faltando: [], gravado: '2026/Fulano - 11144477735/Casa', projeto: 'Casa',
    contato: { email: 'cliente@teste.invalid', telefone: '(84) 99999-0000', nome: 'Fulano de Tal' } })
  api.enviarDocumentosPorEmail.mockReset().mockResolvedValue({ enviado: true })
  window.showDirectoryPicker = vi.fn().mockResolvedValue(arvore())
})

describe('linkWhatsAppAviso', () => {
  it('monta o aviso curto com DDI 55 e sem anexo', () => {
    const l = linkWhatsAppAviso('(84) 99999-0000', { nome: 'Fulano de Tal', projeto: 'Casa', email: 'a@b.co' })
    expect(l.startsWith('https://wa.me/5584999990000?text=')).toBe(true)
    expect(decodeURIComponent(l)).toMatch(/Olá, Fulano! Enviamos um e-mail para a@b\.co com a documentação do projeto Casa/)
  })
  it('telefone que não serve → null', () => { expect(linkWhatsAppAviso('123')).toBeNull(); expect(linkWhatsAppAviso(null)).toBeNull() })
})

describe('listarArquivosDoProjeto', () => {
  it('lista PDF da raiz e da pasta Cosern; ignora tipo não enviável', async () => {
    const l = await listarArquivosDoProjeto(arvore(), '2026/Fulano - 11144477735/Casa')
    expect(l.map((a) => a.rotulo)).toEqual(['Contrato 1.pdf', 'Cosern/Homologação (2600000001)/Formulário.pdf'])
  })
  it('caminho inexistente: orienta a escolher a pasta certa', async () => {
    await expect(listarArquivosDoProjeto(arvore(), '2026/Outro/Casa')).rejects.toThrow(/Escolha a pasta/)
  })
})

describe('EnviarDocumentos', () => {
  it('lê a pasta, só envia o que o operador marca, e oferece o aviso por WhatsApp', async () => {
    render(<EnviarDocumentos projetoId="p1" />)
    fireEvent.click(screen.getByText('Enviar documentos ao cliente'))
    fireEvent.click(await screen.findByText('Ler a pasta do projeto'))
    expect(await screen.findByText('Contrato 1.pdf')).toBeTruthy()
    expect(screen.queryByText('anotacao.txt')).toBeNull()
    expect((screen.getByLabelText('Para')).value).toBe('cliente@teste.invalid')
    expect(screen.getByText(/Enviar 0 arquivo/).closest('button').disabled).toBe(true)   // nada marcado: nada sai
    fireEvent.click(screen.getByLabelText(/Contrato 1\.pdf/))
    fireEvent.click(screen.getByText(/Enviar 1 arquivo/))
    await waitFor(() => expect(api.enviarDocumentosPorEmail).toHaveBeenCalledTimes(1))
    const [id, corpo] = api.enviarDocumentosPorEmail.mock.calls[0]
    expect(id).toBe('p1')
    expect(corpo.para).toBe('cliente@teste.invalid')
    expect(corpo.arquivos).toEqual([{ nome: 'Contrato 1.pdf', base64: btoa('pdf') }])
    expect(await screen.findByText(/E-mail enviado para cliente@teste.invalid com 1 arquivo/)).toBeTruthy()
    expect(screen.getByText(/Avisar por WhatsApp/).getAttribute('href')).toMatch(/^https:\/\/wa\.me\/5584999990000/)
  })
  it('pasta ainda não criada: manda criar antes e não abre o seletor', async () => {
    api.obterPastaClienteHomologacao.mockResolvedValue({ ok: true, faltando: [], gravado: null, contato: {} })
    render(<EnviarDocumentos projetoId="p1" />)
    fireEvent.click(screen.getByText('Enviar documentos ao cliente'))
    fireEvent.click(await screen.findByText('Ler a pasta do projeto'))
    expect(await screen.findByText(/ainda não foi criada/)).toBeTruthy()
    expect(window.showDirectoryPicker).not.toHaveBeenCalled()
  })
})
