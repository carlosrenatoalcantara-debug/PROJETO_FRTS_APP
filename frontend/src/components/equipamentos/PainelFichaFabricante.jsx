import { useState } from 'react'
import { FileSearch, Loader2 } from 'lucide-react'
import Button from '../ui/Button'
import { compararComFicha, SITUACAO } from './fichaFabricante'

const ROTULO = { [SITUACAO.NOVO]: 'novo', [SITUACAO.CONFERE]: 'confere', [SITUACAO.DIVERGE]: 'diverge' }
const COR = {
  [SITUACAO.NOVO]: 'bg-emerald-50 text-emerald-700',
  [SITUACAO.CONFERE]: 'bg-brand-subtle text-brand-muted',
  [SITUACAO.DIVERGE]: 'bg-amber-50 text-amber-800',
}
const ORIGEM = {
  pdf_enviado: 'PDF anexado', url_informada: 'link informado',
  datasheet_do_catalogo: 'ficha guardada no cadastro', url_do_cadastro: 'link do cadastro',
  busca_web: 'achada pelo AE na web', ficha_guardada: 'ficha do fabricante já guardada (texto)',
}
const mostrar = (v) => (v == null ? '—' : Array.isArray(v) ? v.join('/') : String(v))

/**
 * AE (modo web) dentro do modal de edição: lê a ficha do fabricante e propõe
 * campo a campo. Nada é gravado aqui — "Aplicar" só preenche o formulário;
 * quem grava é o Salvar do modal.
 */
