/**
 * PoliticaComercialFvConfig.jsx — preço e custos do orçamento FV — FV-COM-001 F2.
 *
 * Grava em `EmpresaConfig.fv_padroes.comercial` (banco), de onde a página
 * Orçamento puxa os acessórios ao lado do valor do kit. Substitui, para o FV
 * novo, os parâmetros CFG-04 que viviam só no navegador.
 */
import { useEffect, useState } from 'react'
import { Plus, Save, Trash2 } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../ui/Card'
import Button from '../ui/Button'
import { useEmpresa } from '../../contexts/EmpresaContext'
import { politicaComercialFv, salvarPoliticaComercialFv } from '../../services/fvPadroesApi'
import { TIPOS_ESTRUTURA } from '../../fv/estrutura'
import { BASES, PAGADORES, formularioInicial, paraPolitica } from '../../fv/politicaComercial'

const entrada = 'w-28 rounded border border-slate-300 px-2 py-1 text-sm'

export default function PoliticaComercialFvConfig() {
  const { empresa } = useEmpresa()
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

  if (!form) {
    return (
      <Card>
        <CardHeader><h2 className="font-semibold text-slate-900">Orçamento FV — preço e custos</h2></CardHeader>
        <CardBody><p className="text-sm text-slate-500">Carregando…</p></CardBody>
      </Card>
    )
  }

  const mudar = (campo, valor) => { setForm((f) => ({ ...f, [campo]: valor })); setSalvo(false) }
  const mudarExtra = (tipo, valor) => mudar('extra', { ...form.extra, [tipo]: valor })
  const mudarCusto = (i, campo, valor) =>
    mudar('custos', form.custos.map((c, n) => (n === i ? { ...c, [campo]: valor } : c)))

  async function salvar() {
    const { politica, erros: e } = paraPolitica(form)
    setErros(e)
    if (e.length) return
    setSalvando(true)
    try {
      await salvarPoliticaComercialFv(politica)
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
          No orçamento, o operador digita só o valor do kit do distribuidor. O resto
          sai daqui: extra da estrutura, custos e o % Forte Solar. O cliente vê o total,
          nunca o %.
        </p>
        {form.sugestao && (
          <p className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Ainda não salvo no sistema. Os valores abaixo vieram das Configurações
            Financeiras antigas, gravadas só neste navegador — confira e salve.
          </p>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            <span className="block font-medium text-slate-700">Inflação energética (% a.a.)</span>
            <input aria-label="Inflação energética" className={`${entrada} mt-1`} inputMode="decimal"
              value={form.inflacao} onChange={(e) => mudar('inflacao', e.target.value)} />
            <span className="mt-1 block text-xs text-slate-500">Entra no payback de toda proposta.</span>
          </label>
          <label className="text-sm">
            <span className="block font-medium text-slate-700">% Forte Solar</span>
            <input aria-label="% Forte Solar" className={`${entrada} mt-1`} inputMode="decimal"
              value={form.pacotePct} onChange={(e) => mudar('pacotePct', e.target.value)} />
            <span className="mt-1 block text-xs text-slate-500">
              Projeto, execução e material elétrico, sobre kit + extra de estrutura.
            </span>
          </label>
        </div>

        <h3 className="mt-6 text-sm font-semibold text-slate-800">Extra de estrutura (R$ por módulo)</h3>
        <p className="text-xs text-slate-500">Vazio = sem acréscimo para aquele tipo.</p>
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

        <h3 className="mt-6 text-sm font-semibold text-slate-800">Custos adicionais</h3>
        <p className="text-xs text-slate-500">
          Somam no valor Forte Solar: mão de obra, material, impostos, viagem, hospedagem…
        </p>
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

        {erros.length > 0 && (
          <ul role="alert" className="mt-3 space-y-0.5 text-xs text-red-600">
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
