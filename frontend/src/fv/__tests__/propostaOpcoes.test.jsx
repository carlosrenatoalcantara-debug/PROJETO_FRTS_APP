import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

/**
 * FV-DOM-032 — opções concorrentes da mesma proposta.
 *
 * O que estes testes protegem:
 *  1. a etapa Proposta vem depois do Orçamento; Aprovação é seção dela;
 *  2. sem grupo, a tela explica e leva ao Orçamento (opções nascem lá);
 *  3. (2026-12-01) aceitar = aprovar e congelar, num clique;
 *  4. o aceite é oferecido enquanto nenhuma opção foi aceita;
 *  5. depois do aceite, a escolhida é marcada e as demais são declaradas
 *     "não escolhidas" — sem sumirem da lista (regras 6 e 9);
 *  6. a tela não reimplementa a regra 8: exibe o erro do servidor.
 *
 * FV-UX-035 acrescenta:
 *  7. o aceite só é OFERECIDO depois que a proposta foi enviada ao cliente;
 *  8. a tela mostra o link do cliente e o que o tracking já registrou.
 */

const listarOpcoes = vi.fn()
const criarOpcao = vi.fn()
const aceitarOpcao = vi.fn()
const enviarProposta = vi.fn()
const obterEnvioDaProposta = vi.fn()
const registrarCanalDaProposta = vi.fn()
const cancelarAceite = vi.fn()
const baixarPdfDaProposta = vi.fn()
const baixarPdfDoGrupo = vi.fn()
const calcularFinanceiro = vi.fn()
const garantirGrupoDaOpcao = vi.fn()
const navegar = vi.fn()

vi.mock('../api/agregadosFvApi', () => ({
  garantirGrupoDaOpcao: (...a) => garantirGrupoDaOpcao(...a),
  listarOpcoes: (...a) => listarOpcoes(...a),
  criarOpcao: (...a) => criarOpcao(...a),
  aceitarOpcao: (...a) => aceitarOpcao(...a),
  enviarProposta: (...a) => enviarProposta(...a),
  obterEnvioDaProposta: (...a) => obterEnvioDaProposta(...a),
  registrarCanalDaProposta: (...a) => registrarCanalDaProposta(...a),
  cancelarAceite: (...a) => cancelarAceite(...a),
  baixarPdfDaProposta: (...a) => baixarPdfDaProposta(...a),
  baixarPdfDoGrupo: (...a) => baixarPdfDoGrupo(...a),
  calcularFinanceiro: (...a) => calcularFinanceiro(...a),
}))
vi.mock('react-router-dom', () => ({
  useParams: () => ({ id: 'p1' }),
  useNavigate: () => navegar,
}))

const PROJETO = { _id: 'p1', nome: 'Proposta X',
  clienteId: { nome: 'Maria Silva', telefone: '(84) 99999-0000', email: 'maria@exemplo.com' } }
vi.mock('../providers/ProjetoProvider', () => ({
  useProjeto: () => ({
    projetoId: 'p1', projeto: PROJETO, carregando: false, erro: null,
    acoes: { recarregar: vi.fn() },
  }),
}))

import EtapaProposta, { passosDaSituacao } from '../paginas/etapas/EtapaProposta'
import { resumoDoKit } from '../componentes/KitDaOpcao'
import { ETAPAS_FLUXO, etapaPorChave, vizinhas } from '../fluxo'

const OP1 = { _id: 'p1', nome: 'Proposta X — Opção 01', opcao_rotulo: 'Opção 01',
  opcao_numero: 1, status: 'rascunho', proposta_aceite: { aceita: false },
  kit: { potencia_kwp: 15.6 } }
const OP2 = { _id: 'p2', nome: 'Proposta X — Opção 02', opcao_rotulo: 'Opção 02',
  opcao_numero: 2, status: 'rascunho', proposta_aceite: { aceita: false } }

const montar = async () => {
  render(<EtapaProposta />)
  await waitFor(() => expect(screen.queryByText('Carregando opções…')).toBe(null))
}

