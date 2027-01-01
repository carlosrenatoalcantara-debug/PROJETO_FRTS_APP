import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Safira, { textoUnificacao, campoCerto, nivelDaLinha, PlacasOrfas, ConfrontoMppt, OutroModelo, textoParaEngenheiro } from '../pages/Safira'
import BotaoSafira from '../components/equipamentos/BotaoSafira'

/** Safira (2026-12-06): fila de propostas; aprova só os campos marcados. */
const PENDENTE = {
  _id: 'p1', equipamento_id: 'e1', tipo: 'modulo', fabricante: 'Trina Solar', modelo: 'TSM-NEG21C',
  status: 'pendente', criada_em: '2026-12-06T10:00:00Z', lacunas: { obrigatorios: ['coef_temp_voc'], complementares: ['noct'] },
  fonte: { origem: 'busca_web', url: 'https://trina.example/neg21c.pdf', modelo_ficha: 'TSM-NEG21C.20 615W' },
  campos: [
    { key: 'coef_temp_voc', label: 'Coef. temp. Voc (%/°C)', atual: null, proposto: -0.25, situacao: 'novo' },
    { key: 'voc', label: 'Voc (V)', atual: 53.0, proposto: 53.2, situacao: 'diverge' },
  ],
}
const GENERICO = {
  _id: 'p2', equipamento_id: 'e2', tipo: 'modulo', fabricante: 'ZNShine Solar', modelo: 'Módulo-590W',
  status: 'escolher_modelo', criada_em: '2026-12-06T10:00:00Z', lacunas: { obrigatorios: ['coef_temp_voc'] },
  mensagem: 'O cadastro chama o equipamento de "Módulo-590W", sem o código da série.', campos: [],
}
const SEM_FICHA = { ...GENERICO, _id: 'p3', equipamento_id: 'e3', modelo: 'TECH SPI6000-B2', tipo: 'inversor', status: 'sem_ficha', mensagem: 'não achou' }
const resp = (corpo, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(corpo) })

function montar() {
  global.fetch = vi.fn((url, op = {}) => {
    if (url === '/api/safira/estado') return resp({ ok: true, rodando: false, rodada: { gatilho: 'manual', processados: 3, terminada_em: '2026-12-06T10:05:00Z' } })
    if (url.startsWith('/api/safira/propostas?')) return resp({ ok: true, propostas: [PENDENTE, GENERICO, SEM_FICHA] })
    if (url === '/api/safira/propostas/p1/aprovar' && op.method === 'POST') return resp({ ok: true, aplicados: ['coef_temp_voc'] })
    return resp({ ok: false, erro: 'inesperado' }, 500)
  })
  return render(<MemoryRouter><Safira /></MemoryRouter>)
}

beforeEach(() => { vi.restoreAllMocks() })

