/**
 * PoliticaComercialFvConfig.jsx — preço, custos e condições do orçamento FV — FV-COM-001.
 *
 * Fonte ÚNICA (banco: `EmpresaConfig.fv_padroes.comercial`). Absorveu o antigo
 * "Configurações Financeiras (CFG-04)", que vivia só no navegador:
 *   markup → % Forte Solar · lucro desejado → lucro mínimo (piso do alerta)
 *   desconto máximo → removido (o piso de lucro cumpre o papel)
 *   impostos → campo próprio, sobre a parte Forte Solar (não sobre o kit)
 *
 * 2026-12-01 — layout compacto: salvar no cabeçalho, seções em caixas de uma
 * linha de título, unidades dentro das caixas, ajuda no ⓘ (passe o mouse).
 * Ordem: Preço e margem → Custos adicionais → Extra de estrutura → Cartão →
 * Financiamento | Proposta e energia.
 */
import { useEffect, useMemo, useState } from 'react'
import { Info, Plus, Save, Trash2 } from 'lucide-react'
import Card, { CardHeader, CardBody, CardFooter } from '../ui/Card'
import Button from '../ui/Button'
import { useEmpresa } from '../../contexts/EmpresaContext'
import { politicaComercialFv, salvarPoliticaComercialFv } from '../../services/fvPadroesApi'
import { TIPOS_ESTRUTURA } from '../../fv/estrutura'
import {
  BASES, PAGADORES, formularioInicial, paraPolitica, simularCartao, numero, AVISO_TAXAS_CARTAO,
} from '../../fv/politicaComercial'

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const caixa = 'w-full rounded-md border border-brand-line bg-white px-2 py-1 text-sm tabular-nums '
  + 'focus:border-brand-forest focus:outline-none focus:ring-1 focus:ring-brand-forest'

/** Caixa com unidade dentro (à direita, ou à esquerda para "R$"). */
function Caixa({ rotulo, valor, onChange, sufixo, prefixo, placeholder }) {
  return (
    <span className="relative block">
      {prefixo && (
        <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-[11px] text-brand-muted">{prefixo}</span>
      )}
      <input aria-label={rotulo} inputMode="decimal" value={valor} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`${caixa} ${sufixo ? 'pr-14' : ''} ${prefixo ? 'pl-7' : ''}`} />
      {sufixo && (
        <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-brand-muted">{sufixo}</span>
      )}
    </span>
  )
}

/** Campo compacto: rótulo curto em cima, unidade dentro da caixa, ajuda no ⓘ. */
function Campo({ rotulo, ajuda, sufixo, valor, onChange }) {
  return (
    <label className="block min-w-0 text-xs">
      <span className="flex items-center gap-1 font-medium text-brand-muted">
        <span className="truncate">{rotulo}</span>
        {ajuda && (
          <span title={ajuda} className="shrink-0 cursor-help text-brand-muted hover:text-brand-muted">
            <Info size={12} aria-hidden="true" />
            <span className="sr-only">{ajuda}</span>
          </span>
        )}
      </span>
      <span className="mt-1 block">
        <Caixa rotulo={rotulo} valor={valor} onChange={onChange} sufixo={sufixo} />
      </span>
    </label>
  )
}

/** Seção: cabeçalho de uma linha (título · nota · ação), conteúdo logo abaixo. */
function Bloco({ titulo, nota, acao, children }) {
  return (
    <section className="rounded-lg border border-brand-line bg-brand-cream/60 p-3">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h3 className="text-sm font-semibold text-brand-ink">
          {titulo}
          {nota && <span className="ml-2 text-xs font-normal text-brand-muted">{nota}</span>}
        </h3>
        {acao}
      </header>
      {children}
    </section>
  )
}