/** Estado de envio: por padrão, a proposta JÁ foi enviada e está vigente. */
const ENVIADA = {
  enviada: true, vigente: true, envios: 1,
  ultimo: { share_id: 'ENVIO-1', token: 'tok123', url: 'http://app/proposta/tok123',
    criado_em: '2026-08-25T12:00:00Z', validade: '2026-09-24T12:00:00Z',
    snapshot_hash: 'abc123', visualizacoes: 0, primeiro_acesso: null, ultimo_acesso: null,
    escopo: 'completo', opcoes: ['p1', 'p2'] },
}
const FIN = {
  payback: { anos: 3.4 }, tir: { convergiu: true, valor_aa_pct: 28.5 }, vpl: { valor_r: 45000 },
  economia: { anual_1ano_r: 6800, horizonte_r: 250000 }, lacunas: [],
  premissas: { taxa_desconto_aa_pct: 10, inflacao_energia_aa_pct: 6, horizonte_anos: 25, tarifa_kwh: 0.95 },
  entradas: { investimento_r: 30000, geracao_anual_kwh: 12000 }, contrato_versao: 'v1',
}
const NAO_ENVIADA = { enviada: false, vigente: false, envios: 0, ultimo: null }

beforeEach(() => {
  vi.clearAllMocks()
  listarOpcoes.mockResolvedValue({ proposta_grupo_id: null, opcoes: [], aceita: null })
  garantirGrupoDaOpcao.mockRejectedValue(Object.assign(new Error('Salve um orçamento'), { codigo: 'SEM_ORCAMENTO' }))
  obterEnvioDaProposta.mockResolvedValue(ENVIADA)
  calcularFinanceiro.mockResolvedValue({ financeiro: FIN })
})

// ═══ 1 · Lugar no fluxo ═════════════════════════════════════════════════════
describe('FV-DOM-032 · lugar no fluxo', () => {
  // FV-COM-001: gera-se a proposta, DEPOIS ela vai para aprovação (envio e aceite).
  it('1 · Proposta vem depois do Orçamento; Aprovação é seção dela', () => {
    const chaves = ETAPAS_FLUXO.map((e) => e.chave)
    expect(chaves.indexOf('proposta')).toBeGreaterThan(chaves.indexOf('orcamentos'))
    expect(chaves.indexOf('proposta')).toBeLessThan(chaves.indexOf('aprovacao'))
    expect(vizinhas('proposta').proxima).toBe('aprovacao')
    expect(etapaPorChave('proposta')).toMatchObject({ rotulo: 'Proposta', agregado: 'ProjetoFV' })
    expect(etapaPorChave('aprovacao').secaoDe).toBe('proposta')
  })
})

// ═══ 2 · Sem grupo ══════════════════════════════════════════════════════════
describe('FV-DOM-032 · projeto sem opções', () => {
  it('2 · explica e leva ao Orçamento — a Proposta não cria opção', async () => {
    await montar()
    expect(screen.getByText(/ainda não tem opções de proposta/)).toBeTruthy()
    expect(screen.queryByText('Criar nova opção')).toBe(null)
    fireEvent.click(screen.getByText('Ir para o Orçamento'))
    expect(navegar).toHaveBeenCalledWith('/fv/projetos/p1/orcamentos')
  })

  it('2b · opção única com orçamento vira "Opção 01" — sem laço com o Orçamento', async () => {
    listarOpcoes
      .mockResolvedValueOnce({ proposta_grupo_id: null, opcoes: [], aceita: null })
      .mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1], aceita: null })
    garantirGrupoDaOpcao.mockResolvedValue({ sucesso: true, proposta_grupo_id: 'g1', convertido: true })
    await montar()
    await waitFor(() => expect(screen.queryByText(/ainda não tem opções de proposta/)).toBe(null))
    expect(garantirGrupoDaOpcao).toHaveBeenCalledWith('p1')
    expect(screen.getAllByText(/Opção 01/).length).toBeGreaterThan(0)
  })

  it('3 · com opções, também não há "Criar nova opção"', async () => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, OP2], aceita: null })
    await montar()
    expect(screen.queryByText('Criar nova opção')).toBe(null)
    expect(screen.queryByText('+ Nova opção')).toBe(null)
  })
})

