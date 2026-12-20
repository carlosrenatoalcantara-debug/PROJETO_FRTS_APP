/**
 * NotificacoesConfig.jsx — quem recebe no sino o aviso "cliente abriu a proposta".
 * Padrão: o vendedor do projeto (dono). Sem vendedor com login, avisa quem enviou o
 * link; sem esse, os administradores. Só no sistema (sem e-mail).
 */
import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../ui/Card'
import Button from '../ui/Button'
import { buscarConfigNotificacoes, salvarConfigNotificacoes } from '../../services/notificacoesApi'
import { usuariosApi } from '../../services/gestaoApi'

export const MODOS = [
  { chave: 'vendedor', rotulo: 'Vendedor do projeto (padrão)', ajuda: 'Sem vendedor com login, avisa quem enviou o link; sem esse, os administradores.' },
  { chave: 'administradores', rotulo: 'Administradores', ajuda: 'Todos os administradores ativos.' },
  { chave: 'usuarios', rotulo: 'Pessoas escolhidas', ajuda: 'Só as pessoas marcadas abaixo.' },
]

export default function NotificacoesConfig() {
  const [cfg, setCfg] = useState(null)
  const [pessoas, setPessoas] = useState(null)
  const [erroPessoas, setErroPessoas] = useState(null)
  const [erro, setErro] = useState(null)
  const [salvo, setSalvo] = useState(false)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    buscarConfigNotificacoes().then(setCfg).catch((e) => setErro(e.message))
    usuariosApi.listar()
      .then((us) => setPessoas((us || []).filter((u) => u?.ativo !== false)))
      .catch(() => setErroPessoas('Lista de pessoas indisponível para o seu perfil.'))
  }, [])

  const mudar = (parcial) => { setCfg((c) => ({ ...c, ...parcial })); setSalvo(false) }
  const alternar = (id) => mudar({ usuarios: cfg.usuarios.includes(id) ? cfg.usuarios.filter((x) => x !== id) : [...cfg.usuarios, id] })
  const faltaPessoa = cfg?.ativo && cfg?.modo === 'usuarios' && cfg.usuarios.length === 0

  async function salvar() {
    setSalvando(true); setErro(null)
    try {
      await salvarConfigNotificacoes({ ativo: cfg.ativo, modo: cfg.modo, usuarios: cfg.modo === 'usuarios' ? cfg.usuarios : [] })
      setSalvo(true)
    } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }

  return (
    <Card>
      <CardHeader><h3 className="font-semibold text-slate-900">Aviso: cliente abriu a proposta</h3></CardHeader>
      <CardBody>
        <p className="mb-3 text-xs text-slate-500">
          Quando o cliente abre o link da proposta, o sino avisa. No máximo um aviso a cada 30 min por link.
          Quem é da empresa e abre o link logado não gera aviso.
        </p>
        {!cfg ? <p className="text-sm text-slate-500">{erro ?? 'Carregando…'}</p> : (
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={cfg.ativo} onChange={(e) => mudar({ ativo: e.target.checked })} />
              Avisar quando o cliente abrir a proposta
            </label>

            <fieldset disabled={!cfg.ativo} className="space-y-2 disabled:opacity-50">
              <legend className="mb-1 text-sm font-medium text-slate-700">Quem recebe</legend>
              {MODOS.map((m) => (
                <label key={m.chave} className="flex items-start gap-2 text-sm">
                  <input type="radio" name="modo-aviso" className="mt-1" checked={cfg.modo === m.chave} onChange={() => mudar({ modo: m.chave })} />
                  <span><span className="text-slate-800">{m.rotulo}</span><span className="block text-xs text-slate-500">{m.ajuda}</span></span>
                </label>
              ))}

              {cfg.modo === 'usuarios' && (
                <div className="ml-6 max-h-56 overflow-auto rounded-lg border border-slate-200 p-2" data-testid="lista-pessoas">
                  {erroPessoas ? <p className="text-xs text-red-600">{erroPessoas}</p>
                    : !pessoas ? <p className="text-xs text-slate-500">Carregando…</p>
                    : pessoas.map((u) => (
                      <label key={u._id} className="flex items-center gap-2 py-0.5 text-sm">
                        <input type="checkbox" checked={cfg.usuarios.includes(String(u._id))} onChange={() => alternar(String(u._id))} />
                        <span className="truncate">{u.nome || u.email}</span>
                        <span className="text-xs text-slate-400">{u.perfil}</span>
                      </label>
                    ))}
                </div>
              )}
            </fieldset>

            {faltaPessoa && <p className="text-xs text-red-600">Escolha ao menos uma pessoa.</p>}
            <div className="flex items-center gap-3">
              <Button onClick={salvar} disabled={salvando || faltaPessoa}><Save size={14} /> {salvando ? 'Salvando…' : 'Salvar'}</Button>
              {salvo && <span className="text-sm text-emerald-700" role="status">Salvo.</span>}
              {erro && <span className="text-sm text-red-600" role="alert">{erro}</span>}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
