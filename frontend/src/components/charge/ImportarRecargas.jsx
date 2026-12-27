import { useState } from 'react'
import Button from '../ui/Button'
import { chargeApi } from '../../services/chargeApi'
import { dataHora, diaBr, numero, reais } from './formato'

function Arquivo({ rotulo, ajuda, aceita, arquivo, onArquivo }) {
  return (
    <label className="block min-w-0 cursor-pointer rounded-lg border border-dashed border-slate-300 p-3 hover:border-primary-400">
      <span className="block text-sm font-medium text-slate-800">{rotulo}</span>
      <span className="block truncate text-xs text-slate-500">{arquivo?.name ?? ajuda}</span>
      <input type="file" aria-label={rotulo} accept={aceita} className="sr-only" onChange={(e) => onArquivo(e.target.files[0] ?? null)} />
    </label>
  )
}

/** Prévia primeiro; só grava depois que a pessoa confirma. */
export default function ImportarRecargas({ local, onGravado }) {
  const [csv, setCsv] = useState(null)
  const [pdf, setPdf] = useState(null)
  const [previa, setPrevia] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const trocar = (set) => (f) => { set(f); setPrevia(null); setErro('') }

  async function enviar(gravar) {
    setOcupado(true); setErro('')
    try {
      const r = await chargeApi.importar(local._id, csv, pdf, gravar)
      setPrevia(r)
      if (gravar) { setCsv(null); setPdf(null); await onGravado(r) }
    } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  const cadastradas = previa?.estacoes.some((e) => e.local)

  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Arquivo rotulo="Lista de recargas (CSV)" ajuda="Traz telefone e hora de término" aceita=".csv" arquivo={csv} onArquivo={trocar(setCsv)} />
        <Arquivo rotulo="Relatório de resultados (PDF)" ajuda="Traz início, taxa e comissão" aceita=".pdf" arquivo={pdf} onArquivo={trocar(setPdf)} />
      </div>
      <p className="text-xs text-slate-500">Exporte os dois do mês inteiro. No CSV, inclua também o primeiro dia do mês seguinte, para pegar a recarga que passou da meia-noite.</p>
      {!previa && <Button variante="secundario" onClick={() => enviar(false)} carregando={ocupado} disabled={!csv || !pdf || ocupado}>Conferir arquivos</Button>}
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      {previa && (
        <div className="space-y-3">
          {!previa.estacoes.length && <p className="text-sm text-amber-800">O relatório não tem recargas de {local.nome}.</p>}
          {previa.estacoes.map((e) => (
            <div key={e.estacao} className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">{[e.local?.nome ?? e.estacao, e.carregador].filter(Boolean).join(', ')}</p>
              {!e.local && <p className="text-amber-800">Estação não cadastrada: não será gravada.</p>}
              <p>{e.totais.recargas} recargas, {numero(e.totais.kwh, 3)} kWh, {reais(e.totais.bruto)}. {e.novas} novas, {e.ja_existentes} já gravadas{e.alteradas ? `, ${e.alteradas} com valor atualizado` : ''}.</p>
              {e.sem_termino.length > 0 && <p className="text-amber-800">{e.sem_termino.length} sem término ou contato no CSV.</p>}
              {e.so_no_csv.length > 0 && (
                <div className="mt-1 text-amber-800">
                  <p>Só no CSV, ficam fora da conta:</p>
                  <ul className="list-disc pl-5">{e.so_no_csv.map((r, i) => <li key={i}>{r.cliente_nome}, término {dataHora(r.fim)}, {numero(r.kwh)} kWh, {reais(r.bruto)}</li>)}</ul>
                </div>
              )}
            </div>
          ))}
          {previa.estacoes_sem_cadastro?.length > 0 && <p className="text-sm text-amber-800">Estação sem cadastro: {previa.estacoes_sem_cadastro.join(', ')}. Se for um carregador de {local.nome}, inclua em Editar local.</p>}
          {previa.estacoes_so_no_csv.length > 0 && <p className="text-sm text-slate-600">Só no CSV, sem PDF: {previa.estacoes_so_no_csv.join(', ')}.</p>}
          {previa.gravado
            ? <p role="status" className="text-sm font-medium text-emerald-700">Recargas de {diaBr(previa.periodo.de)} a {diaBr(previa.periodo.ate)} gravadas.</p>
            : <Button onClick={() => enviar(true)} carregando={ocupado} disabled={!cadastradas || ocupado}>Gravar recargas</Button>}
        </div>
      )}
    </div>
  )
}