// ═══ 3 · Com opções ═════════════════════════════════════════════════════════
describe('FV-DOM-032 · grupo com duas opções', () => {
  beforeEach(() => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, OP2], aceita: null })
  })

  it('4 · lista as duas, na ordem, e marca a que está em edição', async () => {
    await montar()
    expect(screen.getByText('Opção 01')).toBeTruthy()
    expect(screen.getByText('Opção 02')).toBeTruthy()
    expect(screen.getByText('(em edição)')).toBeTruthy()
    expect(screen.getByText(/15,6 kWp/)).toBeTruthy()
  })

  it('5 · antes do aceite: Aceitar, Editar orçamento, PDF e Enviar só esta, numa coluna', async () => {
    await montar()
    const col = screen.getByTestId('botoes-p2')
    expect([...col.querySelectorAll('button')].map((b) => b.textContent))
      .toEqual(['Aceitar esta opção', 'Editar orçamento', 'PDF desta opção', 'Enviar só esta opção'])
    expect(screen.getAllByText('Aceitar esta opção')).toHaveLength(2)
  })

  it('6 · aceitar chama o servidor com a opção escolhida e vai para ela', async () => {
    aceitarOpcao.mockResolvedValue({ sucesso: true })
    await montar()
    fireEvent.click(screen.getAllByText('Aceitar esta opção')[1])
    await waitFor(() => expect(aceitarOpcao).toHaveBeenCalledWith('p2'))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/fv/projetos/p2/proposta'))
  })

  it('6b · aceitar a opção aberta fica, relê e diz que aprovou e congelou', async () => {
    aceitarOpcao.mockResolvedValue({ sucesso: true })
    await montar()
    fireEvent.click(screen.getAllByText('Aceitar esta opção')[0])
    await waitFor(() => expect(aceitarOpcao).toHaveBeenCalledWith('p1'))
    await waitFor(() => expect(listarOpcoes).toHaveBeenCalledTimes(2))
    expect(navegar).not.toHaveBeenCalled()
    expect(screen.getByText(/orçamento aprovado e congelado/)).toBeTruthy()
  })

  it('7 · aprovação impossível: o erro do SERVIDOR aparece', async () => {
    aceitarOpcao.mockRejectedValue(Object.assign(
      new Error('Esta opção não tem orçamento salvo — salve o orçamento antes do aceite.'),
      { codigo: 'ORCAMENTO_AUSENTE' }))
    await montar()
    fireEvent.click(screen.getAllByText('Aceitar esta opção')[0])
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/ORCAMENTO_AUSENTE/))
  })

  it('7b · editar orçamento leva ao Orçamento DAQUELA opção', async () => {
    await montar()
    fireEvent.click(screen.getAllByText('Editar orçamento')[1])
    expect(navegar).toHaveBeenCalledWith('/fv/projetos/p2/orcamentos')
  })
})

// ═══ 4 · Depois do aceite ═══════════════════════════════════════════════════
describe('FV-DOM-032 · depois do aceite', () => {
  const ACEITA = { ...OP2, proposta_aceite: { aceita: true },
    orcamento: { estado: 'APROVADO', total_venda_r: 1 }, baseline: { hash: 'h' } }
  beforeEach(() => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, ACEITA], aceita: ACEITA })
  })

  it('8 · aceita em verde com Cancelar aceite, PDF e Enviar só esta', async () => {
    await montar()
    expect(screen.getByTestId('cartao-p2').className).toMatch(/emerald/)
    const col = screen.getByTestId('botoes-p2')
    expect([...col.querySelectorAll('button')].map((b) => b.textContent))
      .toEqual(['Cancelar aceite', 'PDF desta opção', 'Enviar só esta opção'])
    expect(screen.getByText('Orçamento aprovado e congelado.')).toBeTruthy()
  })

  it('9 · a não escolhida fica cinza, só com o PDF, e texto curto', async () => {
    await montar()
    expect(screen.getByTestId('cartao-p1').className).toMatch(/bg-slate-50/)
    const col = screen.getByTestId('botoes-p1')
    expect([...col.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['PDF desta opção'])
    expect(screen.getByText('Não escolhida.')).toBeTruthy()
    expect(screen.queryByText('Aceitar esta opção')).toBe(null)
    expect(screen.getByText('Opção 01')).toBeTruthy()          // a perdedora não some
  })

  it('10 · não há mais a seção separada de aprovação nem o banner verde', async () => {
    await montar()
    expect(screen.queryByTestId('aceite-atual')).toBe(null)
    expect(screen.queryByText(/ato separado de aprovar/)).toBe(null)
    expect(screen.queryByText('Aprovar e congelar')).toBe(null)
  })

  it('10b · aceite antigo sem aprovação oferece "Aprovar e congelar"', async () => {
    const LEGADA = { ...ACEITA, orcamento: { estado: 'RASCUNHO', total_venda_r: 1 }, baseline: null }
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, LEGADA], aceita: LEGADA })
    aceitarOpcao.mockResolvedValue({ sucesso: true })
    await montar()
    fireEvent.click(screen.getByText('Aprovar e congelar'))
    await waitFor(() => expect(aceitarOpcao).toHaveBeenCalledWith('p2'))
  })
})

