import { useOrcamentos } from '../../providers/OrcamentosProvider'
import { useContrato } from '../../providers/ContratoProvider'
import BotaoAcao from '../../componentes/BotaoAcao'

/**
 * EtapaAprovacao — FV-API-002.
 *
 * Cada marco é um FATO lido da API. As ações (emitir, aprovar, rejeitar)
 * delegam ao domínio: o servidor valida o estado, garante a unicidade do
 * aprovado e congela a Baseline. A tela não decide se a ação é permitida —
 * quando não é, o erro do domínio aparece no próprio botão.
 *
 * `embutida` (2026-12-01): mora no fim da página Proposta, cuja Situação já
 * mostra os marcos. Aqui ficam só o estado do orçamento DESTA opção e as ações;
 * "Aprovar e congelar" emite antes quando o orçamento ainda é rascunho — o
 * envio ao cliente é o link da proposta, não um passo à parte.
 */
/** Moldura: seção própria (rota antiga) ou bloco no fim da página Proposta. */
function Casca({ embutida, children }) {
  return embutida
    ? (
      <div className="mt-6 rounded border border-brand-line bg-white p-4" data-testid="aprovacao-embutida">
        <h3 className="text-sm font-semibold text-brand-ink">Aprovação do orçamento desta opção</h3>
        {children}
      </div>
    )
    : (
      <section className="mx-auto max-w-2xl p-6">
        <h2 className="text-lg font-semibold text-brand-ink">Aprovação</h2>
        {children}
      </section>
    )
}

export default function EtapaAprovacao({ embutida = false, aoMudar = null }) {
  const { vigente, aprovado, estado, acoes, carregando: cO, erro: eO } = useOrcamentos()
  const { temBaseline, baselineIntegra, motivoDe, recarregar: recarregarContrato, carregando: cC, erro: eC } = useContrato()


  if (cO || cC) return <Casca embutida={embutida}><p className="mt-2 text-sm text-brand-muted">Carregando…</p></Casca>
  if (eO || eC) return <Casca embutida={embutida}><p className="mt-2 text-sm text-red-600">{eO || eC}</p></Casca>
  if (!vigente) return <Casca embutida={embutida}><p className="mt-2 text-sm text-brand-muted">Nenhum orçamento para aprovar.</p></Casca>

  /** Aprovar muda também Baseline e Gate — os dois precisam recarregar. */
  const aprovar = async () => {
    if (estado === 'RASCUNHO') await acoes.emitir(vigente._id)
    await acoes.aprovar(vigente._id)
    recarregarContrato()
    aoMudar?.()
  }
  const rejeitar = async () => {
    await acoes.rejeitar(vigente._id, 'Recusado pelo cliente')
    aoMudar?.()
  }

  const passos = [
    ['Orçamento existe', true],
    ['Emitido ao cliente', ['EMITIDO', 'APROVADO'].includes(estado)],
    ['Aprovado', !!aprovado],
    ['Baseline gerada', temBaseline],
    ['Baseline íntegra', baselineIntegra === true],
  ]
  const ROTULO = { RASCUNHO: 'Rascunho', EMITIDO: 'Emitido ao cliente', APROVADO: 'Aprovado e congelado', REJEITADO: 'Rejeitado' }

  return (
    <Casca embutida={embutida}>
      {embutida ? (
        <p className="mt-1 text-sm text-brand-muted">
          Orçamento: <strong>{ROTULO[estado] ?? estado ?? '—'}</strong>
          {temBaseline && ` · Baseline ${baselineIntegra === true ? 'íntegra' : 'gerada'}`}
        </p>
      ) : (
        <ol className="mt-4 space-y-2">
          {passos.map(([rotulo, feito]) => (
            <li key={rotulo} className="flex items-center gap-3 rounded border border-brand-line bg-white px-4 py-2 text-sm">
              <span aria-hidden className={feito ? 'text-emerald-600' : 'text-slate-300'}>{feito ? '●' : '○'}</span>
              <span className={feito ? 'text-brand-ink' : 'text-brand-muted'}>{rotulo}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-4 flex flex-wrap items-start gap-3">
        {estado === 'RASCUNHO' && !embutida && (
          <BotaoAcao onAcao={() => acoes.emitir(vigente._id)}>Emitir ao cliente</BotaoAcao>
        )}
        {(estado === 'EMITIDO' || (embutida && estado === 'RASCUNHO')) && (
          <>
            <BotaoAcao onAcao={aprovar} confirmar="Aprovar congela o orçamento e gera a Baseline. Confirmar?">
              Aprovar e congelar
            </BotaoAcao>
            {estado === 'EMITIDO' && (
              <BotaoAcao variante="secundario" onAcao={rejeitar}>
                Rejeitar
              </BotaoAcao>
            )}
          </>
        )}
        {estado === 'APROVADO' && (
          <p className="text-sm text-emerald-700">
            Contrato fechado — o projeto está congelado.
          </p>
        )}
      </div>

      {motivoDe('engenharia') && (
        <p className="mt-4 text-xs text-brand-muted">
          Gate: <code className="font-mono">{motivoDe('engenharia')}</code>
        </p>
      )}
    </Casca>
  )
}
