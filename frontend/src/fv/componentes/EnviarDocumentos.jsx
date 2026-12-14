import { useState } from 'react'
import { obterPastaClienteHomologacao, enviarDocumentosPorEmail } from '../api/agregadosFvApi'
import { pastasSuportadas, listarArquivosDoProjeto, arquivoParaBase64, linkWhatsAppAviso } from '../utils/pastaClienteOneDrive'

/**
 * Enviar documentos ao cliente: lê a pasta do projeto no OneDrive, o operador escolhe os arquivos e
 * confirma o e-mail. Nada sai sozinho. O servidor repassa e não guarda. WhatsApp = aviso curto.
 */
const LIMITE = 10 * 1024 * 1024
const mb = (n) => `${(n / 1048576).toFixed(1).replace('.', ',')} MB`

export default function EnviarDocumentos({ projetoId }) {
  const [aberto, setAberto] = useState(false)
  const [plano, setPlano] = useState(null)
  const [arquivos, setArquivos] = useState([])
  const [marcados, setMarcados] = useState({})
  const [para, setPara] = useState('')
  const [mensagem, setMensagem] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState(null)
  const [enviado, setEnviado] = useState(null)

  const escolhidos = arquivos.filter((a) => marcados[a.rotulo])
  const total = escolhidos.reduce((s, a) => s + a.tamanho, 0)

  async function ler() {
    setOcupado(true); setErro(null)
    try {
      const p = await obterPastaClienteHomologacao(projetoId)
      if (!p.ok) throw new Error(`Faltam dados da pasta: ${p.faltando.join(', ')}.`)
      if (!p.gravado) throw new Error('A pasta deste projeto ainda não foi criada. Gere o contrato e crie a pasta primeiro.')
      const raiz = await window.showDirectoryPicker({ id: 'fs-projetos', mode: 'read' })
      setArquivos(await listarArquivosDoProjeto(raiz, p.gravado))
      setPlano(p); setPara(p.contato?.email ?? ''); setMarcados({}); setEnviado(null)
    } catch (e) { if (e?.name !== 'AbortError') setErro(e.message) } finally { setOcupado(false) }
  }

  async function enviar() {
    setOcupado(true); setErro(null)
    try {
      const lista = []
      for (const a of escolhidos) lista.push({ nome: a.nome, base64: await arquivoParaBase64(a.handle) })
      await enviarDocumentosPorEmail(projetoId, { para: para.trim(), mensagem: mensagem.trim() || null, arquivos: lista })
      setEnviado({ para: para.trim(), n: lista.length })
    } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }

  if (!aberto) {
    return <button type="button" onClick={() => setAberto(true)} className="mt-3 rounded border border-slate-400 px-3 py-1.5 text-sm font-medium">Enviar documentos ao cliente</button>
  }
  const wa = enviado ? linkWhatsAppAviso(plano?.contato?.telefone, { nome: plano?.contato?.nome, projeto: plano?.projeto, email: enviado.para }) : null
  return (
    <div className="mt-3 rounded border border-slate-200 bg-white p-3 text-sm" aria-label="Enviar documentos ao cliente">
      <h4 className="font-semibold text-slate-800">Enviar documentos ao cliente</h4>
      {!pastasSuportadas() && <p className="mt-1 text-xs text-slate-500">Abra no Chrome ou no Edge para ler a pasta do projeto.</p>}
      {!plano && <button type="button" disabled={ocupado || !pastasSuportadas()} onClick={ler} className="mt-2 rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">Ler a pasta do projeto</button>}
      {plano && !enviado && (
        <>
          {arquivos.length === 0 ? <p className="mt-2 text-xs text-amber-800">Nenhum PDF, imagem ou DOCX encontrado na pasta do projeto.</p> : (
            <ul className="mt-2 space-y-1" aria-label="Arquivos da pasta do projeto">
              {arquivos.map((a) => (
                <li key={a.rotulo}><label className="flex items-center gap-2">
                  <input type="checkbox" checked={!!marcados[a.rotulo]} onChange={(e) => setMarcados((m) => ({ ...m, [a.rotulo]: e.target.checked }))} />
                  <span>{a.rotulo}</span><span className="text-xs text-slate-500">{mb(a.tamanho)}</span>
                </label></li>
              ))}
            </ul>
          )}
          <label className="mt-3 block text-xs text-slate-600">Para
            <input aria-label="Para" type="email" className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm" value={para} onChange={(e) => setPara(e.target.value)} />
          </label>
          <label className="mt-2 block text-xs text-slate-600">Mensagem (opcional)
            <textarea aria-label="Mensagem" rows={2} className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm" value={mensagem} onChange={(e) => setMensagem(e.target.value)} />
          </label>
          <p className={`mt-1 text-xs ${total > LIMITE ? 'text-red-700' : 'text-slate-500'}`}>{escolhidos.length} arquivo(s), {mb(total)} de 10 MB.</p>
          <button type="button" disabled={ocupado || !escolhidos.length || !para.trim() || total > LIMITE} onClick={enviar}
            className="mt-2 rounded bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
            {ocupado ? 'Enviando…' : `Enviar ${escolhidos.length} arquivo(s) por e-mail`}
          </button>
        </>
      )}
      {enviado && (
        <div className="mt-2" role="status">
          <p className="text-emerald-700">E-mail enviado para {enviado.para} com {enviado.n} arquivo(s).</p>
          {wa ? <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm text-blue-700 underline">Avisar por WhatsApp (abre a conversa com o texto pronto)</a>
            : <p className="text-xs text-slate-500">Sem telefone válido no cadastro para o aviso por WhatsApp.</p>}
        </div>
      )}
      {erro && <p className="mt-2 text-xs text-red-700" role="alert">{erro}</p>}
    </div>
  )
}