// ═══ FV-UX-035 · o envio precede o aceite ═══════════════════════════════════
describe('FV-UX-035 · envio da proposta ao cliente', () => {
  beforeEach(() => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, OP2], aceita: null })
  })

  it('10 · sem envio, o aceite fica desabilitado', async () => {
    obterEnvioDaProposta.mockResolvedValue(NAO_ENVIADA)
    await montar()
    expect(screen.getByText('Proposta ainda não enviada')).toBeTruthy()
    for (const b of screen.getAllByText('Aceitar esta opção')) expect(b.closest('button').disabled).toBe(true)
  })

  it('11 · com envio vigente, o aceite é oferecido; o envio é o cabeçalho das opções', async () => {
    await montar()
    const bloco = screen.getByTestId('opcoes-da-proposta')
    expect(bloco.textContent).toMatch(/^Proposta enviada ao cliente/)
    for (const b of screen.getAllByText('Aceitar esta opção')) expect(b.closest('button').disabled).toBe(false)
  })

  it('12 · link expirado bloqueia o aceite e diz por quê', async () => {
    obterEnvioDaProposta.mockResolvedValue({ ...ENVIADA, vigente: false })
    await montar()
    expect(screen.getByText(/O link expirou/)).toBeTruthy()
    for (const b of screen.getAllByText('Aceitar esta opção')) expect(b.closest('button').disabled).toBe(true)
  })

  it('12b · envio de uma opção só: a outra fica fora e não pode ser aceita', async () => {
    obterEnvioDaProposta.mockResolvedValue({ ...ENVIADA, ultimo: { ...ENVIADA.ultimo, escopo: 'opcao', opcoes: ['p2'] } })
    await montar()
    const [a1, a2] = screen.getAllByText('Aceitar esta opção')
    expect(a1.closest('button').disabled).toBe(true)
    expect(a2.closest('button').disabled).toBe(false)
    expect(screen.getByText(/Fora do último envio/)).toBeTruthy()
  })

  it('13 · exibe o link do cliente e o que o tracking registrou', async () => {
    obterEnvioDaProposta.mockResolvedValue({ ...ENVIADA,
      ultimo: { ...ENVIADA.ultimo, visualizacoes: 3, ultimo_acesso: '2026-08-25T15:00:00Z' } })
    await montar()
    expect(screen.getByText('http://app/proposta/tok123')).toBeTruthy()
    expect(screen.getByText(/Aberto 3×/)).toBeTruthy()
  })

  it('14 · gerar o link chama o servidor (sem e-mail automático) e recarrega o estado', async () => {
    obterEnvioDaProposta.mockResolvedValue(NAO_ENVIADA)
    enviarProposta.mockResolvedValue({ sucesso: true })
    await montar()
    fireEvent.click(screen.getByText('Gerar link da proposta'))
    await waitFor(() => expect(enviarProposta).toHaveBeenCalledWith('p1', { enviar_email: false }))
    await waitFor(() => expect(obterEnvioDaProposta.mock.calls.length).toBe(2))
  })

  it('15 · a tela não decide o envio — só reflete o servidor', () => {
    const fonte = readFileSync(resolve(process.cwd(), 'src/fv/paginas/etapas/EtapaProposta.jsx'), 'utf8')
    expect(/validade\s*=|calcularValidade|gerarToken/.test(fonte)).toBe(false)
    expect(fonte.includes('!envio?.enviada || !envio?.vigente')).toBe(true)
  })
})

