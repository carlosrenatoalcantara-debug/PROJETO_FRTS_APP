import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useProjeto } from '../../providers/ProjetoProvider'
import { listarOpcoes, criarOpcao } from '../../api/agregadosFvApi'
import { excluirProjeto } from '../../../services/projetosFvLifecycleApi'
import KitDaOpcao from '../../componentes/KitDaOpcao'
import { EVENTO_OPCOES } from '../../eventosAceite'

/**
 * OpcoesDoOrcamento — "Equipamentos" como acordeão de opções (2026-12-01).
 *
 * Cada opção é um cartão: fechado, mostra o resumo do kit (kWp do kit,
 * geração, atendimento da necessidade, preço); aberto, mostra o formulário da
 * opção — topologia, inversor, módulos, estrutura, MPPT e preço, até "Salvar
 * orçamento".
 *
 * Cada opção é um projeto próprio (FV-DOM-032). Abrir OUTRA opção leva à
 * página de Orçamento dela, que tem a mesma necessidade no topo — a troca é
 * só do kit. Uma opção aberta por vez.
 *
 * `formulario` é o corpo da opção aberta (a desta página).
 */
export default function OpcoesDoOrcamento({ formulario }) {
  const { projetoId, projeto } = useProjeto()
  const navegar = useNavigate()

  const [opcoes, setOpcoes] = useState(null)
  const [aberta, setAberta] = useState(true)
  const [criando, setCriando] = useState(false)
  const [excluindo, setExcluindo] = useState(null) // { id, rotulo, ocupado }
  const [erro, setErro] = useState(null)
  const [versao, setVersao] = useState(0)

  // Relê ao salvar o kit (o projeto muda) e ao salvar o orçamento (evento).
  useEffect(() => {
    const reler = () => setVersao((v) => v + 1)
    window.addEventListener(EVENTO_OPCOES, reler)
    return () => window.removeEventListener(EVENTO_OPCOES, reler)
  }, [])
  useEffect(() => {
    if (!projetoId) return undefined
    let vivo = true
    listarOpcoes(projetoId)
      .then((g) => vivo && setOpcoes(g?.opcoes ?? []))
      .catch(() => vivo && setOpcoes([]))
    return () => { vivo = false }
  }, [projetoId, projeto?.updatedAt, versao])

  async function novaOpcao() {
    setCriando(true); setErro(null)
    try {
      // O servidor herda cadastro e necessidade (dimensionamento + cotação).
      const r = await criarOpcao(projetoId)
      const novoId = r?.item?._id
      if (!novoId) throw new Error('A opção não foi criada.')
      navegar(`/fv/projetos/${novoId}/orcamentos`)
    } catch (e) {
      setErro(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setCriando(false)
    }
  }

  async function excluirOpcao(id) {
    setExcluindo((x) => ({ ...x, ocupado: true })); setErro(null)
    try {
      await excluirProjeto(id)
      const restantes = (opcoes ?? []).filter((o) => String(o._id) !== String(id))
      setOpcoes(restantes)
      setExcluindo(null)
      if (String(id) === String(projetoId) && restantes[0]) navegar(`/fv/projetos/${restantes[0]._id}/orcamentos`)
    } catch (e) {
      setErro(e.message)
      setExcluindo(null)
    }
  }

  // Sem grupo ainda: a opção única é este projeto.
  const lista = opcoes && opcoes.length > 0
    ? opcoes
    : [{ _id: projetoId, opcao_rotulo: 'Opção 01', semGrupo: true }]

  return (
    <section className="mx-auto max-w-[96rem] p-6">
      <h2 className="text-lg font-semibold text-slate-900">Equipamentos</h2>
      <p className="mt-1 text-sm text-slate-500">
        Uma opção por kit. Abra a opção para escolher topologia, inversor, módulos,
        estrutura e preço; fechada, ela mostra o resumo.
      </p>

      <ul className="mt-4 space-y-3" data-testid="opcoes-do-orcamento">
        {lista.map((o) => {
          const atual = String(o._id) === String(projetoId)
          const expandida = atual && aberta
          const rotulo = o.opcao_rotulo ?? o.nome
          const alternar = () => (atual ? setAberta((a) => !a) : navegar(`/fv/projetos/${o._id}/orcamentos`))
          return (
            <li key={o._id}
              className={`rounded border bg-white ${atual ? 'border-slate-900' : 'border-slate-200'}`}>
              <div className="flex items-start gap-3 p-4">
                <button type="button" onClick={alternar} aria-expanded={expandida}
                  aria-label={`${expandida ? 'Fechar' : 'Abrir'} ${rotulo}`}
                  className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-300 text-slate-700 hover:bg-slate-50">
                  <span aria-hidden className={`inline-block transition-transform ${expandida ? 'rotate-180' : ''}`}>▾</span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <button type="button" onClick={alternar} className="text-left font-medium text-slate-900 hover:underline">
                      {rotulo}
                      {atual && <span className="ml-1 text-xs font-normal text-slate-500">(em edição)</span>}
                      {o.proposta_aceite?.aceita && (
                        <span className="ml-2 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white">aceita</span>
                      )}
                    </button>
                    {lista.length > 1 && !o.proposta_aceite?.aceita && (
                      <button type="button" onClick={() => setExcluindo({ id: o._id, rotulo })}
                        className="shrink-0 text-xs text-red-700 underline hover:text-red-900">
                        excluir
                      </button>
                    )}
                  </div>
                  {o.semGrupo
                    ? (!expandida && <p className="mt-1 text-xs text-slate-500">Abra para montar o kit.</p>)
                    : <KitDaOpcao opcao={o} className="mt-1" />}
                </div>
              </div>
              {expandida && (
                <div className="border-t border-slate-200 px-4 pb-4" data-testid="formulario-da-opcao">
                  {formulario}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {excluindo && (
        <div role="alertdialog" aria-label="Confirmar exclusão da opção"
          className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
          <p>
            Excluir a <strong>{excluindo.rotulo}</strong> da proposta? Ela sai da lista e não vai ao cliente;
            o orçamento dela fica no histórico e pode ser restaurado pela lixeira de projetos.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => excluirOpcao(excluindo.id)} disabled={excluindo.ocupado}
              className="rounded bg-red-700 px-3 py-1 text-white hover:bg-red-800 disabled:opacity-60">
              {excluindo.ocupado ? 'Excluindo…' : 'Excluir opção'}
            </button>
            <button type="button" onClick={() => setExcluindo(null)} disabled={excluindo.ocupado}
              className="rounded border border-slate-300 bg-white px-3 py-1 text-slate-800 hover:bg-slate-50">
              Cancelar
            </button>
          </div>
        </div>
      )}
      {erro && <p role="alert" className="mt-2 text-sm text-red-600">{erro}</p>}

      <div className="mt-4">
        <button type="button" onClick={novaOpcao} disabled={criando}
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50 disabled:text-slate-400">
          {criando ? 'Criando…' : '+ Nova opção'}
        </button>
        {projeto?.recursos?.resposta_kit === true && (
          <button type="button" onClick={() => document.getElementById('cotar-kit')?.scrollIntoView({ behavior: 'smooth' })}
            className="ml-2 rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50">
            Pedir mais propostas
          </button>
        )}
        <p className="mt-1 text-xs text-slate-500">
          Outro kit para o mesmo cliente: a necessidade vem junto; você escolhe os equipamentos e o preço.
        </p>
      </div>
    </section>
  )
}
