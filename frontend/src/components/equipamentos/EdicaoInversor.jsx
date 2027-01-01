import { useState } from 'react'
import { X, CheckCircle, AlertCircle } from 'lucide-react'
import Card from '../ui/Card'
import Button from '../ui/Button'
import CamposAgrupados from './CamposAgrupados'
import PainelFichaFabricante from './PainelFichaFabricante'
import FichaAproximada from './FichaAproximada'
import PdfNoOneDrive from './PdfNoOneDrive'
import CertificadosEquipamento from './CertificadosEquipamento'
import { aplicarFicha } from './fichaFabricante'
import { aplicarCampo, classificarCampos, errosDeCampos, STATUS } from '@fortesolar/fv-shared/ai/campos-equipamento'
import { gruposDoLegado } from '@fortesolar/fv-shared/inversores'
import { ehMicroinversor } from '@fortesolar/fv-shared/inversores/dicionario'

const COR = { [STATUS.OK]: 'text-emerald-500', [STATUS.AUSENTE]: 'text-amber-500', [STATUS.OBRIGATORIO]: 'text-red-500' }
const marcador = (c) => (c.status === STATUS.OK
  ? <CheckCircle size={13} className={COR[c.status]} />
  : <AlertCircle size={13} className={COR[c.status]} />)

/**
 * Edição de inversor/micro. P1-INV-UI-01: os campos vêm do esquema único
 * (camposEquipamento). Abre na página de Inversores e também dentro da topologia
 * de micros, para corrigir o cadastro sem sair do projeto.
 */
/** Baixa a ficha guardada (MD gerado na hora pelo servidor). */
async function baixarFicha(id, formato) {
  const res = await fetch(`/api/equipamentos/${id}/ficha.${formato}`)
  if (!res.ok) return
  const blob = await res.blob()
  const nome = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || `ficha.${formato}`
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export default function EdicaoInversor({ inversor, onClose, onSalvar, onMudou }) {
  const [form, setForm] = useState({ ...inversor })
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)
  // Proveniência só dos campos aceitos da ficha nesta edição (o PUT mescla).
  const [fonteFicha, setFonteFicha] = useState({})
  const [avisoFicha, setAvisoFicha] = useState(null)
  const [fichaNova, setFichaNova] = useState(null) // ficha_fabricante/v1 a guardar no Salvar

  const espec = form.especificacoes || {}
  const micro = espec.subtipo === 'microinversor' || ehMicroinversor(espec, { fabricante: form.fabricante, modelo: form.modelo })
  // Cadastro só com os campos soltos: a árvore de MPPTs abre montada com eles, e não vazia.
  const [arvore] = useState(() => (micro || espec.grupos_mppt != null ? null : gruposDoLegado(espec).grupos))
  const campos = classificarCampos('inversor', espec, {}, { micro })
    .map((c) => (arvore && c.key === 'grupos_mppt' && !('grupos_mppt' in espec) ? { ...c, valor: arvore } : c))

  async function salvar() {
    if (!form.fabricante || !form.modelo) { setErro('Preencha fabricante e modelo.'); return }
    const invalidos = errosDeCampos(campos)
    if (invalidos.length) { setErro(invalidos.join(' ')); return }
    setSalvando(true)
    setErro(null)
    const { fonte_dados: _fd, ficha_fabricante: _ff, ...resto } = form
    const corpoPut = { ...resto }
    if (Object.keys(fonteFicha).length) corpoPut.fonte_dados = fonteFicha
    if (fichaNova) corpoPut.ficha_fabricante = fichaNova
    try {
      const res = await fetch(`/api/equipamentos/${inversor._id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpoPut),
      })
      const corpo = await res.json().catch(() => null)
      if (!res.ok) throw new Error(corpo?.erro || `Erro ${res.status} ao salvar.`)
      onSalvar(corpo)
    } catch (e) { setErro(e.message || 'Erro ao salvar.') }
    finally { setSalvando(false) }
  }

  const campoTopo = (rotulo, key) => (
    <div>
      <label htmlFor={`inv-${key}`} className="text-xs font-medium text-slate-600 block mb-1">{rotulo}</label>
      <input id={`inv-${key}`} value={form[key] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-full" />
    </div>
  )

  return (
    <div role="dialog" aria-label="Editar Inversor" className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b shrink-0">
          <h2 className="font-bold text-slate-900">Editar Inversor</h2>
          <button type="button" aria-label="Fechar" onClick={onClose} className="p-1 hover:bg-slate-100 rounded"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto flex-1 p-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {campoTopo('Fabricante', 'fabricante')}
            {campoTopo('Modelo', 'modelo')}
          </div>
          <FichaAproximada equipamento={inversor} />
          {inversor?._id && (
            <PainelFichaFabricante equipamentoId={inversor._id} tipo="inversor" especAtual={espec} micro={micro}
              aoAplicar={(linhas, meta) => {
                const r = aplicarFicha(form.especificacoes, linhas, meta)
                setForm((f) => ({ ...f, especificacoes: r.especificacoes }))
                setFonteFicha((x) => ({ ...x, ...r.fonte }))
                if (meta.ficha) setFichaNova(meta.ficha)
                setAvisoFicha(`${r.aplicados} campo(s) da ficha aplicados${meta.ficha ? ' e a ficha em texto será guardada' : ''}. Confira e clique em Salvar.`)
              }} />
          )}
          {avisoFicha && <p role="status" className="text-sm text-emerald-700">{avisoFicha}</p>}
          <PdfNoOneDrive fichaPdf={inversor?.ficha_pdf} />
          {inversor?.ficha_fabricante?.formato && (
            <p className="text-xs text-slate-500">
              Ficha do fabricante guardada{inversor.ficha_fabricante.fonte?.data_documento ? ` (${inversor.ficha_fabricante.fonte.data_documento})` : ''}:{' '}
              <button type="button" className="underline" onClick={() => baixarFicha(inversor._id, 'md')}>baixar MD</button>{' · '}
              <button type="button" className="underline" onClick={() => baixarFicha(inversor._id, 'json')}>baixar JSON</button>
            </p>
          )}
          {inversor?._id && <CertificadosEquipamento equipamento={inversor} onMudou={onMudou} />}
          <CamposAgrupados tipo="inversor" campos={campos} marcador={marcador}
            aoMudar={(c, v) => setForm((f) => ({ ...f, especificacoes: aplicarCampo(f.especificacoes, c, v) }))} />
        </div>
        {erro && <p role="alert" className="px-5 pt-3 text-sm text-red-600">{erro}</p>}
        <div className="p-5 border-t flex justify-end gap-3 shrink-0">
          <Button onClick={onClose} variante="secundario">Cancelar</Button>
          <Button onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </Card>
    </div>
  )
}