// ═══ PDF ════════════════════════════════════════════════════════════════════
describe('PDF da proposta', () => {
  beforeEach(() => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, OP2], aceita: null })
    baixarPdfDoGrupo.mockResolvedValue(new Blob(['%PDF'], { type: 'application/pdf' }))
    global.URL.createObjectURL = vi.fn(() => 'blob:fake')
    global.URL.revokeObjectURL = vi.fn()
    window.open = vi.fn(() => ({}))
  })

  it('16 · PDF completo alinhado ao título, pede o documento do GRUPO', async () => {
    await montar()
    const botao = screen.getByTestId('pdf-proposta-grupo')
    expect(botao.textContent).toBe('PDF da proposta completa (2 opções)')
    expect(botao.parentElement.textContent).toMatch(/^Proposta/)
    fireEvent.click(botao)
    await waitFor(() => expect(baixarPdfDoGrupo).toHaveBeenCalledWith('p1', null))
    expect(aceitarOpcao).not.toHaveBeenCalled()
    expect(enviarProposta).not.toHaveBeenCalled()
  })

  it('16b · PDF sem foto aérea por falta do "É aqui": a tela diz o que fazer', async () => {
    const blob = new Blob(['%PDF'], { type: 'application/pdf' }); blob.fotoLocal = 'sem_ponto'
    baixarPdfDoGrupo.mockResolvedValueOnce(blob)
    await montar()
    fireEvent.click(screen.getByTestId('pdf-proposta-grupo'))
    const aviso = await screen.findByTestId('aviso-foto-aerea')
    expect(aviso.textContent).toMatch(/É aqui \(local exato\)/)
    expect(aviso.textContent).toMatch(/É aqui/)
  })

  it('16c · PDF com foto: nenhum aviso', async () => {
    const blob = new Blob(['%PDF'], { type: 'application/pdf' }); blob.fotoLocal = 'ok'
    baixarPdfDoGrupo.mockResolvedValueOnce(blob)
    await montar()
    fireEvent.click(screen.getByTestId('pdf-proposta-grupo'))
    await waitFor(() => expect(window.open).toHaveBeenCalled())
    expect(screen.queryByTestId('aviso-foto-aerea')).toBeNull()
  })

  it('17 · PDF desta opção: o MESMO documento, só com ela', async () => {
    await montar()
    fireEvent.click(screen.getAllByText('PDF desta opção')[1])
    await waitFor(() => expect(baixarPdfDoGrupo).toHaveBeenCalledWith('p1', ['p2']))
    expect(window.open).toHaveBeenCalled()
  })

  it('18 · o erro REAL do backend chega ao operador', async () => {
    baixarPdfDoGrupo.mockRejectedValue(Object.assign(new Error('Projeto não encontrado'), { codigo: 'NAO_ENCONTRADO' }))
    await montar()
    fireEvent.click(screen.getAllByText('PDF desta opção')[0])
    await waitFor(() => expect(screen.getByText(/Projeto não encontrado \(NAO_ENCONTRADO\)/)).toBeTruthy())
  })

  it('19 · a tela não monta documento nenhum — só pede', () => {
    const fonte = readFileSync(resolve(process.cwd(), 'src/fv/paginas/etapas/EtapaProposta.jsx'), 'utf8')
    expect(/jsPDF|pdfkit/i.test(fonte)).toBe(false)
    expect(fonte.includes('baixarPdfDoGrupo')).toBe(true)
  })
})

// ═══ Situação ═══════════════════════════════════════════════════════════════
describe('Proposta · situação no topo', () => {
  const COM_ORC = (o, estado = 'RASCUNHO', extra = {}) => ({ ...o, orcamento: { estado, total_venda_r: 26840 }, ...extra })

  it('23 · passos: orçamento, envio por canal, leitura e aceite (aprovado e congelado) num só', () => {
    const op1 = COM_ORC(OP1)
    const op2 = COM_ORC(OP2, 'APROVADO', { baseline: { hash: 'h' }, proposta_aceite: { aceita: true } })
    const envio = { ...ENVIADA, canais: [{ canal: 'whatsapp', em: '2026-11-30T22:12:00Z' }],
      ultimo: { ...ENVIADA.ultimo, visualizacoes: 2 } }
    const p = passosDaSituacao({ opcoes: [op1, op2], envio, aceita: op2 })
    expect(p.map((x) => x.rotulo)).toEqual(
      ['Orçamento salvo', 'Enviada ao cliente', 'Visualizada pelo cliente', 'Aceita, aprovada e congelada'])
    expect(p.map((x) => x.feito)).toEqual([true, true, true, true])
    expect(p[0].detalhe).toBe('2 de 2 opções')
    expect(p[1].detalhe).toMatch(/^WhatsApp /)
    expect(p[2].detalhe).toBe('2 visualizações')
    expect(p[3].detalhe).toBe('Opção 02')
  })

  it('24 · sem canal registrado diz isso; aceite sem aprovação não conta como feito', () => {
    const p = passosDaSituacao({ opcoes: [OP1], envio: ENVIADA, aceita: null })
    expect(p[0]).toMatchObject({ feito: false, detalhe: '0 de 1 opção' })
    expect(p[1].detalhe).toBe('link gerado; canal não registrado')
    const leg = passosDaSituacao({ opcoes: [OP1], envio: ENVIADA, aceita: COM_ORC(OP1) })
    expect(leg[3]).toMatchObject({ feito: false, detalhe: 'Opção 01: aceite sem orçamento aprovado' })
  })

  it('25 · a situação foi para o topo do projeto: a Proposta não a repete', async () => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, OP2], aceita: null })
    await montar()
    expect(screen.queryByTestId('situacao-proposta')).toBe(null)
  })
})

