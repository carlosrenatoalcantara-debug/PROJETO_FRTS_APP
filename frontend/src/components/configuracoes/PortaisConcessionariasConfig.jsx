/**
 * PortaisConcessionariasConfig.jsx — conta da Forte Solar no portal de cada concessionária.
 * Guarda SÓ o e-mail de acesso. A senha nunca entra no sistema (quem loga é o operador).
 * A folha de homologação usa este e-mail como 2ª tentativa do e-mail do solicitante.
 */
import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import Card, { CardHeader, CardBody } from '../ui/Card'
import Button from '../ui/Button'
import { buscarPortaisConcessionarias, salvarPortaisConcessionarias } from '../../services/textosPropostaApi'

export const CONCESSIONARIAS = [
  { chave: 'cosern', nome: 'Cosern' },
  { chave: 'celpe', nome: 'Celpe' },
  { chave: 'enel_ce', nome: 'Enel CE' },
]
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function PortaisConcessionariasConfig() {
  const [emails, setEmails] = useState(null)
  const [erro, setErro] = useState(null)
  const [salvo, setSalvo] = useState(false)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    buscarPortaisConcessionarias()
      .then((g) => setEmails(Object.fromEntries(CONCESSIONARIAS.map((c) => [c.chave, g[c.chave]?.email ?? '']))))
      .catch((e) => setErro(e.message))
  }, [])

  const invalido = (v) => v.trim() !== '' && !EMAIL.test(v.trim())
  const temInvalido = emails && Object.values(emails).some(invalido)

  async function salvar() {
    setSalvando(true); setErro(null)
    try {
      await salvarPortaisConcessionarias(Object.fromEntries(CONCESSIONARIAS.map((c) => [c.chave, { email: emails[c.chave].trim() }])))
      setSalvo(true)
    } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }

  return (
    <Card>
      <CardHeader><h3 className="font-semibold text-slate-900">Contas nos portais das concessionárias</h3></CardHeader>
      <CardBody>
        <p className="mb-3 text-xs text-slate-500">
          E-mail de acesso da Forte Solar em cada portal. Usado na homologação quando o e-mail do cliente não passa.
          A senha não é guardada aqui.
        </p>
        {!emails ? <p className="text-sm text-slate-500">{erro ?? 'Carregando…'}</p> : (
          <div className="space-y-3">
            {CONCESSIONARIAS.map((c) => (
              <div key={c.chave}>
                <label htmlFor={`portal-${c.chave}`} className="mb-1 block text-sm font-medium text-slate-700">{c.nome}</label>
                <input id={`portal-${c.chave}`} type="email" autoComplete="off"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={emails[c.chave]} onChange={(e) => { setEmails((a) => ({ ...a, [c.chave]: e.target.value })); setSalvo(false) }} />
                {invalido(emails[c.chave]) && <p className="mt-1 text-xs text-red-600">E-mail inválido.</p>}
              </div>
            ))}
            <div className="flex items-center gap-3">
              <Button onClick={salvar} disabled={salvando || temInvalido}><Save size={14} /> {salvando ? 'Salvando…' : 'Salvar'}</Button>
              {salvo && <span className="text-sm text-emerald-700" role="status">Salvo.</span>}
              {erro && <span className="text-sm text-red-600" role="alert">{erro}</span>}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