describe('Safira', () => {
  it('mostra a fila: pendente com o link do PDF e o caso que pede ajuste no cadastro', async () => {
    montar()
    expect(await screen.findByText('Trina Solar TSM-NEG21C')).toBeTruthy()
    expect(screen.getByText(/trina\.example\/neg21c\.pdf/)).toBeTruthy()
    expect(screen.getByText(/sem o código da série/)).toBeTruthy()
    expect(screen.getByText('Para você decidir (2)')).toBeTruthy()
    // sem ficha vai para o histórico, escondido por padrão
    expect(screen.queryByText(/TECH SPI6000-B2/)).toBeNull()
  })

  it('novo vem marcado e divergente não; aprovar envia só os marcados', async () => {
    montar()
    const coef = await screen.findByLabelText('Aprovar Coef. temp. Voc (%/°C)')
    expect(coef.checked).toBe(true)
    expect(screen.getByLabelText('Aprovar Voc (V)').checked).toBe(false)
    fireEvent.click(screen.getByText('Aprovar 1 campo(s)'))
    await waitFor(() => {
      const chamada = global.fetch.mock.calls.find(([u]) => u === '/api/safira/propostas/p1/aprovar')
      expect(JSON.parse(chamada[1].body)).toEqual({ campos: ['coef_temp_voc'], valores: {} })
    })
  })

  it('link para abrir o cadastro do equipamento', async () => {
    montar()
    const links = await screen.findAllByText('Abrir o cadastro')
    expect(links[0].getAttribute('href')).toBe('/equipamentos/modulos?editar=e1')
  })

  it('botão Safira (unifilar/homologação): manda os ids e diz quem vai ser pesquisado e quem não precisa', async () => {
    global.fetch = vi.fn(() => resp({ ok: true, rodada: { _id: 'r1' },
      alvos: [{ id: 'e1', rotulo: 'Trina Solar TSM-NEG21C' }], ignorados: [{ id: 'e9', rotulo: 'Deye SUN-5K', motivo: 'cadastro já completo' }] }))
    render(<MemoryRouter><BotaoSafira ids={['e1', 'e9', null, 'e1']} /></MemoryRouter>)
    fireEvent.click(screen.getByText(/Safira/))
    expect(await screen.findByText(/pesquisando Trina Solar TSM-NEG21C/)).toBeTruthy()
    expect(screen.getByText(/Deye SUN-5K: cadastro já completo/)).toBeTruthy()
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ ids: ['e1', 'e9'] })
  })

  it('botão some quando o projeto não tem equipamento do catálogo', () => {
    const { container } = render(<MemoryRouter><BotaoSafira ids={[null, undefined]} /></MemoryRouter>)
    expect(container.textContent).toBe('')
  })

  it('unificar: simula, mostra o resumo e só confirma com o sim', async () => {
    const SIM = { ok: true, simulado: true, manter: { _id: 'k', fabricante: 'Deye', modelo: 'SUN2000 G3-US-220' },
      remover: { _id: 'r', fabricante: 'DEYE', modelo: 'SUN2000G3-US-220' }, preenchidos: ['entradas'],
      conflitos: [{ key: 'corrente_ac_saida', manter: 9.1, remover: 10 }], referencias: { ProjetoFV: 2 }, projetos: ['Cliente A'] }
    const texto = textoUnificacao(SIM)
    expect(texto).toMatch(/Corrente CA \(A\) 9\.1 × 10/)
    expect(texto).toMatch(/2 projeto\(s\) FV \(Cliente A\)/)
    global.fetch = vi.fn((url, op = {}) => {
      if (url.startsWith('/api/equipamentos/repetidos')) return resp({ ok: true, grupos: url.includes('inversor') ? [{ relacao: 'duplicado', manter: 'k', itens: [
        { _id: 'k', fabricante: 'Deye', modelo: 'SUN2000 G3-US-220', completude: 5, em_uso: 0, sugestao: 'manter' },
        { _id: 'r', fabricante: 'DEYE', modelo: 'SUN2000G3-US-220', completude: 3, em_uso: 2, sugestao: 'trocar_nos_projetos' }] }] : [] })
      if (url === '/api/safira/unificar') return resp({ ...SIM, simulado: !JSON.parse(op.body).confirmar })
      if (url === '/api/safira/estado') return resp({ ok: true, rodando: false })
      if (url.startsWith('/api/safira/propostas')) return resp({ ok: true, propostas: [] })
      return resp({ ok: false }, 500)
    })
    // Confirmação é na página (o confirm() do navegador é bloqueado em alguns ambientes).
    const conf = vi.spyOn(window, 'confirm')
    render(<MemoryRouter><Safira /></MemoryRouter>)
    fireEvent.click(screen.getAllByText('Verificar repetidos')[1])
    fireEvent.click(await screen.findByText('unificar no que fica'))
    const dialogo = await screen.findByRole('dialog', { name: 'Unificar cadastros repetidos' })
    expect(dialogo.textContent).toMatch(/Corrente CA \(A\) 9\.1 × 10/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(global.fetch.mock.calls.filter(([u]) => u === '/api/safira/unificar')).toHaveLength(1)
    fireEvent.click(screen.getByText('unificar no que fica'))
    fireEvent.click(await screen.findByRole('button', { name: 'Unificar' }))
    expect(conf).not.toHaveBeenCalled()
    expect(await screen.findByText(/unificado em SUN2000 G3-US-220/)).toBeTruthy()
    const corpos = global.fetch.mock.calls.filter(([u]) => u === '/api/safira/unificar').map(([, o]) => JSON.parse(o.body))
    expect(corpos.at(-1)).toEqual({ manter: 'k', remover: 'r', confirmar: true })
  })

  it('botão com projeto aparece sempre e manda o projeto (a Safira acha os equipamentos)', async () => {
    global.fetch = vi.fn(() => resp({ ok: true, rodada: null, alvos: [], ignorados: [], marcas: 0 }))
    render(<MemoryRouter><BotaoSafira projetoId="p9" /></MemoryRouter>)
    fireEvent.click(screen.getByText(/Safira/))
    expect(await screen.findByText(/ficha em dia/)).toBeTruthy()
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ projeto_id: 'p9', ids: [] })
  })

  it('valor do cadastro apontado pela auditoria vem marcado para corrigir', async () => {
    const SUS = { ...PENDENTE, _id: 'p7', equipamento_id: 'e7', campos: [
      { key: 'potencia_maxima_kw', label: 'Potência máxima', atual: 2000, proposto: 2, situacao: 'diverge', suspeito: 'potência máxima 2000 kW não combina com a nominal 2 kW' }] }
    global.fetch = vi.fn((url) => {
      if (url === '/api/safira/estado') return resp({ ok: true, rodando: false })
      if (url.startsWith('/api/safira/propostas')) return resp({ ok: true, propostas: [SUS] })
      return resp({ ok: true, grupos: [] })
    })
    render(<MemoryRouter><Safira /></MemoryRouter>)
    expect((await screen.findByLabelText('Aprovar Potência máxima')).checked).toBe(true)
    expect(screen.getByText(/cadastro incoerente: potência máxima 2000 kW/)).toBeTruthy()
  })
})

/** Cadastrar por ficha (2026-12-07): ficha enviada → proposta de cadastro novo, revisada antes de aprovar. */
const NOVO = {
  _id: 'n1', equipamento_id: null, novo: true, tipo: 'inversor', fabricante: 'AUXSOL', modelo: 'ASN-7.5SL-G2-PRO',
  status: 'pendente', criada_em: '2026-12-07T10:00:00Z', lacunas: {},
  fonte: { origem: 'ficha_enviada', arquivo: 'auxsol.pdf', modelo_ficha: 'ASN-7.5SL-G2-PRO' },
  alertas: ['A ficha traz correntes diferentes por MPPT (32 A / 18 A; 40 A / 23 A).'],
  campos: [
    { key: 'corrente_max_por_mppt', label: 'Corrente máx. por MPPT (A)', atual: null, proposto: 32, situacao: 'novo' },
    { key: 'entradas_por_mppt', label: 'Entradas por MPPT', atual: null, proposto: [2, 2, 2], situacao: 'novo' },
  ],
}

describe('Safira — botão Atualizar', () => {
  it('busca de novo e diz quando atualizou', async () => {
    montar()
    await screen.findByText('Trina Solar TSM-NEG21C')
    const antes = global.fetch.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }))
    expect(await screen.findByText(/Atualizado às \d{2}:\d{2}/)).toBeTruthy()
    const urls = global.fetch.mock.calls.slice(antes).map(([u]) => u)
    expect(urls).toContain('/api/safira/estado')
    expect(urls.some((u) => u.startsWith('/api/safira/propostas?'))).toBe(true)
  })

  it('falha: mostra o erro e não diz que atualizou', async () => {
    montar()
    await screen.findByText('Trina Solar TSM-NEG21C')
    global.fetch = vi.fn(() => resp({ ok: false, erro: 'MongoDB indisponível.' }, 503))
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }))
    expect(await screen.findByText('MongoDB indisponível.')).toBeTruthy()
    expect(screen.queryByText(/Atualizado às/)).toBeNull()
  })
})

