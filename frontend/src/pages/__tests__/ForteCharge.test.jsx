import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import ForteCharge from '../ForteCharge'
import { lerNumero } from '../../components/charge/formato'

const LOCAL = { _id: 'l1', nome: 'Condomínio Teste', estacao: 'X', uc: '11122233', distribuidora: 'Cosern', vigencias: [{ desde: '2026-01', aliquota_pct: 6, gestao_pct: 3 }] }
const FATURA = { referencia: '2026-12', leitura_anterior: '2026-11-05', leitura_atual: '2026-12-08', distribuidora: 'Cosern', uc: '11122233', total: 2413.3, kwh_faturado: 2290, itens: [{ descricao: 'Consumo', valor: 2413.3, categoria: 'energia', fora_do_calculo: false }] }
const mes = (extra = {}) => ({
  local: LOCAL, mes: '2026-12', so_no_csv: [], fatura: FATURA, pendencias: [], fechamentos: [], mudou_depois_de_fechar: false,
  recargas: [{ _id: 'r1', cliente_nome: 'Ana Teste', contato: '+5584900000001', inicio: '2026-12-02T12:00:00Z', fim: '2026-12-02T13:00:00Z', kwh: 269.24, bruto: 481.95 }],
  calculo: { totais: { recargas: 26, kwh: 269.244, bruto: 481.95, cupons: 0, taxa: 28.61, gestao: 14.46, repasse: 438.88 }, tarifa: { base: 2413.3, kwh_faturado: 2290, valor_kwh: 1.053843, excluido: 0 }, restituicao: 283.74, aliquota_pct: 6, simples: 26.33, resultado: 128.81 },
  ...extra,
})
let chamadas
function servidor(dados, locais = [LOCAL]) {
  chamadas = []
  vi.stubGlobal('fetch', vi.fn(async (url, op = {}) => {
    chamadas.push({ url: String(url), metodo: op.method ?? 'GET', corpo: op.body })
    const corpo = String(url).endsWith('/locais') ? { itens: locais } : String(url).includes('/mes/') && !op.method ? dados : { sucesso: true }
    return { ok: true, status: 200, json: async () => corpo }
  }))
}
beforeEach(() => servidor(mes()))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Forte Charge', () => {
  it('mostra a restituição e todos os custos do mês', async () => {
    render(<ForteCharge />)
    expect(await screen.findByText('R$ 283,74')).toBeTruthy()
    for (const v of ['− R$ 28,61', '− R$ 14,46', 'R$ 438,88', '− R$ 26,33', 'R$ 128,81']) expect(screen.getByText(v)).toBeTruthy()
  })
  it('sem conta de luz, avisa e não deixa fechar', async () => {
    servidor(mes({ fatura: null, pendencias: [{ codigo: 'SEM_FATURA', texto: 'Falta a conta.', bloqueia: true }] }))
    render(<ForteCharge />)
    expect(await screen.findByText(/Falta a conta de luz/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Fechar mês' }).disabled).toBe(true)
  })
  it('fecha só depois da confirmação e envia a justificativa', async () => {
    servidor(mes({ pendencias: [{ codigo: 'MES_ABERTO', texto: 'O mês ainda não terminou.', bloqueia: false }] }))
    render(<ForteCharge />)
    fireEvent.change(await screen.findByLabelText(/Por que fechar/), { target: { value: 'recorte conferido' } })
    fireEvent.click(screen.getByRole('button', { name: 'Fechar mês' }))
    const dialogo = await screen.findByRole('dialog')
    expect(chamadas.some((c) => c.url.endsWith('/fechar'))).toBe(false)
    fireEvent.click([...dialogo.querySelectorAll('button')].at(-1))
    await waitFor(() => expect(chamadas.find((c) => c.url.endsWith('/fechar'))?.corpo).toContain('recorte conferido'))
  })
  it('item marcado como multa sai do cálculo; soma errada impede confirmar', async () => {
    render(<ForteCharge />)
    fireEvent.click(await screen.findByRole('button', { name: 'Corrigir valores' }))
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
    fireEvent.change(screen.getByLabelText('Item 2'), { target: { value: 'Multa' } })
    fireEvent.change(screen.getByLabelText('Tipo do item 2'), { target: { value: 'multa' } })
    fireEvent.change(screen.getByLabelText('Valor do item 2'), { target: { value: '100,00' } })
    expect(screen.getByRole('button', { name: 'Confirmar conta' }).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Total da conta'), { target: { value: '2.513,30' } })
    expect(screen.getByText(/R\$ 2.413,30 ÷ 2.290 = R\$ 1,0538/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar conta' }))
    await waitFor(() => { const c = chamadas.find((x) => x.metodo === 'PUT'); expect(JSON.parse(c.corpo).itens[1]).toMatchObject({ valor: 100, fora_do_calculo: true }) })
  })
  it('manda todos os arquivos juntos e mostra o que aconteceu com cada um', async () => {
    const padrao = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url, op) => (String(url).endsWith('/entrada')
      ? (chamadas.push({ url, corpo: op.body }), { ok: true, status: 200, json: async () => ({ itens: [
        { arquivo: 'c.pdf', tipo: 'conta', mes: '2026-12', local: { _id: 'l1', nome: 'Condomínio Teste' }, situacao: 'gravado', total: 2413.3, kwh: 2290 },
        { arquivo: 'x.pdf', tipo: 'desconhecido', situacao: 'erro', texto: 'Não é conta.' }] }) }) : padrao(url, op))))
    render(<ForteCharge />)
    fireEvent.change(await screen.findByLabelText('Arquivos do condomínio'), { target: { files: [new File(['a'], 'c.pdf'), new File(['b'], 'x.pdf')] } })
    expect(await screen.findByText(/Conta de luz, R\$ 2.413,30/)).toBeTruthy()
    expect(screen.getByText('Não é conta.')).toBeTruthy()
    expect(chamadas.find((c) => c.url.endsWith('/entrada')).corpo.getAll('arquivos')).toHaveLength(2)
    expect(chamadas.find((c) => c.url.endsWith('/entrada')).corpo.get('local_id')).toBe('l1')
    await waitFor(() => expect(chamadas.filter((c) => c.url.endsWith('/locais'))).toHaveLength(2))   // cadastro recarregado
  })
  it('sem a conta do mês, leva ao site da concessionária com os dados para copiar', async () => {
    servidor(mes({ fatura: { ...FATURA, referencia: '2026-11' }, local: { ...LOCAL, titular_documento: '11222333000181' } }))
    render(<ForteCharge />)
    expect((await screen.findByRole('link', { name: /site da Cosern/ })).getAttribute('href')).toBe('https://agenciavirtual.neoenergia.com/')
    expect(screen.getByRole('button', { name: 'Copiar CPF ou CNPJ' }).textContent).toContain('11222333000181')
  })
  it('mostra para onde transferir, ou avisa que falta', async () => {
    servidor(mes({ local: { ...LOCAL, recebimento: { favorecido: 'Condomínio Teste', documento: '', pix: 'pix@condominio.test', banco: '', agencia: '', conta: '' } } }))
    const { unmount } = render(<ForteCharge />)
    expect((await screen.findByRole('button', { name: 'Copiar Chave Pix' })).textContent).toContain('pix@condominio.test')
    unmount(); servidor(mes()); render(<ForteCharge />)
    expect(await screen.findByText(/Falta a chave Pix ou a conta/)).toBeTruthy()
  })
  it('mostra de qual conta vem o kWh e abre cada condomínio separado', async () => {
    servidor(mes(), [LOCAL, { ...LOCAL, _id: 'l2', nome: 'Outro Prédio' }])
    render(<ForteCharge />)
    expect(await screen.findByText(/última conta disponível, de 12\/2026/)).toBeTruthy()
    expect(screen.getByText(/leitura de 05\/11\/2026 a 08\/12\/2026/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Outro Prédio' }))
    await waitFor(() => expect(chamadas.some((x) => x.url.includes('/locais/l2/mes/'))).toBe(true))
    expect(await screen.findByText(/Solte aqui os arquivos de Outro Prédio/)).toBeTruthy()
  })
  it('um condomínio pode ter vários carregadores', async () => {
    const carregadores = [{ _id: 'l1', nome: 'Carregador 1', estacao: 'X' }]
    servidor(mes(), [{ ...LOCAL, carregadores }])
    render(<ForteCharge />)
    fireEvent.click(await screen.findByRole('button', { name: 'Editar local' }))
    expect(screen.queryByRole('button', { name: /Remover carregador/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar carregador' }))
    fireEvent.change(screen.getByLabelText('Nome do carregador 2'), { target: { value: 'Garagem B' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar local' }))
    await waitFor(() => { const c = chamadas.find((x) => x.metodo === 'PUT'); expect(JSON.parse(c.corpo).carregadores).toEqual([carregadores[0], { nome: 'Garagem B', estacao: '' }]) })
  })
  it('com dois carregadores, mostra o consumo de cada um', async () => {
    const base = mes()
    const carregadores = [{ _id: 'l1', nome: 'Carregador 1', recargas: 26, kwh: 269.244, restituicao: 283.74 }, { _id: 'c2', nome: 'Garagem B', recargas: 2, kwh: 15.443, restituicao: 16.27 }]
    servidor(mes({ calculo: { ...base.calculo, carregadores }, recargas: [{ ...base.recargas[0], carregador: 'Garagem B' }] }))
    render(<ForteCharge />)
    const tabela = await screen.findByRole('table', { name: 'Por carregador' })
    expect(tabela.textContent).toContain('Garagem B215,443R$ 16,27')
    expect(screen.getAllByText('Garagem B')).toHaveLength(2)
  })
  it('envio automático nasce desligado e só liga depois da confirmação', async () => {
    const { default: EnvioAutomatico } = await import('../../components/charge/EnvioAutomatico')
    vi.stubGlobal('fetch', vi.fn(async (url, op = {}) => { chamadas.push({ url: String(url), metodo: op.method ?? 'GET', corpo: op.body }); return { ok: true, status: 200, json: async () => ({ itens: [{ local_id: 'l1', nome: 'Condomínio Teste', ativo: false, recebem: ['Ana'], ultimo: null }] }) } }))
    render(<EnvioAutomatico />)
    const caixa = await screen.findByLabelText('Condomínio Teste')
    expect(caixa.checked).toBe(false)
    fireEvent.click(caixa)
    const dialogo = await screen.findByRole('dialog')
    expect(chamadas.some((c) => c.metodo === 'PUT')).toBe(false)
    fireEvent.click([...dialogo.querySelectorAll('button')].at(-1))
    await waitFor(() => expect(JSON.parse(chamadas.find((c) => c.metodo === 'PUT').corpo)).toEqual({ ativo: true }))
  })
  it('mostra o cadastro completo, o que falta e a conta em nome de outro', async () => {
    servidor(mes(), [{ ...LOCAL, documento: '11222333000181', endereco: 'Rua Teste, 1', codigo_cliente: '7000000001', titular_nome: 'Creditos Teste Ltda', contato: { nome: 'Síndica Teste', telefone: '', email: '' }, carregadores: [{ _id: 'l1', nome: 'Carregador 1', estacao: 'X' }, { _id: 'c2', nome: 'Carregador 2', estacao: '' }] }])
    render(<ForteCharge />)
    expect((await screen.findByRole('button', { name: 'Copiar CNPJ do condomínio' })).textContent).toBe('11.222.333/0001-81')
    for (const x of ['Endereço', 'Unidade consumidora', 'Conta contrato', 'Titular da conta', 'Síndico', 'Carregador 1']) expect(screen.getByRole('button', { name: `Copiar ${x}` })).toBeTruthy()
    expect(screen.getByText(/está em nome de Creditos Teste Ltda/)).toBeTruthy()
    expect(screen.getAllByText('Falta preencher').length).toBeGreaterThan(2)
    expect(screen.getByText('A instalar')).toBeTruthy()
  })
  it('sem locais, orienta a cadastrar o primeiro', async () => {
    servidor(null, [])
    render(<ForteCharge />)
    expect(await screen.findByText(/Cadastre o primeiro condomínio/)).toBeTruthy()
  })
  it('lê números em português', () => {
    expect([lerNumero('2.413,30'), lerNumero('6.237'), lerNumero('5.5'), lerNumero('-231,08'), lerNumero('abc'), lerNumero('')]).toEqual([2413.3, 6237, 5.5, -231.08, null, null])
  })
})
