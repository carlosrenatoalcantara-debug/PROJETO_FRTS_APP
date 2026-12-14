import { useCallback, useEffect, useMemo, useState } from 'react'
import { Save, RotateCcw, Loader2 } from 'lucide-react'
import { permissoesApi } from '../../services/gestaoApi'
import { LABEL_PERFIL, normalizarPerfil } from '../../utils/rbac'
import { ROTULO_NIVEL, blocosDaAba } from '../../utils/rbacBlocos'
import { recarregarPermissoes } from '../../hooks/usePermissao'

/**
 * PermissoesPorPessoa — 2026-12-01.
 *
 * Uma linha por PESSOA, uma coluna por BLOCO, em três abas (FV · EV · Sistema).
 * Cada pessoa parte do padrão do seu perfil; o que o administrador muda vira
 * ajuste dela (marcado com •). O Financeiro é um bloco só, mostrado em FV e EV.
 * Cada bloco só oferece os níveis que fazem sentido nele.
 */
const ABAS = [
  { id: 'fv', rotulo: 'FV' },
  { id: 'ev', rotulo: 'EV' },
  { id: 'sistema', rotulo: 'Sistema' },
]
const COR = {
  administrar: 'bg-emerald-50 text-emerald-800', aprovar: 'bg-blue-50 text-blue-800',
  editar: 'bg-amber-50 text-amber-800', visualizar: 'bg-brand-cream text-brand-ink', nenhum: 'bg-red-50 text-red-500',
}

const rotuloDoNivel = (bloco, nivel) => bloco.rotuloNivel?.[nivel] ?? ROTULO_NIVEL[nivel] ?? nivel

export default function PermissoesPorPessoa() {
  const [aba, setAba] = useState('fv')
  const [dados, setDados] = useState(null)
  const [rascunho, setRascunho] = useState({})       // id → efetivas em edição
  const [ocupado, setOcupado] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [erro, setErro] = useState(null)

  const carregar = useCallback(async () => {
    setErro(null)
    try {
      setDados(await permissoesApi.listar())
      setRascunho({})
    } catch (e) { setErro(e.message) }
  }, [])
  useEffect(() => { carregar() }, [carregar])

  const blocos = useMemo(() => (dados ? blocosDaAba(dados.blocos, aba) : []), [dados, aba])

  if (erro && !dados) return <p role="alert" className="text-sm text-red-700">{erro}</p>
  if (!dados) return <p className="text-sm text-brand-muted"><Loader2 size={14} className="inline animate-spin" /> Carregando…</p>

  const atual = (p) => rascunho[p._id] ?? p.efetivas
  const alterado = (p) => !!rascunho[p._id]
    && Object.keys(rascunho[p._id]).some((c) => rascunho[p._id][c] !== p.efetivas[c])

  function mudar(p, chave, nivel) {
    setRascunho((r) => ({ ...r, [p._id]: { ...atual(p), [chave]: nivel } }))
  }
  function padrao(p) {
    setRascunho((r) => ({ ...r, [p._id]: { ...p.padrao } }))
  }
  async function salvar(p) {
    setOcupado(p._id); setErro(null); setAviso(null)
    try {
      const r = await permissoesApi.salvar(p._id, atual(p))
      const n = Object.keys(r.alteracoes ?? {}).length
      setAviso(`${p.nome}: ${n} alteração(ões) salva(s) e auditada(s).`)
      await carregar()
      recarregarPermissoes()
    } catch (e) { setErro(`${p.nome}: ${e.message}`) } finally { setOcupado(null) }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-brand-muted">
        Cada pessoa começa com o padrão do perfil; o que você muda vale só para ela (marcado com •).
        Conceder um nível inclui os anteriores. <strong>Financeiro</strong> é um só para FV e EV.
      </p>

      <div className="flex gap-1 border-b border-brand-line" role="tablist">
        {ABAS.map((a) => (
          <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} onClick={() => setAba(a.id)}
            className={`px-3 py-1.5 text-sm font-medium border-b-2 ${aba === a.id
              ? 'text-indigo-600 border-indigo-600' : 'text-brand-muted border-transparent hover:text-brand-ink'}`}>
            {a.rotulo}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs" data-testid="matriz-permissoes">
          <thead>
            <tr className="text-brand-muted border-b border-brand-line align-bottom">
              <th className="text-left py-1.5 pr-2">Pessoa</th>
              {blocos.map((b) => (
                <th key={b.chave} className={`py-1.5 px-1 text-left font-medium ${b.chave === 'financeiro' ? 'text-indigo-700' : ''}`}>
                  {b.rotulo}
                  {b.emBreve && <span className="ml-1 rounded bg-brand-subtle px-1 text-[10px] font-normal">em breve</span>}
                  {b.chave === 'financeiro' && <span className="block text-[10px] font-normal text-brand-muted">FV e EV</span>}
                </th>
              ))}
              <th className="py-1.5 px-1" />
            </tr>
          </thead>
          <tbody>
            {dados.pessoas.map((p) => {
              const ef = atual(p)
              return (
                <tr key={p._id} className={`border-b border-slate-50 ${p.ativo ? '' : 'opacity-50'}`}>
                  <td className="py-1.5 pr-2 whitespace-nowrap">
                    <span className="font-medium text-brand-ink">{p.nome}</span>
                    <span className="block text-[10px] text-brand-muted">
                      {LABEL_PERFIL[normalizarPerfil(p.perfil)] ?? p.perfil}{p.ativo ? '' : ' · inativo'}
                    </span>
                  </td>
                  {blocos.map((b) => {
                    const n = ef[b.chave] ?? 'nenhum'
                    const ajuste = n !== p.padrao[b.chave]
                    return (
                      <td key={b.chave} className="py-1 px-1">
                        <label className="flex items-center gap-0.5">
                          <span className="sr-only">{`${p.nome} — ${b.rotulo}`}</span>
                          <select value={n} onChange={(e) => mudar(p, b.chave, e.target.value)}
                            title={ajuste ? `Ajuste desta pessoa (padrão do perfil: ${rotuloDoNivel(b, p.padrao[b.chave])})` : 'Padrão do perfil'}
                            className={`rounded border px-1 py-0.5 text-[11px] ${COR[n]} ${ajuste ? 'border-indigo-400' : 'border-brand-line'}`}>
                            {b.niveis.map((nv) => <option key={nv} value={nv}>{rotuloDoNivel(b, nv)}</option>)}
                          </select>
                          {ajuste && <span className="text-indigo-600" aria-label="ajuste">•</span>}
                        </label>
                      </td>
                    )
                  })}
                  <td className="py-1 px-1 whitespace-nowrap">
                    <button type="button" onClick={() => salvar(p)} disabled={!alterado(p) || ocupado === p._id}
                      className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-0.5 text-[11px] text-white disabled:opacity-30">
                      <Save size={12} /> Salvar
                    </button>
                    <button type="button" onClick={() => padrao(p)} title="Voltar ao padrão do perfil"
                      className="ml-1 inline-flex items-center gap-1 text-[11px] text-brand-muted hover:text-brand-ink">
                      <RotateCcw size={12} /> Padrão
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {aviso && <p className="text-xs text-emerald-700">{aviso}</p>}
      {erro && <p role="alert" className="text-xs text-red-700">{erro}</p>}
    </div>
  )
}
