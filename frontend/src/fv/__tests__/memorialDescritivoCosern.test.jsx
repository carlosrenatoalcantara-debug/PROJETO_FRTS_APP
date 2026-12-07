import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../api/agregadosFvApi', () => ({ obterMemorialDescritivo: vi.fn() }))
import * as api from '../api/agregadosFvApi'
import MemorialDescritivoCosern from '../componentes/MemorialDescritivoCosern'

const bloco = (x = {}) => ({ modelos: null, fabricantes: null, protecao_cc_tipo: null, protecao_cc_a: null,
  protecao_ca_tipo: null, protecao_ca_a: null, quantidade: null, potencia_kw: null, ...x })
const memorial = (x = {}) => ({
  titulo: 'MEMORIAL DESCRITIVO DE GERAÇÃO DISTRIBUÍDA', cabecalho: ['CONCESSIONÁRIA'], numero_solicitacao: null,
  uc: { tipo_padrao: 'Trifásica', nivel_tensao: '380/220V', disjuntor_geral: '32 A', fator_potencia: '0,92', ramal_mm2: '10 mm²', potencia_disponibilizada: '19,38' },
  geracao: { instrucao: 'Preencha…', gerador: { modelos: 'MOD-600 - 600W', fabricantes: 'Marca M', area_m2: null, quantidade: 24, potencia_kw: '14,4 kW' },
    inversores: bloco(), micros: bloco({ modelos: 'MICRO-2250', fabricantes: 'Marca U', protecao_ca_tipo: 'Disjuntor', protecao_ca_a: '32', quantidade: 6, potencia_kw: '13,5' }) },
  certificacao: { introducao: 'PRODIST', requisitos: 'Requisitos', colunas: ['Equipamento', '≤ 75 kW'], linhas: [['Anti-ilhamento', 'Sim']], inmetro: 'Inmetro' },
  seguranca: [{ id: '5.5', titulo: 'Sinalização de segurança', texto: 'Placa', placa: { titulo: 'CUIDADO', linhas: ['GERAÇÃO PRÓPRIA'], largura_cm: 18 } }],
  responsavel_tecnico: { nome: 'Técnico Fictício', registro: 'CFT 000/RN' },
  lacunas: ['Área (m²)'], completo: false, ...x,
})

beforeEach(() => { api.obterMemorialDescritivo.mockReset() })

describe('MemorialDescritivoCosern (Homologação)', () => {
  it('mostra o que falta e abre o documento no formato da Cosern', async () => {
    api.obterMemorialDescritivo.mockResolvedValue({ memorial: memorial() })
    render(<MemorialDescritivoCosern projetoId="p1" />)
    expect(await screen.findByText('Faltando: Área (m²).')).toBeTruthy()
    fireEvent.click(screen.getByText('ver documento'))
    expect(screen.getByText('1. CARACTERÍSTICAS DA UNIDADE CONSUMIDORA')).toBeTruthy()
    expect(screen.getByText('19,38')).toBeTruthy()
    expect(screen.getByText('MICRO-2250')).toBeTruthy()
    expect(screen.getByText('CUIDADO')).toBeTruthy()
    expect(screen.getByText('Técnico Fictício — CFT 000/RN')).toBeTruthy()
  })

  it('completo: sem faltando', async () => {
    api.obterMemorialDescritivo.mockResolvedValue({ memorial: memorial({ lacunas: [], completo: true }) })
    render(<MemorialDescritivoCosern projetoId="p1" />)
    expect(await screen.findByText('Completo.')).toBeTruthy()
  })
})
