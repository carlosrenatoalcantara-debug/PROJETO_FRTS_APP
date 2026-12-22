import { Fragment, useCallback, useEffect, useState } from 'react'
import { obterFolhaHomologacao, salvarFolhaHomologacao, pedirAoComercialHomologacao } from '../api/agregadosFvApi'
import BotaoSafira from '../../components/equipamentos/BotaoSafira'
import PastaClienteOneDrive from './PastaClienteOneDrive'

/**
 * FolhaHomologacao — campos na ORDEM do portal da distribuidora, cada um com
 * botão Copiar (2026-12-05). O motivo da solicitação é escolhido aqui e decide
 * os blocos. Campos que o sistema não tem (padrão de entrada, endereço em
 * partes…) são digitados aqui e gravados ao sair do campo.
 *
 * O backend monta a folha (dominio/homologacao/folhaHomologacao.js); a tela
 * não deriva nada.
 */
const ORIGEM = { sistema: 'do cadastro', derivado: 'calculado', fixo: 'fixo', folha: 'digitado aqui', tabela: 'tabela Cosern', padrao: 'padrão' }

/** Campos digitáveis na folha → como editar. `opcoes` = chave da lista na resposta. */
const EDITAVEIS = {
  modalidade: { tipo: 'opcao', opcoes: 'modalidades' },
  categoria_padrao: { tipo: 'opcao', opcoes: 'categorias_padrao' },
  ramal_tipo: { tipo: 'opcao', opcoes: 'ramal_tipos' },
  ramal_isolacao: { tipo: 'opcao', opcoes: 'ramal_isolacoes' },
  tarifa_branca: { tipo: 'booleano' }, carga_perturbadora: { tipo: 'booleano' },
  data_implantacao: { tipo: 'data' },
  carga_instalada_kw: { tipo: 'numero' }, fator_potencia: { tipo: 'numero' },
  ramal_bitola_mm2: { tipo: 'numero' }, disjuntor_entrada_a: { tipo: 'numero' },
  uc_cep: { tipo: 'texto' }, uc_logradouro: { tipo: 'texto' }, uc_numero: { tipo: 'texto' },
  uc_bairro: { tipo: 'texto' }, uc_complemento: { tipo: 'texto' },
  cnae_codigo: { tipo: 'texto' }, cnae_descricao: { tipo: 'texto' }, email_fatura: { tipo: 'texto' },
  uc_codigo: { tipo: 'texto' },
  documento: { tipo: 'texto' },
  protecao_ca_tipo: { tipo: 'opcao', opcoes: 'protecao_tipos' }, protecao_cc_tipo: { tipo: 'opcao', opcoes: 'protecao_tipos' },
  protecao_ca_a: { tipo: 'numero' }, protecao_cc_a: { tipo: 'numero' },
}

/** Campos que pedem 2 colunas (texto longo); o resto é dado curto. */
const LARGOS = new Set(['titular', 'email_titular', 'uc_logradouro', 'cnae_descricao', 'email_fatura'])

/** Grade como a do portal Cosern: 3 colunas em tela larga, uma seção atrás da outra. */
/** O que a Alice faz no campo (o backend decide). */
const ACAO = {
  preencher: { texto: 'preencher', card: 'border-l-amber-400 bg-amber-50/40' },
  conferir: { texto: 'conferir', card: 'border-l-sky-400 bg-white' },
  portal: { texto: 'portal preenche', card: 'border-l-slate-300 bg-slate-50 opacity-70' },
}

/** Valor bruto → texto do campo (número com vírgula). */
const paraTexto = (v, tipo) => (v === null || v === undefined ? '' : tipo === 'numero' ? String(v).replace('.', ',') : String(v))

