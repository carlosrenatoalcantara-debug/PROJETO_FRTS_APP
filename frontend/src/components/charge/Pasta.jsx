import { useCallback, useEffect, useRef, useState } from 'react'
import { FolderDown, Trash2, Upload } from 'lucide-react'
import Button from '../ui/Button'
import { confirmarNaPagina } from '../ui/confirmarNaPagina'
import { chargeApi } from '../../services/chargeApi'
import { copiar, escolherPasta, liberada, pastaSalva, suportado } from './onedrive'

const GRUPOS = [['conta', 'Contas de energia'], ['relatorio', 'Relatórios'], ['documento', 'Documentos']]

/** Pasta do condomínio aberto. A cópia no OneDrive leva a de todos, cada um na sua. */
export default function Pasta({ local, versao, podeEditar }) {
  const [pastas, setPastas] = useState(null)
  const [destino, setDestino] = useState(undefined)   // undefined = lendo; null = não escolhida
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const [erro, setErro] = useState('')
  const entrada = useRef()
  const copiando = useRef(false)

  const gravar = useCallback(async (h, lista) => {
    if (copiando.current) return
    copiando.current = true; setOcupado(true); setErro('')
    try {
      const r = await copiar(h, lista, chargeApi.baixarDaPasta)
      setAviso(r.novos ? `${r.novos} arquivo(s) copiado(s) para "${h.name}".` : `A pasta "${h.name}" está em dia.`)
      if (r.falhas.length) setErro(`Não copiei: ${r.falhas.join('; ')}`)
    } finally { copiando.current = false; setOcupado(false) }
  }, [])
  const carregar = useCallback(async () => {
    try {
      const l = await chargeApi.pastas(); setPastas(l)
      const h = suportado() ? await pastaSalva() : null
      setDestino(h ?? null)
      if (h && await liberada(h)) await gravar(h, l)   // já autorizada: copia sozinha
    } catch (e) { setErro(e.message) }
  }, [gravar])
  useEffect(() => { carregar() }, [carregar, versao])

  async function copiarAgora(trocar = false) {
    setErro('')
    try {
      const h = destino && !trocar ? destino : await escolherPasta()
      setDestino(h)
      if (!(await liberada(h, true))) return setErro('O navegador não liberou a pasta.')
      await gravar(h, pastas)
    } catch (e) { if (e.name !== 'AbortError') setErro(e.message) }
  }
  async function enviar(arquivos) {
    setOcupado(true); setErro('')
    try { for (const a of [...arquivos]) await chargeApi.guardarDocumento(local._id, a) } catch (e) { setErro(e.message) }
    setOcupado(false); if (entrada.current) entrada.current.value = ''
    await carregar()
  }
  async function excluir(a) {
    if (!(await confirmarNaPagina(`${a.caminho.at(-1)} será apagado do sistema. A cópia no OneDrive continua lá.`, { titulo: 'Excluir o arquivo?', botao: 'Excluir' }))) return
    try { await chargeApi.excluirDocumento(a._id); await carregar() } catch (e) { setErro(e.message) }
  }

  const arquivos = pastas?.find((p) => p.local_id === local._id)?.arquivos ?? []
  return (
    <div className="space-y-4">
      {pastas && GRUPOS.map(([tipo, titulo]) => {
        const lista = arquivos.filter((a) => a.tipo === tipo)
        return (
          <div key={tipo}>
            <p className="text-sm font-medium text-slate-900">{titulo}</p>
            {!lista.length && <p className="text-sm text-slate-500">Nenhum arquivo.</p>}
            <ul className="text-sm">
              {lista.map((a) => (
                <li key={a._id} className="flex items-center gap-2 py-1">
                  <button type="button" className="min-w-0 truncate text-primary-700 hover:underline" onClick={() => chargeApi.salvarDaPasta(a).catch((e) => setErro(e.message))}>{a.caminho.at(-1)}</button>
                  {podeEditar && tipo !== 'relatorio' && <button type="button" aria-label={`Excluir ${a.caminho.at(-1)}`} className="p-1 text-slate-400 hover:text-red-600" onClick={() => excluir(a)}><Trash2 size={15} /></button>}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
      <div className="flex flex-wrap gap-2">
        {podeEditar && <>
          <input ref={entrada} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx" aria-label="Documentos do condomínio" className="sr-only" onChange={(e) => enviar(e.target.files)} />
          <Button variante="secundario" icone={Upload} disabled={ocupado} onClick={() => entrada.current.click()}>Guardar documento</Button>
        </>}
        {suportado() && destino !== undefined && pastas && <Button variante="secundario" icone={FolderDown} carregando={ocupado} disabled={ocupado} onClick={() => copiarAgora()}>{destino ? 'Copiar para o OneDrive' : 'Escolher a pasta do OneDrive'}</Button>}
        {destino && <Button variante="fantasma" disabled={ocupado} onClick={() => copiarAgora(true)}>Trocar pasta</Button>}
      </div>
      {!suportado() && <p className="text-sm text-slate-600">Para copiar ao OneDrive, abra esta página no Edge ou no Chrome do computador.</p>}
      {aviso && <p role="status" className="text-sm text-slate-700">{aviso}</p>}
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
    </div>
  )
}
