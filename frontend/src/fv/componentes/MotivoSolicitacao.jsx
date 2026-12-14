import { useCallback, useEffect, useState } from 'react'
import { obterFolhaHomologacao, salvarFolhaHomologacao } from '../api/agregadosFvApi'
import SistemaExistente from './SistemaExistente'
import { arranjosExistentes } from '../composicao'

/**
 * Motivo da solicitação à concessionária — escolhido pelo COMERCIAL no Projeto.
 * A homologação só lê. Fonte única: `homologacao.folha.dados.motivo` (mesma
 * rota da folha); a lista de motivos vem do servidor (MOTIVOS).
 *
 * Motivos 3 (modificação do projeto) e 4 (desconexão) mostram o sistema
 * existente: travado numa ampliação, digitável para usina de outra empresa.
 */
export const MOTIVOS_COM_EXISTENTE = new Set(['modificacao_projeto', 'desconexao'])

export default function MotivoSolicitacao({ projeto, salvarEtapa }) {
  const projetoId = projeto?._id
  const [folha, setFolha] = useState(null)
  const [erro, setErro] = useState(null)
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    if (!projetoId) return
    try { setFolha(await obterFolhaHomologacao(projetoId)); setErro(null) } catch (e) { setErro(e.message) }
  }, [projetoId])
  useEffect(() => { carregar() }, [carregar])

  async function escolher(valor) {
    setSalvando(true)
    try { setFolha(await salvarFolhaHomologacao(projetoId, { motivo: valor || null })); setErro(null) } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }

  const motivo = folha?.motivo ?? null
  const sugerido = folha?.motivos?.find((m) => m.chave === folha?.motivo_sugerido)
  const escolhido = folha?.motivos?.find((m) => m.chave === motivo)
  const temExistente = arranjosExistentes(projeto?.arranjos).length > 0
  const mostrarExistente = MOTIVOS_COM_EXISTENTE.has(motivo) || temExistente

  return (
    <div className="mt-6 rounded border border-brand-line bg-white p-4" aria-label="Motivo da solicitação">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-[16rem] flex-1 items-center gap-2 text-sm">
          <span className="shrink-0 font-semibold text-brand-ink">Motivo da solicitação</span>
          <select aria-label="Motivo da solicitação" className="min-w-0 flex-1 rounded border border-brand-muted px-2 py-1 text-sm"
            disabled={!folha || salvando} value={motivo ?? ''} onChange={(e) => escolher(e.target.value)}>
            <option value="">{folha ? '— escolher —' : 'carregando…'}</option>
            {(folha?.motivos ?? []).map((m) => <option key={m.chave} value={m.chave}>{m.rotulo}</option>)}
          </select>
        </label>
        {!motivo && sugerido && (
          <button type="button" className="text-xs font-medium text-orange-700 underline" disabled={salvando}
            onClick={() => escolher(sugerido.chave)}>Usar sugestão: {sugerido.rotulo}</button>
        )}
      </div>
      <p className="mt-1 text-xs text-brand-muted">
        {escolhido ? escolhido.ajuda : 'Vai pronto para a homologação, que só confere.'}
      </p>
      {erro && <p className="mt-1 text-xs text-red-700" role="alert">{erro}</p>}

      {mostrarExistente && (
        <div className="mt-3">
          <SistemaExistente projeto={projeto} salvarEtapa={salvarEtapa} editavel compacto />
        </div>
      )}
    </div>
  )
}
