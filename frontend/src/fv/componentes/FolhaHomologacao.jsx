import { useCallback, useEffect, useState } from 'react'
import { obterFolhaHomologacao, salvarFolhaHomologacao } from '../api/agregadosFvApi'

/**
 * FolhaHomologacao — campos na ORDEM do portal da distribuidora, cada um com
 * botão Copiar (2026-12-05). O motivo da solicitação é escolhido aqui e decide
 * os blocos. Campos que o sistema não tem (padrão de entrada, endereço em
 * partes…) são digitados aqui e gravados ao sair do campo.
 *
 * O backend monta a folha (dominio/homologacao/folhaHomologacao.js); a tela
 * não deriva nada.
 */
const ORIGEM = { sistema: 'do cadastro', derivado: 'calculado', fixo: 'fixo', folha: 'digitado aqui' }

/** Campos digitáveis na folha → como editar. `opcoes` = chave da lista na resposta. */
const EDITAVEIS = {
  modalidade: { tipo: 'opcao', opcoes: 'modalidades' },
  ramal_tipo: { tipo: 'opcao', opcoes: 'ramal_tipos' },
  ramal_isolacao: { tipo: 'opcao', opcoes: 'ramal_isolacoes' },
  tarifa_branca: { tipo: 'booleano' }, carga_perturbadora: { tipo: 'booleano' },
  data_implantacao: { tipo: 'data' },
  carga_instalada_kw: { tipo: 'numero' }, fator_potencia: { tipo: 'numero' },
  ramal_bitola_mm2: { tipo: 'numero' }, disjuntor_entrada_a: { tipo: 'numero' },
  uc_cep: { tipo: 'texto' }, uc_logradouro: { tipo: 'texto' }, uc_numero: { tipo: 'texto' },
  uc_bairro: { tipo: 'texto' }, uc_complemento: { tipo: 'texto' },
  cnae_codigo: { tipo: 'texto' }, cnae_descricao: { tipo: 'texto' }, email_fatura: { tipo: 'texto' },
}

function Editor({ campo, def, folha, salvar, desabilitado }) {
  const atual = folha.dados?.[campo.chave]
  const [valor, setValor] = useState(atual ?? '')
  useEffect(() => { setValor(atual ?? '') }, [atual])
  const cls = 'w-full rounded border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-50'
  const rotulo = `Editar ${campo.rotulo}`

  if (def.tipo === 'opcao') {
    return (
      <select aria-label={rotulo} className={cls} disabled={desabilitado} value={atual ?? ''}
        onChange={(e) => salvar(campo.chave, e.target.value || null)}>
        <option value="">{campo.valor && !atual ? `${campo.valor} (sugerido)` : '— escolher —'}</option>
        {(folha[def.opcoes] ?? []).map((o) => <option key={o.chave} value={o.chave}>{o.rotulo}</option>)}
      </select>
    )
  }
  if (def.tipo === 'booleano') {
    return (
      <input aria-label={rotulo} type="checkbox" disabled={desabilitado} checked={atual === true}
        onChange={(e) => salvar(campo.chave, e.target.checked)} />
    )
  }
  const sair = () => {
    const novo = String(valor).trim()
    if (novo === String(atual ?? '')) return
    salvar(campo.chave, novo === '' ? null : novo)
  }
  return (
    <input aria-label={rotulo} className={cls} disabled={desabilitado}
      type={def.tipo === 'data' ? 'date' : 'text'} inputMode={def.tipo === 'numero' ? 'decimal' : undefined}
      placeholder={campo.valor && atual == null ? campo.valor : ''}
      value={valor} onChange={(e) => setValor(e.target.value)} onBlur={sair} />
  )
}

