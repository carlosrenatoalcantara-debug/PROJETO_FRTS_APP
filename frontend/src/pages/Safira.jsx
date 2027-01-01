import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Sparkles, Check, X, ExternalLink, RefreshCw, Upload } from 'lucide-react'
import Card, { CardBody } from '../components/ui/Card'
import Button from '../components/ui/Button'
import EstudoSafira from '../components/equipamentos/EstudoSafira'
import FichasDistribuidor from '../components/equipamentos/FichasDistribuidor'
import MedicaoSafira from '../components/equipamentos/MedicaoSafira'
import PainelRepetidos from '../components/equipamentos/PainelRepetidos'
import TabelaGruposMppt, { linhasDoValor } from '../components/equipamentos/TabelaGruposMppt'
import { confirmarNaPagina } from '../components/ui/confirmarNaPagina'
import { linkEdicaoCatalogo } from '../utils/linkEdicaoCatalogo'

/**
 * Safira — pesquisa a ficha técnica de módulos, inversores e baterias com dado faltando
 * e monta a fila de aprovação. Nada entra no catálogo sem o operador aprovar
 * campo a campo; o valor sempre vem de um PDF (link mostrado na linha).
 */
const ROTULO_STATUS = {
  pendente: 'Aguardando aprovação', escolher_modelo: 'Precisa de ajuste no cadastro',
  sem_ficha: 'Ficha não encontrada', sem_novidade: 'Ficha só confirma o cadastro',
  aprovada: 'Aprovada', rejeitada: 'Rejeitada', erro: 'Erro na pesquisa',
}
const COR_STATUS = {
  pendente: 'bg-amber-50 text-amber-800', escolher_modelo: 'bg-orange-50 text-orange-800',
  sem_ficha: 'bg-slate-100 text-slate-600', sem_novidade: 'bg-slate-100 text-slate-600',
  aprovada: 'bg-emerald-50 text-emerald-700', rejeitada: 'bg-slate-100 text-slate-500', erro: 'bg-red-50 text-red-700',
}
const ORIGEM = {
  busca_web: 'achada na web', ficha_guardada: 'ficha já guardada', url_do_cadastro: 'link do cadastro',
  datasheet_do_catalogo: 'PDF guardado no cadastro', grafia_catalogo: 'grafia do catálogo', ficha_enviada: 'enviada por você', ficha_da_serie: 'da mesma série (achada para outro modelo)', correcao_interna: 'o próprio cadastro (unidade ou valor colado)',url_informada: 'link informado', distribuidor: 'publicada pela BelEnergy', descoberta: 'achada na web pela Safira',
}
const ABERTOS = new Set(['pendente', 'escolher_modelo'])
const mostrar = (v) => (v == null || v === '' ? '—' : Array.isArray(v) ? v.join('/') : String(v))
/** Valor no formulário de revisão (array de entradas vira "2/1"). */
const paraTexto = (v) => (v == null ? '' : Array.isArray(v) ? v.join('/') : String(v))
const linkEdicao = (p) => linkEdicaoCatalogo({ tipo: p.tipo, id: p.equipamento_id }) ?? '/equipamentos/safira'
const NOME_TIPO = { modulo: 'Módulo', inversor: 'Inversor', bateria: 'Bateria' }
const dataHora = (d) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')

async function chamar(url, opcoes = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opcoes })
  const corpo = await res.json().catch(() => null)
  if (!res.ok || corpo?.ok === false) throw new Error(corpo?.erro || `Erro ${res.status}`)
  return corpo
}

// Nome antigo de entradas por MPPT: propostas feitas antes de 14/12 ainda o trazem como linha duplicada.
const CAMPOS_OCULTOS = new Set(['strings_por_mppt'])

/**
 * Documento que o usuário deu (PDF enviado, link colado, ficha já guardada no
 * cadastro). Busca na web e ficha de outro modelo da série NÃO entram.
 */
const ORIGENS_CONFIAVEIS = new Set(['ficha_enviada', 'pdf_enviado', 'url_informada', 'datasheet_do_catalogo', 'url_do_cadastro', 'ficha_guardada'])

/**
 * A Safira pode garantir esta linha? (fundo verde na tela, 14/12)
 *  - correção que o próprio cadastro prova; ou
 *  - campo VAZIO no cadastro, lido de documento confiável, sem outra versão da
 *    ficha discordando e sem alerta de leitura na proposta.
 * Valor que diverge do cadastro nunca é "certo": alguém está errado e o operador decide.
 */
export function campoCerto(p, c) {
  if (!p || !c || c.key === 'fabricante' || c.key === 'modelo') return false
  const origem = p.fonte?.origem
  if (origem === 'correcao_interna') return true
  // Longe dos módulos de mesma potência = pode ser coluna errada da ficha: não é certeza.
  return ORIGENS_CONFIAVEIS.has(origem) && c.situacao === 'novo' && !c.outra_versao_diz && !c.duvida && !(p.alertas?.length)
}

/**
 * Cor da linha (14/12): verde = garantido; laranja = dúvida (diz o motivo);
 * vermelho = cadastro errado ou a ficha não trouxe o valor; null = sem motivo
 * de dúvida, mas a fonte não garante (busca na web).
 * Diferença > 10 % dos módulos de mesma potência (`c.duvida`, do servidor) é
 * sempre dúvida, mesmo de ficha do usuário (coluna errada da tabela, 14/12).
 */
export function nivelDaLinha(p, c) {
  if (c?.suspeito || c?.proposto == null || c?.proposto === '') return 'errado'
  if (campoCerto(p, c)) return 'certo'
  if (c.duvida || c.outra_versao_diz || c.situacao !== 'novo' || p?.fonte?.origem === 'ficha_da_serie' || p?.alertas?.length) return 'duvida'
  return null
}
const COR_LINHA = { certo: 'bg-emerald-50 text-emerald-800', duvida: 'bg-amber-50 text-amber-900', errado: 'bg-red-50 text-red-800' }
function motivoDuvida(p, c) {
  if (c.duvida) return `${c.duvida} — confira na ficha (coluna do modelo certo?)`
  if (c.outra_versao_diz) return 'versões da ficha discordam'
  if (p?.fonte?.origem === 'ficha_da_serie') return 'lido da ficha de outro modelo da série'
  if (c.situacao !== 'novo') return 'cadastro e ficha discordam — qual está certo?'
  if (p?.alertas?.length) return 'a leitura tem alertas (acima)'
  return null
}

/** Segunda fonte dos MPPTs (busca web × leitura da ficha), 2026-12-31. Divergência já aparece nos alertas. */
const ROTULO_CONFRONTO = {
  confere: ['✓ MPPTs conferidos no site do fabricante', 'text-emerald-700'],
  indicio: ['MPPTs iguais na web, mas a fonte não é do fabricante (só indício)', 'text-slate-600'],
  diverge: ['✗ MPPTs divergem da conferência na web (ver alerta)', 'text-red-700'],
  inconclusivo: ['Conferência dos MPPTs na web sem resposta aproveitável', 'text-slate-500'],
}
export function ConfrontoMppt({ c }) {
  if (!c?.situacao || !ROTULO_CONFRONTO[c.situacao]) return null
  let [texto, cor] = ROTULO_CONFRONTO[c.situacao]
  // Sem o site do fabricante: 2+ distribuidores iguais confirmam, se não destoarem dos parecidos.
  if (c.situacao === 'confere' && c.base === 'distribuidores') texto = `✓ MPPTs iguais em ${c.sites?.length ?? 2} distribuidores (sem a ficha no site do fabricante)`
  if (c.situacao === 'indicio' && c.pares) { texto = `Distribuidores iguais, mas ${c.pares} — confira`; cor = 'text-amber-800' }
  return (
    <p className={`text-xs font-medium ${cor}`} data-testid="confronto-mppt">
      {texto}{c.nao_conferidos ? ` · ${c.nao_conferidos} valor(es) que uma das fontes não informa` : ''}
      {c.fonte && <> · <a href={c.fonte} target="_blank" rel="noreferrer" className="underline break-all">fonte</a></>}
    </p>
  )
}

