import { useState } from 'react'
import Button from '../ui/Button'
import Input from '../ui/Input'
import { lerNumero, paraCampo, rotuloCodigo } from './formato'

/** Cadastro do local. Alíquota e comissão valem a partir do mês informado. */
export default function FormLocal({ local, onSalvar, onCancelar }) {
  const [f, setF] = useState(() => ({ nome: '', endereco: '', distribuidora: '', uc: '', codigo_cliente: '', titular_nome: '', classificacao: '', fornecimento: '', ...(local ?? {}), documento: local?.documento ?? '', titular_documento: local?.titular_documento ?? '' }))
  const [contato, setContato] = useState(() => ({ nome: '', telefone: '', email: '', ...(local?.contato ?? {}) }))
  const campoContato = (k, rotulo, extra) => <Input rotulo={rotulo} aria-label={rotulo} value={contato[k]} onChange={(e) => setContato({ ...contato, [k]: e.target.value })} {...extra} />
  const [vig, setVig] = useState(() => (local?.vigencias ?? [{ desde: `${new Date().getFullYear()}-01`, aliquota_pct: 6, gestao_pct: 3 }])
    .map((v) => ({ desde: v.desde, aliquota: paraCampo(v.aliquota_pct), gestao: paraCampo(v.gestao_pct) })))
  // Cadastro de um carregador só vem com a lista pronta do servidor.
  const [carr, setCarr] = useState(() => (local?.carregadores ?? [{ _id: undefined, nome: 'Carregador 1', estacao: local?.estacao ?? '' }]))
  const mudarCarr = (i, k) => (e) => setCarr(carr.map((c, j) => (j === i ? { ...c, [k]: e.target.value } : c)))
  function maisUm() {
    let n = carr.length + 1
    while (carr.some((c) => c.nome.trim().toLowerCase() === `carregador ${n}`)) n++
    setCarr([...carr, { nome: `Carregador ${n}`, estacao: '' }])
  }
  const [rec, setRec] = useState(() => ({ favorecido: '', documento: '', pix: '', banco: '', agencia: '', conta: '', ...(local?.recebimento ?? {}) }))
  const campoRec = (k, rotulo, extra) => <Input rotulo={rotulo} aria-label={rotulo} value={rec[k]} onChange={(e) => setRec({ ...rec, [k]: e.target.value })} {...extra} />
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const mudar = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const mudarVig = (i, k) => (e) => setVig(vig.map((v, j) => (j === i ? { ...v, [k]: e.target.value } : v)))

  async function salvar(e) {
    e.preventDefault()
    setErro('')
    const vigencias = vig.map((v) => ({ desde: v.desde, aliquota_pct: lerNumero(v.aliquota), gestao_pct: lerNumero(v.gestao) }))
    if (vigencias.some((v) => !v.desde || v.aliquota_pct === null || v.gestao_pct === null)) { setErro('Preencha mês, alíquota e comissão.'); return }
    setSalvando(true)
    try {
      const { nome, documento, endereco, distribuidora, uc, codigo_cliente, titular_nome, titular_documento, classificacao, fornecimento } = f
      await onSalvar({ nome, documento, endereco, contato, distribuidora, uc, codigo_cliente, titular_nome, titular_documento, classificacao, fornecimento, carregadores: carr.map(({ _id, nome: n, estacao }) => ({ _id, nome: n, estacao })), recebimento: rec, vigencias })
    } catch (err) { setErro(err.message); setSalvando(false) }
  }

  return (
    <form onSubmit={salvar} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Input rotulo="Nome do condomínio" aria-label="Nome do condomínio" value={f.nome} onChange={mudar('nome')} required />
        <Input rotulo="CNPJ do condomínio" aria-label="CNPJ do condomínio" value={f.documento} onChange={mudar('documento')} />
        <Input rotulo="Endereço" aria-label="Endereço" className="md:col-span-2" value={f.endereco} onChange={mudar('endereco')} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">Síndico ou responsável</legend>
        <div className="grid gap-3 md:grid-cols-3">
          {campoContato('nome', 'Nome do síndico')}
          {campoContato('telefone', 'Telefone do síndico', { inputMode: 'tel' })}
          {campoContato('email', 'E-mail do síndico', { type: 'email' })}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">Conta de luz</legend>
        <p className="text-xs text-slate-500">O que ficar vazio é preenchido pela próxima conta carregada.</p>
        <div className="grid gap-3 md:grid-cols-2">
        <Input rotulo="Unidade consumidora" aria-label="Unidade consumidora" value={f.uc} onChange={mudar('uc')} required />
        <Input rotulo="Concessionária" aria-label="Concessionária" value={f.distribuidora} onChange={mudar('distribuidora')} />
        <Input rotulo="Titular da conta" aria-label="Titular da conta" helpText="Pode ser diferente do condomínio" value={f.titular_nome} onChange={mudar('titular_nome')} />
        <Input rotulo="CPF ou CNPJ do titular da conta" aria-label="CPF ou CNPJ do titular da conta" helpText="Para baixar a conta no site da concessionária" value={f.titular_documento} onChange={mudar('titular_documento')} />
        <Input rotulo={rotuloCodigo(f.distribuidora)} aria-label={rotuloCodigo(f.distribuidora)} value={f.codigo_cliente} onChange={mudar('codigo_cliente')} />
        <Input rotulo="Classificação" aria-label="Classificação" value={f.classificacao} onChange={mudar('classificacao')} />
        <Input rotulo="Tipo de fornecimento" aria-label="Tipo de fornecimento" value={f.fornecimento} onChange={mudar('fornecimento')} />
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">Carregadores</legend>
        <p className="text-xs text-slate-500">A estação precisa estar igual ao painel do Clube Charger. Se o carregador ainda vai ser instalado, deixe a estação vazia.</p>
        {carr.map((c, i) => (
          <div key={c._id ?? `novo-${i}`} className="grid items-end gap-3 md:grid-cols-[1fr_2fr_auto]">
            <Input rotulo="Nome" aria-label={`Nome do carregador ${i + 1}`} maxLength={60} value={c.nome} onChange={mudarCarr(i, 'nome')} required />
            <Input rotulo="Estação" aria-label={`Estação do carregador ${i + 1}`} maxLength={160} value={c.estacao} onChange={mudarCarr(i, 'estacao')} required={i === 0} />
            {carr.length > 1 && <Button type="button" variante="fantasma" aria-label={`Remover carregador ${i + 1}`} onClick={() => setCarr(carr.filter((_, j) => j !== i))}>Remover</Button>}
          </div>
        ))}
        <button type="button" className="text-sm font-medium text-primary-700 hover:underline" onClick={maisUm}>Adicionar carregador</button>
      </fieldset>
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
          <div key={i} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Input rotulo="A partir de" aria-label={`A partir de ${i + 1}`} type="month" value={v.desde} onChange={mudarVig(i, 'desde')} />
            <Input rotulo="Simples (%)" aria-label={`Simples ${i + 1}`} inputMode="decimal" value={v.aliquota} onChange={mudarVig(i, 'aliquota')} />
            <Input rotulo="Comissão do gestor (%)" aria-label={`Comissão ${i + 1}`} inputMode="decimal" value={v.gestao} onChange={mudarVig(i, 'gestao')} />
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