export default function FolhaHomologacao({ projetoId, podeEditar = true }) {
  const [folha, setFolha] = useState(null)
  const [erro, setErro] = useState(null)
  const [copiado, setCopiado] = useState(null)
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    try { setFolha(await obterFolhaHomologacao(projetoId)); setErro(null) } catch (e) { setErro(e.message) }
  }, [projetoId])
  useEffect(() => { carregar() }, [carregar])

  async function salvar(chave, valor) {
    setSalvando(true)
    try { setFolha(await salvarFolhaHomologacao(projetoId, { [chave]: valor })); setErro(null) } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }
  async function copiar(campo) {
    try {
      await navigator.clipboard.writeText(campo.valor)
      setCopiado(campo.chave)
      setTimeout(() => setCopiado((c) => (c === campo.chave ? null : c)), 1500)
    } catch { setErro('Não foi possível copiar: o navegador bloqueou a área de transferência.') }
  }

  if (!folha) {
    return (
      <div className="mt-6 rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-800">Folha de homologação</h3>
        <p className="mt-2 text-xs text-slate-500">{erro ?? 'Carregando…'}</p>
      </div>
    )
  }

  const sugerido = folha.motivos.find((m) => m.chave === folha.motivo_sugerido)
  const escolhido = folha.motivos.find((m) => m.chave === folha.motivo)
  return (
    <div className="mt-6 rounded border border-slate-200 bg-white p-4" aria-label="Folha de homologação">
      <h3 className="text-sm font-semibold text-slate-800">Folha de homologação</h3>
      <p className="mt-1 text-xs text-slate-500">
        Campos na ordem do portal da distribuidora. Clique em Copiar e cole no portal.
      </p>

      <label className="mt-3 block text-sm">
        <span className="font-medium text-slate-700">Motivo da solicitação</span>
        <select aria-label="Motivo da solicitação" className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          disabled={!podeEditar || salvando} value={folha.motivo ?? ''} onChange={(e) => salvar('motivo', e.target.value || null)}>
          <option value="">— escolher —</option>
          {folha.motivos.map((m) => <option key={m.chave} value={m.chave}>{m.rotulo}</option>)}
        </select>
      </label>
      <p className="mt-1 text-xs text-slate-500">
        {escolhido ? escolhido.ajuda : `Sugestão do sistema: ${sugerido?.rotulo} — ${sugerido?.ajuda}`}
      </p>

      {folha.faltando.length > 0 && (
        <p className="mt-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" role="status">
          Faltam {folha.faltando.length} campo(s) obrigatório(s): {folha.faltando.map((f) => f.rotulo).join(', ')}.
        </p>
      )}

      {folha.blocos.map((b) => (
        <section key={b.chave} className="mt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{b.titulo}</h4>
          <ul className="mt-1 divide-y divide-slate-100 rounded border border-slate-200">
            {b.campos.filter((c) => c.chave !== 'motivo').map((c) => {
              const def = EDITAVEIS[c.chave]
              return (
                <li key={c.chave} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] items-center gap-2 px-3 py-1.5 text-sm">
                  <span className="text-slate-600">
                    {c.rotulo}{c.obrigatorio && <span className="text-red-600"> *</span>}
                    <span className="block text-[10px] text-slate-400">{ORIGEM[c.origem] ?? c.origem}</span>
                  </span>
                  <span className="min-w-0">
                    {def ? (
                      <Editor campo={c} def={def} folha={folha} salvar={salvar} desabilitado={!podeEditar || salvando} />
                    ) : c.valor !== null ? (
                      <span className="break-words text-slate-900">{c.valor}</span>
                    ) : (
                      <span className="text-xs text-red-600">{c.obrigatorio ? 'falta no cadastro' : '—'}</span>
                    )}
                  </span>
                  <button type="button" aria-label={`Copiar ${c.rotulo}`} disabled={c.valor === null}
                    className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    onClick={() => copiar(c)}>
                    {copiado === c.chave ? 'Copiado' : 'Copiar'}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {!folha.motivo && <p className="mt-3 text-xs text-slate-500">Escolha o motivo para ver os demais blocos.</p>}
      {erro && <p className="mt-3 text-xs text-red-600">{erro}</p>}
      {folha.atualizado_em && (
        <p className="mt-3 text-[11px] text-slate-400">
          Atualizada em {new Date(folha.atualizado_em).toLocaleString('pt-BR')}{folha.atualizado_por ? ` por ${folha.atualizado_por}` : ''}
        </p>
      )}
    </div>
  )
}
