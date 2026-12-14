import { useParams } from 'react-router-dom'
import { useFases } from '../../providers/FasesProvider'
import MemorialCalculo from '../../componentes/MemorialCalculo'
import ListaMaterial from '../../componentes/ListaMaterial'

/**
 * EtapaEngenharia — fase paralela — FV-API-001.
 *
 * A LIBERAÇÃO vem do Gate (informação real do domínio). A CONCLUSÃO chega
 * `null`: não existe agregado que a registre (FV-DOM-006). Exibir "pendente"
 * afirmaria algo que ninguém sabe — a tela diz que não é rastreável.
 */
export default function EtapaEngenharia() {
  const { id } = useParams()
  const { lista, carregando, erro } = useFases()
  const fase = lista.find((f) => f.chave === 'engenharia')

  if (carregando) return <p className="p-6 text-sm text-brand-muted">Carregando…</p>
  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!fase) return <p className="p-6 text-sm text-brand-muted">Fase não disponível.</p>

  return (
    <section className="mx-auto max-w-6xl p-6">
      <h2 className="text-lg font-semibold text-brand-ink">Engenharia</h2>

      <div className={`mt-4 rounded border p-4 text-sm ${
        fase.liberada ? 'border-emerald-200 bg-emerald-50' : 'border-brand-line bg-white'}`}>
        <p className={fase.liberada ? 'font-medium text-emerald-800' : 'font-medium text-brand-ink'}>
          {fase.liberada ? 'Liberada pelo Gate' : 'Bloqueada pelo Gate'}
        </p>
        {fase.motivo_bloqueio && (
          <p className="mt-1 text-xs text-brand-muted">
            Motivo: <code className="font-mono">{fase.motivo_bloqueio}</code>
          </p>
        )}
        <p className="mt-2 text-xs text-brand-muted">Fase paralela — corre junto com a outra.</p>
      </div>

      <p className="mt-4 rounded border border-brand-line bg-brand-cream p-3 text-xs text-brand-muted">
        Conclusão não rastreável: nenhum agregado registra o encerramento desta
        fase. Previsto para {fase.sprint_responsavel}.
      </p>

      <MemorialCalculo projetoId={id} />
      <ListaMaterial projetoId={id} />
    </section>
  )
}
