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
import KitDaOpcao from '../../componentes/KitDaOpcao'
import { excluirProjeto } from '../../../services/projetosFvLifecycleApi'
import { lerPreliminar } from '../../topologiaPreliminar'
import { ultimaCotacao } from '../../necessidade'
import {
  precoDaOpcao, itensDoPreco, kitDoOrcamento, composicaoDaOpcao, composicaoParaCotacao,
  planoDeGravacao, lerDesconto, textoDoDesconto, precificacaoDoPreco,
} from '../../orcamentoOpcao'

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const reais = (v) => (v === null || v === undefined ? '—' : MOEDA.format(v))
const BASE = { por_modulo: 'por módulo', fixo: 'fixo', pct: '% sobre kit + estrutura' }
const pctTxt = (v) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`)

/**
 * Tarja de margem — FV-COM-001. Nunca trava: projeto pró bono ou bonificado
 * pode ficar abaixo do mínimo, é risco calculado do operador.
 */
function TarjaMargem({ margem }) {
  if (!margem) return null
  const { faixa, lucro_r: lucro, lucro_pct: pct, lucro_minimo_pct: min, piso_r: piso, custo_base_r: custo } = margem
  if (faixa === 'vermelho') {
    return (
      <div role="alert" data-testid="tarja-margem" data-faixa="vermelho"
        className="mt-2 rounded border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-800">
        <strong>Sem lucro:</strong> o preço {lucro < 0 ? 'fica abaixo' : 'só cobre'} do custo ({reais(custo)}).
        Lucro {reais(lucro)}. Projeto de alto risco — pode seguir se for decisão (pró bono, bonificação).
      </div>
    )
  }
  if (faixa === 'laranja') {
    return (
      <div role="alert" data-testid="tarja-margem" data-faixa="laranja"
        className="mt-2 rounded border border-orange-300 bg-orange-50 px-4 py-2 text-sm text-orange-800">
        <strong>Abaixo do lucro mínimo:</strong> lucro {reais(lucro)} ({pctTxt(pct)} sobre o custo);
        mínimo {pctTxt(min)} = total de {reais(piso)} sem comissão. Imprevistos consomem essa margem.
      </div>
    )
  }
  return (
    <p data-testid="tarja-margem" data-faixa="ok" className="mt-2 text-xs text-emerald-700">
      Lucro {reais(lucro)} ({pctTxt(pct)} sobre o custo){min !== null && ` — acima do mínimo de ${pctTxt(min)}`}.
    </p>
  )
}

/**
 * SecaoPreco — preço, orçamento e opções — FV-COM-001 F1c/F1d.
 *
 * Último passo da página Orçamento. O operador digita o valor do kit do
 * distribuidor (o cliente paga direto a ele); o motor canônico soma estrutura
 * e o valor Forte Solar (% + custos + impostos de Configurações). Desconto sai
 * só da parte Forte Solar; comissão é interna. "Salvar orçamento" grava a
 * cotação da opção e o orçamento com a memória do preço. "Nova opção" repete
 * o rito com outros equipamentos, herdando cadastro e necessidade.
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

  // Rascunho: null = "como está gravado".
  const salvo = useMemo(() => kitDoOrcamento(orcamentos.vigente), [orcamentos.vigente])
  const [rasc, setRasc] = useState({})
  const editar = (campo, valor) => { setRasc((r) => ({ ...r, [campo]: valor })); setMensagem(null) }
  const valorKit = rasc.kit ?? (salvo.valorKitR === null ? '' : String(salvo.valorKitR))
  const fornecedor = rasc.fornecedor ?? salvo.fornecedor
  const pctTexto = rasc.pct ?? (salvo.ajustePacotePct === null ? '' : String(salvo.ajustePacotePct))
  const descontoTexto = rasc.desconto ?? textoDoDesconto(salvo.desconto)
  const comissaoAtiva = rasc.comissao ?? salvo.comissaoAtiva

  const pctDigitado = pctTexto.trim() === '' ? null : Number(pctTexto.replace(',', '.'))
  const pctInvalido = pctDigitado !== null && (!Number.isFinite(pctDigitado) || pctDigitado < 0)
  const desconto = lerDesconto(descontoTexto)
  const descontoInvalido = Number.isNaN(desconto)

  const preco = useMemo(() => {
    if (!projeto || !politica) return null
    const ajustes = { comissao_ativa: comissaoAtiva }
    if (pctDigitado !== null && !pctInvalido) ajustes.pacote_pct = pctDigitado
    if (desconto && !descontoInvalido) ajustes.desconto = desconto
    return precoDaOpcao({ projeto, valorKitR: valorKit, politica, ajustes })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projeto, politica, valorKit, pctTexto, descontoTexto, comissaoAtiva])

  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState(null)
  const [erroAcao, setErroAcao] = useState(null)

  const [opcoes, setOpcoes] = useState(null)
  const [criandoOpcao, setCriandoOpcao] = useState(false)
  const [excluindo, setExcluindo] = useState(null) // { id, rotulo, ocupado }
  // Relê as opções depois de salvar: o cartão mostra total e estado do orçamento.
  const [versaoOpcoes, setVersaoOpcoes] = useState(0)
  useEffect(() => {
    if (!projetoId) return
    let vivo = true
    listarOpcoes(projetoId).then((g) => vivo && setOpcoes(g?.opcoes ?? [])).catch(() => vivo && setOpcoes([]))
    return () => { vivo = false }
  }, [projetoId, versaoOpcoes])

  if (carregando || orcamentos.carregando || cotacoes.carregando) {
    return <p className="p-6 text-sm text-slate-500">Carregando…</p>
  }
  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!projeto) return null

  const vigente = orcamentos.vigente
  const politicaVazia = politica && Object.keys(politica).length === 0
  const totalSalvo = vigente?.totais?.total_venda_r ?? null
  const temComissao = typeof politica?.comissao_pct === 'number' && politica.comissao_pct > 0
  const alterado = Object.keys(rasc).length > 0
    || (preco?.total_r != null && totalSalvo !== null && Math.abs(preco.total_r - totalSalvo) > 0.005)
  const podeSalvar = !salvando && !pctInvalido && !descontoInvalido && preco?.total_r != null

  async function salvar() {
    setSalvando(true); setErroAcao(null); setMensagem(null)
    try {
      const passos = planoDeGravacao({
        vigente,
        cotacoes: cotacoes.lista,
        tecnologia: lerPreliminar(projeto).tipo,
        composicao: composicaoParaCotacao(composicaoDaOpcao(projeto)),
        itens: itensDoPreco(preco, { fornecedor: fornecedor ?? '' }),
        precificacao: precificacaoDoPreco(preco, {
          valorKitR: valorKit, fornecedor: fornecedor ?? '', desconto: desconto || null,
          comissaoAtiva, ajustePacotePct: pctDigitado,
        }),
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
          await orcamentos.acoes.editar(p.id, { itens: p.itens, precificacao: p.precificacao })
        } else if (p.tipo === 'criar_orcamento') {
          await orcamentos.acoes.criar({ cotacao_ref: p.cotacaoRef ?? cotacaoNova, itens: p.itens, precificacao: p.precificacao })
        }
      }
      setRasc({})
      setVersaoOpcoes((v) => v + 1)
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
  /** Tira uma opção da proposta (soft delete: o histórico fica e dá para restaurar). */
  async function excluirOpcao(id) {
    setExcluindo((x) => ({ ...x, ocupado: true })); setErroAcao(null)
    try {
      await excluirProjeto(id)
      const restantes = (opcoes ?? []).filter((o) => String(o._id) !== String(id))
      setOpcoes(restantes)
      setExcluindo(null)
      if (String(id) === String(projetoId) && restantes[0]) navegar(`/fv/projetos/${restantes[0]._id}/orcamentos`)
    } catch (e) {
      setErroAcao(e.message)
      setExcluindo(null)
    }
  }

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
  const entrada = 'mt-1 w-full rounded border border-slate-300 px-2 py-1'

  return (
    <section className="mx-auto max-w-3xl p-6">
      <h2 className="text-lg font-semibold text-slate-900">Preço</h2>
      <p className="mt-1 text-sm text-slate-500">
        Digite o valor do kit da cotação do distribuidor. Estrutura, mão de obra, material,
        impostos, comissão e o % Forte Solar vêm de{' '}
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
        <label className="text-sm">
          <span className="text-slate-600">Distribuidor</span>
          <input aria-label="Distribuidor" value={fornecedor ?? ''} className={entrada}
            onChange={(e) => editar('fornecedor', e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="text-slate-600">Valor do kit (R$)</span>
          <input aria-label="Valor do kit" inputMode="decimal" value={valorKit}
            onChange={(e) => editar('kit', e.target.value)} className={`${entrada} text-lg font-semibold`} />
        </label>
        <label className="text-sm">
          <span className="text-slate-600">% Forte Solar nesta opção</span>
          <input aria-label="% Forte Solar nesta opção" inputMode="decimal" value={pctTexto}
            placeholder={pctPolitica === null ? 'não configurado' : `${pctPolitica} (padrão)`}
            onChange={(e) => editar('pct', e.target.value)} className={entrada} />
        </label>
        <label className="text-sm">
          <span className="text-slate-600">Desconto (sobre a parte Forte Solar)</span>
          <input aria-label="Desconto" value={descontoTexto} placeholder="ex.: 10% ou 500"
            onChange={(e) => editar('desconto', e.target.value)} className={entrada} />
        </label>
        {temComissao && (
          <label className="flex items-end gap-2 pb-1.5 text-sm text-slate-700">
            <input type="checkbox" aria-label="Comissão" checked={comissaoAtiva}
              onChange={(e) => editar('comissao', e.target.checked)} className="h-4 w-4" />
            Comissão de venda ({pctTxt(politica.comissao_pct)})
          </label>
        )}
      </div>
      {pctInvalido && <p role="alert" className="mt-2 text-xs text-red-600">% Forte Solar inválido.</p>}
      {descontoInvalido && (
        <p role="alert" className="mt-2 text-xs text-red-600">Desconto inválido: use “10%” ou um valor em R$ (ex.: 500).</p>
      )}

      {/* Visão do operador: inclui comissão e desconto. O cliente vê kit, estrutura,
          Forte Solar (com a comissão embutida), desconto e total. */}
      <dl className="mt-4 divide-y divide-slate-200 rounded border border-slate-200 bg-white text-sm" data-testid="linhas-preco">
        {politica === null && (
          <div className="px-4 py-2 text-xs text-slate-500">Carregando preço e custos de Configurações…</div>
        )}
        {linhas.map((l) => (
          <div key={l.categoria} className="flex justify-between gap-4 px-4 py-2">
            <dt className={l.categoria === 'comissao' ? 'text-slate-500' : 'text-slate-600'}>
              {l.descricao}{l.categoria === 'comissao' && <span className="ml-1 text-xs">(interno)</span>}
            </dt>
            <dd className={`tabular-nums ${l.categoria === 'desconto' ? 'text-red-700' : 'text-slate-900'}`}>{reais(l.valor_r)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 bg-slate-50 px-4 py-3">
          <dt className="font-semibold text-slate-900">Total</dt>
          <dd className="text-lg font-semibold tabular-nums text-slate-900" data-testid="total-preco">
            {reais(preco?.total_r)}
          </dd>
        </div>
      </dl>
      <TarjaMargem margem={preco?.margem} />

      {/* Só para o operador: de onde saiu o valor Forte Solar */}
      {memoria && memoria.modo_pacote && (
        <details className="mt-2 text-xs text-slate-600">
          <summary className="cursor-pointer select-none">Como o valor Forte Solar foi calculado (interno)</summary>
          <ul className="mt-1 space-y-0.5 pl-4">
            <li>{memoria.quantidade_modulos ?? '—'} módulos · estrutura {memoria.tipo_estrutura ?? '—'} ({reais(memoria.extra_estrutura_r_por_modulo)}/módulo)</li>
            {memoria.pacote_pct !== null && (
              <li>{pctTxt(memoria.pacote_pct)} sobre {reais(memoria.base_pacote_r)} = {reais(memoria.pacote_base_r)}</li>
            )}
            {memoria.custos_adicionais.map((c, i) => (
              <li key={i}>{c.descricao} ({BASE[c.base] ?? c.base}: {c.valor}) = {reais(c.valor_r)}</li>
            ))}
            {memoria.impostos_pct !== null && (
              <li>Impostos {pctTxt(memoria.impostos_pct)} sobre o que a Forte Solar recebe = {reais(memoria.impostos_r)}</li>
            )}
          </ul>
        </details>
      )}

      {preco?.lacunas?.length > 0 && (
        <ul className="mt-3 space-y-0.5 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {preco.lacunas.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={salvar} disabled={!podeSalvar}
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
          <ul className="mt-2 space-y-2 text-sm">
            {opcoes.map((o) => {
              const atual = String(o._id) === String(projetoId)
              return (
                <li key={o._id} className={`rounded border p-3 ${atual ? 'border-slate-900' : 'border-slate-200'}`}>
                  <div className="flex items-baseline justify-between gap-2">
                  <span className={atual ? 'font-medium text-slate-900' : 'font-medium text-slate-700'}>
                    {o.opcao_rotulo ?? o.nome}{atual && <span className="ml-1 text-xs font-normal text-slate-500">(esta)</span>}
                    {o.proposta_aceite?.aceita && (
                      <span className="ml-2 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white">aceita</span>
                    )}
                  </span>
                  <span className="flex items-baseline gap-3">
                    {!atual && (
                      <Link to={`/fv/projetos/${o._id}/orcamentos`} className="text-xs text-slate-600 underline hover:text-slate-900">
                        abrir
                      </Link>
                    )}
                    {opcoes.length > 1 && !o.proposta_aceite?.aceita && (
                      <button type="button" onClick={() => setExcluindo({ id: o._id, rotulo: o.opcao_rotulo ?? o.nome })}
                        className="text-xs text-red-700 underline hover:text-red-900">
                        excluir
                      </button>
                    )}
                  </span>
                  </div>
                  <KitDaOpcao opcao={o} className="mt-1" />
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-slate-500">{opcoes === null ? 'Carregando opções…' : 'Por enquanto, só esta opção.'}</p>
        )}
        {excluindo && (
          <div role="alertdialog" aria-label="Confirmar exclusão da opção"
            className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            <p>
              Excluir a <strong>{excluindo.rotulo}</strong> da proposta? Ela sai da lista e não vai ao cliente;
              o orçamento dela fica no histórico e pode ser restaurado pela lixeira de projetos.
            </p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => excluirOpcao(excluindo.id)} disabled={excluindo.ocupado}
                className="rounded bg-red-700 px-3 py-1 text-white hover:bg-red-800 disabled:opacity-60">
                {excluindo.ocupado ? 'Excluindo…' : 'Excluir opção'}
              </button>
              <button type="button" onClick={() => setExcluindo(null)} disabled={excluindo.ocupado}
                className="rounded border border-slate-300 bg-white px-3 py-1 text-slate-800 hover:bg-slate-50">
                Cancelar
              </button>
            </div>
          </div>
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
