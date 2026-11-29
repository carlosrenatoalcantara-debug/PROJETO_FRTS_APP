import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useProjeto } from '../../providers/ProjetoProvider'
import { useOrcamentos } from '../../providers/OrcamentosProvider'
import { useCotacoes } from '../../providers/CotacoesProvider'
import { politicaComercialFv } from '../../../services/fvPadroesApi'
import {
  listarOpcoes, criarOpcao, criarCotacao, salvarEtapaProjeto,
} from '../../api/agregadosFvApi'
import ResumoOpcao from '../../componentes/ResumoOpcao'
import { lerPreliminar } from '../../topologiaPreliminar'
import { ultimaCotacao } from '../../necessidade'
import {
  precoDaOpcao, itensDoPreco, kitDoOrcamento, composicaoDaOpcao, composicaoParaCotacao,
  planoDeGravacao,
} from '../../orcamentoOpcao'

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const reais = (v) => (v === null || v === undefined ? '—' : MOEDA.format(v))
const BASE = { por_modulo: 'por módulo', fixo: 'fixo', pct: '% sobre kit + estrutura' }

/**
 * SecaoPreco — preço, orçamento e opções — FV-COM-001 F1c/F1d.
 *
 * Último passo da página Orçamento. O operador digita o valor do kit do
 * distribuidor; o motor canônico soma o extra de estrutura e o valor Forte
 * Solar (% + custos de Configurações). "Salvar orçamento" grava a cotação da
 * opção (necessidade + equipamentos) e o orçamento. "Nova opção" repete o rito
 * com outros equipamentos, herdando cadastro e necessidade.
 */