// ═══ Envio por canal ════════════════════════════════════════════════════════
describe('Proposta · envio completo por canal', () => {
  beforeEach(() => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, OP2], aceita: null })
    registrarCanalDaProposta.mockResolvedValue({ sucesso: true })
  })

  const canalCompleto = (rotulo) => within(screen.getByTestId('canais-completa')).getByText(rotulo)

  it('26 · WhatsApp abre o wa.me do cliente com o link VIGENTE e registra o canal', async () => {
    const aba = { location: { href: '' }, close: vi.fn() }
    window.open = vi.fn(() => aba)
    await montar()
    fireEvent.click(canalCompleto('WhatsApp'))
    await waitFor(() => expect(registrarCanalDaProposta).toHaveBeenCalledWith('p1', 'whatsapp'))
    expect(enviarProposta).not.toHaveBeenCalled()
    expect(aba.location.href).toMatch(/^https:\/\/wa\.me\/5584999990000\?text=/)
    expect(decodeURIComponent(aba.location.href)).toContain('http://app/proposta/tok123')
  })

  it('27 · sem link, gera antes (sem e-mail automático) e então registra', async () => {
    obterEnvioDaProposta.mockResolvedValue(NAO_ENVIADA)
    enviarProposta.mockResolvedValue({ url: 'http://app/proposta/novo' })
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } })
    await montar()
    fireEvent.click(canalCompleto('Copiar link'))
    await waitFor(() => expect(registrarCanalDaProposta).toHaveBeenCalledWith('p1', 'link'))
    expect(enviarProposta).toHaveBeenCalledWith('p1', { enviar_email: false })
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('http://app/proposta/novo')
  })

  it('27b · o último envio foi de UMA opção: o completo gera link novo com todas', async () => {
    obterEnvioDaProposta.mockResolvedValue({ ...ENVIADA, ultimo: { ...ENVIADA.ultimo, escopo: 'opcao', opcoes: ['p2'] } })
    enviarProposta.mockResolvedValue({ url: 'http://app/proposta/todas' })
    await montar()
    fireEvent.click(canalCompleto('Em mãos'))
    await waitFor(() => expect(enviarProposta).toHaveBeenCalledWith('p1', { enviar_email: false }))
  })

  it('28 · erro do servidor chega ao operador e nada é registrado', async () => {
    obterEnvioDaProposta.mockResolvedValue(NAO_ENVIADA)
    enviarProposta.mockRejectedValue(Object.assign(new Error('Sem orçamento vigente em: Opção 02.'),
      { codigo: 'SEM_ORCAMENTO_APROVADO' }))
    await montar()
    fireEvent.click(canalCompleto('Em mãos'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Sem orçamento vigente/))
    expect(registrarCanalDaProposta).not.toHaveBeenCalled()
  })
})

describe('Proposta · escolher quais opções vão ao cliente', () => {
  const com = (o, n) => ({ ...o, _id: `p${n}`, opcao_rotulo: `Opção 0${n}`, orcamento: { total_venda_r: 1000, estado: 'RASCUNHO' } })
  const QUATRO = [com(OP1, 1), com(OP1, 2), com(OP1, 3), { ...com(OP1, 4), orcamento: null }]
  beforeEach(() => {
    PROJETO.recursos = { resposta_kit: true }
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: QUATRO, aceita: null })
    enviarProposta.mockResolvedValue({ url: 'http://app/proposta/n' }); registrarCanalDaProposta.mockResolvedValue({ sucesso: true })
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } })
  })
  afterEach(() => { delete PROJETO.recursos })

  it('sem envio: começa com todas as que têm preço; desmarcar tira do envio e do PDF', async () => {
    obterEnvioDaProposta.mockResolvedValue(NAO_ENVIADA)
    await montar(); expect(screen.getByText('PDF das marcadas (3 de 4 opções)')).toBeTruthy(); expect(screen.getByText(/Sem preço salvo: não vai/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Enviar Opção 02 ao cliente'))
    fireEvent.click(within(screen.getByTestId('canais-completa')).getByText('Copiar link'))
    await waitFor(() => expect(enviarProposta).toHaveBeenCalledWith('p1', { enviar_email: false, opcao_ids: ['p1', 'p3'] }))
  })
  it('já enviadas 1 e 3: abre com elas marcadas e não gera outro link', async () => {
    obterEnvioDaProposta.mockResolvedValue({ ...ENVIADA, ultimo: { ...ENVIADA.ultimo, escopo: 'opcao', opcoes: ['p1', 'p3'] } })
    await montar(); expect(screen.getByText(/Último envio \(2 opções\)/)).toBeTruthy()
    fireEvent.click(within(screen.getByTestId('canais-completa')).getByText('Copiar link'))
    await waitFor(() => expect(registrarCanalDaProposta).toHaveBeenCalled()); expect(enviarProposta).not.toHaveBeenCalled()
  })
  it('nenhuma marcada: não envia', async () => {
    await montar(); for (const n of [1, 2]) fireEvent.click(screen.getByLabelText(`Enviar Opção 0${n} ao cliente`))
    expect(screen.getByText('Marque ao menos uma opção com preço salvo.')).toBeTruthy(); expect(within(screen.getByTestId('canais-completa')).getByText('WhatsApp').disabled).toBe(true)
  })
  it('central desligada: sem caixas, como antes', async () => {
    delete PROJETO.recursos; await montar(); expect(screen.queryByText('Vai para o cliente')).toBeNull(); expect(screen.getByText('PDF da proposta completa (4 opções)')).toBeTruthy()
  })
})

