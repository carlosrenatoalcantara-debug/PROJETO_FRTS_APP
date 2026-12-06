import { useState, useCallback, useEffect } from 'react'
import { Node, Edge } from 'reactflow'

interface HistoricoSnapshot {
  timestamp: number
  nodes: Node[]
  edges: Edge[]
  description: string
}

interface UseHistorioDiagrama {
  historia: HistoricoSnapshot[]
  posicaoAtual: number
  podeDesfazer: boolean
  podeRefazer: boolean
  desfazer: () => void
  refazer: () => void
  adicionar: (nodes: Node[], edges: Edge[], description: string) => void
  limpar: () => void
  snapshotAtual: HistoricoSnapshot | null
  obterSnapshotAtual: () => HistoricoSnapshot | null
}

const STORAGE_KEY_PREFIX = 'diagrama_historico_'
const MAX_SNAPSHOTS = 20

/**
 * Hook customizado para gerenciar histórico de diagramas (Undo/Redo)
 * Persiste em localStorage automaticamente
 *
 * @param projetoId - ID único do projeto (usado como chave no localStorage)
 * @returns Interface de controle do histórico
 */
export function useHistorioDiagrama(projetoId: string): UseHistorioDiagrama {
  // História e posição num estado SÓ, sempre atualizado por função: antes cada
  // chamada lia a história da última renderização, e duas ações seguidas (ou um
  // `desfazer` logo após `adicionar`) perdiam a primeira.
  const [estado, setEstado] = useState<{ historia: HistoricoSnapshot[]; posicao: number }>(() => {
    try {
      const salvo = localStorage.getItem(`${STORAGE_KEY_PREFIX}${projetoId}`)
      const parsed = salvo ? JSON.parse(salvo) : []
      return Array.isArray(parsed) ? { historia: parsed, posicao: parsed.length - 1 } : { historia: [], posicao: -1 }
    } catch (err) {
      console.error('❌ Erro ao carregar histórico:', err)
      return { historia: [], posicao: -1 }
    }
  })
  const { historia, posicao: posicaoAtual } = estado

  // Troca de projeto: recarrega a história dele.
  useEffect(() => {
    try {
      const salvo = localStorage.getItem(`${STORAGE_KEY_PREFIX}${projetoId}`)
      const parsed = salvo ? JSON.parse(salvo) : []
      setEstado(Array.isArray(parsed) ? { historia: parsed, posicao: parsed.length - 1 } : { historia: [], posicao: -1 })
    } catch {
      setEstado({ historia: [], posicao: -1 })
    }
  }, [projetoId])

  // Salva histórico em localStorage sempre que muda
  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY_PREFIX}${projetoId}`, JSON.stringify(historia))
  }, [historia, projetoId])

  const adicionar = useCallback((nodes: Node[], edges: Edge[], description: string) => {
    // Deep copy: o snapshot não pode mudar quando o diagrama mudar.
    const novoSnapshot: HistoricoSnapshot = {
      timestamp: Date.now(),
      nodes: JSON.parse(JSON.stringify(nodes)),
      edges: JSON.parse(JSON.stringify(edges)),
      description
    }
    setEstado(({ historia: h, posicao }) => {
      // Descarta o "futuro" se o usuário estava no meio da história; limita a 20.
      const nova = [...h.slice(0, posicao + 1), novoSnapshot].slice(-MAX_SNAPSHOTS)
      return { historia: nova, posicao: nova.length - 1 }
    })
  }, [])

  const desfazer = useCallback(() => {
    setEstado((e) => (e.posicao > 0 ? { ...e, posicao: e.posicao - 1 } : e))
  }, [])

  const refazer = useCallback(() => {
    setEstado((e) => (e.posicao < e.historia.length - 1 ? { ...e, posicao: e.posicao + 1 } : e))
  }, [])

  const limpar = useCallback(() => {
    setEstado({ historia: [], posicao: -1 })
    localStorage.removeItem(`${STORAGE_KEY_PREFIX}${projetoId}`)
  }, [projetoId])

  const snapshotAtual = posicaoAtual >= 0 ? historia[posicaoAtual] ?? null : null
  const obterSnapshotAtual = useCallback(() => snapshotAtual, [snapshotAtual])

  return {
    historia,
    posicaoAtual,
    // Cada snapshot é um ESTADO do diagrama; desfazer volta ao anterior, então
    // só há o que desfazer a partir do segundo snapshot.
    podeDesfazer: posicaoAtual > 0,
    podeRefazer: posicaoAtual < historia.length - 1,
    desfazer,
    refazer,
    adicionar,
    limpar,
    snapshotAtual,
    obterSnapshotAtual
  }
}
