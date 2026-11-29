/**
 * PoliticaComercialFvConfig.jsx — preço, custos e condições do orçamento FV — FV-COM-001.
 *
 * Fonte ÚNICA (banco: `EmpresaConfig.fv_padroes.comercial`). Absorveu o antigo
 * "Configurações Financeiras (CFG-04)", que vivia só no navegador:
 *   markup → % Forte Solar · lucro desejado → lucro mínimo (piso do alerta)
 *   desconto máximo → removido (o piso de lucro cumpre o papel)
 *   impostos → campo próprio, sobre a parte Forte Solar (não sobre o kit)
 */
import { useEffect, useMemo, useState } from 'react'
import { Plus, Save, Trash2 } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../ui/Card'
import Button from '../ui/Button'
import { useEmpresa } from '../../contexts/EmpresaContext'
import { politicaComercialFv, salvarPoliticaComercialFv } from '../../services/fvPadroesApi'
import { TIPOS_ESTRUTURA } from '../../fv/estrutura'
import {
  BASES, PAGADORES, formularioInicial, paraPolitica, simularCartao, numero, AVISO_TAXAS_CARTAO,
} from '../../fv/politicaComercial'

const entrada = 'w-28 rounded border border-slate-300 px-2 py-1 text-sm'
const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function Campo({ rotulo, ajuda, sufixo, valor, onChange }) {
  return (
    <label className="text-sm">
      <span className="block font-medium text-slate-700">{rotulo}</span>
      <span className="mt-1 flex items-center gap-1.5">
        <input aria-label={rotulo} className={entrada} inputMode="decimal" value={valor}
          onChange={(e) => onChange(e.target.value)} />
        {sufixo && <span className="text-xs text-slate-500">{sufixo}</span>}
      </span>
      {ajuda && <span className="mt-1 block text-xs text-slate-500">{ajuda}</span>}
    </label>
  )
}

const Bloco = ({ titulo, children, nota }) => (
  <section className="mt-6 border-t border-slate-100 pt-4">
    <h3 className="text-sm font-semibold text-slate-800">{titulo}</h3>
    {nota && <p className="text-xs text-slate-500">{nota}</p>}
    {children}
  </section>
)

