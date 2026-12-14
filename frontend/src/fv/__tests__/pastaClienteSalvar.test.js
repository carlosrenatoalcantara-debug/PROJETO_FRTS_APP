import { describe, it, expect, vi, beforeEach } from 'vitest'

const api = vi.hoisted(() => ({ obterPastaClienteHomologacao: vi.fn() }))
vi.mock('../api/agregadosFvApi', () => api)
import { salvarNaPastaDoCliente } from '../utils/pastaClienteOneDrive'

// Pasta em memória: getDirectoryHandle/getFileHandle como o navegador.
function pasta(nome = 'raiz') {
  const dirs = new Map(); const files = new Map()
  const nf = () => Object.assign(new Error('x'), { name: 'NotFoundError' })
  return { name: nome, dirs, files,
    async getDirectoryHandle(n, { create } = {}) { if (!dirs.has(n)) { if (!create) throw nf(); dirs.set(n, pasta(n)) } return dirs.get(n) },
    async getFileHandle(n, { create } = {}) { if (!files.has(n)) { if (!create) throw nf(); files.set(n, { conteudo: null }) }
      const f = files.get(n); return { createWritable: async () => ({ write: async (b) => { f.conteudo = b }, close: async () => {} }) } } }
}

describe('salvarNaPastaDoCliente', () => {
  let raiz
  beforeEach(() => {
    raiz = pasta()
    window.showDirectoryPicker = vi.fn().mockResolvedValue(raiz)
    api.obterPastaClienteHomologacao.mockResolvedValue({ ok: true, faltando: [], caminho_cliente: '2026/Fulano - 11144477735' })
  })
  it('grava na pasta raiz do cliente (ano/Nome - CPF) e cria o que falta', async () => {
    const r = await salvarNaPastaDoCliente('p1', 'Contrato 1.pdf', 'blob')
    expect(r).toBe('2026/Fulano - 11144477735/Contrato 1.pdf')
    expect(raiz.dirs.get('2026').dirs.get('Fulano - 11144477735').files.get('Contrato 1.pdf').conteudo).toBe('blob')
  })
  it('nunca sobrescreve: arquivo existente ganha (2)', async () => {
    await salvarNaPastaDoCliente('p1', 'Contrato 1.pdf', 'a')
    const r = await salvarNaPastaDoCliente('p1', 'Contrato 1.pdf', 'b')
    expect(r.endsWith('Contrato 1 (2).pdf')).toBe(true)
    expect(raiz.dirs.get('2026').dirs.get('Fulano - 11144477735').files.get('Contrato 1.pdf').conteudo).toBe('a')
  })
  it('sem CPF/CNPJ não pede pasta nem grava', async () => {
    api.obterPastaClienteHomologacao.mockResolvedValue({ ok: false, faltando: ['cpf_cnpj'] })
    await expect(salvarNaPastaDoCliente('p1', 'x.pdf', 'b')).rejects.toThrow(/CPF\/CNPJ/)
    expect(window.showDirectoryPicker).not.toHaveBeenCalled()
  })
})
