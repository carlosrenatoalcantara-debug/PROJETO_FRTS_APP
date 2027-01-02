import { useState } from 'react'
import { useProjeto } from '../providers/ProjetoProvider'
import IconeEstrutura from './IconeEstrutura'
import { TIPO_OUTRO } from '../estrutura'
import {
  TIPOS_TELHADO, APOIOS_TELHADO, pedeApoio, apoioSugerido, validarTelhado, telhadoDoProjeto, textoDoTelhado,
} from '../telhado'

const cartao = (ativo) => `cursor-pointer rounded border text-center focus-within:ring-2 focus-within:ring-slate-400 ${
  ativo ? 'border-slate-900 bg-slate-50 text-slate-900' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`

/**
 * Telhado da instalação — P1-FV-LOCAL-01. Fica na Necessidade porque condiciona
 * o kit: é informado uma vez e vale para todas as opções. Grava pela etapa
 * `local_instalacao`; o servidor valida, replica nas opções e atualiza o tipo
 * que preço, proposta e contrato já liam.
 */
export default function TelhadoDaInstalacao() {
  const { projeto, acoes } = useProjeto()
  const [rascunho, setRascunho] = useState(null)   // null = mostra o gravado
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)
  const [avisos, setAvisos] = useState(null)       // null = nada salvo nesta visita

  if (!projeto) return null
  const gravado = telhadoDoProjeto(projeto)
  const atual = rascunho ?? gravado
  const v = validarTelhado(atual, gravado.tipo)
  const semConfirmar = gravado.origem === 'opcao'
  const tipoAntigo = gravado.legado ?? gravado.tipo
  const tipos = gravado.tipo && !TIPOS_TELHADO.some((t) => t.valor === gravado.tipo)
    ? [...TIPOS_TELHADO, { valor: gravado.tipo, rotulo: gravado.tipo }] : TIPOS_TELHADO
  const podeSalvar = v.valido && !salvando && (rascunho !== null || semConfirmar)

  const mudar = (campos) => { setRascunho({ ...atual, ...campos }); setErro(null); setAvisos(null) }

  async function salvar() {
    if (!podeSalvar) return
    setSalvando(true)
    setErro(null)
    setAvisos(null)
    try {
      const r = await acoes.salvarEtapa('local_instalacao', v.telhado)
      const g = r?.grupo ?? {}
      const mudaram = [...(tipoAntigo && tipoAntigo !== v.telhado.tipo ? [`esta opção (era ${tipoAntigo})`] : []), ...(g.mudaram ?? [])]
      setAvisos([
        mudaram.length && `Telhado trocado: ${mudaram.join(', ')}. Confira o preço: o extra por módulo depende do telhado.`,
        g.congeladas?.length && `Não aplicado em ${g.congeladas.join(', ')}: orçamento aprovado (congelado).`,
        g.erro,
      ].filter(Boolean))
      setRascunho(null)
    } catch (e) {
      setErro(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <section className="mx-auto max-w-[96rem] px-3 pb-6 sm:px-6">
      <div className="rounded border border-slate-300 bg-white p-4" data-testid="quadro-telhado">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Telhado da instalação</h2>
          {projeto.proposta_grupo_id && (
            <span className="rounded bg-sky-50 px-2 py-0.5 text-xs text-sky-800">vale para todas as opções</span>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Com dois tipos de telhado, informe o principal: é por ele que o kit é cotado.
        </p>

        {gravado.legado && rascunho === null && (
          <p className="mt-2 text-xs text-amber-700">
            Este projeto está gravado como “Telhado madeira”. Escolha qual é a cobertura; a madeira já está marcada como apoio.
            Até lá, nada muda no preço.
          </p>
        )}

        <fieldset className="mt-3">
          <legend className="text-sm font-medium text-slate-700">Tipo de telhado</legend>
          <div className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
            {tipos.map(({ valor, rotulo }) => (
              <label key={valor} title={rotulo} className={`flex flex-col items-center gap-1 px-1 py-1.5 ${cartao(atual.tipo === valor)}`}>
                <input type="radio" name="telhado-tipo" value={valor} className="sr-only" aria-label={rotulo}
                  checked={atual.tipo === valor}
                  // Trocou o telhado: o apoio volta à convenção, que continua editável.
                  onChange={() => mudar({ tipo: valor, apoio: apoioSugerido(valor) ?? (gravado.legado && pedeApoio(valor) ? 'madeira' : null) })} />
                <IconeEstrutura tipo={valor} />
                <span className="text-[11px] leading-tight text-slate-900">{valor}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {(atual.tipo === TIPO_OUTRO || atual.descricao) && (
          <label className="mt-3 block text-sm">
            <span className="block text-slate-600">Descrição do telhado{atual.tipo === TIPO_OUTRO ? ' (obrigatória para "Outro")' : ''}</span>
            <input aria-label="Descrição do telhado" value={atual.descricao} onChange={(e) => mudar({ descricao: e.target.value })}
              className="mt-1 w-full rounded border border-slate-300 px-2 py-1" />
          </label>
        )}

        {(pedeApoio(atual.tipo) || gravado.legado) && atual.tipo !== 'Solo' && (
          <fieldset className="mt-3">
            <legend className="text-sm font-medium text-slate-700">Montado sobre</legend>
            <div className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2 sm:max-w-md">
              {APOIOS_TELHADO.map(({ valor, rotulo }) => (
                <label key={valor} className={`px-2 py-2 text-sm ${cartao(atual.apoio === valor)}`}>
                  <input type="radio" name="telhado-apoio" value={valor} className="sr-only"
                    checked={atual.apoio === valor} onChange={() => mudar({ apoio: valor })} />
                  {rotulo}
                </label>
              ))}
            </div>
            {rascunho && apoioSugerido(atual.tipo) && apoioSugerido(atual.tipo) === atual.apoio && (
              <p className="mt-1 text-xs text-slate-500">É o mais comum. Troque se nesta obra for diferente.</p>
            )}
          </fieldset>
        )}

        {atual.tipo !== '' && v.erros.map((m) => <p key={m} role="alert" className="mt-2 text-xs text-red-700">{m}</p>)}
        {v.valido && v.lacunas.map((m) => <p key={m} className="mt-2 text-xs text-amber-700">Falta informar: {m}.</p>)}
        {erro && <p role="alert" className="mt-2 text-xs text-red-600">{erro}</p>}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={salvar} disabled={!podeSalvar}
            className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:bg-slate-400">
            {salvando ? 'Salvando…' : 'Salvar telhado'}
          </button>
          {rascunho !== null && !salvando && (
            <button type="button" onClick={() => { setRascunho(null); setErro(null) }}
              className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Descartar</button>
          )}
          {avisos !== null && rascunho === null && (
            <span className="text-sm text-emerald-700">Salvo: {textoDoTelhado(gravado)}.</span>
          )}
        </div>
        {avisos?.map((a) => <p key={a} className="mt-1 text-xs text-amber-700">{a}</p>)}
      </div>
    </section>
  )
}