describe('Proposta · enviar só esta opção', () => {
  beforeEach(() => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, OP2], aceita: null })
    registrarCanalDaProposta.mockResolvedValue({ sucesso: true })
  })

  it('28b · abre os canais no cartão; gera link SÓ com ela e registra o canal', async () => {
    enviarProposta.mockResolvedValue({ url: 'http://app/proposta/so2' })
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } })
    await montar()
    fireEvent.click(screen.getAllByText('Enviar só esta opção')[1])
    const canais = screen.getByTestId('canais-p2')
    fireEvent.click(within(canais).getByText('Copiar link'))
    await waitFor(() => expect(registrarCanalDaProposta).toHaveBeenCalledWith('p1', 'link'))
    expect(enviarProposta).toHaveBeenCalledWith('p1', { enviar_email: false, opcao_ids: ['p2'] })
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('http://app/proposta/so2')
  })

  it('28c · impresso abre o PDF só da opção', async () => {
    enviarProposta.mockResolvedValue({ url: 'http://app/proposta/so2' })
    baixarPdfDoGrupo.mockResolvedValue(new Blob(['%PDF']))
    global.URL.createObjectURL = vi.fn(() => 'blob:fake')
    global.URL.revokeObjectURL = vi.fn()
    window.open = vi.fn(() => ({}))
    await montar()
    fireEvent.click(screen.getAllByText('Enviar só esta opção')[1])
    fireEvent.click(within(screen.getByTestId('canais-p2')).getByText('Impresso'))
    await waitFor(() => expect(baixarPdfDoGrupo).toHaveBeenCalledWith('p1', ['p2']))
  })
})

// ═══ KitDaOpcao ═════════════════════════════════════════════════════════════
describe('KitDaOpcao · resumo do kit', () => {
  it('29 · kWp DO KIT, topologia, total, estado, energia e itens', () => {
    const r = resumoDoKit({
      dimensionamento: { potencia_kwp: 7.5 },          // necessidade: NÃO é o kWp do cartão
      kit: { potencia_kwp: 8.1, geracao_mensal_kwh: 1039, atendimento_pct: 108, necessidade_kwp: 7.5 },
      topologia: 'micro',
      orcamento: { estado: 'RASCUNHO', total_venda_r: 26840 },
      modulos: [{ marca: 'Znshine', modelo: 'ZXM7', quantidade: 15, potencia_w: 540 }],
      inversores: [{ marca: 'Hoymiles', modelo: 'HMS-2000', quantidade: 2, potencia_kw: 2 }],
      estrutura: 'Fibrocimento',
    })
    expect(r.cabecalho.join(' · ').replace(/ /g, ' '))
      .toBe('8,1 kWp · Microinversor · R$ 26.840,00 · orçamento em rascunho')
    expect(r.energia.replace(/ /g, ' ')).toBe('gera ~1.039 kWh/mês · 108% da potência necessária (7,5 kWp)')
    expect(r.itens).toEqual(['15 × Znshine ZXM7 540 W', '2 × Hoymiles HMS-2000 (2 kW)', 'Estrutura: Fibrocimento'])
  })

  it('30 · sem fato, sem segmento; sem orçamento é dito', () => {
    expect(resumoDoKit({ modulos: [{ quantidade: 0 }], inversores: [] }))
      .toEqual({ cabecalho: ['sem orçamento salvo'], energia: null, itens: [] })
    expect(resumoDoKit(null)).toEqual({ cabecalho: [], energia: null, itens: [] })
  })
})

