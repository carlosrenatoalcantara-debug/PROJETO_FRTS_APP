import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePermissao } from '../../hooks/usePermissao'
import {
  catalogoTemplates, listarTemplates, criarTemplate, salvarTemplate, arquivarTemplate,
  restaurarTemplate, apagarTemplate, problemasNoTexto,
} from '../../services/templatesApi'

/**
 * TemplatesConfig — aba Templates das Configurações (2026-12-05).
 *
 * Biblioteca de modelos de documento: contratos (serviço FV, EV, manutenção…)
 * e, depois, outros tipos. Texto com campos {{grupo.campo}} de um catálogo
 * fixo — o documento é preenchido com os dados do projeto na geração.
 * Modelos do SISTEMA (orçamento FV) aparecem, mas não se editam.
 * Arquivar tira da lista e preserva documentos já gerados; apagar só vale para
 * template que nunca gerou documento. A confirmação é na própria linha (não usa
 * window.confirm, que o navegador pode bloquear em silêncio).
 */

const ROTULO_TIPO = { contrato: 'Contrato', orcamento: 'Orçamento' }
const ROTULO_MODULO = { fv: 'FV', ev: 'EV', geral: 'Geral' }
const ROTULO_SECAO = { clausula: 'Cláusula', anexo: 'Anexo (marcável)', bloco: 'Bloco do sistema' }
const inp = 'w-full rounded border border-brand-line px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest'

const dataCurta = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—')
const novoId = (secoes) => {
  let n = secoes.length + 1
  while (secoes.some((s) => s.id === `s${n}`)) n++
  return `s${n}`
}

