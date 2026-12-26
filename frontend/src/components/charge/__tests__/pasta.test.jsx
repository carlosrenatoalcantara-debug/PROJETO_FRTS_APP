import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { copiar } from '../onedrive'
import Pasta from '../Pasta'

/** Pasta de mentira com a mesma interface do navegador. */
function dir(name = 'raiz') {
  const filhos = new Map()
  const pegar = (n, op, novo) => { if (!filhos.has(n)) { if (!op?.create) throw Object.assign(new Error('não há'), { name: 'NotFoundError' }); filhos.set(n, novo()) } return filhos.get(n) }
  return { name, filhos, getDirectoryHandle: async (n, op) => pegar(n, op, () => dir(n)),
    getFileHandle: async (n, op) => pegar(n, op, () => { const f = { dados: '', getFile: async () => ({ size: f.dados.length }), createWritable: async () => ({ write: async (d) => { f.dados = d }, close: async () => {} }) }; return f }) }
}
const PASTAS = [
  { local_id: 'l1', pasta: 'Alvorada', arquivos: [{ _id: 'a', tipo: 'conta', caminho: ['Contas de energia', '2026', '12-2026.pdf'] }] },
  { local_id: 'l2', pasta: 'Beverly', arquivos: [{ _id: 'b', tipo: 'conta', caminho: ['Contas de energia', '2026', '11-2026.pdf'] }] },
]
beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ itens: PASTAS }) }))))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('cópia para o OneDrive', () => {
  it('cria a pasta de cada condomínio, copia só o que falta e nunca sobrescreve', async () => {
    const raiz = dir(); const baixar = vi.fn(async (a) => `pdf ${a._id}`)
    expect(await copiar(raiz, PASTAS, baixar)).toEqual({ novos: 2, falhas: [] })
    expect([...raiz.filhos.keys()]).toEqual(['Alvorada', 'Beverly'])
    const conta = raiz.filhos.get('Alvorada').filhos.get('Contas de energia').filhos.get('2026').filhos.get('12-2026.pdf')
    expect(conta.dados).toBe('pdf a')
    conta.dados = 'anotado pela pessoa'
    expect(await copiar(raiz, PASTAS, baixar)).toEqual({ novos: 0, falhas: [] })
    expect(conta.dados).toBe('anotado pela pessoa'); expect(baixar).toHaveBeenCalledTimes(2)
  })
  it('arquivo vazio de gravação interrompida é refeito; uma falha não para as outras', async () => {
    const raiz = dir()
    const r = await copiar(raiz, PASTAS, async (a) => { if (a._id === 'a') throw new Error('caiu'); return 'ok' })
    expect(r.novos).toBe(1); expect(r.falhas).toHaveLength(1)
    const y = raiz.filhos.get('Beverly').filhos.get('Contas de energia').filhos.get('2026').filhos.get('11-2026.pdf'); y.dados = ''
    expect((await copiar(raiz, [PASTAS[1]], async () => 'de novo')).novos).toBe(1)
  })
})
describe('pasta na tela', () => {
  it('mostra só os arquivos do condomínio aberto', async () => {
    render(<Pasta local={{ _id: 'l1', nome: 'Alvorada' }} podeEditar />)
    expect(await screen.findByText('12-2026.pdf')).toBeTruthy()
    expect(screen.queryByText('11-2026.pdf')).toBeNull()
  })
  it('guarda documento no condomínio aberto', async () => {
    render(<Pasta local={{ _id: 'l1', nome: 'Alvorada' }} podeEditar />)
    fireEvent.change(await screen.findByLabelText('Documentos do condomínio'), { target: { files: [new File(['%PDF-'], 'contrato.pdf')] } })
    await waitFor(() => expect(fetch.mock.calls.some(([u, o]) => String(u).endsWith('/locais/l1/documentos') && o.method === 'POST' && o.body.get('tipo') === 'documento')).toBe(true))
  })
})
