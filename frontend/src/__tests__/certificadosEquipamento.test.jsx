import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import CertificadosEquipamento from '../components/equipamentos/CertificadosEquipamento'

const eq = { _id: 'e1', tipo: 'inversor', fabricante: 'Marca A', modelo: 'A-5', especificacoes: { certificacoes: 'IEC 62109' } }
let lista; let chamadas
const resp = (d, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 400, json: () => Promise.resolve(d) })

beforeEach(() => {
  lista = []; chamadas = []
  vi.stubGlobal('fetch', vi.fn((url, o = {}) => {
    chamadas.push([o.method ?? 'GET', url, o.body])
    if (o.method === 'POST') { lista = [{ _id: 'c1', tipo: 'iec', norma: 'IEC 62116', pdf_pendente: { sha256: 'x' } }]; return resp({ ok: true, gravados: 2 }) }
    if (o.method === 'DELETE') { lista = []; return resp({ ok: true }) }
    if (url.startsWith('/api/equipamentos?')) return resp({ equipamentos: [eq, { _id: 'e2', fabricante: 'marca a', modelo: 'A-6' }, { _id: 'e3', fabricante: 'Marca AB', modelo: 'AB-1' }] })
    return resp({ ok: true, certificados: lista })
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('CertificadosEquipamento (2026-12-26)', () => {
  it('separa o que a ficha declara do que está anexado', async () => {
    render(<CertificadosEquipamento equipamento={eq} />)
    expect(await screen.findByText(/Declarado na ficha do fabricante: IEC 62109/)).toBeTruthy()
    expect(screen.getByText('Nenhum certificado anexado.')).toBeTruthy()
  })

  it('anexa PDF de IEC para a família e mostra que vai ao OneDrive', async () => {
    render(<CertificadosEquipamento equipamento={eq} />)
    fireEvent.click(await screen.findByText('Adicionar'))
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'iec' } })
    fireEvent.change(screen.getByLabelText('Norma'), { target: { value: 'IEC 62116' } })
    fireEvent.change(screen.getByLabelText(/PDF, até/), { target: { files: [new File(['%PDF-'], 'c.pdf', { type: 'application/pdf' })] } })
    fireEvent.click(screen.getByText('Vale também para outros modelos da marca'))
    fireEvent.click(await screen.findByLabelText('A-6'))
    expect(screen.queryByLabelText('AB-1')).toBeNull()
    fireEvent.click(screen.getByText('Gravar certificado'))
    expect(await screen.findByText(/gravado em 2 modelo/)).toBeTruthy()
    const corpo = chamadas.find(([m]) => m === 'POST')[2]
    expect([corpo.get('tipo'), corpo.get('norma'), corpo.get('outros_ids'), corpo.get('pdf').name]).toEqual(['iec', 'IEC 62116', '["e2"]', 'c.pdf'])
    expect(screen.getByText(/PDF recebido/)).toBeTruthy()
  })

  it('retira só depois de confirmar', async () => {
    lista = [{ _id: 'c1', tipo: 'inmetro', numero: '014713/2024' }]
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const onMudou = vi.fn()
    render(<CertificadosEquipamento equipamento={{ ...eq, documentos_tecnicos: [{ _id: 'ds', tipo: 'datasheet', nome: 'ficha.pdf' }, ...lista] }} onMudou={onMudou} />)
    fireEvent.click(await screen.findByLabelText('Retirar INMETRO'))
    expect(chamadas.some(([m]) => m === 'DELETE')).toBe(false)
    confirmar.mockReturnValue(true)
    fireEvent.click(screen.getByLabelText('Retirar INMETRO'))
    await waitFor(() => expect(screen.getByText('Nenhum certificado anexado.')).toBeTruthy())
    expect(onMudou).toHaveBeenCalledTimes(1)
  })
})
