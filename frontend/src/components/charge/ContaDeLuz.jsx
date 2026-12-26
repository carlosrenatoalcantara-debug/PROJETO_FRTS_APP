import { useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import Button from '../ui/Button'
import Input from '../ui/Input'
import { chargeApi } from '../../services/chargeApi'
import BuscarConta from './BuscarConta'
import { campo, diaBr, lerNumero, mesBr, numero, paraCampo, reais } from './formato'

const CATEGORIAS = { energia: 'Energia', injetada: 'Crédito solar', bandeira: 'Bandeira', iluminacao: 'Iluminação pública', compensacao: 'Compensação', multa: 'Multa', juros: 'Juros', parcelamento: 'Parcelamento', outros: 'Outros' }
const FORA = ['multa', 'juros', 'parcelamento']
const dinheiro = (v) => (Number.isFinite(v) ? numero(v) : '')
const editavel = (f, mes, local) => ({
  referencia: f?.referencia ?? mes, uc: f?.uc || local.uc, distribuidora: f?.distribuidora ?? local.distribuidora, leitura_anterior: f?.leitura_anterior ?? '', leitura_atual: f?.leitura_atual ?? '',
  total: dinheiro(f?.total), creditos: dinheiro(f?.creditos_pagos), kwh: paraCampo(f?.kwh_faturado), arquivo_hash: f?.arquivo_hash ?? null, avisos: f?.avisos ?? [],
  itens: (f?.itens?.length ? f.itens : [{ descricao: '', valor: null, categoria: 'energia', fora_do_calculo: false }]).map((i) => ({ ...i, valor: dinheiro(i.valor) })),
})

/** Lê a conta, mostra cada item e só usa depois que a pessoa confirma. */
export default function ContaDeLuz({ local, mes, fatura, podeEditar, onConfirmada }) {
  const [f, setF] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const entrada = useRef()
  const pdf = useRef(null)   // vai para a pasta do condomínio depois de confirmada

  async function ler(arquivo) {
    if (!arquivo) return
    setOcupado(true); setErro('')
    try { setF(editavel(await chargeApi.lerFatura(local._id, arquivo), mes, local)); pdf.current = arquivo } catch (e) { setErro(e.message) } finally { setOcupado(false); entrada.current.value = '' }
  }
  const mudarItem = (i, m) => setF({ ...f, itens: f.itens.map((x, j) => (j === i ? { ...x, ...m } : x)) })
  const total = f && lerNumero(f.total)
  const kwh = f && lerNumero(f.kwh)
  const valores = f ? f.itens.map((i) => lerNumero(i.valor)) : []
  const soma = valores.reduce((t, v) => t + (v ?? 0), 0)
  const fora = f ? f.itens.reduce((t, i, j) => t + (i.fora_do_calculo && i.categoria !== 'injetada' ? valores[j] ?? 0 : 0), 0) : 0
  const solar = f?.itens.some((i) => i.categoria === 'injetada')
  const creditos = solar && String(f.creditos).trim() ? lerNumero(f.creditos) : null
  const creditosOk = !solar || !String(f.creditos).trim() || creditos >= 0 && creditos !== null
  const pago = total - fora + (creditos ?? 0)
  const bate = f && total !== null && valores.every((v) => v !== null) && Math.abs(soma - total) < 0.015

  async function confirmar() {
    setOcupado(true); setErro('')
    try {
      await chargeApi.confirmarFatura(local._id, { ...f, total, kwh_faturado: kwh, creditos_pagos: creditos, itens: f.itens.map((i, j) => ({ ...i, valor: valores[j] })) })
      const arquivo = pdf.current; pdf.current = null
      const falha = arquivo ? await chargeApi.guardarDocumento(local._id, arquivo, f.referencia).then(() => '', (e) => e.message) : ''
      setF(null); await onConfirmada(f.referencia)
      if (falha) setErro(`Conta confirmada, mas o PDF não foi guardado: ${falha}`)
    } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }

  const falta = !fatura || fatura.referencia < mes
  if (!f) {
    return (
      <div className="space-y-3">
        {fatura && <p className="text-sm text-slate-700">O valor do kWh vem da última conta disponível, de {mesBr(fatura.referencia)}: <strong>{reais(fatura.total)}</strong>, {numero(fatura.kwh_faturado, 0)} kWh{fatura.leitura_anterior && fatura.leitura_atual ? `, leitura de ${diaBr(fatura.leitura_anterior)} a ${diaBr(fatura.leitura_atual)}` : ''}.{fatura.automatica && ' Lida do PDF: compare com a conta antes de fechar.'}</p>}
        {!fatura && <p className="text-sm text-amber-800">Falta a conta de luz. Carregue a última disponível.</p>}
        {podeEditar && (
          <div className="flex flex-wrap gap-2">
            <input ref={entrada} type="file" accept=".pdf" aria-label="Conta de luz (PDF)" className="sr-only" onChange={(e) => ler(e.target.files[0])} />
            <Button variante="secundario" carregando={ocupado} onClick={() => entrada.current.click()}>Enviar conta em PDF</Button>
            <Button variante="fantasma" onClick={() => { pdf.current = null; setF(editavel(fatura, mes, local)) }}>{fatura ? 'Corrigir valores' : 'Digitar valores'}</Button>
          </div>
        )}
        {podeEditar && falta && <BuscarConta local={local} mes={mes} />}
        {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      </div>
    )
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Compare com a conta antes de confirmar. O valor do kWh é o que foi pago dividido pelo consumo. Multa, juros e parcelamento não entram.</p>
      {f.avisos.map((a) => <p key={a} className="text-sm text-amber-800">{a}</p>)}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Input rotulo="Referência" aria-label="Referência" type="month" value={f.referencia} onChange={(e) => setF({ ...f, referencia: e.target.value })} />
        <Input rotulo="Unidade consumidora" aria-label="UC da conta" value={f.uc} onChange={(e) => setF({ ...f, uc: e.target.value })} />
        <Input rotulo="Total da conta (R$)" aria-label="Total da conta" inputMode="decimal" value={f.total} onChange={(e) => setF({ ...f, total: e.target.value })} />
        <Input rotulo="kWh faturados" aria-label="kWh faturados" inputMode="decimal" value={f.kwh} onChange={(e) => setF({ ...f, kwh: e.target.value })} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 pr-2">Item</th><th className="pr-2">Tipo</th><th className="pr-2">Valor (R$)</th><th className="pr-2">Entra no kWh</th><th /></tr></thead>
          <tbody>
            {f.itens.map((i, j) => (
              <tr key={j}>
                <td className="py-1 pr-2"><input aria-label={`Item ${j + 1}`} className={campo} value={i.descricao} onChange={(e) => mudarItem(j, { descricao: e.target.value })} /></td>
                <td className="pr-2"><select aria-label={`Tipo do item ${j + 1}`} className={campo} value={i.categoria} onChange={(e) => mudarItem(j, { categoria: e.target.value, fora_do_calculo: FORA.includes(e.target.value) })}>{Object.entries(CATEGORIAS).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></td>
                <td className="w-32 pr-2"><input aria-label={`Valor do item ${j + 1}`} inputMode="decimal" className={`${campo} text-right`} value={i.valor} onChange={(e) => mudarItem(j, { valor: e.target.value })} /></td>
                <td className="pr-2 text-center"><input type="checkbox" aria-label={`Item ${j + 1} entra no cálculo`} checked={!i.fora_do_calculo || i.categoria === 'injetada'} disabled={i.categoria === 'injetada'} onChange={(e) => mudarItem(j, { fora_do_calculo: !e.target.checked })} /></td>
                <td><button type="button" aria-label={`Remover item ${j + 1}`} className="p-1 text-slate-400 hover:text-red-600" onClick={() => setF({ ...f, itens: f.itens.filter((_, x) => x !== j) })}><Trash2 size={16} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="text-sm font-medium text-primary-700 hover:underline" onClick={() => setF({ ...f, itens: [...f.itens, { descricao: '', valor: '', categoria: 'outros', fora_do_calculo: false }] })}>Adicionar item</button>
      {solar && <Input rotulo="Pago à parte pelos créditos solares (R$)" aria-label="Pago à parte pelos créditos solares" helpText="O que o condomínio pagou ao fornecedor dos créditos neste mês. Se não paga, 0." inputMode="decimal" value={f.creditos} onChange={(e) => setF({ ...f, creditos: e.target.value })} />}
      <p className={`text-sm ${bate ? 'text-slate-700' : 'text-red-600'}`}>
        Soma dos itens: {reais(soma)}. {bate ? (kwh > 0 && `Valor do kWh: ${reais(pago)} ÷ ${numero(kwh, 0)} = R$ ${numero(pago / kwh, 4)}.`) : 'Precisa ser igual ao total da conta.'}
      </p>
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      <div className="flex gap-2">
        <Button onClick={confirmar} carregando={ocupado} disabled={!bate || !(kwh > 0) || !creditosOk || ocupado}>Confirmar conta</Button>
        <Button variante="secundario" onClick={() => setF(null)}>Cancelar</Button>
      </div>
    </div>
  )
}
