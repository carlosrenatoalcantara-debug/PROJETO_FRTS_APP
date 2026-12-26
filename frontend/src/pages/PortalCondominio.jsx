import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, LogOut } from 'lucide-react'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import { mesBr, numero, reais } from '../components/charge/formato'
import { portalApi } from '../services/chargePortalApi'

const Marca = () => <span className="text-lg font-bold text-primary-700">Forte Charge</span>
const Caixa = ({ titulo, children }) => (
  <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
    <div className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-white p-6">
      <Marca /><h1 className="text-xl font-semibold text-slate-900">{titulo}</h1>{children}
    </div>
  </main>
)
const Erro = ({ children }) => (children ? <p role="alert" className="text-sm text-red-600">{children}</p> : null)

/** Primeiro acesso ou senha nova. O código vem depois do # e sai do endereço ao abrir. */
export function PortalSenha() {
  const navigate = useNavigate()
  const [token] = useState(() => window.location.hash.slice(1))
  const [senha, setSenha] = useState('')
  const [repete, setRepete] = useState('')
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => { if (token) navigate('/condominio/senha', { replace: true }) }, [token, navigate])

  async function salvar(e) {
    e.preventDefault(); setErro('')
    if (senha !== repete) { setErro('As senhas não são iguais.'); return }
    setOcupado(true)
    try { await portalApi.definirSenha(token, senha); portalApi.sair(); setFeito(true) } catch (err) { setErro(err.message) } finally { setOcupado(false) }
  }
  if (feito) return <Caixa titulo="Senha criada"><p className="text-sm text-slate-600">Entre com o seu e-mail e a senha nova.</p><Link className="text-sm font-medium text-primary-700 hover:underline" to="/condominio">Ir para a entrada</Link></Caixa>
  if (!token) return <Caixa titulo="Link incompleto"><p className="text-sm text-slate-600">Abra o link recebido por inteiro ou peça um novo à Forte Solar.</p></Caixa>
  return (
    <Caixa titulo="Crie sua senha">
      <form onSubmit={salvar} className="space-y-4">
        <Input rotulo="Senha" aria-label="Senha" type="password" autoComplete="new-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
        <p className="text-sm text-slate-600">Pelo menos 12 caracteres, com letra maiúscula, minúscula, número e símbolo.</p>
        <Input rotulo="Repita a senha" aria-label="Repita a senha" type="password" autoComplete="new-password" required value={repete} onChange={(e) => setRepete(e.target.value)} />
        <Erro>{erro}</Erro>
        <Button type="submit" carregando={ocupado} disabled={ocupado}>Criar senha</Button>
      </form>
    </Caixa>
  )
}

function Entrada({ aviso, onEntrou }) {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState(aviso)
  const [ocupado, setOcupado] = useState(false)
  async function entrar(e) {
    e.preventDefault(); setErro(''); setOcupado(true)
    try { await portalApi.entrar(email, senha); onEntrou() } catch (err) { setErro(err.message); setOcupado(false) }
  }
  return (
    <Caixa titulo="Relatórios do condomínio">
      <form onSubmit={entrar} className="space-y-4">
        <Input rotulo="E-mail" aria-label="E-mail" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input rotulo="Senha" aria-label="Senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
        <Erro>{erro}</Erro>
        <Button type="submit" carregando={ocupado} disabled={ocupado}>Entrar</Button>
      </form>
      <p className="text-sm text-slate-600">Esqueceu a senha? Peça um novo link à Forte Solar.</p>
    </Caixa>
  )
}

function Relatorio({ r, onErro }) {
  const [ocupado, setOcupado] = useState(false)
  async function baixar() {
    onErro(''); setOcupado(true)
    try { await portalApi.baixar(r._id) } catch (e) { onErro(e.message, e.codigo) } finally { setOcupado(false) }
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-4 first:border-t-0">
      <div>
        <p className="text-sm font-medium text-slate-700">{mesBr(r.mes)}{r.revisao > 1 ? ', corrigido' : ''}</p>
        <p className="text-xl font-semibold tabular-nums text-slate-900">{reais(r.restituicao)}</p>
        <p className="text-sm text-slate-600">{numero(r.kwh, 3)} kWh × R$ {numero(r.valor_kwh, 6)}</p>
        <p className="text-sm text-slate-600">{r.pago_em ? `Pago em ${r.pago_em.split('-').reverse().join('/')}` : 'Pagamento ainda não registrado'}</p>
      </div>
      <Button variante="secundario" icone={Download} carregando={ocupado} disabled={ocupado} aria-label={`Baixar relatório de ${mesBr(r.mes)}`} onClick={baixar}>Baixar relatório</Button>
    </li>
  )
}

export default function PortalCondominio() {
  const [dentro, setDentro] = useState(portalApi.temSessao)
  const [d, setD] = useState(null)
  const [erro, setErro] = useState('')
  const sair = useCallback((aviso = '') => { portalApi.sair(); setD(null); setErro(aviso); setDentro(false) }, [])
  const falhou = useCallback((mensagem, codigo) => (codigo === 'SESSAO' ? sair(mensagem) : setErro(mensagem)), [sair])
  useEffect(() => {
    if (!dentro) return undefined
    let vivo = true
    portalApi.relatorios().then((x) => { if (vivo) { setErro(''); setD(x) } }).catch((e) => { if (vivo) falhou(e.message, e.codigo) })
    return () => { vivo = false }
  }, [dentro, falhou])

  if (!dentro) return <Entrada aviso={erro} onEntrou={() => { setErro(''); setDentro(true) }} />
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3"><Marca /><Button variante="fantasma" icone={LogOut} onClick={() => sair()}>Sair</Button></div>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 p-4">
        <Erro>{erro}</Erro>
        {!d && !erro && <p className="text-sm text-slate-600">Carregando…</p>}
        {d?.locais.map((l) => {
          const itens = d.itens.filter((i) => i.local_id === l._id)
          return (
            <section key={l._id} className="rounded-xl border border-slate-200 bg-white px-5 py-4">
              <h1 className="text-lg font-semibold text-slate-900">{l.nome}</h1>
              <p className="text-sm text-slate-600">Energia das recargas a restituir ao condomínio</p>
              {itens.length ? <ul className="mt-2">{itens.map((r) => <Relatorio key={r._id} r={r} onErro={falhou} />)}</ul> : <p className="mt-4 text-sm text-slate-600">Ainda não há mês fechado. O relatório aparece aqui após o fechamento.</p>}
            </section>
          )
        })}
      </main>
    </div>
  )
}
