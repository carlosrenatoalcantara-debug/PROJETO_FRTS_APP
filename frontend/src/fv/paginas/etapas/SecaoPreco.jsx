import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useProjeto } from '../../providers/ProjetoProvider'
import { useOrcamentos } from '../../providers/OrcamentosProvider'
import { useCotacoes } from '../../providers/CotacoesProvider'
import { politicaComercialFv } from '../../../services/fvPadroesApi'
import ResumoOpcao from '../../componentes/ResumoOpcao'
import { lerPreliminar } from '../../topologiaPreliminar'
import { avisarMudancaDeOpcoes } from '../../eventosAceite'
import { usePermissao } from '../../../hooks/usePermissao'
import {
  precoDaOpcao, itensDoPreco, kitDoOrcamento, composicaoDaOpcao, composicaoParaCotacao,
  planoDeGravacao, lerDesconto, textoDoDesconto, precificacaoDoPreco,
  lerCustosExtras, linhaDeCustoExtra,
} from '../../orcamentoOpcao'

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const reais = (v) => (v === null || v === undefined ? '—' : MOEDA.format(v))
const BASE = { por_modulo: 'por módulo', fixo: 'fixo', pct: '% sobre kit + estrutura' }
const pctTxt = (v) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`)

/**
 * Tarja de margem — FV-COM-001. Nunca trava: projeto pró bono ou bonificado
 * pode ficar abaixo do mínimo, é risco calculado do operador.
 */
function TarjaMargem({ margem, resumida = false }) {
  if (!margem) return null
  const { faixa, lucro_r: lucro, lucro_pct: pct, lucro_minimo_pct: min, piso_r: piso, custo_base_r: custo } = margem
  // Sem "aprovar" no Comercial: o aviso aparece, os valores de custo e lucro não.
  if (resumida) {
    if (faixa !== 'vermelho' && faixa !== 'laranja') return null
    return (
      <div role="alert" data-testid="tarja-margem" data-faixa={faixa}
        className="mt-2 rounded border border-orange-300 bg-orange-50 px-4 py-2 text-sm text-orange-800">
        <strong>Preço abaixo do mínimo da empresa.</strong> Confirme com quem aprova o comercial antes de enviar.
      </div>
    )
  }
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
 * SecaoPreco — preço e orçamento da opção — FV-COM-001 F1c/F1d.
 *
 * Último passo da página Orçamento. O operador digita o valor do kit do
 * distribuidor (o cliente paga direto a ele); o motor canônico soma estrutura
 * e o valor Forte Solar (% + custos + impostos de Configurações). Desconto sai
 * só da parte Forte Solar; comissão é interna. "Salvar orçamento" grava a
 * cotação da opção e o orçamento com a memória do preço. A lista de opções
 * (criar, abrir, excluir) vive em `OpcoesDoOrcamento`, que envolve esta seção.
 */
export default function SecaoPreco() {
  const { projeto, carregando, erro } = useProjeto()
  const orcamentos = useOrcamentos()
  const cotacoes = useCotacoes()
  // 2026-12-01: custo e margem só para quem aprova o Comercial ou vê o Financeiro;
  // quem só vê o Comercial enxerga o preço de venda, sem editar.
  const { pode } = usePermissao()
  const veCusto = pode('fv.comercial', 'aprovar') || pode('financeiro', 'visualizar')
  const podeEditar = pode('fv.comercial', 'editar')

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
  // P1-COT-RESP-01: sem orçamento salvo, parte do kit cotado e aprovado desta opção.
  const comCentral = projeto?.recursos?.resposta_kit === true
  const kitCotado = comCentral ? projeto.kit_cotado ?? null : null
  const cotado = kitCotado && !orcamentos.vigente ? kitCotado : null
  // Preço do distribuidor por forma de pagamento. Sem escolha, o a prazo: é o maior, não vende barato sem querer.
  const precosDoKit = { prazo: kitCotado?.valor_prazo_r ?? null, avista: kitCotado?.valor_avista_r ?? null }
  const doisPrecos = precosDoKit.prazo !== null && precosDoKit.avista !== null
  const pagamento = 'pagamento' in rasc ? rasc.pagamento : salvo.kitPagamento ?? (cotado ? (precosDoKit.prazo !== null ? 'prazo' : precosDoKit.avista !== null ? 'avista' : null) : null)
  const valorKit = rasc.kit ?? (salvo.valorKitR === null ? String(cotado?.valor_r ?? '') : String(salvo.valorKitR))
  const margemTexto = rasc.margemKit ?? textoDoDesconto(salvo.kitMargem)
  const margemKit = lerDesconto(margemTexto)
  const retencaoTexto = rasc.retencao ?? String(salvo.kitRetencaoPct ?? kitCotado?.retencao_pct ?? '').replace('.', ',')
  const retencao = retencaoTexto.trim() === '' ? 0 : Number(retencaoTexto.replace('%', '').replace(',', '.'))
  const margemInvalida = Number.isNaN(margemKit) || !(retencao >= 0 && retencao <= 100)
  const fornecedor = rasc.fornecedor ?? (salvo.fornecedor || cotado?.distribuidor || salvo.fornecedor)
  const travaDoKit = projeto?.kit_situacao?.liberado === false ? projeto.kit_situacao.motivos : null
  const pctTexto = rasc.pct ?? (salvo.ajustePacotePct === null ? '' : String(salvo.ajustePacotePct))
  const descontoTexto = rasc.desconto ?? textoDoDesconto(salvo.desconto)
  const comissaoAtiva = rasc.comissao ?? salvo.comissaoAtiva
  const linhasExtras = rasc.extras ?? salvo.custosExtras.map(linhaDeCustoExtra)
  const extrasChave = JSON.stringify(linhasExtras)
  const { custos: custosExtras, invalidos: extrasInvalidos } = useMemo(
    () => lerCustosExtras(linhasExtras),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [extrasChave],
  )
  const mudarExtras = (fn) => editar('extras', fn(linhasExtras))

  const pctDigitado = pctTexto.trim() === '' ? null : Number(pctTexto.replace(',', '.'))
  const pctInvalido = pctDigitado !== null && (!Number.isFinite(pctDigitado) || pctDigitado < 0)
  const desconto = lerDesconto(descontoTexto)
  const descontoInvalido = Number.isNaN(desconto)

  const preco = useMemo(() => {
    if (!projeto || !politica) return null
    const ajustes = { comissao_ativa: comissaoAtiva }
    if (pctDigitado !== null && !pctInvalido) ajustes.pacote_pct = pctDigitado
    if (desconto && !descontoInvalido) ajustes.desconto = desconto
    if (custosExtras.length) ajustes.custos_extras = custosExtras
    if (margemKit && !margemInvalida) { ajustes.kit_margem = margemKit; ajustes.kit_retencao_pct = retencao }
    return precoDaOpcao({ projeto, valorKitR: valorKit, politica, ajustes })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projeto, politica, valorKit, pctTexto, descontoTexto, comissaoAtiva, custosExtras, margemTexto, retencaoTexto])

  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState(null)
  const [erroAcao, setErroAcao] = useState(null)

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
  const podeSalvar = podeEditar && !travaDoKit && !salvando && !pctInvalido && !descontoInvalido && !margemInvalida
    && extrasInvalidos.length === 0 && preco?.total_r != null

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
          comissaoAtiva, ajustePacotePct: pctDigitado, custosExtras,
          kitMargem: margemKit || null, kitRetencaoPct: retencao, kitPagamento: pagamento,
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
      avisarMudancaDeOpcoes()
      setMensagem(`Orçamento salvo: ${reais(preco.total_r)}.`)
    } catch (e) {
      setErroAcao(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setSalvando(false)
    }
  }

  const linhas = preco?.linhas ?? []
  const memoria = preco?.memoria ?? null
  const pctPolitica = politica?.pacote_pct ?? null
  const entrada = 'mt-1 w-full rounded border border-slate-300 px-2 py-1'

  return (
    <section className="py-4">
      <h3 className="text-base font-semibold text-slate-900">Preço</h3>
      <p className="mt-1 text-sm text-slate-500">
        Digite o valor do kit da cotação do distribuidor. Estrutura, mão de obra, material,
        impostos, comissão e o % Forte Solar vêm de{' '}
        <Link to="/configuracoes" className="underline hover:text-slate-800">Configurações</Link>.
      </p>
      <ResumoOpcao className="mt-3 block" />
      {cotado && <p className="mt-3 text-sm text-emerald-800">Preenchido com a proposta {cotado.codigo} de {cotado.distribuidor}{cotado.frete_informado ? ', frete incluído' : '. O frete não foi informado: confirme com o distribuidor'}.</p>}
      {travaDoKit && (
        <div role="alert" className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p className="font-medium">O orçamento deste kit ainda não pode sair:</p>
          <ul className="list-disc pl-5">{travaDoKit.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}

      {politicaVazia && (
        <p className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Preço e custos ainda não configurados. Preencha o cartão “Orçamento FV — preço
          e custos” em <Link to="/configuracoes" className="underline">Configurações</Link>.
        </p>
      )}

      <fieldset disabled={!podeEditar} className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          <span className="text-slate-600">Distribuidor</span>
          <input aria-label="Distribuidor" value={fornecedor ?? ''} className={entrada}
            onChange={(e) => editar('fornecedor', e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="text-slate-600">{comCentral ? 'Preço do distribuidor (R$)' : 'Valor do kit (R$)'}</span>
          <input aria-label="Valor do kit" inputMode="decimal" value={valorKit}
            onChange={(e) => { editar('kit', e.target.value); if (doisPrecos) editar('pagamento', null) }} className={`${entrada} text-lg font-semibold`} />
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
      </fieldset>
      {doisPrecos && (
        <fieldset disabled={!podeEditar} className="mt-3">
          <legend className="text-sm text-slate-600">O cliente vai pagar o kit como?</legend>
          <div className="mt-1 flex flex-wrap gap-x-6 gap-y-2">
            {[['avista', 'À vista (Pix, depósito, financiamento)'], ['prazo', 'A prazo (cartão, boleto, financiamento)']].map(([v, r]) => (
              <label key={v} className="flex items-center gap-2 text-sm text-slate-800">
                <input type="radio" name="pagamento-kit" checked={pagamento === v} onChange={() => { editar('pagamento', v); editar('kit', String(precosDoKit[v])) }} />
                {r}: <strong>{reais(precosDoKit[v])}</strong>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {comCentral && veCusto && (
        <fieldset disabled={!podeEditar} className="mt-4 min-w-0 rounded border border-slate-200 p-3" data-testid="margem-do-kit">
          <legend className="px-1 text-sm font-medium text-slate-700">Margem sobre o kit (interno)</legend>
          <p className="text-xs text-slate-500">O distribuidor cobra o kit já com a margem e repassa a diferença para você, descontando o imposto dele. O cliente vê só o preço final.</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="text-sm"><span className="text-slate-600">Margem (% ou R$)</span>
              <input aria-label="Margem sobre o kit" value={margemTexto} placeholder="ex.: 10% ou 1000" onChange={(e) => editar('margemKit', e.target.value)} className={entrada} /></label>
            <label className="text-sm"><span className="text-slate-600">O distribuidor desconta da margem (%)</span>
              <input aria-label="Desconto do distribuidor sobre a margem" inputMode="decimal" value={retencaoTexto} placeholder="0" onChange={(e) => editar('retencao', e.target.value)} className={entrada} /></label>
          </div>
          {margemInvalida && <p role="alert" className="mt-2 text-xs text-red-600">Margem: use “10%” ou um valor em R$. O desconto do distribuidor vai de 0 a 100%.</p>}
          {memoria?.kit_margem && (
            <p className="mt-2 text-sm text-slate-800" data-testid="conta-da-margem">
              {reais(memoria.kit_margem.kit_distribuidor_r)} + margem {reais(memoria.kit_margem.margem_r)} = <strong>{reais(memoria.kit_margem.kit_distribuidor_r + memoria.kit_margem.margem_r)}</strong> para o cliente.
              {' '}O distribuidor fica com {reais(memoria.kit_margem.retido_r)}; você recebe <strong>{reais(memoria.kit_margem.liquida_r)}</strong>.
            </p>
          )}
        </fieldset>
      )}
      <fieldset disabled={!podeEditar} className="mt-4" data-testid="custos-extras">
        <legend className="text-sm font-medium text-slate-700">Custos extras desta opção</legend>
        <p className="text-xs text-slate-500">
          Só deste projeto, somados aos de Configurações. Entram no preço do cliente (na linha Forte Solar)
          sem alterar o lucro. Ex.: estrutura à parte, madeira, mão de obra terceirizada, deslocamento, hospedagem.
        </p>
        {linhasExtras.length > 0 && (
          <ul className="mt-2 space-y-2">
            {linhasExtras.map((l, i) => {
              const ruim = extrasInvalidos.includes(i)
              const mudar = (campo, v) => mudarExtras((ls) => ls.map((x, j) => (j === i ? { ...x, [campo]: v } : x)))
              return (
                <li key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_11rem_8rem_auto]">
                  <input aria-label={`Descrição do custo extra ${i + 1}`} value={l.descricao} placeholder="Descrição"
                    onChange={(e) => mudar('descricao', e.target.value)} className={`${entrada} ${ruim ? 'border-red-400' : ''}`} />
                  <select aria-label={`Base do custo extra ${i + 1}`} value={l.base}
                    onChange={(e) => mudar('base', e.target.value)} className={entrada}>
                    <option value="fixo">Valor fixo (R$)</option>
                    <option value="por_modulo">Por módulo (R$)</option>
                    <option value="pct">% sobre kit + estrutura</option>
                  </select>
                  <input aria-label={`Valor do custo extra ${i + 1}`} inputMode="decimal" value={l.valor}
                    placeholder={l.base === 'pct' ? '%' : 'R$'}
                    onChange={(e) => mudar('valor', e.target.value)} className={`${entrada} ${ruim ? 'border-red-400' : ''}`} />
                  <button type="button" aria-label={`Remover custo extra ${i + 1}`}
                    onClick={() => mudarExtras((ls) => ls.filter((_, j) => j !== i))}
                    className="rounded border border-slate-300 px-2 py-1 text-sm text-red-700 hover:bg-red-50">
                    Remover
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        <button type="button" onClick={() => mudarExtras((ls) => [...ls, { descricao: '', base: 'fixo', valor: '' }])}
          className="mt-2 rounded border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50">
          + Adicionar custo
        </button>
      </fieldset>
      {extrasInvalidos.length > 0 && (
        <p role="alert" className="mt-2 text-xs text-red-600">
          Custo extra incompleto: informe descrição e um valor válido (em % use menos de 100).
        </p>
      )}
      {!podeEditar && <p className="mt-2 text-xs text-slate-500">Somente leitura: seu acesso ao Comercial é de visualização.</p>}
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
        {linhas.filter((l) => podeEditar || l.categoria !== 'comissao').map((l) => (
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
      <TarjaMargem margem={preco?.margem} resumida={!veCusto} />

      {/* Só para o operador: de onde saiu o valor Forte Solar */}
      {veCusto && memoria && memoria.modo_pacote && (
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
        {podeEditar && <button type="button" onClick={salvar} disabled={!podeSalvar}
          className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:bg-slate-400">
          {salvando ? 'Salvando…' : 'Salvar orçamento'}
        </button>}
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

    </section>
  )
}