export default function SecaoPreco() {
  const { projetoId, projeto, carregando, erro, recarregar } = useProjeto()
  const orcamentos = useOrcamentos()
  const cotacoes = useCotacoes()
  const navegar = useNavigate()

  const [politica, setPolitica] = useState(null)
  useEffect(() => {
    let vivo = true
    politicaComercialFv().then((p) => vivo && setPolitica(p))
    return () => { vivo = false }
  }, [])

  const salvoNoOrcamento = useMemo(() => kitDoOrcamento(orcamentos.vigente), [orcamentos.vigente])
  const [kitRasc, setKitRasc] = useState(null)
  const [fornecedorRasc, setFornecedorRasc] = useState(null)
  const [pctRasc, setPctRasc] = useState('')
  const valorKit = kitRasc ?? (salvoNoOrcamento.valorKitR === null ? '' : String(salvoNoOrcamento.valorKitR))
  const fornecedor = fornecedorRasc ?? salvoNoOrcamento.fornecedor

  const pctDigitado = pctRasc.trim() === '' ? null : Number(pctRasc.replace(',', '.'))
  const pctInvalido = pctDigitado !== null && (!Number.isFinite(pctDigitado) || pctDigitado < 0)
  const ajustes = pctDigitado === null || pctInvalido ? {} : { pacote_pct: pctDigitado }
  const preco = useMemo(
    () => (projeto && politica ? precoDaOpcao({ projeto, valorKitR: valorKit, politica, ajustes }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projeto, politica, valorKit, pctRasc])

  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState(null)
  const [erroAcao, setErroAcao] = useState(null)

  const [opcoes, setOpcoes] = useState(null)
  const [criandoOpcao, setCriandoOpcao] = useState(false)
  useEffect(() => {
    if (!projetoId) return
    let vivo = true
    listarOpcoes(projetoId).then((g) => vivo && setOpcoes(g?.opcoes ?? [])).catch(() => vivo && setOpcoes([]))
    return () => { vivo = false }
  }, [projetoId])

  if (carregando || orcamentos.carregando || cotacoes.carregando) {
    return <p className="p-6 text-sm text-slate-500">Carregando…</p>
  }
  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!projeto) return null

  const vigente = orcamentos.vigente
  const politicaVazia = politica && Object.keys(politica).length === 0
  const totalSalvo = vigente?.totais?.total_venda_r ?? null
  const alterado = kitRasc !== null || fornecedorRasc !== null || pctRasc.trim() !== ''
    || (preco?.total_r !== null && preco?.total_r !== undefined && totalSalvo !== null
      && Math.abs(preco.total_r - totalSalvo) > 0.005)

  async function salvar() {
    setSalvando(true); setErroAcao(null); setMensagem(null)
    try {
      const passos = planoDeGravacao({
        vigente,
        cotacoes: cotacoes.lista,
        tecnologia: lerPreliminar(projeto).tipo,
        composicao: composicaoParaCotacao(composicaoDaOpcao(projeto)),
        itens: itensDoPreco(preco, { fornecedor: fornecedor ?? '' }),
      })
      if (passos[0]?.tipo === 'bloqueado') { setErroAcao(passos[0].motivo); return }
      let cotacaoNova = null
      for (const p of passos) {
        if (p.tipo === 'criar_cotacao') {
          const r = await cotacoes.acoes.criar(p.dados)
          cotacaoNova = r?.cotacao?._id ?? null
          if (!cotacaoNova) throw new Error('A cotação da opção não foi criada.')
        } else if (p.tipo === 'cancelar_orcamento') {
          await orcamentos.acoes.cancelar(p.id, p.motivo)
        } else if (p.tipo === 'atualizar_orcamento') {
          await orcamentos.acoes.editar(p.id, { itens: p.itens })
        } else if (p.tipo === 'criar_orcamento') {
          await orcamentos.acoes.criar({ cotacao_ref: p.cotacaoRef ?? cotacaoNova, itens: p.itens })
        }
      }
      setKitRasc(null); setFornecedorRasc(null); setPctRasc('')
      setMensagem(`Orçamento salvo: ${reais(preco.total_r)}.`)
    } catch (e) {
      setErroAcao(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setSalvando(false)
    }
  }

  /**
   * Nova opção: projeto irmão (o servidor herda cliente, conta e localização).
   * A NECESSIDADE é do cliente, não do equipamento — vai junto: a cotação de
   * necessidade e o dimensionamento são copiados. Equipamentos nascem vazios.
   */
  async function novaOpcao() {
    setCriandoOpcao(true); setErroAcao(null)
    try {
      const r = await criarOpcao(projetoId)
      const novoId = r?.item?._id
      if (!novoId) throw new Error('A opção não foi criada.')
      const necessidade = ultimaCotacao(cotacoes.lista)
      if (necessidade) {
        await criarCotacao(novoId, {
          rotulo: 'Necessidade do cliente', tecnologia: 'a_definir', premissas: { ...necessidade.premissas },
        })
      }
      if (projeto.dimensionamento) {
        await salvarEtapaProjeto(novoId, 'dimensionamento', projeto.dimensionamento)
      }
      await recarregar?.()
      navegar(`/fv/projetos/${novoId}/equipamentos`)
    } catch (e) {
      setErroAcao(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setCriandoOpcao(false)
    }
  }

  const linhas = preco?.linhas ?? []
  const memoria = preco?.memoria ?? null
  const pctPolitica = politica?.pacote_pct ?? null

  return (
    <section className="mx-auto max-w-3xl p-6">
      <h2 className="text-lg font-semibold text-slate-900">Preço</h2>
      <p className="mt-1 text-sm text-slate-500">
        Digite o valor do kit da cotação do distribuidor. Extra de estrutura, mão de
        obra, material, impostos e o % Forte Solar vêm de{' '}
        <Link to="/configuracoes" className="underline hover:text-slate-800">Configurações</Link>.
      </p>
      <ResumoOpcao className="mt-3 block" />

      {politicaVazia && (
        <p className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Preço e custos ainda não configurados. Preencha o cartão “Orçamento FV — preço
          e custos” em <Link to="/configuracoes" className="underline">Configurações</Link>.
        </p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-sm sm:col-span-1">
          <span className="text-slate-600">Distribuidor</span>
          <input aria-label="Distribuidor" value={fornecedor ?? ''}
            onChange={(e) => { setFornecedorRasc(e.target.value); setMensagem(null) }}
            className="mt-1 w-full rounded border border-slate-300 px-2 py-1" />
        </label>
        <label className="text-sm">
          <span className="text-slate-600">Valor do kit (R$)</span>
          <input aria-label="Valor do kit" inputMode="decimal" value={valorKit}
            onChange={(e) => { setKitRasc(e.target.value); setMensagem(null) }}
            className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-lg font-semibold" />
        </label>
        <label className="text-sm">
          <span className="text-slate-600">% Forte Solar nesta opção</span>
          <input aria-label="% Forte Solar nesta opção" inputMode="decimal" value={pctRasc}
            placeholder={pctPolitica === null ? 'não configurado' : `${pctPolitica} (padrão)`}
            onChange={(e) => { setPctRasc(e.target.value); setMensagem(null) }}
            className="mt-1 w-full rounded border border-slate-300 px-2 py-1" />
        </label>
      </div>

      {pctInvalido && (
        <p role="alert" className="mt-2 text-xs text-red-600">% inválido — usando o padrão de Configurações.</p>
      )}

      {/* O que o cliente vê */}
      <dl className="mt-4 divide-y divide-slate-200 rounded border border-slate-200 bg-white text-sm" data-testid="linhas-preco">
        {linhas.map((l) => (
          <div key={l.categoria} className="flex justify-between gap-4 px-4 py-2">
            <dt className="text-slate-600">{l.descricao}</dt>
            <dd className="tabular-nums text-slate-900">{reais(l.valor_r)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 bg-slate-50 px-4 py-3">
          <dt className="font-semibold text-slate-900">Total</dt>
          <dd className="text-lg font-semibold tabular-nums text-slate-900" data-testid="total-preco">
            {reais(preco?.total_r)}
          </dd>
        </div>
      </dl>

      {/* Só para o operador: de onde saiu o valor Forte Solar */}
      {memoria && memoria.modo_pacote && (
        <details className="mt-2 text-xs text-slate-600">
          <summary className="cursor-pointer select-none">Como o valor Forte Solar foi calculado (interno)</summary>
          <ul className="mt-1 space-y-0.5 pl-4">
            <li>{memoria.quantidade_modulos ?? '—'} módulos · estrutura {memoria.tipo_estrutura ?? '—'} ({reais(memoria.extra_estrutura_r_por_modulo)}/módulo)</li>
            {memoria.pacote_pct !== null && (
              <li>{memoria.pacote_pct}% sobre {reais(memoria.base_pacote_r)} = {reais(memoria.pacote_base_r)}</li>
            )}
            {memoria.custos_adicionais.map((c, i) => (
              <li key={i}>{c.descricao} ({BASE[c.base] ?? c.base}: {c.valor}) = {reais(c.valor_r)}</li>
            ))}
          </ul>
        </details>
      )}

      {preco?.lacunas?.length > 0 && (
        <ul className="mt-3 space-y-0.5 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {preco.lacunas.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={salvar} disabled={salvando || pctInvalido || preco?.total_r === null || preco?.total_r === undefined}
          className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:bg-slate-400">
          {salvando ? 'Salvando…' : 'Salvar orçamento'}
        </button>
        {vigente && (
          <span className="text-xs text-slate-500" data-testid="estado-orcamento">
            {vigente.estado === 'APROVADO' ? 'Aprovado' : vigente.estado === 'EMITIDO' ? 'Emitido ao cliente' : 'Rascunho salvo'}
            {totalSalvo !== null && ` · ${reais(totalSalvo)}`}
            {alterado && ' · há alterações não salvas'}
          </span>
        )}
      </div>
      {mensagem && <p className="mt-2 text-sm text-emerald-700">{mensagem}</p>}
      {erroAcao && <p role="alert" className="mt-2 text-sm text-red-600">{erroAcao}</p>}

      {/* ── Opções ─────────────────────────────────────────────────────────── */}
      <div className="mt-8 rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">Opções para o cliente</h3>
        {opcoes && opcoes.length > 0 ? (
          <ul className="mt-2 space-y-1 text-sm">
            {opcoes.map((o) => {
              const atual = String(o._id) === String(projetoId)
              return (
                <li key={o._id} className="flex items-baseline justify-between gap-2">
                  <span className={atual ? 'font-medium text-slate-900' : 'text-slate-700'}>
                    {o.opcao_rotulo ?? o.nome}{atual && ' (esta)'}
                  </span>
                  {!atual && (
                    <Link to={`/fv/projetos/${o._id}/orcamentos`} className="text-xs text-slate-600 underline hover:text-slate-900">
                      abrir
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-slate-500">Por enquanto, só esta opção.</p>
        )}
        <p className="mt-3 text-xs text-slate-500">
          Outra combinação de equipamentos para o mesmo cliente: cadastro e necessidade
          vêm junto; você escolhe topologia, inversor, módulos, estrutura e preço.
        </p>
        <button type="button" onClick={novaOpcao} disabled={criandoOpcao}
          className="mt-2 rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50 disabled:text-slate-400">
          {criandoOpcao ? 'Criando…' : '+ Nova opção'}
        </button>
      </div>
    </section>
  )
}
