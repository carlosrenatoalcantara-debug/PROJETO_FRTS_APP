import { Link, useLocation } from 'react-router-dom'

/**
 * 2026-12-22: endereço que não casa com nenhuma rota. Antes o Outlet do
 * Layout ficava vazio e a tela abria em branco.
 */
export default function NaoEncontrada() {
  const { pathname } = useLocation()
  return (
    <section className="max-w-lg mx-auto mt-12 text-center">
      <h1 className="text-xl font-semibold text-slate-800">Página não encontrada</h1>
      <p className="mt-2 text-sm text-slate-500">
        O endereço <code className="text-slate-700">{pathname}</code> não existe.
      </p>
      <Link
        to="/"
        className="inline-block mt-6 px-4 py-2 rounded-md bg-primary-500 text-white text-sm font-medium hover:bg-primary-600"
      >
        Voltar ao início
      </Link>
    </section>
  )
}