function Editor({ campo, def, folha, salvar, desabilitado }) {
  const atual = folha.dados?.[campo.chave]
  // Pré-preenchido (cadastro, tabela, padrão) aparece no próprio campo; editar grava.
  const efetivo = atual ?? campo.padrao ?? null
  const [valor, setValor] = useState(paraTexto(efetivo, def.tipo))
  useEffect(() => { setValor(paraTexto(efetivo, def.tipo)) }, [efetivo, def.tipo])
  const cls = 'w-full min-w-0 rounded border border-slate-300 px-1.5 py-0.5 text-[15px] font-medium text-slate-900 disabled:bg-slate-50'
  const rotulo = `Editar ${campo.rotulo}`

  if (def.tipo === 'opcao') {
    return (
      <select aria-label={rotulo} className={cls} disabled={desabilitado} value={efetivo ?? ''}
        onChange={(e) => salvar(campo.chave, e.target.value || null)}>
        <option value="">— escolher —</option>
        {(folha[def.opcoes] ?? []).map((o) => <option key={o.chave} value={o.chave}>{o.rotulo}</option>)}
      </select>
    )
  }
  if (def.tipo === 'booleano') {
    return (
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input aria-label={rotulo} type="checkbox" disabled={desabilitado} checked={efetivo === true}
          onChange={(e) => salvar(campo.chave, e.target.checked)} />
        {efetivo === true ? 'Sim' : 'Não'}
      </label>
    )
  }
  const sair = () => {
    const novo = String(valor).trim()
    if (novo === paraTexto(efetivo, def.tipo)) return
    salvar(campo.chave, novo === '' ? null : novo)
  }
  return (
    <input aria-label={rotulo} className={cls} disabled={desabilitado}
      type={def.tipo === 'data' ? 'date' : 'text'} inputMode={def.tipo === 'numero' ? 'decimal' : undefined}
      value={valor} onChange={(e) => setValor(e.target.value)} onBlur={sair} />
  )
}

function BotaoCopiar({ rotulo, valor, copiado, copiar, id }) {
  return (
    <button type="button" aria-label={`Copiar ${rotulo}`} title={copiado === id ? 'Copiado' : `Copiar ${rotulo}`}
      disabled={valor === null || valor === undefined}
      className={`shrink-0 rounded p-0.5 hover:bg-slate-200 disabled:opacity-30 ${copiado === id ? 'text-emerald-600' : 'text-slate-500'}`}
      onClick={() => copiar(id, valor)}>
      {copiado === id ? (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 8.5l3 3 7-7" /></svg>
      ) : (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.5" /><path d="M11 5V3.5A1.5 1.5 0 009.5 2h-6A1.5 1.5 0 002 3.5v6A1.5 1.5 0 003.5 11H5" /></svg>
      )}
      <span className="sr-only">{copiado === id ? 'Copiado' : 'Copiar'}</span>
    </button>
  )
}

