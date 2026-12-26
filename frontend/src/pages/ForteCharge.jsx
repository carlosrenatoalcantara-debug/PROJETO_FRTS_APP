import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download, Plus, Settings2 } from 'lucide-react'
import Button from '../components/ui/Button'
import Card, { CardBody, CardHeader } from '../components/ui/Card'
import Input from '../components/ui/Input'
import FormLocal from '../components/charge/FormLocal'
import Entrada from '../components/charge/Entrada'
import ImportarRecargas from '../components/charge/ImportarRecargas'
import Acessos from '../components/charge/Acessos'
import Copiar from '../components/charge/Copiar'
import ContaDeLuz from '../components/charge/ContaDeLuz'
import { campo, dataHora, mesBr, numero, reais } from '../components/charge/formato'
import { confirmarNaPagina } from '../components/ui/confirmarNaPagina'
import { usePermissao } from '../hooks/usePermissao'
import { chargeApi } from '../services/chargeApi'

const mesAnterior = () => { const d = new Date(); d.setDate(0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const Secao = ({ titulo, children }) => (
  <Card><CardHeader><h2 className="text-sm font-semibold text-slate-900">{titulo}</h2></CardHeader><CardBody>{children}</CardBody></Card>
)

function Linha({ rotulo, valor, forte }) {
  return (
    <div className={`flex justify-between gap-4 py-1.5 text-sm ${forte ? 'border-t border-slate-300 font-semibold text-slate-900' : 'text-slate-700'}`}>
      <span>{rotulo}</span><span className="shrink-0 tabular-nums">{valor}</span>
    </div>
  )
}

function Recargas({ m, podeEditar, onMudou }) {
  const [editando, setEditando] = useState(null)
  const [erro, setErro] = useState('')
  async function salvar(e) {
    e.preventDefault(); setErro('')
    try { await chargeApi.complementar(editando._id, { fim: editando.fim, contato: editando.contato }); setEditando(null); await onMudou() } catch (err) { setErro(err.message) }
  }
  if (!m.recargas.length) return <p className="text-sm text-slate-600">Nenhuma recarga gravada neste mês.</p>
  return (
    <div className="space-y-3">
      <div className="max-h-96 overflow-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="sticky top-0 bg-white"><tr className="text-left text-xs text-slate-500"><th className="py-1 pr-3">Cliente</th><th className="pr-3">Contato</th><th className="pr-3">Início</th><th className="pr-3">Fim</th><th className="pr-3 text-right">kWh</th><th className="text-right">Valor</th></tr></thead>
          <tbody>
            {m.recargas.map((r) => (
              <tr key={r._id} className="border-t border-slate-100 text-slate-700">
                <td className="py-1.5 pr-3">{r.cliente_nome}</td>
                <td className="pr-3">{r.contato ?? '—'}</td>
                <td className="whitespace-nowrap pr-3">{dataHora(r.inicio)}</td>
                <td className="whitespace-nowrap pr-3">{r.fim ? dataHora(r.fim) : '—'}{podeEditar && (!r.fim || !r.contato) && <button type="button" className="ml-2 font-medium text-primary-700 hover:underline" onClick={() => setEditando({ _id: r._id, nome: r.cliente_nome, fim: '', contato: r.contato ?? '', temFim: !!r.fim })}>Completar</button>}</td>
                <td className="pr-3 text-right tabular-nums">{numero(r.kwh)}</td>
                <td className="text-right tabular-nums">{reais(r.bruto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editando && (
        <form onSubmit={salvar} className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 p-3">
          <p className="w-full text-sm font-medium text-slate-800">{editando.nome}</p>
          {!editando.temFim && <Input rotulo="Término" aria-label="Término" type="datetime-local" value={editando.fim} onChange={(e) => setEditando({ ...editando, fim: e.target.value })} />}
          <Input rotulo="Contato" aria-label="Contato" value={editando.contato} onChange={(e) => setEditando({ ...editando, contato: e.target.value })} />
          <Button type="submit">Salvar</Button>
          <Button type="button" variante="secundario" onClick={() => setEditando(null)}>Cancelar</Button>
        </form>
      )}
      {m.so_no_csv.length > 0 && (
        <div className="text-sm text-amber-800">
          <p>Só no CSV, fora da conta até você importar o PDF que as contém:</p>
          <ul className="list-disc pl-5">{m.so_no_csv.map((r, i) => <li key={i}>{r.cliente_nome}, término {dataHora(r.fim)}, {numero(r.kwh)} kWh, {reais(r.bruto)}</li>)}</ul>
        </div>
      )}
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
    </div>
  )
}

function DadosDePagamento({ r }) {
  if (!r) return <p className="text-sm text-amber-800">Falta a chave Pix ou a conta do condomínio. Preencha em Editar local.</p>
  const dados = [['Favorecido', r.favorecido], ['CPF ou CNPJ', r.documento], ['Chave Pix', r.pix], ['Banco', r.banco], ['Agência', r.agencia], ['Conta', r.conta]].filter(([, v]) => v)
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      <p className="text-sm font-semibold text-slate-900">Pagar para</p>
      <div className="flex flex-wrap gap-x-8 gap-y-2">{dados.map(([k, v]) => <Copiar key={k} rotulo={k} valor={v} />)}</div>
    </div>
  )
}

function Fechamento({ m, podeEditar, onMudou }) {
  const [justificativa, setJustificativa] = useState('')
  const [motivo, setMotivo] = useState('')
  const [pagando, setPagando] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const c = m.calculo; const t = c.totais
  const travado = m.pendencias.some((p) => p.bloqueia) || !m.recargas.length
  const fechado = m.fechamentos.length > 0
  const mostrarFechar = podeEditar && (!fechado || m.mudou_depois_de_fechar)

  const tentar = async (fn) => { setErro(''); setOcupado(true); try { await fn() } catch (e) { setErro(e.message) } finally { setOcupado(false) } }
  const baixar = (dados) => tentar(() => chargeApi.baixarPdf({ mes: m.mes, ...dados }))
  async function fechar() {
    if (!(await confirmarNaPagina(`Restituição de ${reais(c.restituicao)} para ${m.local.nome}, ${mesBr(m.mes)}. Depois de fechado, só muda com uma nova revisão.`, { titulo: 'Fechar o mês?', botao: 'Fechar mês' }))) return
    await tentar(async () => { await chargeApi.fechar(m.local._id, m.mes, { justificativa, motivo }); setJustificativa(''); setMotivo(''); await onMudou() })
  }

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-6 md:grid-cols-2">
        <div>
          <Linha rotulo={`Recargas (${t.recargas}, ${numero(t.kwh, 3)} kWh)`} valor={reais(t.bruto)} />
          {t.cupons !== 0 && <Linha rotulo="Cupons e ajustes" valor={reais(-t.cupons)} />}
          <Linha rotulo="Taxa do Clube Charger" valor={reais(-t.taxa)} />
          <Linha rotulo="Comissão do gestor" valor={reais(-t.gestao)} />
          <Linha rotulo="Repasse recebido" valor={reais(t.repasse)} forte />
          <Linha rotulo={`Energia a restituir${m.estimado ? ' (estimativa)' : ''}`} valor={c.restituicao === null ? '—' : reais(-c.restituicao)} />
          <Linha rotulo={`Simples${c.aliquota_pct === null ? '' : ` (${numero(c.aliquota_pct, 2).replace(/,?0+$/, '')}% do repasse)`}`} valor={c.simples === null ? '—' : reais(-c.simples)} />
          <Linha rotulo="Resultado" valor={reais(c.resultado)} forte />
        </div>
        <div className="rounded-lg bg-primary-50 p-4">
          <p className="text-sm text-slate-700">{m.estimado ? 'Valor estimado a restituir' : 'Valor a restituir ao condomínio'}</p>
          <p className="text-2xl font-bold text-slate-900">{reais(c.restituicao)}</p>
          {c.tarifa && <p className="mt-2 text-sm text-slate-600">{numero(t.kwh, 3)} kWh × R$ {numero(c.tarifa.valor_kwh, 6)}</p>}
          {c.tarifa && <p className="text-sm text-slate-600">kWh: {reais(c.tarifa.base)} ÷ {numero(c.tarifa.kwh_faturado, 0)}</p>}
          {c.tarifa?.encargos > 0 && <p className="text-sm text-slate-600">Sem {reais(c.tarifa.encargos)} de multa, juros e parcelamento</p>}
          {c.tarifa?.creditos > 0 && <p className="text-sm text-slate-600">{c.tarifa.desconto_credito_pct > 0 ? `Com ${reais(c.tarifa.creditos_pagos)} pagos pelos créditos solares (${reais(c.tarifa.creditos)} menos ${numero(c.tarifa.desconto_credito_pct, 2)}%)` : `Sem descontar ${reais(c.tarifa.creditos)} de crédito solar`}</p>}
        </div>
      </div>

      <DadosDePagamento r={m.local.recebimento} />

      {m.pendencias.length > 0 && (
        <ul className="space-y-1 text-sm">
          {m.pendencias.map((p) => <li key={p.codigo} className={`flex gap-2 ${p.bloqueia ? 'text-red-700' : 'text-amber-800'}`}><AlertTriangle size={16} className="mt-0.5 shrink-0" />{p.texto}</li>)}
        </ul>
      )}
      {m.mudou_depois_de_fechar && <p className="text-sm text-amber-800">Os dados mudaram depois do fechamento. O relatório fechado continua com os valores antigos até você fechar uma nova revisão.</p>}

      {m.fechamentos.map((f) => (
        <div key={f._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
          <span className="font-semibold text-slate-900">Revisão {f.revisao}: {reais(f.restituicao)}</span>
          <span>fechada em {dataHora(f.fechado_em)}{f.motivo ? `, ${f.motivo}` : ''}</span>
          <span>{f.pagamento ? `Pago em ${f.pagamento.data.split('-').reverse().join('/')}` : 'Pagamento não registrado'}</span>
          <span className="flex flex-wrap gap-2">
            <Button tamanho="sm" variante="secundario" icone={Download} onClick={() => baixar({ fechamento: f._id, tipo: 'cliente' })}>Relatório do condomínio</Button>
            <Button tamanho="sm" variante="secundario" icone={Download} onClick={() => baixar({ fechamento: f._id, tipo: 'interno' })}>Relatório interno</Button>
            {podeEditar && !f.pagamento && <Button tamanho="sm" variante="fantasma" onClick={() => setPagando({ id: f._id, data: '', referencia: '' })}>Registrar pagamento</Button>}
          </span>
        </div>
      ))}
      {pagando && (
        <form className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); tentar(async () => { await chargeApi.pagar(pagando.id, pagando); setPagando(null); await onMudou() }) }}>
          <Input rotulo="Data do pagamento" aria-label="Data do pagamento" type="date" required value={pagando.data} onChange={(e) => setPagando({ ...pagando, data: e.target.value })} />
          <Input rotulo="Comprovante (opcional)" aria-label="Comprovante" value={pagando.referencia} onChange={(e) => setPagando({ ...pagando, referencia: e.target.value })} />
          <Button type="submit" carregando={ocupado}>Salvar pagamento</Button>
          <Button type="button" variante="secundario" onClick={() => setPagando(null)}>Cancelar</Button>
        </form>
      )}

      {mostrarFechar && !travado && m.pendencias.length > 0 && (
        <label className="block text-sm font-medium text-slate-700">Por que fechar com estes avisos?
          <textarea className={`${campo} mt-1`} rows={2} maxLength={500} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} />
        </label>
      )}
      {mostrarFechar && fechado && <Input rotulo="Motivo da nova revisão" aria-label="Motivo da nova revisão" value={motivo} onChange={(e) => setMotivo(e.target.value)} />}
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      <div className="flex flex-wrap gap-2">
        {mostrarFechar && <Button onClick={fechar} carregando={ocupado} disabled={travado || ocupado}>{fechado ? 'Fechar nova revisão' : 'Fechar mês'}</Button>}
        {mostrarFechar && m.recargas.length > 0 && <>
          <Button variante="secundario" icone={Download} onClick={() => baixar({ local: m.local._id, tipo: 'cliente' })}>Prévia do condomínio</Button>
          <Button variante="secundario" icone={Download} onClick={() => baixar({ local: m.local._id, tipo: 'interno' })}>Prévia interna</Button>
        </>}
      </div>
    </div>
  )
}

export default function ForteCharge() {
  const { pode } = usePermissao()
  const podeEditar = pode('charge', 'editar')
  const administra = pode('charge', 'administrar')
  const [locais, setLocais] = useState(null)
  const [localId, setLocalId] = useState('')
  const [mes, setMes] = useState(mesAnterior)
  const [m, setM] = useState(null)
  const [form, setForm] = useState(null)   // null | 'novo' | local
  const [erro, setErro] = useState('')
  const pedido = useRef(0)

  const carregarLocais = useCallback(async (escolher) => {
    try {
      const l = await chargeApi.locais()
      setLocais(l); setLocalId((atual) => escolher ?? (atual || l[0]?._id || ''))
    } catch (e) { setErro(e.message); setLocais([]) }
  }, [])
  const carregarMes = useCallback(async () => {
    if (!localId || !mes) return
    const n = ++pedido.current   // resposta atrasada de outro mês não sobrescreve a atual
    try { const d = await chargeApi.mes(localId, mes); if (n === pedido.current) { setM(d); setErro('') } } catch (e) { if (n === pedido.current) { setM(null); setErro(e.message) } }
  }, [localId, mes])
  useEffect(() => { carregarLocais() }, [carregarLocais])
  useEffect(() => { setM(null); carregarMes() }, [carregarMes])

  async function salvarLocal(dados) {
    const l = await chargeApi.salvarLocal(form === 'novo' ? null : form._id, dados)
    setForm(null); await carregarLocais(l._id); await carregarMes()
  }
  async function aposImportar(r) {
    const e = r.estacoes.find((x) => x.local?._id === localId) ?? r.estacoes.find((x) => x.local)
    const novoMes = r.periodo.de.slice(0, 7)
    if (e.local._id === localId && novoMes === mes) await carregarMes()
    else { setLocalId(e.local._id); setMes(novoMes) }
  }

  async function aposEntrada(itens) {
    // A conta pode ter completado o cadastro: sem recarregar, salvar o formulário apagaria o CNPJ.
    setForm(null); await carregarLocais()
    const feitos = itens.filter((i) => i.situacao === 'gravado' && i.local && i.mes)
    const alvo = feitos.find((i) => i.local._id === localId && i.mes === mes) ?? feitos.find((i) => i.tipo === 'recargas') ?? feitos[0]
    if (!alvo || (alvo.local._id === localId && alvo.mes === mes)) await carregarMes()
    else { setLocalId(alvo.local._id); setMes(alvo.mes) }
  }

  if (!locais) return <p className="p-6 text-sm text-slate-500">Carregando…</p>
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-end gap-3">
        {locais.length > 0 && (
          <>
            <label className="min-w-0 text-sm font-medium text-slate-700 sm:min-w-[220px]">Local
              <select className={`${campo} mt-1`} value={localId} onChange={(e) => setLocalId(e.target.value)}>{locais.map((l) => <option key={l._id} value={l._id}>{l.nome}</option>)}</select>
            </label>
            <label className="text-sm font-medium text-slate-700">Mês
              <input type="month" className={`${campo} mt-1`} value={mes} onChange={(e) => setMes(e.target.value)} />
            </label>
          </>
        )}
        {podeEditar && !form && (
          <div className="flex flex-wrap gap-2">
            {localId && <Button variante="secundario" icone={Settings2} onClick={() => setForm(locais.find((l) => l._id === localId))}>Editar local</Button>}
            <Button variante={locais.length ? 'secundario' : 'primario'} icone={Plus} onClick={() => setForm('novo')}>Novo local</Button>
          </div>
        )}
      </div>
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      {!locais.length && !form && !erro && <p className="text-sm text-slate-600">Cadastre o primeiro condomínio para importar as recargas.</p>}
      {form && <Secao titulo={form === 'novo' ? 'Novo local' : 'Editar local'}><FormLocal key={form._id ?? 'novo'} local={form === 'novo' ? null : form} onSalvar={salvarLocal} onCancelar={() => setForm(null)} /></Secao>}
      {locais.length > 0 && podeEditar && (
        <Secao titulo="Carregar arquivos">
          <Entrada mes={mes} onFeito={aposEntrada} />
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer font-medium text-primary-700">Conferir recargas antes de gravar</summary>
            <div className="mt-3"><ImportarRecargas onGravado={aposImportar} /></div>
          </details>
        </Secao>
      )}
      {m && (
        <div key={`${m.local._id}-${m.mes}`} className="space-y-4">
          <Secao titulo="Conta de luz"><ContaDeLuz local={m.local} mes={m.mes} fatura={m.fatura} estimado={m.estimado} podeEditar={podeEditar} onConfirmada={(ref) => (ref === mes ? carregarMes() : setMes(ref))} /></Secao>
          <Secao titulo={`Recargas de ${mesBr(m.mes)}`}><Recargas m={m} podeEditar={podeEditar} onMudou={carregarMes} /></Secao>
          <Secao titulo="Fechamento"><Fechamento m={m} podeEditar={podeEditar} onMudou={carregarMes} /></Secao>
        </div>
      )}
      {administra && locais.length > 0 && <Secao titulo="Acesso dos síndicos"><Acessos locais={locais} /></Secao>}
    </div>
  )
}
