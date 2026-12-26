import { useState } from 'react'
import Button from '../ui/Button'
import Input from '../ui/Input'
import { lerNumero, paraCampo } from './formato'

/** Cadastro do local. Alíquota e comissão valem a partir do mês informado. */
export default function FormLocal({ local, onSalvar, onCancelar }) {
  const [f, setF] = useState(() => ({ nome: '', endereco: '', estacao: '', distribuidora: '', uc: '', codigo_cliente: '', ...(local ?? {}), titular_documento: local?.titular_documento ?? '' }))
  const [vig, setVig] = useState(() => (local?.vigencias ?? [{ desde: `${new Date().getFullYear()}-01`, aliquota_pct: 6, gestao_pct: 3 }])
    .map((v) => ({ desde: v.desde, aliquota: paraCampo(v.aliquota_pct), gestao: paraCampo(v.gestao_pct), desconto: v.desconto_credito_pct == null ? '' : paraCampo(v.desconto_credito_pct) })))
  const [rec, setRec] = useState(() => ({ favorecido: '', documento: '', pix: '', banco: '', agencia: '', conta: '', ...(local?.recebimento ?? {}) }))
  const campoRec = (k, rotulo, extra) => <Input rotulo={rotulo} aria-label={rotulo} value={rec[k]} onChange={(e) => setRec({ ...rec, [k]: e.target.value })} {...extra} />
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const mudar = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const mudarVig = (i, k) => (e) => setVig(vig.map((v, j) => (j === i ? { ...v, [k]: e.target.value } : v)))

  async function salvar(e) {
    e.preventDefault()
    setErro('')
    const vigencias = vig.map((v) => ({ desde: v.desde, aliquota_pct: lerNumero(v.aliquota), gestao_pct: lerNumero(v.gestao), desconto_credito_pct: String(v.desconto ?? '').trim() ? lerNumero(v.desconto) : null }))
    if (vig.some((v, i) => String(v.desconto ?? '').trim() && vigencias[i].desconto_credito_pct === null)) { setErro('Desconto dos créditos inválido.'); return }
    if (vigencias.some((v) => !v.desde || v.aliquota_pct === null || v.gestao_pct === null)) { setErro('Preencha mês, alíquota e comissão.'); return }
    setSalvando(true)
    try {
      const { nome, endereco, estacao, distribuidora, uc, codigo_cliente, titular_documento } = f
      await onSalvar({ nome, endereco, estacao, distribuidora, uc, codigo_cliente, titular_documento, recebimento: rec, vigencias })
    } catch (err) { setErro(err.message); setSalvando(false) }
  }

  return (
    <form onSubmit={salvar} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Input rotulo="Nome do condomínio" aria-label="Nome do condomínio" value={f.nome} onChange={mudar('nome')} required />
        <Input rotulo="Estação" aria-label="Estação" helpText="Igual ao painel do Clube Charger" value={f.estacao} onChange={mudar('estacao')} required />
        <Input rotulo="Unidade consumidora" aria-label="Unidade consumidora" value={f.uc} onChange={mudar('uc')} required />
        <Input rotulo="Concessionária" aria-label="Concessionária" value={f.distribuidora} onChange={mudar('distribuidora')} />
        <Input rotulo="CPF ou CNPJ do titular da conta" aria-label="CPF ou CNPJ do titular da conta" helpText="Para baixar a conta no site da concessionária" value={f.titular_documento} onChange={mudar('titular_documento')} />
        <Input rotulo="Outro código da conta" aria-label="Outro código da conta" helpText="Conta contrato ou número do cliente, se houver" value={f.codigo_cliente} onChange={mudar('codigo_cliente')} />
        <Input rotulo="Endereço" aria-label="Endereço" className="md:col-span-2" value={f.endereco} onChange={mudar('endereco')} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">Conta para receber a restituição</legend>
        <p className="text-xs text-slate-500">Chave Pix ou conta bancária do condomínio.</p>
        <div className="grid gap-3 md:grid-cols-3">
          {campoRec('favorecido', 'Favorecido')}
          {campoRec('documento', 'CPF ou CNPJ do favorecido')}
          {campoRec('pix', 'Chave Pix')}
          {campoRec('banco', 'Banco')}
          {campoRec('agencia', 'Agência')}
          {campoRec('conta', 'Conta com dígito')}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">Percentuais por período</legend>
        {vig.map((v, i) => (
          <div key={i} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Input rotulo="A partir de" aria-label={`A partir de ${i + 1}`} type="month" value={v.desde} onChange={mudarVig(i, 'desde')} />
            <Input rotulo="Simples (%)" aria-label={`Simples ${i + 1}`} inputMode="decimal" value={v.aliquota} onChange={mudarVig(i, 'aliquota')} />
            <Input rotulo="Comissão do gestor (%)" aria-label={`Comissão ${i + 1}`} inputMode="decimal" value={v.gestao} onChange={mudarVig(i, 'gestao')} />
            <Input rotulo="Desconto do crédito solar (%)" aria-label={`Desconto do crédito solar ${i + 1}`} helpText="Só se a conta tiver créditos" inputMode="decimal" value={v.desconto} onChange={mudarVig(i, 'desconto')} />
          </div>
        ))}
        <button type="button" className="text-sm font-medium text-primary-700 hover:underline" onClick={() => setVig([...vig, { ...vig.at(-1), desde: '' }])}>Adicionar mudança de percentual</button>
      </fieldset>
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      <div className="flex gap-2">
        <Button type="submit" carregando={salvando}>Salvar local</Button>
        {onCancelar && <Button type="button" variante="secundario" onClick={onCancelar}>Cancelar</Button>}
      </div>
    </form>
  )
}
