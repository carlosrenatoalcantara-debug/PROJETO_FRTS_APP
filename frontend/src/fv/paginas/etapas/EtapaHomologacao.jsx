import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useFases } from '../../providers/FasesProvider'
import {
  obterStatusHomologacao,
  obterChecklistHomologacao,
  atualizarStatusHomologacao,
  atualizarChecklistHomologacao,
  registrarProtocoloHomologacao,
} from '../../api/agregadosFvApi'
// FV-UX-043 — o parecer é da concessionária; mora nesta fase.
import ParecerDeAcesso from '../../componentes/ParecerDeAcesso'
import FolhaHomologacao from '../../componentes/FolhaHomologacao'
import MemorialDescritivoCosern from '../../componentes/MemorialDescritivoCosern'

/**
 * EtapaHomologacao — fase paralela — FV-API-001 / FV-UX-034.
 *
 * A LIBERAÇÃO vem do Gate (informação real do domínio).
 *
 * FV-UX-034: a auditoria mediu que a API de homologação já existia inteira
 * (status, checklist, memorial, carta, ART) e que esta tela não expunha nada
 * dela — mostrava só o veredito do Gate. Agora expõe o estado real.
 *
 * O que esta tela NÃO faz:
 *   • não decide se a fase está liberada — quem barra é `exigirGate` no
 *     servidor, que responde 409 com o motivo (SEM_BASELINE,
 *     PROPOSTA_SEM_ACEITE, OPCAO_NAO_ESCOLHIDA). A tela só mostra o motivo;
 *   • não deriva progresso — o servidor devolve `progresso` pronto;
 *   • não inventa a lista de documentos: o checklist exibido é o que o
 *     servidor devolveu. Sem checklist gravado, diz que não há.
 *
 * A CONCLUSÃO da fase continua não rastreável: nenhum agregado registra o
 * encerramento (FV-DOM-006). O `status` abaixo é o estado do processo na
 * concessionária, não o fechamento da fase.
 */

/** Estados aceitos pelo servidor (`statusValidos` em homologacaoController). */
const ESTADOS = [
  ['rascunho', 'Rascunho'],
  ['enviado', 'Enviado'],
  ['analise', 'Em análise'],
  ['aprovado', 'Aprovado'],
  ['conectado', 'Conectado'],
]

/** Extrai a lista de documentos de qualquer um dos formatos que o servidor usa. */
function lerDocumentos(resposta) {
  const bruto = resposta?.checklist ?? resposta?.documentos ?? resposta
  if (Array.isArray(bruto)) return bruto
  if (Array.isArray(bruto?.documentos)) return bruto.documentos
  return []
}