const COR_VEREDITO = {
  verde: ['border-emerald-300 bg-emerald-50 text-emerald-900', '🟢'],
  amarelo: ['border-amber-300 bg-amber-50 text-amber-900', '🟡'],
  vermelho: ['border-red-300 bg-red-50 text-red-900', '🔴'],
}

/** Texto para o engenheiro: equipamento, motivos e a tabela da leitura. Sem dado de cliente. */
export function textoParaEngenheiro(p) {
  return [
    `Conferência de ficha técnica: ${[p.fabricante, p.modelo].filter(Boolean).join(' ')} (${(NOME_TIPO[p.tipo] ?? 'equipamento').toLowerCase()})`,
    p.fonte?.modelo_ficha ? `Modelo na ficha: ${p.fonte.modelo_ficha}` : null,
    p.fonte?.url ? `Ficha: ${p.fonte.url}` : null,
    '', 'Por que está em dúvida:', ...(p.veredito?.porque ?? []).map((x) => `- ${x}`),
    ...(p.alertas?.length ? ['', 'Alertas da leitura:', ...p.alertas.map((x) => `- ${x}`)] : []),
    '', 'Valores (cadastro → ficha):',
    ...(p.campos ?? []).map((c) => `- ${c.label}: ${mostrar(c.atual)} → ${c.key === 'grupos_mppt' ? textoGrupos(c.proposto) : mostrar(c.proposto)}`),
  ].filter((x) => x !== null).join('\n')
}
function textoGrupos(gs) {
  if (!Array.isArray(gs)) return mostrar(gs)
  return gs.map((g) => Object.entries(g ?? {}).filter(([, v]) => v != null).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join('/') : v}`).join(', ')).join(' | ')
}

/** Resposta pronta da Safira (2027-01-01): o que fazer, o que olhar e por quê, sem termo técnico. */
export function Veredito({ v }) {
  if (!v?.nivel || !COR_VEREDITO[v.nivel]) return null
  const [cor, bola] = COR_VEREDITO[v.nivel]
  return (
    <div className={`rounded border p-3 text-sm ${cor}`} data-testid="veredito" data-nivel-veredito={v.nivel}>
      <p className="text-base font-semibold"><span aria-hidden="true">{bola}</span> {v.titulo}</p>
      {v.acao && <p className="mt-1">{v.acao}</p>}
      {v.pergunta?.itens?.length > 0 && (
        <ul className="mt-1 list-disc pl-5 font-semibold" aria-label="O que conferir">{v.pergunta.itens.map((x) => <li key={x}>{x}</li>)}</ul>
      )}
      {v.porque?.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer underline">Por quê?</summary>
          <ul className="mt-1 list-disc space-y-1 pl-5">{v.porque.map((x) => <li key={x}>{x}</li>)}</ul>
        </details>
      )}
    </div>
  )
}

/** Com veredito, a parte técnica fica recolhida; sem ele, aparece como antes. */
function ParteTecnica({ recolher, children }) {
  if (!recolher) return <>{children}</>
  return (
    <details className="rounded border border-slate-200 p-2">
      <summary className="cursor-pointer text-sm text-slate-600">Detalhes técnicos (para o engenheiro)</summary>
      <div className="mt-2 space-y-3 overflow-x-auto">{children}</div>
    </details>
  )
}

function Proposta({ p: original, aoDecidir }) {
  const p = { ...original, campos: (original.campos || []).filter((c) => !CAMPOS_OCULTOS.has(c.key)) }
  // Novo vem marcado; divergente só quando a auditoria já apontou o valor do cadastro como incoerente.
  // Com veredito verde/amarelo, entra o que a Safira recomenda (ela deixa de fora a diferença que não importa).
  const v = p.veredito ?? null
  const [marcados, setMarcados] = useState(() => new Set(v && v.nivel !== 'vermelho' && p.status === 'pendente' ? p.campos.filter((c) => v.aprovar.includes(c.key)).map((c) => c.key) : p.campos.filter((c) => c.situacao === 'novo' || c.suspeito).map((c) => c.key)))
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState(null)
  const [feito, setFeito] = useState(null)
  // Revisão: o operador corrige o que a leitura errou antes de aprovar (só o que mudou vai ao servidor).
  const [valores, setValores] = useState({})
  // "Está igual" confirma a marca e o modelo da etiqueta: o cadastro novo nasce com eles.
  const [identidade, setIdentidade] = useState({
    fabricante: p.fabricante ?? (v?.pergunta ? p.fonte?.fabricante_ficha : null) ?? '', modelo: v?.pergunta?.modelo ?? p.modelo ?? '',
  })
  const [copiado, setCopiado] = useState(null)
  const [aproximada, setAproximada] = useState(false)
  const aberta = ABERTOS.has(p.status)
  // A leitura achou a ficha da família e não soube qual coluna é: o operador escolhe aqui.
  const opcoes = p.status === 'escolher_modelo' && (p.fonte?.url || p.fonte?.opcoes?.length) ? (p.fonte.opcoes?.map((o) => o.modelo) ?? p.variantes ?? []) : []
  const [escolha, setEscolha] = useState('')
  const editavel = p.status === 'pendente'

  async function decidir(acao) {
    setOcupado(true); setErro(null)
    try {
      const r = await chamar(`/api/safira/propostas/${p._id}/${acao}`, {
        method: 'POST',
        body: JSON.stringify(acao === 'aprovar' ? { campos: [...marcados], valores, ...(p.novo ? { identidade } : {}), ...(aproximada ? { aproximada: true } : {}) } : {}),
      })
      if (r?.criado) setFeito(r.equipamento_id)
      aoDecidir()
    } catch (e) {
      setErro(e.message)
      // Virou "completar o cadastro existente": recarrega para mostrar a comparação nova.
      if (/virou "completar/.test(e.message ?? '')) aoDecidir()
    } finally { setOcupado(false) }
  }
  async function aprovar() {
    if (v?.nivel === 'vermelho' && !await confirmarNaPagina(
      `${v.porque[0]} Só aprove se o engenheiro já conferiu.`, { titulo: 'Aprovar mesmo assim?', botao: 'O engenheiro conferiu, aprovar', perigo: true })) return
    decidir('aprovar')
  }
  async function enviarAoEngenheiro() {
    const text = textoParaEngenheiro(p)
    try {
      if (navigator.share) { await navigator.share({ text }); return }
      await navigator.clipboard.writeText(text)
      setCopiado('Resumo copiado. Cole na conversa com o engenheiro.')
    } catch (e) { if (e?.name !== 'AbortError') setCopiado('Não consegui compartilhar. Abra os detalhes técnicos e mande um print.') }
  }
  async function escolher() {
    setOcupado(true); setErro(null)
    try {
      await chamar(`/api/safira/propostas/${p._id}/escolher`, { method: 'POST', body: JSON.stringify({ modelo: escolha }) })
      aoDecidir()
    } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  const alternar = (k) => setMarcados((m) => { const n = new Set(m); n.has(k) ? n.delete(k) : n.add(k); return n })
  const arvore = p.campos.find((c) => c.key === 'grupos_mppt') ?? null
  const gruposMppt = 'grupos_mppt' in valores ? valores.grupos_mppt : arvore?.proposto
  const faltamStrings = !!arvore && marcados.has('grupos_mppt') && !(linhasDoValor(gruposMppt)?.every((l) => l.strings > 0))
  const faltam = [...(p.lacunas?.obrigatorios ?? []), ...(p.lacunas?.complementares ?? [])]

  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 max-w-full">
            {p.novo && editavel ? (
              <div className="flex flex-wrap gap-2">
                <input aria-label="Fabricante" placeholder="Fabricante" value={identidade.fabricante}
                  onChange={(e) => setIdentidade((x) => ({ ...x, fabricante: e.target.value }))} className="w-56 max-w-full rounded border border-slate-300 px-2 py-1 text-sm font-semibold" />
                <input aria-label="Modelo" placeholder="Modelo" value={identidade.modelo}
                  onChange={(e) => setIdentidade((x) => ({ ...x, modelo: e.target.value }))} className="w-56 max-w-full rounded border border-slate-300 px-2 py-1 text-sm font-semibold" />
              </div>
            ) : <div className="font-semibold text-slate-900">{p.fabricante} {p.modelo}</div>}
            <div className="text-xs text-slate-500">
              {NOME_TIPO[p.tipo] ?? 'Equipamento'}
              {p.novo ? ` · novo no catálogo${p.fonte?.usos ? ` · usado em ${p.fonte.usos} projeto(s)` : ''}` : ` · faltava: ${faltam.join(', ') || '—'}`} · {p.fonte?.origem === 'ficha_enviada' ? 'lido' : 'pesquisado'} em {dataHora(p.criada_em)}
              {p.decidida_por === 'Safira (automático)' ? ' · cadastrado automaticamente' : ''}
              {p.fonte?.arquivo ? ` · ${p.fonte.arquivo}` : ''}
            </div>
          </div>
          <span className={`text-xs px-2 py-1 rounded ${COR_STATUS[p.status] ?? ''}`}>{ROTULO_STATUS[p.status] ?? p.status}</span>
        </div>

        <Veredito v={v} />
        {p.fonte?.url && (
          <a href={p.fonte.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary-700 hover:underline break-all">
            <ExternalLink size={12} /> Ficha {ORIGEM[p.fonte.origem] ?? ''}{p.fonte.modelo_ficha ? ` — modelo na ficha: ${p.fonte.modelo_ficha}` : ''}: {p.fonte.url}
          </a>
        )}
        {p.mensagem && <p className="text-sm text-slate-700">{p.mensagem}</p>}
        {p.novo && ['escolher_modelo', 'sem_ficha', 'erro'].includes(p.status) && (
          <OutroModelo p={p} aoDecidir={aoDecidir} />
        )}
        {opcoes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select aria-label="Modelo na ficha" value={escolha} onChange={(e) => setEscolha(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
              <option value="">Qual destes é o modelo?</option>
              {opcoes.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <Button tamanho="sm" icone={Check} carregando={ocupado} disabled={!escolha || ocupado} onClick={escolher}>Usar este modelo</Button>
            <span className="text-xs text-slate-500">Os dados aparecem para você conferir antes de aprovar.</span>
          </div>
        )}
        {(p.alertas?.length > 0 || p.confronto_mppt || p.campos.length > 0) && <ParteTecnica recolher={!!v}>
        {p.alertas?.length > 0 && (
          <ul className="rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900" aria-label="Conferir na ficha">
            {p.alertas.map((x) => <li key={x}>⚠ {x}</li>)}
          </ul>
        )}
        <ConfrontoMppt c={p.confronto_mppt} />
        {editavel && <p className="text-xs text-slate-500">Leitura errada? Corrija o valor na coluna “Na ficha” antes de aprovar.</p>}

        {/* MPPTs em árvore, fora da tabela larga: no celular ela ficava cortada (2027-01-01). */}
        {arvore && (
          <section aria-label="MPPTs do inversor" data-nivel={nivelDaLinha(p, arvore) ?? undefined} className={`rounded border border-slate-200 p-2 ${COR_LINHA[nivelDaLinha(p, arvore)] ?? ''}`}>
            <label className="flex items-center gap-2 text-sm font-medium">
              {editavel && <input type="checkbox" aria-label={`Aprovar ${arvore.label}`} checked={marcados.has('grupos_mppt')} onChange={() => alternar('grupos_mppt')} />}
              MPPTs do inversor: strings, corrente e Isc de cada um
            </label>
            <TabelaGruposMppt id={`safira-${p._id}`} valor={gruposMppt} referencia={arvore.atual ?? null} editavel={editavel}
              aoMudar={(g) => setValores((v) => ({ ...v, grupos_mppt: g }))} />
            {nivelDaLinha(p, arvore) === 'duvida' && motivoDuvida(p, arvore) && <p className="text-xs font-medium text-amber-800">? {motivoDuvida(p, arvore)}</p>}
            {arvore.outra_versao_diz && <p className="text-xs text-amber-700">outra versão da ficha diz {textoGrupos(arvore.outra_versao_diz.valor)}</p>}
            {arvore.suspeito && <p className="text-xs text-red-700">cadastro incoerente: {arvore.suspeito}</p>}
          </section>
        )}
        {p.campos.length > 0 && (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500">
              {aberta && p.status === 'pendente' && <th className="w-8" />}
              <th>Campo</th><th>No cadastro</th><th>Na ficha</th><th>Situação</th>
            </tr></thead>
            <tbody>
              {p.campos.filter((c) => c.key !== 'grupos_mppt').map((c) => (
                <tr key={c.key} className={`border-t border-slate-100 ${COR_LINHA[nivelDaLinha(p, c)] ?? ''}`} data-nivel={nivelDaLinha(p, c) ?? undefined}>
                  {aberta && p.status === 'pendente' && (
                    <td><input type="checkbox" aria-label={`Aprovar ${c.label}`} checked={marcados.has(c.key)} onChange={() => alternar(c.key)} /></td>
                  )}
                  <td className="py-1">{c.label}</td>
                  <td>{mostrar(c.atual)}</td>
                  <td className="font-medium">
                    {editavel
                      ? <input aria-label={`Valor ${c.label}`} className="w-24 rounded border border-slate-300 px-1 py-0.5 text-sm sm:w-36"
                          value={c.key in valores ? valores[c.key] : paraTexto(c.proposto)}
                          onChange={(e) => setValores((v) => ({ ...v, [c.key]: e.target.value }))} />
                      : mostrar(c.proposto)}
                    {c.outra_versao_diz && <div className="text-xs text-amber-700">outra versão da ficha diz {mostrar(c.outra_versao_diz.valor)}</div>}
                  </td>
                  <td className="min-w-40 pl-2">
                    {c.situacao === 'novo' ? 'novo' : 'diferente do cadastro'}
                    {campoCerto(p, c) && <div className="text-xs font-medium text-emerald-700">✓ garantido pela {p.fonte?.origem === 'correcao_interna' ? 'correção do próprio cadastro' : 'ficha do fabricante'}</div>}
                    {nivelDaLinha(p, c) === 'duvida' && motivoDuvida(p, c) && <div className="text-xs font-medium text-amber-800">? {motivoDuvida(p, c)}</div>}
                    {c.suspeito && <div className="text-xs text-red-700">cadastro incoerente: {c.suspeito}</div>}
                  </td>
                </tr>
              ))}
              {!p.novo && faltam.filter((k) => !p.campos.some((c) => c.key === k)).map((k) => (
                <tr key={`falta-${k}`} className={`border-t border-slate-100 ${COR_LINHA.errado}`} data-nivel="errado">
                  {aberta && p.status === 'pendente' && <td />}
                  <td className="py-1">{k}</td><td>—</td><td>—</td>
                  <td className="text-xs font-medium">falta: a ficha não informa</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        </ParteTecnica>}

        {editavel && (
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-1" checked={aproximada} onChange={(e) => setAproximada(e.target.checked)} />
            <span>Esta ficha é de um modelo <strong>parecido</strong>, não do exato
              {aproximada && <span className="block text-xs text-amber-800">O cadastro fica marcado como “ficha aproximada”: serve para estudo e não passa na homologação.</span>}</span>
          </label>
        )}
        {editavel && faltamStrings && <p className="text-sm text-amber-800">Abra os detalhes técnicos e preencha quantas strings tem cada MPPT para poder aprovar.</p>}
        {erro && <p className="text-sm text-red-700">{erro}</p>}
        {copiado && <p className="text-sm text-slate-700">{copiado}</p>}
        <div className="flex flex-wrap gap-2">
          {editavel && v?.nivel === 'vermelho' && (
            <Button tamanho="sm" icone={Upload} disabled={ocupado} onClick={enviarAoEngenheiro}>Enviar ao engenheiro</Button>
          )}
          {editavel && !(v?.recomenda === 'rejeitar' && !marcados.size) && (
            <Button tamanho="sm" variante={v?.nivel === 'vermelho' ? 'secundario' : 'primario'} icone={Check} carregando={ocupado} disabled={ocupado || !marcados.size || faltamStrings} onClick={aprovar}>
              {v?.nivel === 'vermelho' ? 'Aprovar mesmo assim' : v?.pergunta ? 'Está igual, aprovar' : v ? 'Aprovar' : `Aprovar ${marcados.size} campo(s)`}
            </Button>
          )}
          {aberta && (
            <Button tamanho="sm" variante="secundario" icone={X} disabled={ocupado} onClick={() => decidir('rejeitar')}>
              {v?.pergunta ? 'Não está igual, rejeitar' : 'Rejeitar'}
            </Button>
          )}
          {p.desfazer && (
            <Button tamanho="sm" variante="secundario" icone={X} carregando={ocupado} disabled={ocupado} onClick={() => decidir('desfazer')}>Desfazer</Button>
          )}
          {(p.equipamento_id || feito) && (
            <Link to={linkEdicao({ ...p, equipamento_id: p.equipamento_id ?? feito })} className="text-sm text-primary-700 hover:underline self-center">Abrir o cadastro</Link>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

/**
 * Ficha enviada: quando o leitor comum do cadastro não resolve, a Safira lê o
 * PDF e monta propostas (cadastro novo ou completar o existente) para aprovar.
 */
export function EnviarFicha({ aoTerminar }) {
  const [arquivos, setArquivos] = useState([])
  const [soProjetos, setSoProjetos] = useState(false)
  const [feitos, setFeitos] = useState([])
  // "Cadastrar por ficha" da página Baterias chega com o tipo já escolhido.
  const [params] = useSearchParams()
  const [tipo, setTipo] = useState(() => (NOME_TIPO[params.get('ficha')] ? params.get('ficha') : 'inversor'))
  const [lendo, setLendo] = useState(false)
  const [msg, setMsg] = useState(null)
  async function ler() {
    setLendo(true); setMsg(null); setFeitos([])
    const so = tipo === 'modulo' && soProjetos
    // Um por vez: a leitura usa cota por minuto. Falha em um arquivo não para os outros.
    for (const [i, arquivo] of arquivos.entries()) {
      if (arquivos.length > 1) setMsg(`Lendo ${i + 1} de ${arquivos.length}: ${arquivo.name}`)
      let texto
      try {
        const fd = new FormData(); fd.append('tipo', tipo); if (so) fd.append('so_projetos', 'true'); fd.append('pdf', arquivo)
        const res = await fetch('/api/safira/ficha', { method: 'POST', body: fd })
        const j = await res.json().catch(() => null)
        if (!res.ok || j?.ok === false) throw new Error(j?.erro || `Erro ${res.status}`)
        const ps = j.propostas ?? []
        const novos = ps.filter((p) => p.novo).length
        const prontos = ps.filter((p) => p.status === 'aprovada').length
        texto = !so ? `${ps.length} modelo(s) lido(s): ${novos} novo(s) no catálogo, ${ps.length - novos} já cadastrado(s). Revise abaixo e aprove.`
          : ps.length ? `${prontos} cadastrado(s), ${ps.length - prontos} para você decidir (${ps.map((p) => p.modelo).join(', ')})`
            : 'nenhum modelo que falte nos projetos'
      } catch (e) { texto = e.message }
      if (arquivos.length === 1) setMsg(texto)
      else setFeitos((f) => [...f, `${arquivo.name}: ${texto}`])
    }
    if (arquivos.length > 1) setMsg(`${arquivos.length} arquivo(s) lido(s).`)
    setLendo(false)
    aoTerminar?.()
  }
  return (
    <Card>
      <CardBody className="space-y-2">
        <h2 className="font-semibold text-slate-800">Cadastrar por ficha</h2>
        <p className="text-sm text-slate-600">
          O leitor do cadastro não colocou o equipamento na lista? Envie a ficha (PDF) aqui. A Safira lê cada modelo, aponta o que
          precisa conferir e monta a proposta. O catálogo só muda quando você aprova.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
            <option value="inversor">Inversor / microinversor</option>
            <option value="modulo">Módulo</option>
            <option value="bateria">Bateria</option>
          </select>
          <input aria-label="PDF da ficha" type="file" multiple className="w-full min-w-0 max-w-full" accept="application/pdf,.pdf" onChange={(e) => setArquivos([...(e.target.files ?? [])])} />
          {tipo === 'modulo' && (
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={soProjetos} onChange={(e) => setSoProjetos(e.target.checked)} />
              Só os modelos usados em projetos que faltam no catálogo (cadastra direto quando os números conferem)
            </label>
          )}
          <Button tamanho="sm" icone={Upload} carregando={lendo} disabled={!arquivos.length || lendo} onClick={ler}>
            {lendo ? 'Lendo a ficha (até 1 min)…' : 'Ler ficha'}
          </Button>
        </div>
        {msg && <p className="text-sm text-slate-700" role="status">{msg}</p>}
        {feitos.length > 0 && <ul className="text-xs text-slate-600" aria-label="Resultado por arquivo">{feitos.map((f) => <li key={f}>{f}</li>)}</ul>}
      </CardBody>
    </Card>
  )
}

/** Rótulos dos campos que aparecem no resumo da unificação. */
const rotuloCampo = (k) => ({ corrente_ac_saida: 'Corrente CA (A)', potencia_kw: 'Potência (kW)', potencia_wp: 'Potência (Wp)', datasheet_url: 'link da ficha', ficha_fabricante: 'ficha do fabricante' }[k] ?? k)

/** Texto da confirmação: o que fica, o que entra, o que diverge e onde troca. */
export function textoUnificacao(s) {
  const refs = Object.entries(s.referencias ?? {}).map(([c, n]) => `${n} ${c === 'ProjetoFV' ? 'projeto(s) FV' : c}`).join(', ')
  return [
    `Fica: ${s.manter.fabricante} ${s.manter.modelo}`,
    `Sai: ${s.remover.fabricante} ${s.remover.modelo}`,
    s.preenchidos.length ? `Entra no que fica: ${s.preenchidos.map(rotuloCampo).join(', ')}` : 'Nada novo entra no que fica.',
    s.conflitos.length ? `Valores diferentes (fica o do que fica; confira na ficha): ${s.conflitos.map((c) => `${rotuloCampo(c.key)} ${c.manter} × ${c.remover}`).join('; ')}` : null,
    refs ? `Troca a referência em: ${refs}${s.projetos?.length ? ` (${s.projetos.join(', ')})` : ''}` : 'Nenhum projeto usa o que sai.',
    'O cadastro que sai é apagado (uma cópia fica guardada).',
  ].filter(Boolean).join('\n\n')
}

/** Duplicatas do catálogo: a Safira aponta e unifica com a sua confirmação. */
function Duplicatas() {
  const navigate = useNavigate()
  const [versao, setVersao] = useState(0)
  const [aviso, setAviso] = useState(null)
  async function unificar(manter, i) {
    setAviso(null)
    try {
      const sim = await chamar('/api/safira/unificar', { method: 'POST', body: JSON.stringify({ manter, remover: i._id }) })
      if (!(await confirmarNaPagina(textoUnificacao(sim), { titulo: 'Unificar cadastros repetidos', botao: 'Unificar', perigo: true }))) return
      const feito = await chamar('/api/safira/unificar', { method: 'POST', body: JSON.stringify({ manter, remover: i._id, confirmar: true }) })
      setAviso(`${feito.remover.modelo} unificado em ${feito.manter.modelo}.${feito.conflitos.length ? ' Confira na ficha: ' + feito.conflitos.map((c) => `${rotuloCampo(c.key)} ${c.manter} × ${c.remover}`).join('; ') + '.' : ''}`)
      setVersao((v) => v + 1)
    } catch (e) { setAviso(e.message) }
  }
  const editar = (tipo) => (id) => navigate(`/equipamentos/${tipo === 'modulo' ? 'modulos' : 'inversores'}?editar=${id}`)
  return (
    <div className="space-y-3">
      <h2 className="font-semibold text-slate-800">Integridade do catálogo: cadastros repetidos</h2>
      <p className="text-sm text-slate-600">
        O mesmo equipamento cadastrado duas vezes (ou com erro de digitação no modelo) confunde a escolha no projeto e o
        formulário da concessionária. "Unificar" passa para o cadastro que fica o que lhe falta, troca a referência nos
        projetos e apaga o repetido — você vê o resumo antes de confirmar.
      </p>
      {aviso && <p className="text-sm text-slate-700" role="status">{aviso}</p>}
      <PainelRepetidos tipo="modulo" titulo="módulos" versaoLista={versao} aoUnificar={unificar} aoEditar={editar('modulo')} />
      <PainelRepetidos tipo="inversor" titulo="inversores" versaoLista={versao} aoUnificar={unificar} aoEditar={editar('inversor')} />
    </div>
  )
}

const TEXTO_ORFAOS = {
  modulo: { titulo: 'Placas sem cadastro nos projetos', coisa: 'placa', dialogo: 'Religar placa ao catálogo' },
  inversor: { titulo: 'Inversores sem cadastro nos projetos', coisa: 'inversor (ou micro)', dialogo: 'Religar inversor ao catálogo' },
}
const potenciaSugerida = (s) => (s.potencia_wp ? `${s.potencia_wp} W` : s.potencia_kw ? `${s.potencia_kw} kW` : '?')

/**
 * Equipamento de projeto sem ficha certa (2026-12-31, "SOLIS 50K"): religar os
 * projetos a um cadastro do catálogo (mesma marca e potência) ou digitar o
 * modelo certo para a Safira pesquisar na hora.
 */
export function OutroModelo({ p, aoDecidir }) {
  const [catalogo, setCatalogo] = useState(p.fonte?.catalogo ?? null)
  const [para, setPara] = useState('')
  const [digitado, setDigitado] = useState('')
  const [ocupado, setOcupado] = useState(null)
  const [aviso, setAviso] = useState(null)
  useEffect(() => {
    if (catalogo !== null || p.tipo !== 'inversor') return
    let vivo = true
    chamar(`/api/safira/propostas/${p._id}/catalogo`).then((r) => vivo && setCatalogo(r.opcoes ?? [])).catch(() => vivo && setCatalogo([]))
    return () => { vivo = false }
  }, [catalogo, p._id, p.tipo])
  async function religarA() {
    const e = catalogo.find((c) => c._id === para)
    if (!e || !(await confirmarNaPagina(`Os projetos que usam "${p.fabricante ?? ''} ${p.modelo}" passam a usar ${e.fabricante} ${e.modelo} (${e.potencia_kw} kW). Só a referência muda.`, { titulo: 'Religar projetos', botao: 'Religar' }))) return
    setOcupado('religar'); setAviso(null)
    try {
      const r = await chamar(`/api/safira/propostas/${p._id}/religar`, { method: 'POST', body: JSON.stringify({ para }) })
      setAviso(`Religado a ${r.para.modelo} em ${r.trocados} projeto(s).`)
      aoDecidir()
    } catch (err) { setAviso(err.message) } finally { setOcupado(null) }
  }
  async function pesquisar() {
    setOcupado('pesquisar'); setAviso('Pesquisando a ficha… pode levar até 1 minuto.')
    try {
      const r = await chamar(`/api/safira/propostas/${p._id}/pesquisar-modelo`, { method: 'POST', body: JSON.stringify({ modelo: digitado }) })
      setAviso(r.status === 'pendente' ? 'Ficha achada: confira os dados e aprove.' : r.mensagem ?? 'Pesquisa feita.')
      aoDecidir()
    } catch (err) { setAviso(err.message) } finally { setOcupado(null) }
  }
  return (
    <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-2 text-sm" aria-label="Outro modelo">
      {catalogo?.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Cadastro do catálogo" value={para} onChange={(e) => setPara(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
            <option value="">Já está no catálogo? Escolha</option>
            {catalogo.map((c) => <option key={c._id} value={c._id}>{c.fabricante} {c.modelo} ({c.potencia_kw} kW){c.utilizavel ? '' : ' · incompleto'}</option>)}
          </select>
          <Button tamanho="sm" variante="secundario" carregando={ocupado === 'religar'} disabled={!para || !!ocupado} onClick={religarA}>Religar projetos a este</Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Modelo correto" placeholder="Modelo correto (etiqueta ou nota)" value={digitado}
          onChange={(e) => setDigitado(e.target.value)} className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1" />
        <Button tamanho="sm" icone={RefreshCw} carregando={ocupado === 'pesquisar'} disabled={digitado.trim().length < 4 || !!ocupado} onClick={pesquisar}>Pesquisar este modelo</Button>
      </div>
      {aviso && <p className="text-xs text-slate-700" role="status">{aviso}</p>}
    </div>
  )
}

/** Texto inicial da busca: marca + potência ("SOLIS 50K" → "SOLIS 50"). */
export function buscaInicial(o) {
  const pot = String(o?.modelo ?? '').match(/(\d+(?:[.,]\d+)?)\s*K/i)?.[1] ?? String(o?.modelo ?? '').match(/(\d{3})\s*W?/i)?.[1] ?? ''
  return [o?.marca, pot.replace(',', '.')].filter(Boolean).join(' ')
}

/** Órfão sem sugestão: o operador acha no catálogo o cadastro certo e religa. */
export function EscolherNoCatalogo({ tipo, orfao, aoEscolher }) {
  const [q, setQ] = useState(() => buscaInicial(orfao))
  const [opcoes, setOpcoes] = useState(null)
  const [erro, setErro] = useState(null)
  useEffect(() => {
    if (q.trim().length < 2) { setOpcoes([]); return undefined }
    let vivo = true
    const t = setTimeout(() => {
      chamar(`/api/safira/orfaos/catalogo?tipo=${tipo}&q=${encodeURIComponent(q)}`)
        .then((r) => vivo && (setOpcoes(r.opcoes ?? []), setErro(null))).catch((e) => vivo && setErro(e.message))
    }, 300)
    return () => { vivo = false; clearTimeout(t) }
  }, [q, tipo])
  const pot = (e) => (e.potencia_kw ? `${e.potencia_kw} kW` : e.potencia_wp ? `${e.potencia_wp} W` : '—')
  return (
    <div className="mt-1 space-y-1 rounded border border-slate-200 bg-white p-2" aria-label="Escolher no catálogo">
      <input aria-label="Buscar no catálogo" value={q} onChange={(e) => setQ(e.target.value)} placeholder="marca, modelo ou potência"
        className="w-full rounded border border-slate-300 px-2 py-1 text-sm" />
      {erro && <p className="text-red-700">{erro}</p>}
      {opcoes?.length === 0 && <p className="text-slate-500">Nada no catálogo com esse texto. Tente só a marca, ou envie a ficha em "Cadastrar por ficha".</p>}
      <ul className="divide-y divide-slate-100">
        {(opcoes ?? []).map((e) => (
          <li key={e._id} className="flex items-center justify-between gap-2 py-1">
            <span>{e.fabricante} <b>{e.modelo}</b> · {pot(e)}{e.utilizavel ? '' : ' · incompleto'}</span>
            <Button tamanho="sm" variante="secundario" onClick={() => aoEscolher(e)}>Religar</Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Ficha (PDF ou link) direto no equipamento do projeto: a proposta já nasce ligada a ele. */
export function AnexarFicha({ tipo, orfao, aoLer }) {
  const [arquivo, setArquivo] = useState(null)
  const [link, setLink] = useState('')
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState(null)
  async function ler() {
    setLendo(true); setErro(null)
    try {
      const fd = new FormData(); fd.append('tipo', tipo); fd.append('id', orfao.id)
      if (arquivo) fd.append('pdf', arquivo); else fd.append('url', link.trim())
      const res = await fetch('/api/safira/orfaos/ficha', { method: 'POST', body: fd })
      const j = await res.json().catch(() => null)
      if (!res.ok || j?.ok === false) throw new Error(j?.erro || `Erro ${res.status}`)
      await aoLer(j)
    } catch (e) { setErro(e.message) } finally { setLendo(false) }
  }
  return (
    <div className="mt-1 space-y-2 rounded border border-slate-200 bg-white p-2" aria-label="Anexar ficha">
      <input aria-label={`PDF da ficha de ${orfao.modelo}`} className="w-full min-w-0 max-w-full" type="file" accept="application/pdf,.pdf" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
      <input aria-label={`Link da ficha de ${orfao.modelo}`} type="url" placeholder="ou cole o link do PDF" value={link} disabled={!!arquivo}
        onChange={(e) => setLink(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1 text-sm" />
      <Button tamanho="sm" icone={Upload} carregando={lendo} disabled={lendo || (!arquivo && !/^https?:\/\/\S+$/i.test(link.trim()))} onClick={ler}>
        {lendo ? 'Lendo a ficha (até 1 min)…' : 'Ler esta ficha'}
      </Button>
      {erro && <p className="text-red-700" role="alert">{erro}</p>}
    </div>
  )
}

/** Placa ou inversor de projeto cujo cadastro sumiu: religar ao cadastro do catálogo, com a sua confirmação. */
export function PlacasOrfas({ tipo = 'modulo', aoMudar, rodando = false, versao = '' }) {
  const t = TEXTO_ORFAOS[tipo] ?? TEXTO_ORFAOS.modulo
  const [lista, setLista] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [aberto, setAberto] = useState(false)
  const [escolhendo, setEscolhendo] = useState(null)
  const [anexando, setAnexando] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const carregar = useCallback(async () => {
    try { setLista((await chamar(tipo === 'inversor' ? '/api/safira/orfaos?tipo=inversor' : '/api/safira/orfaos')).orfaos ?? []) } catch (e) { setAviso(e.message) }
  }, [tipo])
  useEffect(() => { if (aberto && lista === null) carregar() }, [aberto, lista, carregar])
  // Rodada terminou ou proposta foi decidida: o motivo de cada um mudou.
  const versaoLida = useRef(versao)
  useEffect(() => {
    if (versaoLida.current === versao) return
    versaoLida.current = versao
    if (aberto) carregar(); else setLista(null)
  }, [versao, aberto, carregar])
  async function religar(o, escolhido = null) {
    setAviso(null)
    try {
      const para = escolhido?._id ?? o.sugestao._id
      const sim = await chamar('/api/safira/religar', { method: 'POST', body: JSON.stringify({ de: o.id, para }) })
      const n = sim.referencias?.ProjetoFV ?? 0
      if (!Object.values(sim.referencias ?? {}).some((x) => x > 0)) {
        // Já religado (outro toque ou outra aba): só atualiza a lista.
        setAviso(`${o.modelo}: nenhum projeto aponta mais para o cadastro antigo (já religado).`)
        setLista((l) => l.filter((x) => x.id !== o.id))
        return
      }
      const texto = [`No projeto: ${o.marca ?? ''} ${o.modelo ?? ''}`.trim(), `Passa a usar: ${sim.para.fabricante} ${sim.para.modelo}`,
        `${n} projeto(s) trocam só a referência; quantidade e o resto do projeto não mudam.`].join('\n\n')
      if (!(await confirmarNaPagina(texto, { titulo: t.dialogo, botao: 'Religar' }))) return
      const feito = await chamar('/api/safira/religar', { method: 'POST', body: JSON.stringify({ de: o.id, para, confirmar: true }) })
      setAviso(`${o.modelo} religado a ${feito.para.modelo} em ${feito.trocados} projeto(s).`)
      setLista((l) => l.filter((x) => x.id !== o.id))
    } catch (e) { setAviso(e.message) }
  }
  /** Busca na hora: todos os que faltam (sem ids) ou só um. */
  async function pesquisar(ids = null) {
    setOcupado(true); setAviso(null)
    try {
      const r = await chamar('/api/safira/orfaos/pesquisar', { method: 'POST', body: JSON.stringify({ tipo, ...(ids ? { ids } : {}) }) })
      setAviso(r.rodada ? `Pesquisando ${r.alvos.length}: ${r.alvos.map((a) => a.rotulo).join(', ')}. Cada um leva de 1 a 3 minutos.`
        : `Nada para pesquisar agora.${r.ignorados?.[0] ? ` ${r.ignorados[0].rotulo}: ${r.ignorados[0].motivo}` : ''}`)
      aoMudar?.()
    } catch (e) { setAviso(e.message) } finally { setOcupado(false) }
  }
  /** Mesmo modelo e mesma potência: uma confirmação só para todos. */
  async function religarTodos(itens) {
    const texto = [`${itens.length} modelo(s) passam a usar o cadastro de mesmo nome. Só a referência muda.`,
      itens.map((o) => `${o.marca ?? ''} ${o.modelo} → ${o.sugestao.fabricante} ${o.sugestao.modelo} (${o.projetos} projeto(s))`.trim()).join('\n')].join('\n\n')
    if (!(await confirmarNaPagina(texto, { titulo: t.dialogo, botao: 'Religar todos' }))) return
    setOcupado(true); setAviso(null)
    let projetos = 0; const feitos = new Set(); const falhas = []
    for (const o of itens) {
      try {
        projetos += (await chamar('/api/safira/religar', { method: 'POST', body: JSON.stringify({ de: o.id, para: o.sugestao._id, confirmar: true }) })).trocados ?? 0
        feitos.add(o.id)
      } catch (e) { falhas.push(`${o.modelo}: ${e.message}`) }
    }
    setLista((l) => l.filter((x) => !feitos.has(x.id)))
    setAviso(`${feitos.size} modelo(s) religado(s) em ${projetos} projeto(s).${falhas.length ? ` Não religou: ${falhas.join('; ')}` : ''}`)
    setOcupado(false)
  }
  async function fichaLida(o, r) {
    setAnexando(null)
    setAviso(r.proposta?.status === 'escolher_modelo' ? `Ficha de ${o.modelo} lida: diga qual é o modelo em "Para você decidir".`
      : `Ficha de ${o.modelo} lida: confira e aprove em "Para você decidir". Aprovar já religa os projetos.`)
    aoMudar?.()
    // O modelo da ficha já está cadastrado: falta só religar (com a sua confirmação).
    if (r.ja_no_catalogo) await religar(o, r.ja_no_catalogo)
    await carregar()
  }
  // Arquivo do SolarMarket: orçamento antigo é refeito com equipamento novo. Enriquece o catálogo, não é pendência.
  const ativos = (lista ?? []).filter((o) => !o.historico)
  const historicos = (lista ?? []).filter((o) => o.historico)
  const comSugestao = ativos.filter((o) => o.sugestao)
  const semSugestao = ativos.filter((o) => !o.sugestao)
  const iguais = comSugestao.filter((o) => o.nivel === 'mesmo_modelo')
  const aPesquisar = (lista ?? []).filter((o) => !o.sugestao && o.situacao?.pesquisavel && !['escolher', 'rejeitada'].includes(o.situacao.codigo))
  const itemSugerido = (o) => (
    <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
      <span>
        <span className="text-slate-500">{o.marca} </span><span className="font-medium text-slate-900">{o.modelo}</span>
        <span className="text-xs text-slate-500"> · {o.projetos} projeto(s)</span>
        <span className="block text-xs text-slate-700">→ {o.sugestao.fabricante} {o.sugestao.modelo} ({potenciaSugerida(o.sugestao)})
          {o.nivel === 'provavel' && <span className="text-amber-800"> · confira: o nome não é igual</span>}
          {!o.sugestao.utilizavel && <span className="text-amber-800"> · cadastro ainda incompleto</span>}</span>
      </span>
      <Button tamanho="sm" variante="secundario" onClick={() => religar(o)}>Religar</Button>
    </li>
  )
  const itemSemCadastro = (o) => (
    <li key={o.id}>
      {o.marca} {o.modelo} · {o.projetos} projeto(s)
      {o.situacao && <span className="block text-slate-700">{o.situacao.texto}</span>}
      {o.situacao?.pesquisavel && <><button type="button" className="text-primary-700 underline disabled:text-slate-400" disabled={ocupado || rodando} onClick={() => pesquisar([o.id])}>pesquisar agora</button>{' · '}</>}
      <button type="button" className="text-primary-700 underline" onClick={() => setAnexando((x) => (x === o.id ? null : o.id))}>{anexando === o.id ? 'fechar ficha' : 'anexar ficha'}</button>{' · '}
      <button type="button" className="text-primary-700 underline" onClick={() => setEscolhendo((x) => (x === o.id ? null : o.id))}>
        {escolhendo === o.id ? 'fechar' : 'já está no catálogo? escolher'}</button>
      {escolhendo === o.id && <EscolherNoCatalogo tipo={tipo} orfao={o} aoEscolher={(e) => religar(o, e)} />}
      {anexando === o.id && <AnexarFicha tipo={tipo} orfao={o} aoLer={(r) => fichaLida(o, r)} />}
    </li>
  )
  return (
    <section aria-label={t.titulo} className="space-y-2">
      <h2 className="font-semibold text-slate-800">{t.titulo}</h2>
      <p className="text-sm text-slate-600">
        Projetos cujo {t.coisa} aponta para um cadastro que não existe mais: a engenharia não acha
        os dados. "Religar" troca só a referência para o cadastro do catálogo.
      </p>
      <button type="button" className="text-sm text-primary-700 hover:underline" onClick={() => setAberto((v) => !v)}>{aberto ? 'Esconder' : 'Ver a lista'}</button>
      {aviso && <p className="text-sm text-slate-700" role="status">{aviso}</p>}
      {aberto && lista === null && <p className="text-sm text-slate-500">Carregando…</p>}
      {aberto && lista && (
        <>
          <div className="flex flex-wrap gap-2">
            {iguais.length > 1 && <Button tamanho="sm" variante="secundario" disabled={ocupado} onClick={() => religarTodos(iguais)}>Religar todos os de mesmo modelo ({iguais.length})</Button>}
            {aPesquisar.length > 0 && <Button tamanho="sm" icone={Sparkles} carregando={ocupado} disabled={ocupado || rodando} onClick={() => pesquisar()}>Pesquisar os que faltam ({aPesquisar.length})</Button>}
          </div>
          <ul className="divide-y divide-slate-100 rounded border border-slate-200 bg-white text-sm" aria-label="Com cadastro sugerido">
            {comSugestao.map(itemSugerido)}
          </ul>
          {semSugestao.length > 0 && (
            <details open className="text-sm text-slate-600">
              <summary>{semSugestao.length} modelo(s) sem cadastro no catálogo ({semSugestao.reduce((n, o) => n + o.projetos, 0)} projetos) — precisam da ficha</summary>
              <ul className="mt-1 space-y-2 text-xs">{semSugestao.map(itemSemCadastro)}</ul>
            </details>
          )}
          {ativos.length === 0 && <p className="text-sm text-slate-600">Nenhuma pendência em projeto atual.</p>}
          {historicos.length > 0 && (
            <details className="text-sm text-slate-600">
              <summary>Arquivo do SolarMarket: {historicos.length} modelo(s) — não é pendência</summary>
              <p className="mt-1 text-xs">Orçamentos antigos são refeitos com equipamento novo, então você não precisa fazer nada. A Safira pesquisa estes depois dos projetos atuais, para enriquecer o catálogo. Se um projeto for marcado como aprovado ou entrar em homologação, ele volta para a lista de cima.</p>
              <ul className="mt-1 space-y-2 text-xs">{historicos.map((o) => (o.sugestao ? itemSugerido(o) : itemSemCadastro(o)))}</ul>
            </details>
          )}
        </>
      )}
    </section>
  )
}

export default function Safira() {
  const [estado, setEstado] = useState(null)
  const [propostas, setPropostas] = useState([])
  const [erro, setErro] = useState(null)
  const [disparando, setDisparando] = useState(false)
  const [nada, setNada] = useState(false)
  const [verHistorico, setVerHistorico] = useState(false)
  const [atualizando, setAtualizando] = useState(false)
  const [atualizadoEm, setAtualizadoEm] = useState(null)

  const carregar = useCallback(async () => {
    try {
      const [e, p] = await Promise.all([chamar('/api/safira/estado'), chamar('/api/safira/propostas?limite=200')])
      setEstado(e); setPropostas(p.propostas ?? []); setErro(null)
      return true
    } catch (err) { setErro(err.message); return false }
  }, [])

  // Botão Atualizar: mostra que está buscando e quando terminou (antes não dava sinal nenhum).
  async function atualizar() {
    setAtualizando(true); setAtualizadoEm(null)
    try { if (await carregar()) setAtualizadoEm(new Date()) } finally { setAtualizando(false) }
  }

  useEffect(() => { carregar() }, [carregar])
  // Enquanto pesquisa, atualiza a cada 10 s.
  useEffect(() => {
    if (!estado?.rodando) return undefined
    const t = setInterval(carregar, 10000)
    return () => clearInterval(t)
  }, [estado?.rodando, carregar])

  async function rodar() {
    setDisparando(true); setErro(null); setNada(false)
    try { const r = await chamar('/api/safira/rodar', { method: 'POST', body: '{}' }); setNada(r?.rodada === null); await carregar() } catch (e) { setErro(e.message) } finally { setDisparando(false) }
  }

  // Só a proposta mais recente de cada equipamento entra na fila.
  const recentes = useMemo(() => {
    const vistos = new Set()
    // Cadastro novo ainda sem equipamento: cada proposta é a sua própria chave.
    // O mesmo modelo também é uma chave só: um cartão antigo (ex.: Osda sem dados,
    // de antes da correção do leitor) some quando há um mais novo do mesmo modelo.
    const doModelo = (p) => `${p.tipo}:${String(p.modelo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`
    return propostas.filter((p) => {
      const chaves = [p.fonte?.chave_projeto ?? p.equipamento_id ?? p._id, p.modelo ? doModelo(p) : null].filter(Boolean)
      if (chaves.some((k) => vistos.has(k))) return false
      chaves.forEach((k) => vistos.add(k))
      return true
    })
  }, [propostas])
  // Cadastrados nos últimos 7 dias (pela Safira ou por você): conferir, ajustar ou apagar no cadastro.
  const novosNoCatalogo = recentes.filter((p) => p.status === 'aprovada' && p.novo && p.equipamento_id
    && p.decidida_em && Date.now() - new Date(p.decidida_em).getTime() < 7 * 86400000)
  // Aprovadas sozinha: à vista por 7 dias, com o botão de desfazer.
  const sozinhas = recentes.filter((p) => p.desfazer && p.decidida_em && Date.now() - new Date(p.decidida_em).getTime() < 7 * 86400000)
  const abertas = recentes.filter((p) => ABERTOS.has(p.status))
  const historico = recentes.filter((p) => !ABERTOS.has(p.status))
  const r = estado?.rodada
  const versaoFila = `${!!estado?.rodando}|${abertas.map((p) => `${p._id}:${p.status}`).join(',')}`

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2"><Sparkles size={22} /> Safira</h1>
          <p className="text-sm text-slate-600">
            Cuida da integridade do catálogo de módulos, inversores e baterias: pesquisa a ficha do fabricante (Gemini com Google e Claude
            com busca na web), lê o PDF e propõe os dados que faltam e a marca e o modelo como o fabricante escreve — o que vai
            no formulário da concessionária. Padroniza a grafia da marca (ex.: DEYE → Deye) e unifica cadastros repetidos. Também procura a ficha dos módulos usados nos projetos (inclusive os importados do
            SolarMarket) que não estão no catálogo: cadastra sozinha quando a ficha é do mesmo modelo e os números conferem; na
            dúvida, deixa para você decidir. Cadastro que já existe só muda com a sua aprovação, a não ser que você ligue a aprovação automática no fim desta página.
            Roda sozinha todo dia às 6h, 12h e 18h enquanto houver lacuna, e pelo botão Safira no unifilar e na homologação.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {atualizadoEm && !erro && (
            <span className="text-xs text-emerald-700" role="status">
              Atualizado às {atualizadoEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <Button variante="secundario" icone={RefreshCw} carregando={atualizando} onClick={atualizar}>Atualizar</Button>
          <Button icone={Sparkles} carregando={disparando || estado?.rodando} onClick={rodar}>
            {estado?.rodando ? 'Pesquisando…' : 'Pesquisar agora'}
          </Button>
        </div>
      </div>

      {r && (
        <div className="text-sm text-slate-600">
          {estado.rodando
            ? `Pesquisando: ${r.processados ?? 0} de ${r.alvos ?? '?'} equipamento(s). Cada um leva de 1 a 3 minutos.`
            : `Última pesquisa: ${dataHora(r.terminada_em ?? r.iniciada_em)} (${r.gatilho === 'agendada' ? 'automática' : 'manual'}) — ${r.processados ?? 0} equipamento(s).${r.erro ? ` Erro: ${r.erro}` : ''}`}
          {!estado.rodando && /cota|crédito|429/i.test(String(r.erro ?? '')) && (
            <span className="block text-amber-800">A busca automática na web está parada por falta de cota/crédito das IAs (conta Google/Anthropic). Enquanto isso, envie o PDF da ficha em "Cadastrar por ficha".</span>
          )}
        </div>
      )}
      {estado?.cota_busca && (
        // Trava de custo: a busca do Google pelo Gemini para na cota grátis do mês (2026-12-31).
        <p className="text-xs text-slate-500" data-testid="cota-busca">
          Busca Google (Gemini) neste mês: {estado.cota_busca.usadas} de {estado.cota_busca.cota} grátis
          {estado.cota_busca.usadas >= estado.cota_busca.cota ? ' — esgotada; volta no mês que vem.' : '.'}
        </p>
      )}
      {nada && <p className="text-sm text-slate-700" role="status">Nada a pesquisar agora: tudo já foi pesquisado há pouco ou espera a sua decisão. Para insistir num equipamento de projeto, use "pesquisar agora" na lista dele, abaixo.</p>}
      {erro && <p className="text-sm text-red-700">{erro}</p>}

      <EnviarFicha aoTerminar={carregar} />

      <h2 className="font-semibold text-slate-800">Para você decidir ({abertas.length})</h2>
      {abertas.length === 0 && <p className="text-sm text-slate-500">Nenhuma proposta aguardando.</p>}
      {abertas.map((p) => <Proposta key={`${p._id}-${p.status}`} p={p} aoDecidir={carregar} />)}

      {sozinhas.length > 0 && (
        <details aria-label="Aprovadas por mim nos últimos 7 dias" className="space-y-2">
          <summary className="cursor-pointer font-semibold text-slate-800">Aprovei sozinha nos últimos 7 dias ({sozinhas.length}) <span className="text-xs font-normal text-slate-500">— se algo estiver errado, desfaça</span></summary>
          {sozinhas.map((p) => <Proposta key={`auto-${p._id}`} p={p} aoDecidir={carregar} />)}
        </details>
      )}

      {novosNoCatalogo.length > 0 && (
        // Já está no catálogo: nada a decidir aqui. Fica recolhido, só como consulta;
        // os avisos da hora da aprovação não voltam (foram vistos ao aprovar).
        <details aria-label="Cadastrados nos últimos 7 dias" className="space-y-1">
          <summary className="cursor-pointer font-semibold text-slate-800">Cadastrados nos últimos 7 dias ({novosNoCatalogo.length}) <span className="text-xs font-normal text-slate-500">— já estão no catálogo, nada a decidir</span></summary>
          <p className="text-xs text-slate-500">Para conferir, ajustar ou apagar, abra o cadastro.</p>
          <ul className="divide-y divide-slate-100 rounded border border-slate-200 bg-white text-sm">
            {novosNoCatalogo.map((p) => (
              <li key={p._id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                <span>
                  <span className="font-medium text-slate-900">{p.fabricante} {p.modelo}</span>
                  <span className="text-xs text-slate-500"> · {p.decidida_por?.startsWith('Safira') ? 'pela Safira' : `aprovado por ${p.decidida_por ?? '—'}`} · {dataHora(p.decidida_em)}</span>
                </span>
                <Link to={linkEdicao(p)} className="text-primary-700 hover:underline">Abrir o cadastro</Link>
              </li>
            ))}
          </ul>
        </details>
      )}

      <PlacasOrfas versao={versaoFila} rodando={!!estado?.rodando} aoMudar={carregar} />
      <PlacasOrfas versao={versaoFila} tipo="inversor" rodando={!!estado?.rodando} aoMudar={carregar} />

      <button type="button" className="text-sm text-primary-700 hover:underline" onClick={() => setVerHistorico((v) => !v)}>
        {verHistorico ? 'Esconder' : 'Ver'} o histórico ({historico.length})
      </button>
      {verHistorico && historico.map((p) => <Proposta key={p._id} p={p} aoDecidir={carregar} />)}

      <FichasDistribuidor aoTerminar={carregar} />
      <EstudoSafira aoTerminar={carregar} />
      <MedicaoSafira />

      <Duplicatas />
    </div>
  )
}
