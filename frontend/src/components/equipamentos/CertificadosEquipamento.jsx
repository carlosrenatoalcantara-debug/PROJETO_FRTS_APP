import { useState } from 'react'
import { Award, Trash2 } from 'lucide-react'
import PdfNoOneDrive from './PdfNoOneDrive'

/**
 * Certificados INMETRO/IEC do equipamento (2026-12-26).
 * Separa o que o fabricante só DECLARA na ficha do que tem documento. Grava na
 * hora, sem depender do Salvar do cadastro. O PDF vai ao OneDrive pelo programa
 * do escritório, junto do backup.
 */
const VAZIO = { tipo: 'inmetro', norma: '', numero: '', laboratorio: '', validade: '', url: '' }
const CAMPO = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500'

async function pedir(url, opcoes) {
  const r = await fetch(url, opcoes)
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.ok) throw new Error(d?.erro || `Erro ${r.status}`)
  return d
}
const data = (v) => new Date(v).toLocaleDateString('pt-BR', { timeZone: 'UTC' })

export default function CertificadosEquipamento({ equipamento, onMudou }) {
  const base = `/api/equipamentos/${equipamento._id}/certificados`
  const [certificados, setCertificados] = useState(() => (equipamento.documentos_tecnicos ?? []).filter((d) => ['inmetro', 'iec'].includes(d.tipo)))
  const [erro, setErro] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [form, setForm] = useState(null)       // null = fechado
  const [arquivo, setArquivo] = useState(null)
  const [irmaos, setIrmaos] = useState(null)   // outros modelos da marca
  const [marcados, setMarcados] = useState([])
  const [ocupado, setOcupado] = useState(false)

  const fechar = () => { setForm(null); setArquivo(null); setIrmaos(null); setMarcados([]) }
  const mudar = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function verIrmaos() {
    try {
      const q = new URLSearchParams({ tipo: equipamento.tipo, ativo: 'true', search: equipamento.fabricante })
      const r = await fetch(`/api/equipamentos?${q}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d?.erro || `Erro ${r.status}`)
      const marca = String(equipamento.fabricante).trim().toLowerCase()
      setIrmaos((d.equipamentos ?? []).filter((e) => e._id !== equipamento._id
        && String(e.fabricante).trim().toLowerCase() === marca))
    } catch (e) { setErro(e.message) }
  }

  async function executar(fn, ok) {
    setOcupado(true); setErro(null); setAviso(null)
    try {
      const r = await fn()
      setAviso(ok(r))
      setCertificados((await pedir(base)).certificados)
      onMudou?.()   // a lista da página relê, para reabrir já atualizado
      return true
    } catch (e) { setErro(e.message); return false } finally { setOcupado(false) }
  }
  async function adicionar() {
    const corpo = new FormData()
    for (const [k, v] of Object.entries(form)) if (v) corpo.append(k, v)
    if (arquivo) corpo.append('pdf', arquivo)
    if (marcados.length) corpo.append('outros_ids', JSON.stringify(marcados))
    if (await executar(() => pedir(base, { method: 'POST', body: corpo }),
      (r) => `Certificado gravado em ${r.gravados} modelo(s).${arquivo || form.url ? ' O PDF vai para o OneDrive na próxima rodada do backup.' : ''}`)) fechar()
  }
  const remover = (c) => {
    if (!window.confirm('Tirar este certificado do cadastro? O arquivo que já está no OneDrive continua lá.')) return
    executar(() => pedir(`${base}/${c._id}`, { method: 'DELETE' }), () => 'Certificado retirado do cadastro.')
  }

  const declarado = [equipamento.especificacoes?.certificacoes].flat().filter(Boolean).join(', ')
  const ehIec = form?.tipo === 'iec'

  return (
    <section aria-label="Certificados" className="space-y-2 rounded-lg border border-slate-200 p-3">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800"><Award size={15} /> Certificados</h3>
        {!form && <button type="button" className="text-sm text-primary-700 underline" onClick={() => setForm(VAZIO)}>Adicionar</button>}
      </div>
      {declarado && <p className="text-xs text-slate-600">Declarado na ficha do fabricante: {declarado}</p>}
      {!certificados.length && !form && <p className="text-xs text-slate-500">Nenhum certificado anexado.</p>}

      <ul className="space-y-2">
        {certificados.map((c) => (
          <li key={c._id} className="flex items-start justify-between gap-2 text-sm">
            <div className="min-w-0 space-y-0.5">
              <p className="text-slate-800">
                <strong>{c.tipo === 'inmetro' ? 'INMETRO' : (c.norma ?? c.nome ?? 'IEC')}</strong>{c.numero && ` ${c.numero}`}
                {c.laboratorio && ` · ${c.laboratorio}`}
                {c.validade && (new Date(c.validade) < new Date()
                  ? <span className="text-red-600"> · vencido em {data(c.validade)}</span> : ` · válido até ${data(c.validade)}`)}
              </p>
              <PdfNoOneDrive fichaPdf={c.pdf} rotulo="Certificado no OneDrive" />
              {!c.pdf && c.pdf_pendente && <p className="text-xs text-slate-500">PDF recebido; vai para o OneDrive na próxima rodada do backup.</p>}
              {!c.pdf && c.url && <p className="text-xs"><a className="underline" href={c.url} target="_blank" rel="noreferrer">abrir link do certificado</a></p>}
              {!c.pdf && c.falha_link && <p className="text-xs text-amber-700">O link não baixou ({c.falha_link.motivo}). Anexe o PDF.</p>}
            </div>
            <button type="button" aria-label={`Retirar ${c.tipo === 'inmetro' ? 'INMETRO' : (c.norma ?? c.nome ?? 'IEC')}`} disabled={ocupado}
              className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-red-600" onClick={() => remover(c)}><Trash2 size={15} /></button>
          </li>
        ))}
      </ul>

      {form && (
        <div className="space-y-3 border-t border-slate-100 pt-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-600">Tipo
              <select className={CAMPO} value={form.tipo} onChange={mudar('tipo')}>
                <option value="inmetro">Registro INMETRO</option>
                <option value="iec">Certificado IEC</option>
              </select>
            </label>
            {ehIec && <label className="text-xs text-slate-600">Norma<input className={CAMPO} placeholder="IEC 62116" value={form.norma} onChange={mudar('norma')} /></label>}
            <label className="text-xs text-slate-600">{ehIec ? 'Número (opcional)' : 'Número do registro'}<input className={CAMPO} placeholder={ehIec ? '' : '000000/2024'} value={form.numero} onChange={mudar('numero')} /></label>
            {ehIec && <label className="text-xs text-slate-600">Laboratório (opcional)<input className={CAMPO} placeholder="TÜV, Intertek…" value={form.laboratorio} onChange={mudar('laboratorio')} /></label>}
            <label className="text-xs text-slate-600">Validade (opcional)<input type="date" className={CAMPO} value={form.validade} onChange={mudar('validade')} /></label>
            <label className="text-xs text-slate-600">Link (opcional)<input type="url" className={CAMPO} placeholder="https://…" value={form.url} onChange={mudar('url')} /></label>
            <label className="text-xs text-slate-600">PDF, até 15 MB<input type="file" accept="application/pdf,.pdf" className="mt-1 block w-full text-sm" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} /></label>
          </div>
          {irmaos === null
            ? <button type="button" className="text-xs text-primary-700 underline" onClick={verIrmaos}>Vale também para outros modelos da marca</button>
            : (
              <fieldset className="max-h-32 overflow-y-auto rounded border border-slate-200 p-2 text-sm">
                <legend className="px-1 text-xs text-slate-600">Também vale para</legend>
                {irmaos.length === 0 && <p className="text-xs text-slate-500">Não há outro modelo desta marca.</p>}
                {irmaos.map((e) => (
                  <label key={e._id} className="flex items-center gap-2">
                    <input type="checkbox" checked={marcados.includes(e._id)}
                      onChange={(ev) => setMarcados((m) => (ev.target.checked ? [...m, e._id] : m.filter((x) => x !== e._id)))} />
                    {e.modelo}
                  </label>
                ))}
              </fieldset>
            )}
          <div className="flex justify-end gap-3 text-sm">
            <button type="button" className="text-slate-600 underline" onClick={fechar} disabled={ocupado}>Cancelar</button>
            <button type="button" className="rounded-lg bg-primary-600 px-3 py-1.5 font-medium text-white disabled:opacity-50" onClick={adicionar} disabled={ocupado}>
              {ocupado ? 'Gravando…' : 'Gravar certificado'}
            </button>
          </div>
        </div>
      )}
      {aviso && <p role="status" className="text-xs text-emerald-700">{aviso}</p>}
      {erro && <p role="alert" className="text-xs text-red-600">{erro}</p>}
    </section>
  )
}