describe('Safira — cadastrar por ficha', () => {
  function montarNovo() {
    global.fetch = vi.fn((url, op = {}) => {
      if (url === '/api/safira/estado') return resp({ ok: true, rodando: false, rodada: null })
      if (url.startsWith('/api/safira/propostas?')) return resp({ ok: true, propostas: [NOVO] })
      if (url === '/api/safira/propostas/n1/aprovar' && op.method === 'POST') return resp({ ok: true, criado: true, equipamento_id: 'eq9', aplicados: ['corrente_max_por_mppt'] })
      if (url === '/api/safira/ficha' && op.method === 'POST') return resp({ ok: true, propostas: [{ novo: true }, { novo: false }] }, 201)
      return resp({ ok: false, erro: 'inesperado' }, 500)
    })
    return render(<MemoryRouter><Safira /></MemoryRouter>)
  }

  it('proposta nova: alerta de MPPT, sem link de cadastro, corrige valor e identidade antes de aprovar', async () => {
    montarNovo()
    expect(await screen.findByText(/correntes diferentes por MPPT/)).toBeTruthy()
    expect(screen.getByText(/novo no catálogo/)).toBeTruthy()
    expect(screen.queryByText('Abrir o cadastro')).toBeNull()
    expect(screen.getByLabelText('Valor Entradas por MPPT').value).toBe('2/2/2')
    fireEvent.change(screen.getByLabelText('Valor Corrente máx. por MPPT (A)'), { target: { value: '18' } })
    fireEvent.change(screen.getByLabelText('Valor Entradas por MPPT'), { target: { value: '2/1' } })
    fireEvent.change(screen.getByLabelText('Fabricante'), { target: { value: 'Auxsol' } })
    fireEvent.click(screen.getByText('Aprovar 2 campo(s)'))
    await waitFor(() => {
      const chamada = global.fetch.mock.calls.find(([u]) => u === '/api/safira/propostas/n1/aprovar')
      expect(JSON.parse(chamada[1].body)).toEqual({
        campos: ['corrente_max_por_mppt', 'entradas_por_mppt'],
        valores: { corrente_max_por_mppt: '18', entradas_por_mppt: '2/1' },
        identidade: { fabricante: 'Auxsol', modelo: 'ASN-7.5SL-G2-PRO' },
      })
    })
  })

  it('envia o PDF e diz quantos modelos são novos', async () => {
    montarNovo()
    const input = await screen.findByLabelText('PDF da ficha')
    fireEvent.change(input, { target: { files: [new File(['%PDF'], 'auxsol.pdf', { type: 'application/pdf' })] } })
    fireEvent.click(screen.getByText('Ler ficha'))
    expect(await screen.findByText(/2 modelo\(s\) lido\(s\): 1 novo\(s\)/)).toBeTruthy()
    const chamada = global.fetch.mock.calls.find(([u]) => u === '/api/safira/ficha')
    expect(chamada[1].body instanceof FormData).toBe(true)
    expect(chamada[1].body.get('tipo')).toBe('inversor')
    expect(chamada[1].body.get('so_projetos')).toBeNull()
  })

  it('ficha com vários modelos: o operador escolhe qual é e a tela recarrega', async () => {
    montarNovo().unmount()
    const base = global.fetch
    const duvida = { ...NOVO, _id: 'e1', tipo: 'modulo', status: 'escolher_modelo', campos: [], alertas: [], modelo: 'ZX-555/M', variantes: ['ZX 550W', 'ZX 555W'], fonte: { origem: 'busca_web', url: 'https://x.test/f.pdf' } }
    global.fetch = vi.fn((url, op = {}) => {
      if (url.startsWith('/api/safira/propostas?')) return resp({ ok: true, propostas: [duvida] })
      if (url === '/api/safira/propostas/e1/escolher') return resp({ ok: true, status: 'pendente' })
      return base(url, op)
    })
    render(<MemoryRouter><Safira /></MemoryRouter>)
    const sel = await screen.findByLabelText('Modelo na ficha')
    const botao = screen.getByText('Usar este modelo').closest('button')
    expect(botao.disabled).toBe(true)
    fireEvent.change(sel, { target: { value: 'ZX 555W' } })
    fireEvent.click(botao)
    await waitFor(() => {
      const c = global.fetch.mock.calls.find(([u]) => u === '/api/safira/propostas/e1/escolher')
      expect(JSON.parse(c[1].body)).toEqual({ modelo: 'ZX 555W' })
    })
  })

  it('cartão velho do mesmo modelo some; o cadastrado na semana aparece com o link do cadastro', async () => {
    montarNovo().unmount()
    const base = global.fetch
    const agora = new Date().toISOString()
    const novo = { ...NOVO, _id: 'n1', tipo: 'modulo', status: 'aprovada', novo: true, equipamento_id: 'eq9', fabricante: 'Osda', modelo: 'ODA575-36V-MH', decidida_por: 'Safira (automático)', decidida_em: agora, alertas: ['a ficha chama o modelo de "ODA575"'], fonte: { origem: 'ficha_enviada', chave_projeto: 'ODA57536VMH' } }
    const velho = { ...NOVO, _id: 'v1', tipo: 'modulo', status: 'escolher_modelo', novo: true, equipamento_id: null, fabricante: 'Ningbo Osda Solar Co., Ltd', modelo: 'ODA575-36V-MH', campos: [], alertas: [], fonte: { origem: 'ficha_enviada' } }
    global.fetch = vi.fn((url, op = {}) => {
      if (url.startsWith('/api/safira/propostas?')) return resp({ ok: true, propostas: [novo, velho] })
      return base(url, op)
    })
    render(<MemoryRouter><Safira /></MemoryRouter>)
    const lista = await screen.findByLabelText('Cadastrados nos últimos 7 dias')
    expect(lista.textContent).toContain('Osda ODA575-36V-MH')
    expect(lista.querySelector('a').getAttribute('href')).toBe('/equipamentos/modulos?editar=eq9')
    // Já está no catálogo: recolhido e sem o aviso da hora da aprovação.
    expect(lista.tagName).toBe('DETAILS')
    expect(lista.open).toBe(false)
    expect(lista.textContent).not.toContain('a ficha chama')
    expect(screen.getByText(/Para você decidir \(0\)/)).toBeTruthy()
  })

  it('vários PDFs de módulo: um por vez, só os usados em projetos, e erro em um não para os outros', async () => {
    montarNovo()
    const base = global.fetch
    let n = 0
    global.fetch = vi.fn((url, op = {}) => {
      if (url !== '/api/safira/ficha') return base(url, op)
      n += 1
      if (n === 1) return resp({ ok: false, erro: 'Não identifiquei nenhum modelo.' }, 422)
      return resp({ ok: true, propostas: n === 2 ? [{ novo: true, modelo: 'A-575', status: 'aprovada' }, { novo: true, modelo: 'A-570', status: 'pendente' }] : [] }, 201)
    })
    fireEvent.change(await screen.findByLabelText('Tipo'), { target: { value: 'modulo' } })
    fireEvent.click(screen.getByLabelText(/Só os modelos usados em projetos/))
    fireEvent.change(screen.getByLabelText('PDF da ficha'), { target: { files: ['a', 'b', 'c'].map((x) => new File(['%PDF'], `${x}.pdf`, { type: 'application/pdf' })) } })
    fireEvent.click(screen.getByText('Ler ficha'))
    expect(await screen.findByText('3 arquivo(s) lido(s).')).toBeTruthy()
    expect(screen.getByText('a.pdf: Não identifiquei nenhum modelo.')).toBeTruthy()
    expect(screen.getByText('b.pdf: 1 cadastrado(s), 1 para você decidir (A-575, A-570)')).toBeTruthy()
    expect(screen.getByText('c.pdf: nenhum modelo que falte nos projetos')).toBeTruthy()
    expect(global.fetch.mock.calls.filter(([u]) => u === '/api/safira/ficha').every(([, o]) => o.body.get('so_projetos') === 'true')).toBe(true)
  })
})