export default function FolhaHomologacao({ projetoId, podeEditar = true }) {
  const [folha, setFolha] = useState(null)
  const [erro, setErro] = useState(null)
  const [copiado, setCopiado] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [observacao, setObservacao] = useState('')

  const carregar = useCallback(async () => {
    try { setFolha(await obterFolhaHomologacao(projetoId)); setErro(null) } catch (e) { setErro(e.message) }
  }, [projetoId])
  useEffect(() => { carregar() }, [carregar])

  async function salvar(chave, valor) {
    setSalvando(true)
    try { setFolha(await salvarFolhaHomologacao(projetoId, { [chave]: valor })); setErro(null) } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }
  async function pedirAoComercial() {
    setSalvando(true)
    try { setFolha(await pedirAoComercialHomologacao(projetoId, observacao || null)); setObservacao(''); setErro(null) } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }
  async function copiar(id, valor) {
    try {
      await navigator.clipboard.writeText(valor)
      setCopiado(id)
      setTimeout(() => setCopiado((c) => (c === id ? null : c)), 1500)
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
        Mesma ordem, títulos e rótulos do portal. Faixa à esquerda:{' '}
        <span className="border-l-4 border-amber-400 pl-1 text-amber-800">preencher</span> = digitar;{' '}
        <span className="border-l-4 border-sky-400 pl-1 text-sky-700">conferir</span> = veio pronto, só confira;{' '}
        <span className="border-l-4 border-slate-300 pl-1 text-slate-600">portal preenche</span> = o portal traz pelo código da UC.
      </p>

      {/* Motivo: escolhido pelo comercial no Projeto › Cadastro; aqui só aparece. */}
      <div className="mt-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm" aria-label="Motivo da solicitação">
        <span className="text-[11px] uppercase tracking-wide text-slate-500">Motivo da solicitação</span>
        <p className={escolhido ? 'text-[15px] font-medium text-slate-900' : 'font-medium text-amber-800'}>
          {escolhido ? escolhido.rotulo : `Não escolhido — sugestão: ${sugerido?.rotulo ?? '—'}`}
        </p>
        <p className="text-xs text-slate-500">
          {escolhido ? escolhido.ajuda : 'O comercial escolhe no Projeto.'}{' '}
          <a className="font-medium text-orange-700 underline" href={`/fv/projetos/${projetoId}/projeto`}>
            {escolhido ? 'Alterar no Projeto' : 'Escolher no Projeto'}
          </a>
        </p>
      </div>

      <PastaClienteOneDrive projetoId={projetoId} />

      {folha.bloqueios?.length > 0 && (
        <div className="mt-3 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert">
          <p className="font-medium">Homologação bloqueada</p>
          <ul className="mt-1 list-disc pl-5">{folha.bloqueios.map((b) => <li key={b.codigo}>{b.texto}</li>)}</ul>
          {folha.pedido_comercial && !folha.pedido_comercial.atendido_em ? (
            <p className="mt-2 text-xs">
              Pedido ao comercial em {new Date(folha.pedido_comercial.em).toLocaleString('pt-BR')}
              {folha.pedido_comercial.por ? ` por ${folha.pedido_comercial.por}` : ''} — aguardando. Fica em aberto nos alertas até o dado aparecer.
            </p>
          ) : podeEditar && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input aria-label="Observação ao comercial" className="min-w-[14rem] flex-1 rounded border border-red-200 bg-white px-2 py-1 text-sm"
                placeholder="Observação (opcional)" value={observacao} onChange={(e) => setObservacao(e.target.value)} />
              <button type="button" disabled={salvando} onClick={pedirAoComercial}
                className="rounded bg-red-700 px-3 py-1 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50">
                Pedir ao comercial
              </button>
            </div>
          )}
        </div>
      )}

      {folha.faltando.length > 0 && (
        <p className="mt-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" role="status">
          Faltam {folha.faltando.length} campo(s) obrigatório(s): {folha.faltando.map((f) => f.rotulo).join(', ')}.
        </p>
      )}

      <div>
      {folha.blocos.map((b, bi) => {
        // Titular e unidade não têm título no portal: continuam a identificação.
        const continua = !b.titulo && bi > 0
        return (
        <section key={b.chave} data-bloco={b.chave} className={`min-w-0 ${continua ? 'mt-1.5' : 'mt-6'}`}>
          {b.titulo && <h4 className="border-b border-slate-300 pb-1 text-[15px] font-semibold text-slate-800">{b.titulo}</h4>}
          {/* Equipamento novo sem toda a ficha: a Safira pesquisa e propõe (marca, modelo e dados). */}
          {b.chave === 'equipamentos' && <BotaoSafira className="mt-1" projetoId={projetoId} ids={b.campos.map((c) => c.equipamento_id)} />}
          {b.chave === 'uc' && folha.padrao_entrada && (
            <p className="mt-1 text-[11px] text-slate-500">
              {folha.padrao_entrada.motivo_sugestao}
              {folha.padrao_entrada.potencia_disponivel_kw ? ` Padrão ${folha.padrao_entrada.categoria} disponibiliza ${String(folha.padrao_entrada.potencia_disponivel_kw).replace('.', ',')} kW.` : ''}
              {folha.padrao_entrada.fonte ? ` Carga e disjuntor = máximo da categoria. Fonte: ${folha.padrao_entrada.fonte}.` : ''}
            </p>
          )}
          {/* items-start: cada cartão tem a altura do próprio conteúdo — uma nota
              longa num cartão não estica a linha inteira. */}
          {(() => {
            const visiveis = b.campos.filter((c) => c.chave !== 'motivo')
            // Equipamento pré-existente (ampliação/modificação): caixa própria, logo abaixo do título e da Safira.
            const ehEx = (c) => b.chave === 'equipamentos' && !!c.grupo?.startsWith('Existente')
            const existentes = visiveis.filter(ehEx)
            const grade = (campos) => (
          <ul className="mt-1.5 grid grid-flow-row-dense grid-cols-1 items-start gap-x-3 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {campos.map((c, idx, lista) => {
              // O que o portal traz e trava não se edita aqui.
              const def = c.acao === 'portal' ? null : EDITAVEIS[c.chave]
              const a = ACAO[c.acao] ?? ACAO.conferir
              const comPartes = c.partes && b.chave !== 'coordenadas'
              // Equipamentos (partes) usam a linha toda; nome, e-mail, logradouro e texto longo, 2 colunas.
              // Nota/ajuda (texto corrido) também ganha 2 colunas: em 1 coluna ela
              // virava 5–6 linhas e deixava os vizinhos com espaço sobrando.
              const temNota = !!c.nota || c.chave === 'modalidade'
              const largo = LARGOS.has(c.chave) || temNota || (typeof c.valor === 'string' && c.valor.length > 28)
              const largura = comPartes ? 'col-span-full'
                : largo ? 'sm:col-span-2' : ''
              const novoGrupo = c.grupo && c.grupo !== lista[idx - 1]?.grupo
              return (
                <Fragment key={c.chave}>
                {novoGrupo && (
                  <li className={`col-span-full ${idx > 0 ? 'mt-3' : ''} text-sm font-semibold uppercase tracking-wide ${
                    c.grupo.startsWith('Existente') ? 'text-sky-800' : 'text-orange-700'}`}>
                    {c.grupo}
                  </li>
                )}
                <li data-acao={c.acao} data-portal-id={c.portal_id ?? undefined} data-portal-escopo={c.portal_escopo ?? undefined} data-situacao={c.situacao ?? undefined} title={`${a.texto} · ${ORIGEM[c.origem] ?? c.origem ?? ''}`}
                  className={`rounded border border-l-4 border-slate-200 px-2 py-1 ${a.card} ${largura} ${
                    c.grupo?.startsWith('Existente') ? 'bg-white' : ''}`}>
                  {comPartes ? (
                    <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
                      <span className="w-full text-xs font-semibold uppercase tracking-wide text-slate-600">{c.rotulo}{c.obrigatorio && c.acao !== 'portal' && <span className="text-red-600"> *</span>}
                        {c.situacao && (
                          <span className={`ml-2 rounded px-1.5 py-0.5 text-xs normal-case ${
                            c.situacao === 'desinstalado' ? 'bg-red-100 text-red-800' : c.situacao === 'mantido' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                            {c.situacao_rotulo}
                          </span>
                        )}</span>
                      {c.partes.map((p) => (
                        <span key={p.rotulo} data-portal-id={p.portal_id ?? undefined} className="flex flex-col">
                          <span className="text-xs text-slate-500">{p.rotulo}</span>
                          <span className="flex items-center gap-1">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-base font-semibold text-slate-900">{p.valor}</span>
                            <BotaoCopiar rotulo={`${c.rotulo} ${p.rotulo}`} valor={p.valor} id={`${c.chave}:${p.rotulo}`} copiado={copiado} copiar={copiar} />
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-1">
                        <span className="line-clamp-2 text-xs uppercase leading-tight tracking-wide text-slate-600" title={c.rotulo}>
                          {c.rotulo}{c.obrigatorio && c.acao !== 'portal' && <span className="text-red-600"> *</span>}
                        </span>
                        <BotaoCopiar rotulo={c.rotulo} valor={c.valor} id={c.chave} copiado={copiado} copiar={copiar} />
                      </div>
                      <div className="min-w-0">
                        {def ? (
                          <Editor campo={c} def={def} folha={folha} salvar={salvar} desabilitado={!podeEditar || salvando} />
                        ) : c.valor !== null ? (
                          <span className="block break-words text-[15px] font-medium leading-snug text-slate-900">{c.valor}</span>
                        ) : (
                          <span className={`text-xs ${c.acao === 'portal' ? 'text-slate-500' : 'text-red-600'}`}>
                            {c.acao === 'portal' ? 'vem do portal' : c.obrigatorio ? 'falta no cadastro' : '—'}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                  {c.chave === 'modalidade' && (folha.modalidades ?? []).find((m) => m.chave === (folha.dados?.modalidade ?? c.padrao))?.ajuda && (
                    <p className="mt-1 text-[11px] text-slate-500">{folha.modalidades.find((m) => m.chave === (folha.dados?.modalidade ?? c.padrao)).ajuda}</p>
                  )}
                  {c.divergente_do_projeto && (
                    <p role="status" className="mt-1 rounded bg-amber-100 px-1.5 py-1 text-[11px] leading-snug text-amber-900">
                      Digitado aqui é diferente do Projeto ({c.valor_projeto}).{' '}
                      {podeEditar && (
                        <button type="button" disabled={salvando} onClick={() => salvar(c.chave, null)}
                          className="font-semibold underline disabled:opacity-50">
                          Usar o do projeto
                        </button>
                      )}
                    </p>
                  )}
                  {c.nota && <p className="mt-0.5 text-[11px] leading-snug text-slate-500">Sugestão: {c.nota}</p>}
                </li>
                </Fragment>
              )
            })}
          </ul>
            )
            return (
              <>
                {existentes.length > 0 && (
                  <div data-bloco="equipamentos_existentes" role="group" aria-label="Equipamento pré-existente"
                    className="mt-2 rounded-md border-2 border-sky-500 bg-sky-50 p-2">
                    <p className="text-sm font-semibold text-sky-900">Equipamento pré-existente
                      <span className="ml-1 font-normal text-sky-800">· já instalado e homologado; não é desta solicitação</span></p>
                    {grade(existentes)}
                  </div>
                )}
                {grade(visiveis.filter((c) => !ehEx(c)))}
              </>
            )
          })()}
        </section>
        )
      })}
      </div>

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
