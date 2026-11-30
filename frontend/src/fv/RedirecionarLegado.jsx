import { Navigate, useLocation, useParams } from 'react-router-dom'

/**
 * RedirecionarLegado — 2026-11-30.
 *
 * As telas clássicas de projeto FV (wizard `/projetos-fv/novo?id=` e detalhes
 * `/projetos-fv/:id`) ainda eram alcançáveis por links salvos, pelo retorno do
 * login e por botões das telas antigas ("Completar dados", "Editar",
 * "Ampliar"). Lá roda o motor antigo sobre dados novos (ex.: CC/CA 4,12×
 * "crítico" em microinversor). Todo projeto agora abre no fluxo canônico.
 *
 * Saída de emergência: `?legado=1` abre a tela antiga como antes.
 */
export const destinoCanonico = (id) => (id ? `/fv/projetos/${id}` : '/fv/projetos')

const querLegado = (search) => new URLSearchParams(search).get('legado') === '1'

/** Envolve a tela antiga: sem `?legado=1`, redireciona ao fluxo canônico. */
export function OuLegado({ children, deId = 'param' }) {
  const { id: param } = useParams()
  const { search } = useLocation()
  if (querLegado(search)) return children
  const id = deId === 'query' ? new URLSearchParams(search).get('id') : param
  return <Navigate to={destinoCanonico(id)} replace />
}
