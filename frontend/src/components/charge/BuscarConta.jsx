import { ExternalLink } from 'lucide-react'
import Copiar from './Copiar'
import { mesBr, rotuloCodigo } from './formato'

const SITES = [
  { serve: /enel/i, nome: 'Enel', url: 'https://www.eneldistribuicao.com.br/ce/AcessoRapidosegundavia.aspx' },
  { serve: /cosern|neoenergia/i, nome: 'Cosern', url: 'https://agenciavirtual.neoenergia.com/' },
]

/** Abre o site da concessionária com os dados à mão. Login e verificação ficam com a pessoa. */
export default function BuscarConta({ local, mes }) {
  const site = SITES.find((s) => s.serve.test(local.distribuidora ?? ''))
  if (!site) return null
  const dados = [['CPF ou CNPJ', local.titular_documento], [rotuloCodigo(local.distribuidora), local.codigo_cliente], ['Unidade consumidora', local.uc]].filter(([, v]) => v)
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      <a href={site.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold text-primary-700 hover:underline">Baixar a conta de {mesBr(mes)} no site da {site.nome}<ExternalLink size={14} aria-hidden /></a>
      <div className="flex flex-wrap gap-x-8 gap-y-2">{dados.map(([r, v]) => <Copiar key={r} rotulo={r} valor={v} />)}</div>
      {!local.titular_documento && <p className="text-sm text-amber-800">Falta o CPF ou CNPJ do titular. Preencha em Editar local.</p>}
      <p className="text-xs text-slate-500">Depois de baixar, solte o PDF em Carregar arquivos.</p>
    </div>
  )
}