export default function PoliticaComercialFvConfig() {
  const { empresa, aplicarPoliticaFv } = useEmpresa()
  const [form, setForm] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [salvo, setSalvo] = useState(false)
  const [alterado, setAlterado] = useState(false)
  const [erros, setErros] = useState([])

  useEffect(() => {
    let vivo = true
    politicaComercialFv().then((p) => {
      if (vivo) setForm(formularioInicial(p, empresa?.financeiro ?? null))
    })
    return () => { vivo = false }
    // Carrega uma vez: o legado do navegador só serve de sugestão inicial.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const simulacao = useMemo(() => {
    if (!form) return []
    const max = numero(form.cartaoMax)
    return simularCartao(10000, {
      parcelas_max: Number.isInteger(max) ? max : 12,
      acrescimo_pct: form.cartaoAcrescimos.map((v) => { const x = numero(v); return Number.isNaN(x) ? null : x }),
    })
  }, [form])

  if (!form) {
    return (
      <Card>
        <CardHeader className="!py-3"><h2 className="font-semibold text-brand-ink">Orçamento FV — preço e custos</h2></CardHeader>
        <CardBody className="!py-3"><p className="text-sm text-brand-muted">Carregando…</p></CardBody>
      </Card>
    )
  }

  const mudar = (campo, valor) => { setForm((f) => ({ ...f, [campo]: valor })); setSalvo(false); setAlterado(true) }
  const campo = (chave) => ({ valor: form[chave], onChange: (v) => mudar(chave, v) })
  const mudarExtra = (tipo, valor) => mudar('extra', { ...form.extra, [tipo]: valor })
  const mudarCusto = (i, c, valor) =>
    mudar('custos', form.custos.map((x, n) => (n === i ? { ...x, [c]: valor } : x)))
  const mudarAcrescimo = (i, valor) =>
    mudar('cartaoAcrescimos', Array.from({ length: Math.max(form.cartaoAcrescimos.length, i + 1) },
      (_, n) => (n === i ? valor : (form.cartaoAcrescimos[n] ?? ''))))
  const maxCartao = (() => { const x = numero(form.cartaoMax); return Number.isInteger(x) && x <= 24 ? x : 12 })()

  async function salvar() {
    const { politica, erros: e } = paraPolitica(form)
    setErros(e)
    if (e.length) return
    setSalvando(true)
    try {
      await salvarPoliticaComercialFv(politica)
      aplicarPoliticaFv?.(politica)
      setForm(formularioInicial(politica))
      setSalvo(true)
      setAlterado(false)
    } catch (err) {
      setErros([err.message])
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Card>
      <CardHeader className="!py-3">
        <h2 className="font-semibold text-brand-ink">Orçamento FV — preço e custos</h2>
        <p className="text-xs text-brand-muted">
          O operador digita só o valor do kit; o resto sai daqui. O cliente vê o total, nunca %, comissão ou lucro.
        </p>
      </CardHeader>

      <CardBody className="space-y-3 !py-3">
        {(form.sugestao || form.pendentesCfg04) && (
          <p className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
            Há campos ainda não salvos no sistema (antigas Configurações Financeiras, gravadas só neste
            navegador, ou sugestão). Confira e salve.
          </p>
        )}
        {form.impostoMigrado && (
          <p className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
            “Impostos” saiu dos custos adicionais para o campo próprio: agora incide sobre o que a Forte
            Solar recebe, não sobre o kit. Confira o % e salve.
          </p>
        )}
        {/* 1 · Preço e margem */}
        <Bloco titulo="Preço e margem">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Campo rotulo="% Forte Solar" sufixo="%" {...campo('pacotePct')}
              ajuda="Sobre kit + extra de estrutura (o antigo “markup”)." />
            <Campo rotulo="Impostos" sufixo="%" {...campo('impostos')}
              ajuda="Sobre o que a Forte Solar recebe (mão de obra, estrutura, material, comissão). O kit é pago direto à distribuidora." />
            <Campo rotulo="Comissão de venda" sufixo="%" {...campo('comissao')}
              ajuda="Sobre o total vendido após o desconto. Liga/desliga em cada orçamento. Não aparece ao cliente." />
            <Campo rotulo="Lucro mínimo" sufixo="% custo" {...campo('lucroMin')}
              ajuda="Abaixo disso o orçamento mostra alerta (laranja; vermelho se nem cobrir o custo). Nunca trava." />
          </div>
        </Bloco>

        {/* 2 · Custos adicionais: abaixo de comissão e lucro mínimo, acima do extra de estrutura */}
        <Bloco titulo="Custos adicionais" nota="somam no valor Forte Solar"
          acao={(
            <button type="button"
              onClick={() => mudar('custos', [...form.custos, { descricao: '', base: 'fixo', valor: '' }])}
              className="inline-flex items-center gap-1 rounded-md border border-brand-line bg-white px-2 py-0.5 text-xs text-brand-ink hover:bg-brand-subtle">
              <Plus size={13} /> Adicionar custo
            </button>
          )}>
          {form.custos.length === 0 ? (
            <p className="text-xs text-brand-muted">Nenhum custo. Ex.: mão de obra, material CA, viagem, hospedagem.</p>
          ) : (
            <ul className="divide-y divide-brand-line overflow-hidden rounded-md border border-brand-line bg-white">
              {form.custos.map((c, i) => (
                <li key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 px-2 py-1.5 sm:grid-cols-[minmax(0,1fr)_12rem_8rem_auto]">
                  <input aria-label={`Descrição do custo ${i + 1}`} value={c.descricao} placeholder="Descrição"
                    onChange={(e) => mudarCusto(i, 'descricao', e.target.value)} className={caixa} />
                  <button type="button" aria-label={`Remover custo ${i + 1}`}
                    onClick={() => mudar('custos', form.custos.filter((_, n) => n !== i))}
                    className="justify-self-end p-1 text-brand-muted hover:text-red-600 sm:order-last">
                    <Trash2 size={15} />
                  </button>
                  <select aria-label={`Base do custo ${i + 1}`} value={c.base}
                    onChange={(e) => mudarCusto(i, 'base', e.target.value)} className={caixa}>
                    {BASES.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
                  </select>
                  <Caixa rotulo={`Valor do custo ${i + 1}`} valor={c.valor}
                    onChange={(v) => mudarCusto(i, 'valor', v)}
                    prefixo={c.base === 'pct' ? null : 'R$'} sufixo={c.base === 'pct' ? '%' : null} />
                </li>
              ))}
            </ul>
          )}
        </Bloco>

        {/* 3 · Extra de estrutura */}
        <Bloco titulo="Extra de estrutura" nota="R$ por módulo · vazio = sem acréscimo"
          acao={(
            <label className="flex items-center gap-2 text-xs text-brand-muted">
              Quem paga
              <select aria-label="Pagador do extra" value={form.pagador} onChange={(e) => mudar('pagador', e.target.value)}
                className="rounded-md border border-brand-line bg-white px-2 py-0.5 text-xs">
                <option value="">— escolha —</option>
                {PAGADORES.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
              </select>
            </label>
          )}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {TIPOS_ESTRUTURA.filter((t) => t.valor !== 'Outro').map((t) => (
              <label key={t.valor} className="block min-w-0 text-xs">
                <span className="block truncate font-medium text-brand-muted" title={t.valor}>{t.valor}</span>
                <span className="mt-1 block">
                  <Caixa rotulo={`Extra ${t.valor}`} prefixo="R$" valor={form.extra[t.valor] ?? ''}
                    onChange={(v) => mudarExtra(t.valor, v)} />
                </span>
              </label>
            ))}
          </div>
        </Bloco>

        {/* 4 · Cartão: grade de parcelas no lugar da tabela longa */}
        <Bloco titulo="Cartão de crédito" nota="parte Forte Solar · acréscimo total por parcelas · exemplo sobre R$ 10.000"
          acao={(
            <div className="flex gap-2">
              <div className="w-28"><Campo rotulo="Máx. parcelas" sufixo="x" {...campo('cartaoMax')} /></div>
              <div className="w-28"><Campo rotulo="Padrão exibido" sufixo="x" {...campo('cartaoPadrao')} /></div>
            </div>
          )}>
          <div className="grid grid-cols-2 gap-1.5 min-[420px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-6">
            {Array.from({ length: maxCartao }, (_, i) => {
              const s = simulacao.find((x) => x.n === i + 1)
              const exemplo = s ? `${i + 1} × ${MOEDA.format(s.parcela_r)} = ${MOEDA.format(s.total_r)}` : null
              return (
                <div key={i} className="rounded-md border border-brand-line bg-white p-1.5 text-xs">
                  <span className="font-semibold text-brand-ink">{i + 1}x</span>
                  <span className="mt-1 block">
                    <Caixa rotulo={`Acréscimo cartão ${i + 1}x`} sufixo="%" valor={form.cartaoAcrescimos[i] ?? ''}
                      onChange={(v) => mudarAcrescimo(i, v)} />
                  </span>
                  <span className="mt-1 block text-[11px] leading-tight tabular-nums text-brand-muted" title={exemplo ?? undefined}>
                    {s ? (
                      <>
                        <span className="block truncate">parcela {MOEDA.format(s.parcela_r)}</span>
                        <span className="block truncate">total {MOEDA.format(s.total_r)}</span>
                      </>
                    ) : '—'}
                  </span>
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] text-amber-700">{AVISO_TAXAS_CARTAO}</p>
        </Bloco>

        {/* 5 · Financiamento | Proposta e energia, lado a lado */}
        <div className="grid gap-3 lg:grid-cols-2">
          <Bloco titulo="Financiamento e boleto">
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Juros do financiamento" sufixo="% a.m." {...campo('finTaxa')} ajuda="Tabela Price." />
              <Campo rotulo="Parcelas" sufixo="x" {...campo('finParcelas')} ajuda="Parcelas do financiamento." />
              <Campo rotulo="Carência" sufixo="meses" {...campo('finCarencia')} />
              <Campo rotulo="Taxa do boleto" sufixo="% a.m." {...campo('boleto')} />
            </div>
          </Bloco>
          <Bloco titulo="Proposta e energia">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Campo rotulo="Validade" sufixo="dias" {...campo('validade')} ajuda="Validade da proposta." />
              <Campo rotulo="Inflação energia" sufixo="% a.a." {...campo('inflacao')} ajuda="Inflação energética: entra no payback de toda proposta." />
              <Campo rotulo="Reajuste da tarifa" sufixo="% a.a." {...campo('reajuste')} ajuda="Reajuste anual da tarifa." />
              <Campo rotulo="Tarifa padrão" sufixo="R$/kWh" {...campo('tarifa')} ajuda="Só quando a fatura não traz a tarifa." />
              <Campo rotulo="Degradação" sufixo="% a.a." {...campo('degradacao')} ajuda="Degradação anual dos módulos." />
            </div>
          </Bloco>
        </div>
      </CardBody>

      {/* Um botão para o quadro inteiro: grava todas as seções acima de uma vez. */}
      <CardFooter className="sticky bottom-0 z-10 rounded-b-xl bg-white/95 !py-3 backdrop-blur">
        {erros.length > 0 && (
          <ul role="alert" className="mb-2 space-y-0.5 rounded border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
            {erros.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-brand-muted" data-testid="estado-politica">
            {alterado
              ? <span className="font-medium text-amber-700">Há alterações não salvas neste quadro.</span>
              : salvo ? <span className="text-emerald-700">Tudo salvo no sistema.</span>
                : 'Salva todas as seções deste quadro de uma vez.'}
          </p>
          <Button icone={Save} tamanho="sm" onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar preço e custos'}
          </Button>
        </div>
      </CardFooter>
    </Card>
  )
}
