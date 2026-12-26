import { useCallback, useEffect, useState } from 'react'
import Button from '../ui/Button'
import Input from '../ui/Input'
import { confirmarNaPagina } from '../ui/confirmarNaPagina'
import { chargeApi } from '../../services/chargeApi'
import { dataHora } from './formato'

const situacao = (a) => {
  if (!a.ativo) return 'Desativado'
  const pendente = a.convite_expira && new Date(a.convite_expira) > new Date()
  if (!a.com_senha) return pendente ? `Aguardando criar a senha, link vale até ${dataHora(a.convite_expira)}` : 'Link vencido, gere outro'
  return a.ultimo_acesso ? `Última entrada em ${dataHora(a.ultimo_acesso)}` : 'Senha criada, ainda não entrou'
}

/** Quem é de fora e pode ver os relatórios fechados de cada condomínio. */
export default function Acessos({ locais }) {
  const [itens, setItens] = useState(null)
  const [form, setForm] = useState(null)
  const [link, setLink] = useState(null)   // { nome, url }: só aparece agora, o banco guarda o resumo
  const [copiado, setCopiado] = useState(false)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const carregar = useCallback(async () => { try { setItens(await chargeApi.acessos()) } catch (e) { setErro(e.message); setItens([]) } }, [])
  useEffect(() => { carregar() }, [carregar])

  const tentar = async (fn) => { setErro(''); setOcupado(true); try { await fn(); await carregar() } catch (e) { setErro(e.message) } finally { setOcupado(false) } }
  const mostrarLink = ({ acesso, link: url }) => { setCopiado(false); setLink({ nome: acesso.nome, url }) }
  const salvar = (e) => {
    e.preventDefault()
    tentar(async () => {
      if (form._id) await chargeApi.salvarAcesso(form._id, form)
      else mostrarLink(await chargeApi.criarAcesso(form))
      setForm(null)
    })
  }
  async function alternar(a) {
    if (a.ativo && !(await confirmarNaPagina(`${a.nome} deixa de ver os relatórios na hora.`, { titulo: 'Desativar o acesso?', botao: 'Desativar' }))) return
    if (a.ativo) setLink(null)
    tentar(() => chargeApi.salvarAcesso(a._id, { ...a, ativo: !a.ativo }))
  }
  const copiar = async () => { try { await navigator.clipboard.writeText(link.url); setCopiado(true) } catch { setErro('Não consegui copiar. Selecione o link e copie à mão.') } }
  const marcar = (id) => setForm({ ...form, local_ids: form.local_ids.includes(id) ? form.local_ids.filter((x) => x !== id) : [...form.local_ids, id] })

  if (!itens) return <p className="text-sm text-slate-600">Carregando…</p>
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">O síndico vê só os meses fechados dos condomínios marcados, com nome e telefone dos motoristas. Receita, taxas e resultado não aparecem.</p>
      {itens.map((a) => (
        <div key={a._id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
          <div>
            <p className="font-semibold text-slate-900">{a.nome}</p>
            <p className="break-all">{a.email}</p>
            <p>{locais.filter((l) => a.local_ids.includes(l._id)).map((l) => l.nome).join(', ')}</p>
            <p className="text-slate-600">{situacao(a)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {a.ativo && <Button tamanho="sm" variante="secundario" disabled={ocupado} onClick={() => tentar(async () => mostrarLink(await chargeApi.linkAcesso(a._id)))}>Gerar novo link</Button>}
            <Button tamanho="sm" variante="secundario" disabled={ocupado} onClick={() => setForm({ ...a })}>Editar</Button>
            <Button tamanho="sm" variante="fantasma" disabled={ocupado} onClick={() => alternar(a)}>{a.ativo ? 'Desativar' : 'Reativar'}</Button>
          </div>
        </div>
      ))}
      {link && (
        <div className="space-y-2 rounded-lg bg-primary-50 p-3 text-sm text-slate-700">
          <p>Envie este link só para {link.nome}. Vale 7 dias, serve uma vez e não aparece de novo.</p>
          <p className="select-all break-all font-mono text-xs text-slate-900">{link.url}</p>
          <Button tamanho="sm" onClick={copiar}>{copiado ? 'Link copiado' : 'Copiar link'}</Button>
        </div>
      )}
      {form && (
        <form onSubmit={salvar} className="space-y-3 rounded-lg border border-slate-200 p-3">
          <div className="grid gap-3 md:grid-cols-2">
            <Input rotulo="Nome" aria-label="Nome" required value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            <Input rotulo="E-mail" aria-label="E-mail" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <fieldset className="space-y-1 text-sm text-slate-700"><legend className="font-medium">Condomínios que pode ver</legend>
            {locais.map((l) => <label key={l._id} className="flex items-center gap-2"><input type="checkbox" checked={form.local_ids.includes(l._id)} onChange={() => marcar(l._id)} />{l.nome}</label>)}
          </fieldset>
          <div className="flex gap-2">
            <Button type="submit" carregando={ocupado} disabled={ocupado || !form.local_ids.length}>{form._id ? 'Salvar acesso' : 'Criar acesso'}</Button>
            <Button type="button" variante="secundario" onClick={() => setForm(null)}>Cancelar</Button>
          </div>
        </form>
      )}
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      {!form && <Button variante="secundario" onClick={() => setForm({ nome: '', email: '', local_ids: [] })}>Novo acesso</Button>}
    </div>
  )
}