export default function PainelFichaFabricante({ equipamentoId, tipo = 'inversor', especAtual, micro, aoAplicar }) {
  const [aberto, setAberto] = useState(false)
  const [estado, setEstado] = useState('ocioso') // ocioso | lendo | pedeArquivo | escolhe | lista
  const [erro, setErro] = useState(null)
  const [arquivo, setArquivo] = useState(null)
  const [url, setUrl] = useState('')
  const [resp, setResp] = useState(null)
  const [linhas, setLinhas] = useState([])

  async function buscar(variante = null, { refazer = false } = {}) {
    setEstado('lendo')
    setErro(null)
    const fd = new FormData()
    if (arquivo) fd.append('pdf', arquivo)
    // Escolha de variante reaproveita o PDF já achado (não refaz a busca na web).
    const link = url.trim() || (variante && !arquivo ? resp?.url : '') || ''
    if (link) fd.append('url', link)
    if (variante) fd.append('variante', variante)
    if (refazer) fd.append('refazer', '1')
    try {
      const res = await fetch(`/api/equipamentos/${equipamentoId}/ficha`, { method: 'POST', body: fd })
      const corpo = await res.json().catch(() => null)
      if (!res.ok || !corpo?.ok) {
        setErro(corpo?.erro || `Erro ${res.status} ao ler a ficha.`)
        setEstado(corpo?.codigo === 'SEM_FICHA' || arquivo || url.trim() ? 'pedeArquivo' : 'ocioso')
        return
      }
      setResp(corpo)
      if (!corpo.especificacoes) { setEstado('escolhe'); return }
      setLinhas(compararComFicha(tipo, especAtual, corpo.especificacoes, { micro }))
      setEstado('lista')
    } catch {
      setErro('Sem conexão com o servidor.')
      setEstado(arquivo || url.trim() ? 'pedeArquivo' : 'ocioso')
    }
  }

  function aplicar() {
    // A ficha (texto) vai junto para ser guardada no Salvar — exceto se já é a guardada.
    const ficha = resp?.origem === 'ficha_guardada' ? null : (resp?.ficha ?? null)
    aoAplicar(linhas, { url: resp?.url ?? null, modelo: resp?.modelo_ficha ?? null, ficha })
    setAberto(false)
    setEstado('ocioso')
  }

  if (!aberto) {
    return (
      <div className="flex justify-end">
        <Button variante="secundario" onClick={() => { setAberto(true); buscar() }}>
          <FileSearch size={15} className="mr-1.5 inline" />Buscar na ficha do fabricante (AE)
        </Button>
      </div>
    )
  }

  const marcados = linhas.filter((l) => l.marcado && l.situacao !== SITUACAO.CONFERE).length

  return (
    <section aria-label="Ficha do fabricante" className="border border-brand-line rounded-lg p-4 space-y-3 bg-brand-cream/60">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-brand-ink">Ficha do fabricante (AE)</h3>
        <button type="button" className="text-xs text-brand-muted hover:underline" onClick={() => { setAberto(false); setEstado('ocioso') }}>Fechar</button>
      </div>

      {estado === 'lendo' && (
        <p className="text-sm text-brand-muted flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Procurando e lendo a ficha (cadastro, site do fabricante, Google)… pode levar até 2 minutos.</p>
      )}

      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}

      {estado === 'pedeArquivo' && (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-brand-muted">
            PDF da ficha técnica
            <input type="file" accept="application/pdf" aria-label="PDF da ficha técnica"
              onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" />
          </label>
          <label className="block text-xs font-medium text-brand-muted">
            ou link direto do PDF
            <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/datasheet.pdf"
              className="mt-1 px-3 py-2 border border-brand-line rounded-lg text-sm w-full" />
          </label>
          <Button onClick={() => buscar()} disabled={!arquivo && !url.trim()}>Ler ficha</Button>
        </div>
      )}

      {estado === 'escolhe' && resp && (
        <div className="space-y-2">
          <p className="text-sm text-brand-ink">{resp.motivo}</p>
          <div className="flex flex-wrap gap-2">
            {resp.variantes.map((v) => (
              <Button key={v} variante="secundario" onClick={() => buscar(v)}>{v}</Button>
            ))}
          </div>
        </div>
      )}

      {estado === 'lista' && resp && (
        <div className="space-y-2">
          <p className="text-xs text-brand-muted">
            Modelo na ficha: <strong>{resp.modelo_ficha}</strong> · fonte: {ORIGEM[resp.origem] ?? resp.origem}
            {resp.url && <> · <a href={resp.url} target="_blank" rel="noreferrer" className="underline">abrir</a></>}
            {resp.ficha?.fonte?.data_documento && <> · ficha de {resp.ficha.fonte.data_documento}</>}
          </p>
          {resp.origem === 'ficha_guardada' && (
            <button type="button" onClick={() => buscar(null, { refazer: true })} className="text-xs text-blue-700 underline">
              Procurar versão mais nova da ficha (web)
            </button>
          )}
          {(resp.ficha?.versoes_consideradas ?? []).filter((v) => v.divergencias?.length).map((v, i) => (
            <div key={i} role="note" className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Existe outra versão da ficha{v.fonte?.data_documento ? ` (${v.fonte.data_documento})` : ''} com valores diferentes:{' '}
              {v.divergencias.map((d) => `${d.campo}: ${mostrar(d.adotado)} (adotado) × ${mostrar(d.anterior)}`).join('; ')}.
              Foi adotada a versão mais nova.
            </div>
          ))}
          {linhas.length === 0
            ? <p className="text-sm text-brand-muted">A ficha não trouxe nenhum campo deste cadastro.</p>
            : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-brand-muted">
                      <th className="py-1 pr-2 w-8"><span className="sr-only">Aceitar</span></th>
                      <th className="py-1 pr-2">Campo</th><th className="py-1 pr-2">Cadastro</th>
                      <th className="py-1 pr-2">Ficha</th><th className="py-1" />
                    </tr>
                  </thead>
                  <tbody>
                    {linhas.map((l, i) => (
                      <tr key={l.campo.key} className="border-t border-brand-line" data-situacao={l.situacao}>
                        <td className="py-1.5 pr-2">
                          {l.situacao !== SITUACAO.CONFERE && (
                            <input type="checkbox" aria-label={`Aceitar ${l.campo.label}`} checked={l.marcado}
                              onChange={(e) => setLinhas((ls) => ls.map((x, j) => (j === i ? { ...x, marcado: e.target.checked } : x)))} />
                          )}
                        </td>
                        <td className="py-1.5 pr-2 text-brand-ink">{l.campo.label}</td>
                        <td className="py-1.5 pr-2 tabular-nums text-brand-muted">{mostrar(l.atual)}</td>
                        <td className="py-1.5 pr-2 tabular-nums font-medium text-brand-ink">{mostrar(l.proposto)}</td>
                        <td className="py-1.5"><span className={`px-1.5 py-0.5 rounded text-xs ${COR[l.situacao]}`}>{ROTULO[l.situacao]}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          <div className="flex items-center justify-between gap-3 pt-1">
            <p className="text-xs text-brand-muted">Divergências vêm desmarcadas. A ficha em texto e os campos marcados só são gravados no Salvar.</p>
            <Button onClick={aplicar} disabled={!marcados && !(resp.ficha && resp.origem !== 'ficha_guardada')}>
              {marcados ? `Aplicar ${marcados} ao formulário` : 'Guardar só a ficha'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