export default function PoliticaComercialFvConfig() {
  const { empresa, aplicarPoliticaFv } = useEmpresa()
  const [form, setForm] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [salvo, setSalvo] = useState(false)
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
        <CardHeader><h2 className="font-semibold text-slate-900">Orçamento FV — preço e custos</h2></CardHeader>
        <CardBody><p className="text-sm text-slate-500">Carregando…</p></CardBody>
      </Card>
    )
  }

  const mudar = (campo, valor) => { setForm((f) => ({ ...f, [campo]: valor })); setSalvo(false) }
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
    } catch (err) {
      setErros([err.message])
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="font-semibold text-slate-900">Orçamento FV — preço e custos</h2>
      </CardHeader>
      <CardBody>
        <p className="text-sm text-slate-500">
          No orçamento, o operador digita só o valor do kit do distribuidor. O resto sai
          daqui. O cliente vê o total, nunca o %, a comissão nem o lucro.
        </p>
        {(form.sugestao || form.pendentesCfg04) && (
          <p className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Há campos ainda não salvos no sistema: vieram das antigas Configurações
            Financeiras (CFG-04), gravadas só neste navegador, ou são sugestão. Confira e salve.
          </p>
        )}
        {form.impostoMigrado && (
          <p className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            “Impostos” saiu dos custos adicionais e foi para o campo próprio. Agora incide
            sobre o que a Forte Solar recebe, não sobre o kit. Confira o % e salve.
          </p>
        )}

        <Bloco titulo="Preço e margem">
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <Campo rotulo="% Forte Solar" sufixo="%" {...campo('pacotePct')}
              ajuda="Sobre kit + extra de estrutura. Era o “markup” do CFG-04." />
            <Campo rotulo="Impostos" sufixo="%" {...campo('impostos')}
              ajuda="Sobre o que a Forte Solar recebe (mão de obra, estrutura, material, comissão). O kit é pago direto à distribuidora." />
            <Campo rotulo="Comissão de venda" sufixo="%" {...campo('comissao')}
              ajuda="Sobre o total vendido após o desconto. Liga/desliga em cada orçamento. Não aparece ao cliente." />
            <Campo rotulo="Lucro mínimo" sufixo="% sobre o custo" {...campo('lucroMin')}
              ajuda="Abaixo disso, o orçamento mostra alerta (laranja; vermelho se nem cobrir o custo). Nunca trava." />
          </div>
        </Bloco>

        <Bloco titulo="Extra de estrutura (R$ por módulo)" nota="Vazio = sem acréscimo para aquele tipo.">
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {TIPOS_ESTRUTURA.filter((t) => t.valor !== 'Outro').map((t) => (
              <label key={t.valor} className="text-sm">
                <span className="block text-slate-600">{t.valor}</span>
                <input aria-label={`Extra ${t.valor}`} className={`${entrada} mt-1`} inputMode="decimal"
                  value={form.extra[t.valor] ?? ''} onChange={(e) => mudarExtra(t.valor, e.target.value)} />
              </label>
            ))}
          </div>
          <label className="mt-3 block text-sm">
            <span className="text-slate-600">Quem paga o extra de estrutura</span>
            <select aria-label="Pagador do extra" value={form.pagador} onChange={(e) => mudar('pagador', e.target.value)}
              className="ml-2 rounded border border-slate-300 px-2 py-1 text-sm">
              <option value="">— escolha —</option>
              {PAGADORES.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </select>
          </label>
        </Bloco>

        <Bloco titulo="Custos adicionais" nota="Somam no valor Forte Solar: mão de obra, material, viagem, hospedagem… (impostos têm campo próprio acima).">
          <ul className="mt-2 space-y-2">
            {form.custos.map((c, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <input aria-label={`Descrição do custo ${i + 1}`} value={c.descricao}
                  onChange={(e) => mudarCusto(i, 'descricao', e.target.value)}
                  placeholder="Descrição" className="w-64 rounded border border-slate-300 px-2 py-1 text-sm" />
                <select aria-label={`Base do custo ${i + 1}`} value={c.base}
                  onChange={(e) => mudarCusto(i, 'base', e.target.value)}
                  className="rounded border border-slate-300 px-2 py-1 text-sm">
                  {BASES.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
                </select>
                <input aria-label={`Valor do custo ${i + 1}`} value={c.valor} inputMode="decimal"
                  onChange={(e) => mudarCusto(i, 'valor', e.target.value)} className={entrada} />
                <button type="button" aria-label={`Remover custo ${i + 1}`}
                  onClick={() => mudar('custos', form.custos.filter((_, n) => n !== i))}
                  className="text-slate-400 hover:text-red-600"><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
          <button type="button"
            onClick={() => mudar('custos', [...form.custos, { descricao: '', base: 'fixo', valor: '' }])}
            className="mt-2 inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900">
            <Plus size={14} /> Adicionar custo
          </button>
        </Bloco>

        <Bloco titulo="Cartão de crédito" nota="Parcelamento da parte Forte Solar. Acréscimo total sobre o valor para cada nº de parcelas.">
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Máximo de parcelas" sufixo="x" {...campo('cartaoMax')} />
            <Campo rotulo="Parcelas exibidas por padrão" sufixo="x" {...campo('cartaoPadrao')} />
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="pr-3 font-medium">Parcelas</th>
                  <th className="pr-3 font-medium">Acréscimo (%)</th>
                  <th className="pr-3 font-medium">R$ 10.000 fica</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: maxCartao }, (_, i) => {
                  const s = simulacao.find((x) => x.n === i + 1)
                  return (
                    <tr key={i}>
                      <td className="pr-3 py-0.5 text-slate-700">{i + 1}x</td>
                      <td className="pr-3 py-0.5">
                        <input aria-label={`Acréscimo cartão ${i + 1}x`} inputMode="decimal"
                          className="w-24 rounded border border-slate-300 px-2 py-0.5 text-sm"
                          value={form.cartaoAcrescimos[i] ?? ''} onChange={(e) => mudarAcrescimo(i, e.target.value)} />
                      </td>
                      <td className="pr-3 py-0.5 text-slate-600">
                        {s ? `${i + 1} × ${MOEDA.format(s.parcela_r)} = ${MOEDA.format(s.total_r)}` : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-amber-700">{AVISO_TAXAS_CARTAO}</p>
        </Bloco>

        <Bloco titulo="Financiamento e boleto">
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Juros do financiamento" sufixo="% a.m." {...campo('finTaxa')} ajuda="Tabela Price." />
            <Campo rotulo="Parcelas do financiamento" sufixo="x" {...campo('finParcelas')} />
            <Campo rotulo="Carência" sufixo="meses" {...campo('finCarencia')} />
            <Campo rotulo="Taxa do boleto" sufixo="% a.m." {...campo('boleto')} />
          </div>
        </Bloco>

        <Bloco titulo="Proposta e energia">
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Validade da proposta" sufixo="dias" {...campo('validade')} />
            <Campo rotulo="Inflação energética" sufixo="% a.a." {...campo('inflacao')} ajuda="Entra no payback de toda proposta." />
            <Campo rotulo="Reajuste anual da tarifa" sufixo="% a.a." {...campo('reajuste')} />
            <Campo rotulo="Tarifa kWh padrão" sufixo="R$/kWh" {...campo('tarifa')} ajuda="Só quando a fatura não traz a tarifa." />
            <Campo rotulo="Degradação dos módulos" sufixo="% a.a." {...campo('degradacao')} />
          </div>
        </Bloco>

        {erros.length > 0 && (
          <ul role="alert" className="mt-4 space-y-0.5 text-xs text-red-600">
            {erros.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}
        <div className="mt-4 flex items-center gap-3">
          <Button icone={Save} tamanho="sm" onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar preço e custos'}
          </Button>
          {salvo && <span className="text-xs text-emerald-700">Salvo no sistema.</span>}
        </div>
      </CardBody>
    </Card>
  )
}
