import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import BuscarRecargas, { PAINEL } from '../BuscarRecargas'
import { periodoDaBusca } from '../periodo'

const CODIGO = fs.readFileSync(path.resolve(__dirname, '../../../../public/charge/coletor.js'), 'utf8')
const FORTE = 'https://forte.test'
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.body.innerHTML = '' })

describe('período da busca', () => {
  it('mês passado: PDF inteiro e CSV com um dia a mais', () => {
    expect(periodoDaBusca('2026-12', new Date('2027-01-05T12:00:00Z'))).toMatchObject({ de: '2026-12-01', ate: '2026-12-31', csv_ate: '2027-01-01' })
  })
  it('mês corrente: só até ontem, no horário de Fortaleza', () => {
    expect(periodoDaBusca('2026-12', new Date('2026-12-27T02:00:00Z'))).toMatchObject({ ate: '2026-12-25', csv_ate: '2026-12-26' })
  })
  it('sem dia completo ou mês futuro: não busca', () => {
    expect(periodoDaBusca('2027-01', new Date('2027-01-01T12:00:00Z')).erro).toBeTruthy()
    expect(periodoDaBusca('2027-03', new Date('2027-01-05T12:00:00Z')).erro).toBeTruthy()
    expect(periodoDaBusca('', new Date()).erro).toBeTruthy()
  })
})

/** Roda o favorito com um painel falso; `opener` responde como a aba do Forte Charge. */
function painel({ host = 'zeeflow.cpomanager.com', tipoPdf = 'application/pdf', opener = true } = {}) {
  const ouvintes = new Set(); const enviados = []; const pedidos = []; const alert = vi.fn()
  const responder = (data, origin = FORTE) => [...ouvintes].forEach((h) => h({ origin, data }))
  const janela = {
    addEventListener: (_t, h) => ouvintes.add(h), removeEventListener: (_t, h) => ouvintes.delete(h),
    opener: opener ? { postMessage: (d, alvo) => {
      enviados.push({ d, alvo })
      if (d.tipo === 'charge:pedir-periodo') { responder({ tipo: 'charge:periodo', erro: 'origem falsa' }, 'https://outro.test'); responder({ tipo: 'charge:periodo', de: '2026-11-01', ate: '2026-11-30', csv_ate: '2026-12-01', rotulo: '11/2026' }) }
      if (d.tipo === 'charge:arquivos') responder({ tipo: 'charge:resultado', texto: 'Beverly Hills: gravado' })
    } } : null,
  }
  const doc = { currentScript: { src: `${FORTE}/charge/coletor.js?v=1` }, getElementById: (i) => document.getElementById(i), createElement: (t) => document.createElement(t), body: document.body }
  const buscar = async (u, o) => { pedidos.push([u, o?.method ?? 'GET']); const pdf = u.includes('/pdf?'); return { ok: true, headers: new Headers({ 'content-type': pdf ? tipoPdf : 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${pdf ? 'r.pdf' : 'r.csv'}"` }), arrayBuffer: async () => new ArrayBuffer(4) } }
  new Function('window', 'document', 'location', 'fetch', 'alert', CODIGO)(janela, doc, { hostname: host }, buscar, alert)
  return { enviados, pedidos, alert, aviso: () => document.getElementById('forte-charge-aviso')?.textContent ?? '' }
}
describe('favorito no painel', () => {
  it('baixa CSV e PDF do período e entrega só ao Forte Solar', async () => {
    const p = painel()
    await waitFor(() => expect(p.aviso()).toContain('Beverly Hills: gravado'))
    expect(p.pedidos).toHaveLength(2)
    expect(p.pedidos.every(([, m]) => m === 'GET')).toBe(true)
    expect(p.pedidos[0][0]).toContain('/painel/recargas/csv?q=&start_date=2026-11-01&end_date=2026-12-01')
    expect(p.pedidos[1][0]).toMatch(/start_date=2026-11-01&end_date=2026-11-30.*kind=operator_overview/)
    expect(p.enviados.every((e) => e.alvo === FORTE)).toBe(true)
    expect(p.enviados[1].d.arquivos.map((a) => a.nome)).toEqual(['r.csv', 'r.pdf'])
  })
  it('sessão vencida: avisa e não envia nada', async () => {
    const p = painel({ tipoPdf: 'text/html' })
    await waitFor(() => expect(p.aviso()).toContain('Entre de novo'))
    expect(p.enviados.some((e) => e.d.tipo === 'charge:arquivos')).toBe(false)
  })
  it('fora do painel ou sem a aba do Forte Charge: não busca', () => {
    expect(painel({ host: 'exemplo.test' }).alert).toHaveBeenCalled()
    const p = painel({ opener: false })
    expect(p.aviso()).toContain('Buscar no Clube Charger'); expect(p.pedidos).toHaveLength(0)
  })
})

describe('aba do Forte Charge', () => {
  it('só atende a janela do painel que ela abriu', async () => {
    const janela = { postMessage: vi.fn() }; const onArquivos = vi.fn(async () => ({ texto: 'ok' }))
    vi.spyOn(window, 'open').mockReturnValue(janela)
    render(<BuscarRecargas mes="2026-11" onArquivos={onArquivos} />)
    const mandar = (origin, source, data) => { const e = new MessageEvent('message', { origin, data }); Object.defineProperty(e, 'source', { value: source }); window.dispatchEvent(e) }
    const arquivos = { tipo: 'charge:arquivos', arquivos: [{ nome: 'r.csv', dados: new ArrayBuffer(2) }, { nome: 'r.pdf', dados: new ArrayBuffer(2) }] }
    mandar(PAINEL, janela, arquivos)
    fireEvent.click(screen.getByRole('button', { name: 'Buscar no Clube Charger' }))
    mandar('https://outro.test', janela, arquivos); mandar(PAINEL, { postMessage: vi.fn() }, arquivos)
    expect(onArquivos).not.toHaveBeenCalled()
    mandar(PAINEL, janela, { tipo: 'charge:pedir-periodo' })
    expect(janela.postMessage).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'charge:periodo', de: '2026-11-01', ate: '2026-11-30' }), PAINEL)
    mandar(PAINEL, janela, arquivos)
    await waitFor(() => expect(janela.postMessage).toHaveBeenLastCalledWith({ tipo: 'charge:resultado', texto: 'ok' }, PAINEL))
    expect(onArquivos.mock.calls[0][0].map((f) => f.name)).toEqual(['r.csv', 'r.pdf'])
  })
})