function Etiqueta({ children, cor = 'slate' }) {
  const c = { slate: 'bg-brand-subtle text-brand-muted', emerald: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700' }[cor]
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${c}`}>{children}</span>
}

// ─── Editor ──────────────────────────────────────────────────────────────────
function EditorTemplate({ inicial, catalogo, aoSalvar, aoCancelar }) {
  const [form, setForm] = useState(() => ({
    ...inicial, secoes: inicial.secoes.map((s) => ({ ...s })), valores_padrao: { ...(inicial.valores_padrao ?? {}) },
  }))
  const [erros, setErros] = useState([])
  const [salvando, setSalvando] = useState(false)
  // Onde inserir o campo clicado: último texto focado e posição do cursor.
  const alvo = useRef(null)

  const chaves = useMemo(() => new Set(catalogo.campos.map((c) => c.chave)), [catalogo])
  const manuais = catalogo.campos.filter((c) => c.origem === 'manual')
  // Contrato FV: campo vazio usa o padrão do serviço (projeto, homologação e montagem).
  const padroes = form.tipo === 'contrato' && form.modulo === 'fv' ? (catalogo.padroes?.contrato_fv ?? {}) : {}
  const grupos = useMemo(() => {
    const g = {}
    for (const c of catalogo.campos) (g[c.grupo] ??= []).push(c)
    return Object.entries(g)
  }, [catalogo])

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const setSecao = (i, k, v) => setForm((f) => ({ ...f, secoes: f.secoes.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }))
  const mover = (i, d) => setForm((f) => {
    const s = [...f.secoes]; const j = i + d
    if (j < 0 || j >= s.length) return f
    ;[s[i], s[j]] = [s[j], s[i]]
    return { ...f, secoes: s }
  })
  const remover = (i) => setForm((f) => ({ ...f, secoes: f.secoes.filter((_, j) => j !== i) }))
  const adicionar = (tipo) => setForm((f) => ({
    ...f,
    secoes: [...f.secoes, {
      id: novoId(f.secoes), tipo, titulo: '', texto: '',
      bloco: tipo === 'clausula' ? null : Object.keys(catalogo.blocos)[0], marcado_padrao: true,
    }],
  }))

  function inserirCampo(chave) {
    const a = alvo.current
    if (!a) return
    const marca = `{{${chave}}}`
    const valor = a.indice === 'titulo-doc' ? form.titulo : form.secoes[a.indice]?.[a.campo] ?? ''
    const ini = a.el?.selectionStart ?? valor.length
    const fim = a.el?.selectionEnd ?? valor.length
    const novo = valor.slice(0, ini) + marca + valor.slice(fim)
    if (a.indice === 'titulo-doc') set('titulo', novo)
    else setSecao(a.indice, a.campo, novo)
    requestAnimationFrame(() => { a.el?.focus(); a.el?.setSelectionRange(ini + marca.length, ini + marca.length) })
  }
  const foco = (indice, campo) => (ev) => { alvo.current = { indice, campo, el: ev.target } }

  async function salvar() {
    setSalvando(true); setErros([])
    try {
      await aoSalvar(form)
    } catch (e) {
      setErros(e?.corpo?.erros ?? [e.message])
    } finally { setSalvando(false) }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_16rem]" data-testid="editor-template">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm"><span className="mb-1 block font-medium text-brand-ink">Nome</span>
            <input className={inp} value={form.nome} onChange={(e) => set('nome', e.target.value)} /></label>
          <label className="text-sm"><span className="mb-1 block font-medium text-brand-ink">Módulo</span>
            <select className={inp} value={form.modulo} onChange={(e) => set('modulo', e.target.value)}>
              {catalogo.modulos.map((m) => <option key={m} value={m}>{ROTULO_MODULO[m] ?? m}</option>)}
            </select></label>
          <label className="text-sm sm:col-span-2"><span className="mb-1 block font-medium text-brand-ink">Descrição</span>
            <input className={inp} value={form.descricao} onChange={(e) => set('descricao', e.target.value)} /></label>
          <label className="text-sm sm:col-span-2"><span className="mb-1 block font-medium text-brand-ink">Título do documento</span>
            <input className={inp} value={form.titulo} onFocus={foco('titulo-doc', 'titulo')} onChange={(e) => set('titulo', e.target.value)} /></label>
        </div>

        <ol className="space-y-3">
          {form.secoes.map((s, i) => {
            const problemas = [...problemasNoTexto(s.titulo, chaves), ...problemasNoTexto(s.texto, chaves)]
            return (
              <li key={s.id} className="rounded border border-brand-line bg-white p-3" data-testid={`secao-${s.id}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Etiqueta cor={s.tipo === 'clausula' ? 'slate' : 'emerald'}>{ROTULO_SECAO[s.tipo]}</Etiqueta>
                  {s.tipo !== 'clausula' && (
                    <select className="rounded border border-brand-muted px-1.5 py-0.5 text-xs" value={s.bloco ?? ''}
                      onChange={(e) => setSecao(i, 'bloco', e.target.value)} title="Conteúdo que o sistema monta">
                      {Object.entries(catalogo.blocos).map(([k, d]) => <option key={k} value={k} title={d}>{k.replace('_', ' ')}</option>)}
                    </select>
                  )}
                  {s.tipo === 'anexo' && (
                    <label className="flex items-center gap-1 text-xs text-brand-muted">
                      <input type="checkbox" checked={s.marcado_padrao !== false} onChange={(e) => setSecao(i, 'marcado_padrao', e.target.checked)} />
                      vem marcado
                    </label>
                  )}
                  <span className="ml-auto flex gap-1">
                    <button type="button" className="rounded px-1.5 text-brand-muted hover:bg-brand-subtle" onClick={() => mover(i, -1)} aria-label="Subir">↑</button>
                    <button type="button" className="rounded px-1.5 text-brand-muted hover:bg-brand-subtle" onClick={() => mover(i, 1)} aria-label="Descer">↓</button>
                    <button type="button" className="rounded px-1.5 text-red-600 hover:bg-red-50" onClick={() => remover(i)} aria-label="Remover seção">✕</button>
                  </span>
                </div>
                {s.tipo !== 'bloco' && (
                  <input className={`${inp} mb-2 font-medium`} placeholder="Título da seção" value={s.titulo}
                    onFocus={foco(i, 'titulo')} onChange={(e) => setSecao(i, 'titulo', e.target.value)} />
                )}
                {s.tipo !== 'bloco' && (
                  <textarea className={`${inp} min-h-[6rem] font-serif`} rows={Math.min(14, Math.max(3, Math.ceil(s.texto.length / 110)))}
                    placeholder={s.tipo === 'anexo' ? 'Introdução do anexo (opcional) — o conteúdo é montado pelo sistema' : 'Texto da cláusula'}
                    value={s.texto} onFocus={foco(i, 'texto')} onChange={(e) => setSecao(i, 'texto', e.target.value)} />
                )}
                {s.tipo !== 'clausula' && <p className="mt-1 text-xs text-brand-muted">{catalogo.blocos[s.bloco]}</p>}
                {problemas.map((p) => <p key={p} className="mt-1 text-xs text-red-600">{p}</p>)}
              </li>
            )
          })}
        </ol>
        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" className="rounded border border-brand-line px-3 py-1 hover:bg-brand-cream" onClick={() => adicionar('clausula')}>+ Cláusula</button>
          <button type="button" className="rounded border border-brand-line px-3 py-1 hover:bg-brand-cream" onClick={() => adicionar('anexo')}>+ Anexo</button>
          <button type="button" className="rounded border border-brand-line px-3 py-1 hover:bg-brand-cream" onClick={() => adicionar('bloco')}>+ Bloco do sistema</button>
        </div>

        <div className="rounded border border-brand-line bg-white p-3">
          <p className="text-sm font-medium text-brand-ink">Valores padrão (preenchidos na geração)</p>
          <p className="mb-2 text-xs text-brand-muted">Quem gera o documento pode alterar. Vazio = usa o padrão do serviço (contrato FV) ou a geração pede o valor.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {manuais.map((c) => (
              <label key={c.chave} className="text-xs"><span className="mb-0.5 block text-brand-muted">{c.rotulo}</span>
                <textarea rows={3} className={inp} value={form.valores_padrao[c.chave] ?? ''}
                  placeholder={padroes[c.chave] ? `Padrão: ${padroes[c.chave]}` : 'Vazio = a geração pede o valor'}
                  onChange={(e) => set('valores_padrao', { ...form.valores_padrao, [c.chave]: e.target.value })} /></label>
            ))}
          </div>
        </div>

        <label className="block text-sm"><span className="mb-1 block font-medium text-brand-ink">Notas internas</span>
          <span className="mb-1 block text-xs text-brand-muted">Não saem no documento do cliente.</span>
          <textarea className={inp} rows={3} value={form.notas_internas} onChange={(e) => set('notas_internas', e.target.value)} /></label>

        {erros.length > 0 && (
          <ul className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">
            {erros.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}
        <div className="flex gap-2">
          <button type="button" disabled={salvando} onClick={salvar}
            className="rounded bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
            {salvando ? 'Salvando…' : 'Salvar template'}
          </button>
          <button type="button" onClick={aoCancelar} className="rounded px-3 py-1.5 text-sm text-brand-muted hover:bg-brand-subtle">Cancelar</button>
        </div>
      </div>

      <aside className="h-fit rounded border border-brand-line bg-brand-cream p-3 lg:sticky lg:top-12" aria-label="Campos disponíveis">
        <p className="text-sm font-medium text-brand-ink">Campos</p>
        <p className="mb-2 text-xs text-brand-muted">Clique no texto onde quer o dado e depois no campo.</p>
        <div className="max-h-[70vh] space-y-2 overflow-y-auto">
          {grupos.map(([g, lista]) => (
            <div key={g}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-muted">{g}</p>
              <ul className="mt-0.5 space-y-0.5">
                {lista.map((c) => (
                  <li key={c.chave}>
                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => inserirCampo(c.chave)}
                      className="w-full rounded px-1.5 py-0.5 text-left text-xs text-brand-ink hover:bg-white" title={`{{${c.chave}}}`}>
                      {c.rotulo}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}

// ─── Aba ─────────────────────────────────────────────────────────────────────
export default function TemplatesConfig() {
  const { pode } = usePermissao()
  const podeEditar = pode('configuracoes', 'editar')
  const [catalogo, setCatalogo] = useState(null)
  const [lista, setLista] = useState([])
  const [verArquivados, setVerArquivados] = useState(false)
  const [editando, setEditando] = useState(null)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [confirmando, setConfirmando] = useState(null) // { id, acao: 'arquivar' | 'apagar' }

  const carregar = useCallback(async () => {
    try {
      setErro('')
      const [c, l] = await Promise.all([catalogoTemplates(), listarTemplates({ arquivados: verArquivados })])
      setCatalogo(c); setLista(l)
    } catch (e) { setErro(e.message) }
  }, [verArquivados])
  useEffect(() => { carregar() }, [carregar])

  const flash = (m) => { setAviso(m); setTimeout(() => setAviso(''), 3000) }

  async function criarDoModelo(chave) {
    try {
      const t = await criarTemplate({ modelo_inicial: chave })
      await carregar(); setEditando(t); flash('Template criado a partir do modelo.')
    } catch (e) { setErro(e.message) }
  }
  function novoEmBranco() {
    setEditando({
      _id: null, tipo: 'contrato', modulo: 'fv', nome: '', descricao: '', titulo: '', notas_internas: '',
      valores_padrao: {}, secoes: [{ id: 's1', tipo: 'clausula', titulo: '1. ', texto: '' }],
    })
  }
  async function salvar(form) {
    const corpo = {
      tipo: form.tipo, modulo: form.modulo, nome: form.nome, descricao: form.descricao, titulo: form.titulo,
      notas_internas: form.notas_internas, secoes: form.secoes, valores_padrao: form.valores_padrao,
    }
    if (form._id) await salvarTemplate(form._id, { ...corpo, versao: form.versao })
    else await criarTemplate(corpo)
    setEditando(null); await carregar(); flash('Template salvo.')
  }
  async function confirmar(t, acao) {
    setConfirmando(null)
    try {
      if (acao === 'arquivar') { await arquivarTemplate(t._id); flash('Template arquivado.') } else { await apagarTemplate(t._id); flash('Template apagado.') }
      await carregar()
    } catch (e) { setErro(e.message) }
  }
  async function restaurar(t) {
    try { await restaurarTemplate(t._id); await carregar(); flash('Template restaurado.') } catch (e) { setErro(e.message) }
  }

  if (erro && !catalogo) return <p className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">Não foi possível carregar os templates: {erro}</p>
  if (!catalogo) return <p className="p-4 text-sm text-brand-muted">Carregando templates…</p>

  if (editando) {
    return (
      <section className="rounded-lg border border-brand-line bg-white p-4">
        <h3 className="mb-3 font-semibold text-brand-ink">
          {editando._id ? `Editar: ${editando.nome}` : 'Novo template'}
          {editando._id && <span className="ml-2 text-xs font-normal text-brand-muted">versão {editando.versao}</span>}
        </h3>
        <EditorTemplate key={editando._id ?? 'novo'} inicial={editando} catalogo={catalogo}
          aoSalvar={salvar} aoCancelar={() => setEditando(null)} />
      </section>
    )
  }

  return (
    <section className="space-y-4" data-testid="aba-templates">
      <div className="rounded-lg border border-brand-line bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold text-brand-ink">Templates de documento</h3>
            <p className="text-sm text-brand-muted">Contratos e outros documentos, preenchidos com os dados do projeto na geração.</p>
          </div>
          {podeEditar && (
            <button type="button" onClick={novoEmBranco} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">
              + Novo template
            </button>
          )}
        </div>
        {aviso && <p className="mt-2 text-sm text-emerald-700">{aviso}</p>}
        {erro && <p className="mt-2 text-sm text-red-700">{erro}</p>}

        <ul className="mt-4 divide-y divide-brand-line" data-testid="lista-templates">
          {lista.length === 0 && <li className="py-3 text-sm text-brand-muted">Nenhum template cadastrado{verArquivados ? '' : ' (ativo)'}.</li>}
          {lista.map((t) => (
            <li key={t._id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="font-medium text-brand-ink">{t.nome}</span>
              <Etiqueta>{ROTULO_TIPO[t.tipo] ?? t.tipo}</Etiqueta>
              <Etiqueta>{ROTULO_MODULO[t.modulo] ?? t.modulo}</Etiqueta>
              {t.arquivado && <Etiqueta cor="amber">arquivado</Etiqueta>}
              <span className="text-xs text-brand-muted">#{String(t._id).slice(-5)} · criado {dataCurta(t.createdAt)} · v{t.versao} · {dataCurta(t.updatedAt)}{t.atualizado_por ? ` · ${t.atualizado_por}` : ''}</span>
              {podeEditar && (
                <span className="ml-auto flex gap-1 text-sm">
                  {!t.arquivado && <button type="button" className="rounded px-2 py-0.5 text-emerald-700 hover:bg-emerald-50" onClick={() => setEditando(t)}>Editar</button>}
                  {confirmando?.id === t._id ? (
                    <>
                      <span className="self-center text-xs text-brand-muted">
                        {confirmando.acao === 'arquivar' ? 'Arquivar? Some das listas; dá para restaurar.' : 'Apagar de vez? Não dá para desfazer.'}
                      </span>
                      <button type="button" className={`rounded px-2 py-0.5 font-medium text-white ${confirmando.acao === 'apagar' ? 'bg-red-600 hover:bg-red-700' : 'bg-slate-700 hover:bg-slate-800'}`}
                        onClick={() => confirmar(t, confirmando.acao)}>Confirmar</button>
                      <button type="button" className="rounded px-2 py-0.5 text-brand-muted hover:bg-brand-subtle" onClick={() => setConfirmando(null)}>Cancelar</button>
                    </>
                  ) : (
                    <>
                      {!t.arquivado && <button type="button" className="rounded px-2 py-0.5 text-brand-muted hover:bg-brand-subtle" onClick={() => setConfirmando({ id: t._id, acao: 'arquivar' })}>Arquivar</button>}
                      {t.arquivado && <button type="button" className="rounded px-2 py-0.5 text-emerald-700 hover:bg-emerald-50" onClick={() => restaurar(t)}>Restaurar</button>}
                      <button type="button" className="rounded px-2 py-0.5 text-red-700 hover:bg-red-50" onClick={() => setConfirmando({ id: t._id, acao: 'apagar' })}>Apagar</button>
                    </>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
        <label className="mt-2 flex items-center gap-1.5 text-xs text-brand-muted">
          <input type="checkbox" checked={verArquivados} onChange={(e) => setVerArquivados(e.target.checked)} /> mostrar arquivados
        </label>
      </div>

      {podeEditar && catalogo.modelos_iniciais.length > 0 && (
        <div className="rounded-lg border border-brand-line bg-white p-4">
          <h4 className="text-sm font-semibold text-brand-ink">Modelos para começar</h4>
          <p className="mb-2 text-xs text-brand-muted">Cria uma cópia editável. O modelo original não muda.</p>
          <ul className="space-y-2">
            {catalogo.modelos_iniciais.map((m) => (
              <li key={m.chave} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-brand-ink">{m.nome}</span>
                <Etiqueta>{ROTULO_MODULO[m.modulo]}</Etiqueta>
                <span className="text-xs text-brand-muted">{m.descricao}</span>
                <button type="button" onClick={() => criarDoModelo(m.chave)}
                  className="ml-auto rounded border border-emerald-600 px-2.5 py-0.5 text-emerald-700 hover:bg-emerald-50">
                  Criar a partir deste modelo
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-lg border border-brand-line bg-white p-4">
        <h4 className="text-sm font-semibold text-brand-ink">Modelos do sistema</h4>
        <p className="mb-2 text-xs text-brand-muted">Montados pelo sistema a partir dos cálculos — não se editam aqui.</p>
        <ul className="space-y-1.5">
          {catalogo.modelos_sistema.map((m) => (
            <li key={m.chave} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium text-brand-ink">{m.nome}</span>
              <Etiqueta>{ROTULO_TIPO[m.tipo]}</Etiqueta>
              <Etiqueta>{ROTULO_MODULO[m.modulo]}</Etiqueta>
              <Etiqueta cor="amber">somente leitura</Etiqueta>
              <span className="w-full text-xs text-brand-muted">{m.descricao}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