describe('Safira — linhas garantidas (verde)', () => {
  const linha = (extra = {}) => ({ key: 'tensao_max_entrada', situacao: 'novo', outra_versao_diz: null, ...extra })
  it('correção do próprio cadastro é garantida', () => {
    expect(campoCerto({ fonte: { origem: 'correcao_interna' } }, linha({ situacao: 'diverge' }))).toBe(true)
  })
  it('campo vazio lido de ficha enviada, sem conflito, é garantido', () => {
    expect(campoCerto({ fonte: { origem: 'ficha_enviada' }, alertas: [] }, linha())).toBe(true)
    expect(campoCerto({ fonte: { origem: 'pdf_enviado' } }, linha())).toBe(true)
  })
  it('busca na web, ficha da série, divergência, outra versão ou alerta: não', () => {
    expect(campoCerto({ fonte: { origem: 'busca_web' } }, linha())).toBe(false)
    expect(campoCerto({ fonte: { origem: 'ficha_da_serie' } }, linha())).toBe(false)
    expect(campoCerto({ fonte: { origem: 'ficha_enviada' } }, linha({ situacao: 'diverge' }))).toBe(false)
    expect(campoCerto({ fonte: { origem: 'ficha_enviada' } }, linha({ outra_versao_diz: { valor: 1 } }))).toBe(false)
    expect(campoCerto({ fonte: { origem: 'ficha_enviada' }, alertas: ['correntes diferentes'] }, linha())).toBe(false)
    expect(campoCerto({ fonte: { origem: 'ficha_enviada' } }, linha({ key: 'modelo' }))).toBe(false)
  })
})

