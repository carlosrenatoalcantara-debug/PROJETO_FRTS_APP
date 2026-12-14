import { useEffect, useState } from 'react'
import { obterPastaClienteHomologacao, registrarPastaClienteHomologacao } from '../api/agregadosFvApi'
import { criarCaminho, pastasSuportadas } from '../utils/pastaClienteOneDrive'
import EnviarDocumentos from './EnviarDocumentos'

/**
 * Pasta do cliente no OneDrive: o sistema mostra o caminho pronto, o operador
 * escolhe a pasta "3 - Projetos" uma vez e confirma. Só cria o que não existe;
 * nunca apaga nem sobrescreve. Precisa de Chrome/Edge (API de pastas do navegador).
 */
const suportado = pastasSuportadas()

export default function PastaClienteOneDrive({ projetoId }) {
  const [plano, setPlano] = useState(null)
  const [msg, setMsg] = useState(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    let vivo = true
    obterPastaClienteHomologacao(projetoId).then((p) => vivo && setPlano(p)).catch((e) => vivo && setMsg(e.message))
    return () => { vivo = false }
  }, [projetoId])

  if (!plano) return msg ? <p className="mt-3 text-xs text-red-700" role="alert">{msg}</p> : null
  if (!plano.ok) {
    return (
      <p className="mt-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" role="status">
        Pasta do cliente: faltam {plano.faltando.map((f) => (f === 'cpf_cnpj' ? 'CPF/CNPJ' : f)).join(' e ')}.
      </p>
    )
  }
  const base = plano.gravado || plano.caminho_projeto
  const caminho = plano.caminho_solicitacao ? plano.caminho_solicitacao.replace(plano.caminho_projeto, base) : `${base}/${plano.concessionaria}`
  const partes = caminho.split('/')

  async function confirmar() {
    setOcupado(true)
    try {
      const raiz = await window.showDirectoryPicker({ id: 'fs-projetos', mode: 'readwrite' })
      await criarCaminho(raiz, partes)
      let extra = ''
      if (!plano.gravado) {
        try { const g = await registrarPastaClienteHomologacao(projetoId); setPlano((p) => ({ ...p, gravado: g.gravado })); extra = ' Caminho gravado no projeto.' } catch (e) { extra = ` Caminho não gravado no projeto: ${e.message}` }
      }
      setMsg(`Pastas criadas (ou já existiam) dentro de "${raiz.name}".${extra}`)
    } catch (e) {
      setMsg(e?.name === 'AbortError' ? null : `Não foi possível criar: ${e.message}`)
    } finally { setOcupado(false) }
  }

  return (
    <div className="mt-3 rounded border border-brand-line bg-brand-cream px-3 py-2 text-sm" aria-label="Pasta do cliente no OneDrive">
      <span className="text-[11px] uppercase tracking-wide text-brand-muted">Pasta do projeto no OneDrive (dentro de “3 - Projetos”)</span>
      <p className="break-all font-mono text-[13px] text-brand-ink">{partes.join(' › ')}</p>
      <p className="text-xs text-brand-muted">{plano.gravado ? 'Caminho gravado no projeto.' : 'Ainda não criada: o caminho é gravado no projeto ao criar.'}</p>
      {!plano.solicitacao && <p className="text-xs text-amber-800">Sem nº de protocolo: cria só até a concessionária.</p>}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {suportado ? (
          <button type="button" disabled={ocupado} onClick={confirmar}
            className="rounded bg-orange-700 px-3 py-1 text-sm font-medium text-white hover:bg-orange-800 disabled:opacity-50">
            Criar pastas
          </button>
        ) : <span className="text-xs text-brand-muted">Abra no Chrome ou no Edge para criar as pastas.</span>}
        {msg && <span className="text-xs text-brand-muted" role="status">{msg}</span>}
      </div>
      {plano.gravado && <EnviarDocumentos projetoId={projetoId} />}
    </div>
  )
}
