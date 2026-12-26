import { useState } from 'react'
import { Copy, ExternalLink } from 'lucide-react'
import { mesBr } from './formato'

const SITES = [
  { serve: /enel/i, nome: 'Enel', url: 'https://www.eneldistribuicao.com.br/ce/AcessoRapidosegundavia.aspx' },
  { serve: /cosern|neoenergia/i, nome: 'Cosern', url: 'https://agenciavirtual.neoenergia.com/' },
]

function Copiar({ rotulo, valor }) {
  const [feito, setFeito] = useState('')
  async function copiar() { try { await navigator.clipboard.writeText(valor); setFeito('Copiado') } catch { setFeito('Selecione e copie') } }
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{rotulo}</p>
      <button type="button" onClick={copiar} aria-label={`Copiar ${rotulo}`} className="flex max-w-full items-center gap-2 text-sm font-medium text-slate-900 hover:text-primary-700">
        <span className="truncate tabular-nums">{valor}</span><Copy size={14} className="shrink-0" aria-hidden />
      </button>
      <p role="status" className="text-xs text-emerald-700">{feito}</p>
    </div>
  )
}

/** Abre o site da concessionária com os dados à mão. Login e verificação ficam com a pessoa. */
export default function BuscarConta({ local, mes }) {
  const site = SITES.find((s) => s.serve.test(local.distribuidora ?? ''))
  if (!site) return null
  const dados = [['CPF ou CNPJ', local.titular_documento], ['Unidade consumidora', local.uc], ['Outro código', local.codigo_cliente]].filter(([, v]) => v)
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      <a href={site.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold text-primary-700 hover:underline">Baixar a conta de {mesBr(mes)} no site da {site.nome}<ExternalLink size={14} aria-hidden /></a>
      <div className="flex flex-wrap gap-x-8 gap-y-2">{dados.map(([r, v]) => <Copiar key={r} rotulo={r} valor={v} />)}</div>
      {!local.titular_documento && <p className="text-sm text-amber-800">Falta o CPF ou CNPJ do titular. Preencha em Editar local.</p>}
      <p className="text-xs text-slate-500">Depois de baixar, solte o PDF em Carregar arquivos.</p>
    </div>
  )
}