describe('Safira — cor da linha', () => {
  const l = (x = {}) => ({ key: 'voc', situacao: 'novo', proposto: 49.5, ...x })
  it('verde / laranja / vermelho / neutro', () => {
    expect(nivelDaLinha({ fonte: { origem: 'ficha_enviada' } }, l())).toBe('certo')
    expect(nivelDaLinha({ fonte: { origem: 'ficha_enviada' } }, l({ duvida: 'difere 20 %' }))).toBe('duvida')
    expect(nivelDaLinha({ fonte: { origem: 'busca_web' } }, l({ duvida: 'difere 20 %' }))).toBe('duvida')
    expect(nivelDaLinha({ fonte: { origem: 'busca_web' } }, l({ situacao: 'diverge' }))).toBe('duvida')
    expect(nivelDaLinha({ fonte: { origem: 'ficha_da_serie' } }, l())).toBe('duvida')
    expect(nivelDaLinha({ fonte: { origem: 'busca_web' } }, l({ suspeito: 'Vmp ≥ Voc' }))).toBe('errado')
    expect(nivelDaLinha({ fonte: { origem: 'busca_web' } }, l({ proposto: null }))).toBe('errado')
    expect(nivelDaLinha({ fonte: { origem: 'busca_web' } }, l())).toBe(null)
  })

  it('arquivo do SolarMarket: fora das pendências, mas entra na pesquisa', async () => {
    const sit = { codigo: 'nunca', texto: 'Ainda não pesquisado.', pesquisavel: true }
    const ORF = [{ id: 'h', marca: 'ZN', modelo: 'ZXM6-455', projetos: 1, historico: true, sugestao: null, situacao: sit },
      { id: 'a', marca: 'OSDA', modelo: 'ODA575', projetos: 2, historico: false, sugestao: null, situacao: sit }]
    global.fetch = vi.fn((url) => (url === '/api/safira/orfaos' ? resp({ ok: true, orfaos: ORF }) : resp({ ok: false }, 500)))
    render(<PlacasOrfas />)
    fireEvent.click(screen.getByText('Ver a lista'))
    expect(await screen.findByText(/^1 modelo\(s\) sem cadastro no catálogo \(2 projetos\)/)).toBeTruthy()
    const arquivo = screen.getByText(/Arquivo do SolarMarket: 1 modelo/).closest('details')
    expect(arquivo.open).toBe(false)
    expect(arquivo.textContent).toMatch(/ZXM6-455/)
    expect(screen.getByRole('button', { name: 'Pesquisar os que faltam (2)' })).toBeTruthy()
  })

  it('placas órfãs: lista com sugestão, confirma na página e religa só com confirmar', async () => {
    const ORF = [{ id: 'x1', marca: 'JINKO', modelo: 'JKM460M-60HL4-V', projetos: 23, nivel: 'mesmo_modelo', sugestao: { _id: 'j', fabricante: 'Jinko', modelo: 'JKM460M-60HL4-V', potencia_wp: 460, utilizavel: true } },
      { id: 'x2', marca: 'HONOR', modelo: 'HY-M10/144H 575W', projetos: 10, nivel: null, sugestao: null }]
    global.fetch = vi.fn((url, op = {}) => {
      if (url === '/api/safira/orfaos') return resp({ ok: true, orfaos: ORF })
      if (url === '/api/safira/religar') {
        const b = JSON.parse(op.body)
        return resp({ ok: true, simulado: !b.confirmar, trocados: b.confirmar ? 23 : undefined, de: 'x1', para: { _id: 'j', fabricante: 'Jinko', modelo: 'JKM460M-60HL4-V' }, referencias: { ProjetoFV: 23 } })
      }
      return resp({ ok: false }, 500)
    })
    render(<PlacasOrfas />)
    fireEvent.click(screen.getByText('Ver a lista'))
    expect(await screen.findByText(/1 modelo\(s\) sem cadastro no catálogo \(10 projetos\)/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Religar' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Religar placa ao catálogo' })
    expect(dialogo.textContent).toMatch(/23 projeto\(s\) trocam só a referência/)
    fireEvent.click(screen.getAllByRole('button', { name: 'Religar' }).at(-1))
    expect(await screen.findByText(/religado a JKM460M-60HL4-V em 23 projeto/)).toBeTruthy()
    const corpos = global.fetch.mock.calls.filter(([u]) => u === '/api/safira/religar').map(([, o]) => JSON.parse(o.body))
    expect(corpos).toEqual([{ de: 'x1', para: 'j' }, { de: 'x1', para: 'j', confirmar: true }])
  })

  it('órfão sem sugestão: busca no catálogo pela marca e potência e religa ao escolhido', async () => {
    const ORF = [{ id: 'o5', marca: 'SOLIS', modelo: '50K', projetos: 1, nivel: null, sugestao: null }]
    global.fetch = vi.fn((url, op = {}) => {
      if (url === '/api/safira/orfaos?tipo=inversor') return resp({ ok: true, orfaos: ORF })
      if (url.startsWith('/api/safira/orfaos/catalogo?')) return resp({ ok: true, opcoes: [{ _id: 's50', fabricante: 'Solis', modelo: 'S5-GC50K', potencia_kw: 50, utilizavel: true }] })
      if (url === '/api/safira/religar') {
        const b = JSON.parse(op.body)
        return resp({ ok: true, trocados: 1, de: 'o5', para: { _id: 's50', fabricante: 'Solis', modelo: 'S5-GC50K' }, referencias: { ProjetoFV: 1 } })
      }
      return resp({ ok: false }, 500)
    })
    render(<PlacasOrfas tipo="inversor" />)
    fireEvent.click(screen.getByText('Ver a lista'))
    fireEvent.click(await screen.findByText('já está no catálogo? escolher'))
    expect(screen.getByLabelText('Buscar no catálogo').value).toBe('SOLIS 50')
    expect(await screen.findByText('S5-GC50K')).toBeTruthy()
    expect(global.fetch.mock.calls.some(([u]) => u === '/api/safira/orfaos/catalogo?tipo=inversor&q=SOLIS%2050')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Religar' }))
    const dialogo = await screen.findByRole('dialog')
    expect(dialogo.textContent).toMatch(/Passa a usar: Solis S5-GC50K/)
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Religar' }))
    expect(await screen.findByText(/religado a S5-GC50K em 1 projeto/)).toBeTruthy()
    const corpos = global.fetch.mock.calls.filter(([u]) => u === '/api/safira/religar').map(([, o]) => JSON.parse(o.body))
    expect(corpos).toEqual([{ de: 'o5', para: 's50' }, { de: 'o5', para: 's50', confirmar: true }])
  })

  it('faltantes: diz o motivo, pesquisa um ou todos e anexa a ficha por link', async () => {
    const o = (id, modelo, codigo, texto, pesquisavel) => ({ id, marca: 'OSDA', modelo, projetos: 2, nivel: null, sugestao: null, situacao: { codigo, texto, pesquisavel } })
    const ORF = [o('a', 'ODA575', 'nunca', 'Ainda não pesquisado.', true), o('b', 'ODA580', 'rejeitada', 'Proposta rejeitada: não pesquiso de novo sozinha.', true),
      o('c', 'Módulo-590W', 'sem_codigo', 'O projeto não diz o código.', false)]
    const aoMudar = vi.fn()
    global.fetch = vi.fn((url) => {
      if (url === '/api/safira/orfaos') return resp({ ok: true, orfaos: ORF })
      if (url === '/api/safira/orfaos/pesquisar') return resp({ ok: true, rodada: { _id: 'r' }, alvos: [{ rotulo: 'OSDA ODA575' }], ignorados: [] }, 202)
      if (url === '/api/safira/orfaos/ficha') return resp({ ok: true, proposta: { _id: 'n', status: 'pendente' }, ja_no_catalogo: null }, 201)
      return resp({ ok: false }, 500)
    })
    render(<PlacasOrfas aoMudar={aoMudar} />)
    fireEvent.click(screen.getByText('Ver a lista'))
    expect(await screen.findByText('Ainda não pesquisado.')).toBeTruthy()
    expect(screen.getAllByText('pesquisar agora')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar os que faltam (1)' }))
    expect(await screen.findByText(/Pesquisando 1: OSDA ODA575/)).toBeTruthy()
    fireEvent.click(screen.getAllByText('pesquisar agora')[1])
    await waitFor(() => expect(global.fetch.mock.calls.filter(([u]) => u === '/api/safira/orfaos/pesquisar')).toHaveLength(2))
    expect(global.fetch.mock.calls.filter(([u]) => u === '/api/safira/orfaos/pesquisar').map(([, x]) => JSON.parse(x.body))).toEqual([{ tipo: 'modulo' }, { tipo: 'modulo', ids: ['b'] }])
    fireEvent.click(screen.getAllByText('anexar ficha')[2])
    const ler = screen.getByRole('button', { name: 'Ler esta ficha' })
    expect(ler.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Link da ficha de Módulo-590W'), { target: { value: 'https://osda.example/f.pdf' } })
    fireEvent.click(ler)
    expect(await screen.findByText(/Ficha de Módulo-590W lida: confira e aprove/)).toBeTruthy()
    const fd = global.fetch.mock.calls.find(([u]) => u === '/api/safira/orfaos/ficha')[1].body
    expect([fd.get('tipo'), fd.get('id'), fd.get('url'), fd.get('pdf')]).toEqual(['modulo', 'c', 'https://osda.example/f.pdf', null])
    expect(aoMudar).toHaveBeenCalled()
  })

  it('religar todos os de mesmo modelo: uma confirmação só; o "provável" fica de fora', async () => {
    const s = (id, nivel) => ({ id, marca: 'JINKO', modelo: `JKM-${id}`, projetos: 3, nivel, sugestao: { _id: `c${id}`, fabricante: 'Jinko', modelo: `JKM-${id}`, potencia_wp: 460, utilizavel: true } })
    global.fetch = vi.fn((url) => (url === '/api/safira/orfaos' ? resp({ ok: true, orfaos: [s('1', 'mesmo_modelo'), s('2', 'mesmo_modelo'), s('3', 'provavel')] })
      : url === '/api/safira/religar' ? resp({ ok: true, trocados: 3 }) : resp({ ok: false }, 500)))
    render(<PlacasOrfas />)
    fireEvent.click(screen.getByText('Ver a lista'))
    fireEvent.click(await screen.findByRole('button', { name: 'Religar todos os de mesmo modelo (2)' }))
    const dialogo = await screen.findByRole('dialog')
    expect(global.fetch.mock.calls.some(([u]) => u === '/api/safira/religar')).toBe(false)
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Religar todos' }))
    expect(await screen.findByText(/2 modelo\(s\) religado\(s\) em 6 projeto/)).toBeTruthy()
    expect(global.fetch.mock.calls.filter(([u]) => u === '/api/safira/religar').map(([, x]) => JSON.parse(x.body).de)).toEqual(['1', '2'])
  })

  it('inversores órfãos: pede a lista de inversores e mostra a potência em kW', async () => {
    const ORF = [{ id: 'i1', marca: 'Deye', modelo: 'SUN-8K-G03', projetos: 6, nivel: 'mesmo_modelo', sugestao: { _id: 'd8', fabricante: 'Deye', modelo: 'SUN-8K-G03', potencia_wp: null, potencia_kw: 8, utilizavel: true } }]
    global.fetch = vi.fn((url) => (url === '/api/safira/orfaos?tipo=inversor' ? resp({ ok: true, orfaos: ORF }) : resp({ ok: false }, 500)))
    render(<PlacasOrfas tipo="inversor" />)
    expect(screen.getByRole('heading', { name: 'Inversores sem cadastro nos projetos' })).toBeTruthy()
    fireEvent.click(screen.getByText('Ver a lista'))
    expect(await screen.findByText(/SUN-8K-G03 \(8 kW\)/)).toBeTruthy()
  })
})

/** MPPTs um por linha na proposta (2026-12-31). */
describe('Safira — tabela de MPPTs', () => {
  const INV = {
    _id: 'g1', equipamento_id: 'eg', tipo: 'inversor', fabricante: 'SAJ', modelo: 'R5-6K', status: 'pendente',
    criada_em: '2026-12-31T10:00:00Z', lacunas: { obrigatorios: [], complementares: [] }, fonte: { origem: 'busca_web', url: 'https://saj.example/r5.pdf' },
    campos: [{ key: 'grupos_mppt', label: 'MPPTs (grupos)', atual: '2×2 25 A / Isc 32 A', proposto: '1×2 25 A / Isc 32 A + 1×1 12,5 A / Isc 16 A', situacao: 'diverge' }],
  }
  it('cadastro × ficha célula a célula; a correção vai como lista', async () => {
    global.fetch = vi.fn((url, op = {}) => {
      if (url === '/api/safira/estado') return resp({ ok: true, rodando: false, rodada: null })
      if (url.startsWith('/api/safira/propostas?')) return resp({ ok: true, propostas: [INV] })
      if (url === '/api/safira/propostas/g1/aprovar' && op.method === 'POST') return resp({ ok: true, aplicados: ['grupos_mppt'] })
      return resp({ ok: false, erro: 'inesperado' }, 500)
    })
    render(<MemoryRouter><Safira /></MemoryRouter>)
    const isc2 = await screen.findByLabelText('MPPT 2 Isc máx.')
    expect(isc2.value).toBe('16')
    expect(screen.getAllByText('cadastro: 32').length).toBeGreaterThan(0)
    fireEvent.change(isc2, { target: { value: '15' } })
    fireEvent.click(screen.getByLabelText('Aprovar MPPTs (grupos)'))
    fireEvent.click(screen.getByText('Aprovar 1 campo(s)'))
    await waitFor(() => {
      const chamada = global.fetch.mock.calls.find(([u]) => u === '/api/safira/propostas/g1/aprovar')
      expect(JSON.parse(chamada[1].body).valores.grupos_mppt).toEqual([
        { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 },
        { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: 15 },
      ])
    })
  })
})

describe('Safira — strings por preencher', () => {
  it('a árvore fica fora da tabela larga e só aprova com as strings', async () => {
    const P = { _id: 'n1', novo: true, tipo: 'inversor', fabricante: 'Solis', modelo: 'XX-8K', status: 'pendente', criada_em: '2027-01-01T10:00:00Z', lacunas: {}, fonte: {},
      campos: [{ key: 'grupos_mppt', label: 'MPPTs', atual: null, proposto: [{ mppts: 2, strings_por_mppt: null, corrente_max_mppt: null, isc_max_mppt: null }], situacao: 'novo' }] }
    global.fetch = vi.fn((url, op = {}) => {
      if (url === '/api/safira/estado') return resp({ ok: true, rodando: false, rodada: null })
      if (url.startsWith('/api/safira/propostas?')) return resp({ ok: true, propostas: [P] })
      if (op.method === 'POST') return resp({ ok: true })
      return resp({ ok: false, erro: 'inesperado' }, 500)
    })
    render(<MemoryRouter><Safira /></MemoryRouter>)
    const bloco = await screen.findByLabelText('MPPTs do inversor')
    expect(bloco.closest('table')).toBeNull()
    const botao = () => screen.getByText('Aprovar 1 campo(s)').closest('button')
    expect(botao().disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('MPPT 1 Strings'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('MPPT 2 Strings'), { target: { value: '2' } })
    expect(botao().disabled).toBe(false)
    fireEvent.click(botao())
    await waitFor(() => {
      const c = global.fetch.mock.calls.find(([u]) => u === '/api/safira/propostas/n1/aprovar')
      expect(JSON.parse(c[1].body).valores.grupos_mppt.map((g) => g.strings_por_mppt)).toEqual([1, 2])
    })
  })
})

describe('Safira — conferência dos MPPTs na web', () => {
  it('confere / indício / diverge / nada', () => {
    const { rerender, container } = render(<ConfrontoMppt c={{ situacao: 'confere', fonte: 'https://saj-electric.com/r5.pdf', nao_conferidos: 1 }} />)
    expect(container.textContent).toMatch(/conferidos no site do fabricante · 1 valor/)
    expect(container.querySelector('a').getAttribute('href')).toBe('https://saj-electric.com/r5.pdf')
    rerender(<ConfrontoMppt c={{ situacao: 'confere', base: 'distribuidores', sites: ['a.com', 'b.com'] }} />)
    expect(container.textContent).toMatch(/iguais em 2 distribuidores/)
    rerender(<ConfrontoMppt c={{ situacao: 'indicio', pares: 'Isc máx. por MPPT 32 A, longe dos 3 inversores parecidos' }} />)
    expect(container.textContent).toMatch(/longe dos 3 inversores parecidos — confira/)
    rerender(<ConfrontoMppt c={{ situacao: 'indicio' }} />)
    expect(container.textContent).toMatch(/só indício/)
    rerender(<ConfrontoMppt c={{ situacao: 'diverge' }} />)
    expect(container.textContent).toMatch(/divergem/)
    rerender(<ConfrontoMppt c={null} />)
    expect(container.textContent).toBe('')
  })
  it('mostra o uso da cota grátis de busca', async () => {
    global.fetch = vi.fn((url) => {
      if (url === '/api/safira/estado') return resp({ ok: true, rodando: false, rodada: null, cota_busca: { usadas: 120, cota: 5000 } })
      if (url.startsWith('/api/safira/propostas?')) return resp({ ok: true, propostas: [] })
      return resp({ ok: false }, 500)
    })
    render(<MemoryRouter><Safira /></MemoryRouter>)
    expect((await screen.findByTestId('cota-busca')).textContent).toMatch(/120 de 5000 grátis/)
  })
})

describe('OutroModelo (2026-12-31: "SOLIS 50K" sem código)', () => {
  const p = { _id: 'pS', novo: true, tipo: 'inversor', status: 'escolher_modelo', fabricante: 'SOLIS', modelo: '50K', fonte: {} }
  const respJ = (c) => Promise.resolve({ ok: true, json: () => Promise.resolve(c) })
  it('oferece o catálogo da mesma marca/potência e religa', async () => {
    global.fetch = vi.fn((url) => {
      if (url === '/api/safira/propostas/pS/catalogo') return respJ({ ok: true, opcoes: [{ _id: 'e1', fabricante: 'Solis', modelo: 'S5-GC50K', potencia_kw: 50, utilizavel: true }] })
      if (url === '/api/safira/propostas/pS/religar') return respJ({ ok: true, trocados: 1, para: { modelo: 'S5-GC50K' } })
      return respJ({ ok: true })
    })
    const aoDecidir = vi.fn()
    render(<OutroModelo p={p} aoDecidir={aoDecidir} />)
    fireEvent.change(await screen.findByLabelText('Cadastro do catálogo'), { target: { value: 'e1' } })
    fireEvent.click(screen.getByText('Religar projetos a este'))
    fireEvent.click(await screen.findByRole('button', { name: 'Religar' }))
    await waitFor(() => expect(aoDecidir).toHaveBeenCalled())
    const c = global.fetch.mock.calls.find(([u]) => u === '/api/safira/propostas/pS/religar')
    expect(JSON.parse(c[1].body)).toEqual({ para: 'e1' })
  })
  it('deixa digitar o modelo e pesquisa', async () => {
    global.fetch = vi.fn((url) => respJ(url.endsWith('/catalogo') ? { ok: true, opcoes: [] } : { ok: true, status: 'pendente' }))
    const aoDecidir = vi.fn()
    render(<OutroModelo p={p} aoDecidir={aoDecidir} />)
    const botao = screen.getByText('Pesquisar este modelo').closest('button')
    expect(botao.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Modelo correto'), { target: { value: 'S5-GC50K' } })
    fireEvent.click(botao)
    await waitFor(() => expect(aoDecidir).toHaveBeenCalled())
    const c = global.fetch.mock.calls.find(([u]) => u === '/api/safira/propostas/pS/pesquisar-modelo')
    expect(JSON.parse(c[1].body)).toEqual({ modelo: 'S5-GC50K' })
    expect(screen.queryByLabelText('Cadastro do catálogo')).toBeNull()
  })
})

/** Veredito em linguagem simples (2027-01-01): quem aprova não é engenheiro. */
describe('Safira — veredito', () => {
  const V = (x) => ({ nivel: 'verde', titulo: 'Pode aprovar', acao: 'Não precisa conferir mais nada.', porque: ['A ficha é do mesmo modelo.'], aprovar: ['coef_temp_voc', 'voc'], pergunta: null, recomenda: 'aprovar', ...x })
  function montarCom(p) {
    global.fetch = vi.fn((url) => {
      if (url === '/api/safira/estado') return resp({ ok: true, rodando: false })
      if (url.startsWith('/api/safira/propostas?')) return resp({ ok: true, propostas: [p] })
      if (/\/(aprovar|rejeitar)$/.test(url)) return resp({ ok: true })
      return resp({ ok: true, grupos: [] })
    })
    return render(<MemoryRouter><Safira /></MemoryRouter>)
  }
  const chamadas = (fim) => global.fetch.mock.calls.filter(([u]) => u.endsWith(fim))

  it('verde: resposta à vista, tabela recolhida, e aprova o que a Safira recomenda', async () => {
    montarCom({ ...PENDENTE, veredito: V() })
    expect((await screen.findByTestId('veredito')).textContent).toContain('Pode aprovar')
    expect(screen.getByText('Detalhes técnicos (para o engenheiro)').closest('details').open).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar' }))
    await waitFor(() => expect(JSON.parse(chamadas('/p1/aprovar')[0][1].body).campos).toEqual(['coef_temp_voc', 'voc']))
  })

  it('amarelo: diz o que ler; "Está igual" grava o modelo confirmado no cadastro novo', async () => {
    montarCom({ ...NOVO, modelo: '7.5K', veredito: V({ nivel: 'amarelo', titulo: 'Falta uma conferência sua', aprovar: ['entradas_por_mppt'], pergunta: { itens: ['modelo ASN-7.5SL-G2-PRO'], modelo: 'ASN-7.5SL-G2-PRO' } }) })
    expect(within(await screen.findByLabelText('O que conferir')).getByText('modelo ASN-7.5SL-G2-PRO')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Não está igual, rejeitar' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Está igual, aprovar' }))
    await waitFor(() => expect(JSON.parse(chamadas('/n1/aprovar')[0][1].body)).toEqual({
      campos: ['entradas_por_mppt'], valores: {}, identidade: { fabricante: 'AUXSOL', modelo: 'ASN-7.5SL-G2-PRO' } }))
  })

  it('vermelho: aprovar pede confirmação; o resumo vai para o engenheiro', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    montarCom({ ...PENDENTE, veredito: V({ nivel: 'vermelho', titulo: 'Não aprove ainda', porque: ['As contas da ficha não fecham.'], aprovar: [], recomenda: null }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar ao engenheiro' }))
    expect(await screen.findByText(/Resumo copiado/)).toBeTruthy()
    expect(writeText.mock.calls[0][0]).toContain('As contas da ficha não fecham.')
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar mesmo assim' }))
    expect(await screen.findByText('Aprovar mesmo assim?')).toBeTruthy()
    expect(chamadas('/aprovar')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'O engenheiro conferiu, aprovar' }))
    await waitFor(() => expect(chamadas('/p1/aprovar')).toHaveLength(1))
  })

  it('nada a mudar: só resta tirar da fila', async () => {
    montarCom({ ...PENDENTE, veredito: V({ titulo: 'Pode ignorar', aprovar: [], recomenda: 'rejeitar' }) })
    await screen.findByText(/Pode ignorar/)
    expect(screen.queryByRole('button', { name: 'Aprovar' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Rejeitar' })).toBeTruthy()
  })

  it('resumo do engenheiro traz ficha, motivos e valores', () => {
    const t = textoParaEngenheiro({ ...PENDENTE, veredito: V({ porque: ['Motivo X.'] }) })
    expect(t).toContain('https://trina.example/neg21c.pdf')
    expect(t).toContain('- Motivo X.')
    expect(t).toMatch(/Voc \(V\): 53.* → 53/)
  })
})