describe('Proposta · canal depois do aceite', () => {
  it('31 · aceita: registra o canal sobre o último link, sem gerar outro', async () => {
    const ACEITA = { ...OP1, proposta_aceite: { aceita: true } }
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [ACEITA, OP2], aceita: ACEITA })
    obterEnvioDaProposta.mockResolvedValue({ ...ENVIADA, vigente: false })
    registrarCanalDaProposta.mockResolvedValue({ sucesso: true })
    await montar()
    expect(screen.getByText('Registrar envio por')).toBeTruthy()
    expect(screen.queryByText('Gerar novo link')).toBe(null)
    fireEvent.click(within(screen.getByTestId('canais-completa')).getByText('Em mãos'))
    await waitFor(() => expect(registrarCanalDaProposta).toHaveBeenCalledWith('p1', 'pessoalmente'))
    expect(enviarProposta).not.toHaveBeenCalled()
  })
})

describe('Proposta · cancelar o aceite', () => {
  const ACEITA = { ...OP2, proposta_aceite: { aceita: true },
    orcamento: { estado: 'APROVADO', total_venda_r: 1 }, baseline: { hash: 'h' } }
  beforeEach(() => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [OP1, ACEITA], aceita: ACEITA })
  })

  it('32 · confirma no cartão e cancela: desfaz a aprovação, reabre o orçamento', async () => {
    cancelarAceite.mockResolvedValue({ sucesso: true })
    await montar()
    fireEvent.click(screen.getByText('Cancelar aceite'))
    expect(cancelarAceite).not.toHaveBeenCalled()          // só depois de confirmar
    const caixa = screen.getByTestId('cancelar-aceite')
    expect(screen.getByTestId('cartao-p2').contains(caixa)).toBe(true)
    expect(caixa.textContent).toMatch(/a aprovação é desfeita/)
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: 'concessionária recusou' } })
    fireEvent.click(screen.getByText('Confirmar cancelamento'))
    await waitFor(() => expect(cancelarAceite).toHaveBeenCalledWith('p2', 'concessionária recusou'))
    await waitFor(() => expect(screen.getByText(/Aceite cancelado: aprovação desfeita/)).toBeTruthy())
  })

  it('33 · voltar não cancela nada', async () => {
    await montar()
    fireEvent.click(screen.getByText('Cancelar aceite'))
    fireEvent.click(screen.getByText('Voltar'))
    expect(screen.queryByText('Confirmar cancelamento')).toBe(null)
    expect(cancelarAceite).not.toHaveBeenCalled()
  })
})

// ═══ 2026-12-01 · Retorno financeiro no cartão (era a página Financeiro) ═════
describe('indicadores financeiros no cartão da opção', () => {
  const COM_ORC = { ...OP1, orcamento: { estado: 'RASCUNHO', total_venda_r: 30000 } }

  it('14 · opção com orçamento mostra payback, TIR, VPL e economia numa linha', async () => {
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [COM_ORC, OP2], aceita: null })
    await montar()
    const ind = await screen.findByTestId('indicadores-p1')
    expect(calcularFinanceiro).toHaveBeenCalledWith('p1')
    expect(ind.textContent).toMatch(/Payback\s*3,4 anos/)
    expect(ind.textContent).toMatch(/TIR\s*28,5% a\.a\./)
    expect(ind.textContent).toMatch(/Economia 1º ano/)
    expect(ind.querySelector('details').open).toBe(false)            // premissas recolhidas
    expect(screen.queryByTestId('indicadores-p2')).toBe(null)       // sem orçamento, sem cálculo
  })

  it('15 · lacunas são nomeadas; TIR que não convergiu fica "—"', async () => {
    calcularFinanceiro.mockResolvedValue({ financeiro: { ...FIN, tir: { convergiu: false, motivo: 'teto' },
      lacunas: ['inflacao_energia_aa_pct'] } })
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [COM_ORC], aceita: null })
    await montar()
    const ind = await screen.findByTestId('indicadores-p1')
    expect(ind.textContent).toMatch(/TIR\s*—/)
    expect(ind.textContent).toMatch(/Falta: inflação energética/)
  })

  it('16 · depois do aceite: só a escolhida calcula, marcada como congelada', async () => {
    const ACEITA = { ...OP2, proposta_aceite: { aceita: true },
      orcamento: { estado: 'APROVADO', total_venda_r: 1 }, baseline: { hash: 'h' } }
    listarOpcoes.mockResolvedValue({ proposta_grupo_id: 'g1', opcoes: [COM_ORC, ACEITA], aceita: ACEITA })
    await montar()
    const ind = await screen.findByTestId('indicadores-p2')
    expect(ind.textContent).toMatch(/do orçamento congelado/)
    expect(screen.queryByTestId('indicadores-p1')).toBe(null)
  })
})