export default function EtapaHomologacao() {
  const { id } = useParams()
  const { lista, carregando, erro } = useFases()
  const fase = lista.find((f) => f.chave === 'homologacao')

  const [estado, setEstado] = useState(null)
  const [documentos, setDocumentos] = useState([])
  const [carregandoDados, setCarregandoDados] = useState(true)
  const [erroAcao, setErroAcao] = useState(null)
  const [protocolo, setProtocolo] = useState('')
  const [editandoProtocolo, setEditandoProtocolo] = useState(false)

  const recarregar = useCallback(async () => {
    if (!id) return
    setCarregandoDados(true)
    setErroAcao(null)
    try {
      // Consulta continua aberta mesmo para a opção não escolhida (regra 9).
      const [st, ck] = await Promise.all([
        obterStatusHomologacao(id),
        obterChecklistHomologacao(id),
      ])
      setEstado(st?.homologacao ?? null)
      setProtocolo(st?.homologacao?.numero_protocolo ?? '')
      setEditandoProtocolo(false)
      setDocumentos(lerDocumentos(ck))
    } catch (e) {
      setErroAcao(e?.message ?? String(e))
    } finally {
      setCarregandoDados(false)
    }
  }, [id])

  useEffect(() => { recarregar() }, [recarregar])

  /** Avanço operacional — pode ser barrado pelo Gate no servidor. */
  async function mudarEstado(novo) {
    setErroAcao(null)
    try {
      await atualizarStatusHomologacao(id, novo)
      await recarregar()
    } catch (e) {
      setErroAcao(e?.message ?? String(e))
    }
  }

  /**
   * FV-UX-040 — protocolo na concessionária.
   *
   * Avanço operacional: passa pelo Gate no servidor, como o resto desta fase.
   * Enviar vazio LIMPA o protocolo — o endpoint trata `''` como remoção, e o
   * histórico registra a remoção também.
   */
  async function salvarProtocolo() {
    setErroAcao(null)
    try {
      await registrarProtocoloHomologacao(id, protocolo.trim())
      await recarregar()
    } catch (e) {
      setErroAcao(e?.message ?? String(e))
    }
  }

  async function alternarDocumento(indice) {
    setErroAcao(null)
    const proximos = documentos.map((d, i) =>
      i === indice ? { ...d, concluido: !d.concluido } : d)
    try {
      await atualizarChecklistHomologacao(id, proximos)
      await recarregar()
    } catch (e) {
      setErroAcao(e?.message ?? String(e))
    }
  }

  if (carregando) return <p className="p-6 text-sm text-brand-muted">Carregando…</p>
  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!fase) return <p className="p-6 text-sm text-brand-muted">Fase não disponível.</p>

  const atual = estado?.status ?? null
  const concluidos = documentos.filter((d) => d.concluido).length

  return (
    <section className="mx-auto max-w-5xl p-6">
      <h2 className="text-lg font-semibold text-brand-ink">Homologação</h2>

      <div className={`mt-4 rounded border p-4 text-sm ${
        fase.liberada ? 'border-emerald-200 bg-emerald-50' : 'border-brand-line bg-white'}`}>
        <p className={fase.liberada ? 'font-medium text-emerald-800' : 'font-medium text-brand-ink'}>
          {fase.liberada ? 'Liberada: acordo aprovado' : 'Aguardando o acordo aprovado (aceite)'}
        </p>
        {fase.motivo_bloqueio && (
          <p className="mt-1 text-xs text-brand-muted">
            Motivo: <code className="font-mono">{fase.motivo_bloqueio}</code>
          </p>
        )}
        <p className="mt-2 text-xs text-brand-muted">Corre junto com o contrato; não espera a assinatura.</p>
      </div>

      {erroAcao && (
        <p className="mt-4 rounded border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {erroAcao}
        </p>
      )}

      <FolhaHomologacao projetoId={id} />
      <MemorialDescritivoCosern projetoId={id} />

      <div className="mt-6 rounded border border-brand-line bg-white p-4">
        <h3 className="text-sm font-semibold text-brand-ink">Processo na concessionária</h3>
        {carregandoDados ? (
          <p className="mt-2 text-xs text-brand-muted">Carregando…</p>
        ) : (
          <>
            {/* Linha de etapas: verde = já passou, laranja = atual, cinza = falta.
                Clicar numa bolinha registra aquele estado. */}
            <ol className="mt-4 flex items-start" aria-label="Etapas na concessionária">
              {ESTADOS.map(([valor, rotulo], i) => {
                const idxAtual = ESTADOS.findIndex(([v]) => v === atual)
                const situacao = idxAtual < 0 || i > idxAtual ? 'falta' : i === idxAtual ? 'atual' : 'feito'
                const cor = { feito: 'bg-emerald-500 border-emerald-500 text-white',
                  atual: 'bg-orange-500 border-orange-500 text-white ring-4 ring-orange-100',
                  falta: 'bg-white border-brand-line text-brand-muted' }[situacao]
                return (
                  <li key={valor} className="relative flex flex-1 flex-col items-center">
                    {i > 0 && (
                      <span aria-hidden className={`absolute right-1/2 top-3.5 h-0.5 w-full ${
                        situacao === 'falta' ? 'bg-brand-subtle' : 'bg-emerald-400'}`} />
                    )}
                    <button type="button" onClick={() => mudarEstado(valor)}
                      disabled={!fase.liberada || valor === atual}
                      aria-current={situacao === 'atual' ? 'step' : undefined}
                      title={fase.liberada && valor !== atual ? `Marcar como ${rotulo}` : rotulo}
                      className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold
                        disabled:cursor-default ${cor} ${fase.liberada && valor !== atual ? 'hover:scale-110' : ''}`}>
                      {situacao === 'feito' ? '✓' : i + 1}
                    </button>
                    <span className={`mt-1.5 text-center text-xs ${situacao === 'atual' ? 'font-semibold text-orange-700'
                      : situacao === 'feito' ? 'text-emerald-700' : 'text-brand-muted'}`}>{rotulo}</span>
                  </li>
                )
              })}
            </ol>
            {!atual && <p className="mt-3 text-xs text-brand-muted">Nenhuma etapa registrada ainda.</p>}
            {!fase.liberada && (
              <p className="mt-2 text-xs text-brand-muted">
                O Gate bloqueia o avanço. A consulta acima continua disponível.
              </p>
            )}
          </>
        )}
      </div>

      <div className="mt-4 rounded border border-brand-line bg-white p-4">
        <h3 className="text-sm font-semibold text-brand-ink">Protocolo na concessionária</h3>
        {carregandoDados ? (
          <p className="mt-2 text-xs text-brand-muted">Carregando…</p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={protocolo}
                onChange={(e) => { setProtocolo(e.target.value); setEditandoProtocolo(true) }}
                disabled={!fase.liberada}
                placeholder="Número devolvido pela concessionária"
                className="min-w-[16rem] flex-1 rounded border border-brand-line px-3 py-1.5 text-sm
                  disabled:bg-brand-cream disabled:text-brand-muted"
              />
              <button
                type="button"
                onClick={salvarProtocolo}
                disabled={!fase.liberada || !editandoProtocolo}
                className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white
                  hover:bg-brand-forest disabled:bg-brand-muted"
              >
                Registrar
              </button>
            </div>
            <p className="mt-2 text-xs text-brand-muted">
              {estado?.numero_protocolo
                ? `Protocolado como ${estado.numero_protocolo}`
                  + (estado.protocolo_atualizado_em
                    ? ` em ${new Date(estado.protocolo_atualizado_em).toLocaleString('pt-BR')}`
                    : '')
                : 'Ainda não protocolado.'}
              {estado?.protocolo_historico?.length > 1
                && ` · ${estado.protocolo_historico.length} registros no histórico`}
            </p>
          </>
        )}
      </div>

      <ParecerDeAcesso projetoId={id} liberado={fase.liberada} />

      <div className="mt-4 rounded border border-brand-line bg-white p-4">
        <h3 className="text-sm font-semibold text-brand-ink">
          Documentos{documentos.length > 0 && (
            <span className="ml-2 font-normal text-brand-muted">
              {concluidos}/{documentos.length}
            </span>
          )}
        </h3>
        {carregandoDados ? (
          <p className="mt-2 text-xs text-brand-muted">Carregando…</p>
        ) : documentos.length === 0 ? (
          <p className="mt-2 text-xs text-brand-muted">
            Nenhum checklist gravado para este projeto.
          </p>
        ) : (
          <ul className="mt-2 space-y-1">
            {documentos.map((d, i) => (
              <li key={d.documento ?? d.id ?? i} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={!!d.concluido}
                  disabled={!fase.liberada}
                  onChange={() => alternarDocumento(i)}
                />
                <span>
                  <span className={d.concluido ? 'text-brand-muted line-through' : 'text-brand-ink'}>
                    {/* O servidor nomeia o item em `documento`. */}
                    {d.documento ?? d.nome ?? d.id}
                  </span>
                  {d.obrigatorio && <span className="ml-1 text-xs text-amber-700">obrigatório</span>}
                  {d.descricao && <span className="block text-xs text-brand-muted">{d.descricao}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="mt-4 rounded border border-brand-line bg-brand-cream p-3 text-xs text-brand-muted">
        Conclusão da fase não rastreável: nenhum agregado registra o encerramento.
        Previsto para {fase.sprint_responsavel}.
      </p>
    </section>
  )
}
