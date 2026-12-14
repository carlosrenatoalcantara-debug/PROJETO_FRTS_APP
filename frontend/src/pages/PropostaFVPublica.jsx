import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

/**
 * PropostaFVPublica — a página que o CLIENTE abre (FV-UX-035).
 *
 * Sem login: o token do link é a credencial. Serve o envio canônico, que é
 * por GRUPO — a proposta completa ou só a opção enviada ("Enviar apenas esta
 * opção"), conforme o envio deste link.
 *
 * 2026-12-01 — a página É o documento:
 *   1. o PDF da proposta (o mesmo do escritório, só com as opções do envio);
 *   2. no fim, o TERMO DE ACEITE: o cliente escolhe a opção, confirma que leu
 *      e aceita. Aceitar aprova e congela o orçamento — no servidor, pelo
 *      mesmo domínio do aceite interno. A página não decide nada.
 *
 * Os dados do termo vêm do snapshot congelado no envio, nunca recalculados.
 */

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** "8 × Hoymiles HMS-2000-4T" — quantidade só aparece quando é mais de um. */
function descreverEquipamento(e) {
  const identidade = [e?.marca, e?.modelo].filter(Boolean).join(' ')
  if (!identidade) return null
  return e?.quantidade > 1 ? `${e.quantidade} × ${identidade}` : identidade
}

const ROTULO_TOPOLOGIA = {
  micro: 'Microinversores',
  string: 'Inversor string',
}

/** Linha curta da opção no termo: kWp · módulos · inversor · valor. */
export function resumoDaOpcao(o) {
  const modulos = o?.modulos?.length
    ? o.modulos.map((m) => descreverEquipamento(m)).filter(Boolean).join(' + ')
    : null
  const inversores = o?.inversores?.length
    ? o.inversores.map(descreverEquipamento).filter(Boolean).join(' + ')
    : o?.inversor ?? null
  return [
    o?.potencia_kwp ? `${Number(o.potencia_kwp).toLocaleString('pt-BR')} kWp` : null,
    modulos,
    ROTULO_TOPOLOGIA[o?.topologia] ?? null,
    inversores,
    typeof o?.valor_total_r === 'number' ? MOEDA.format(o.valor_total_r) : null,
  ].filter(Boolean).join(' · ')
}

export default function PropostaFVPublica() {
  const { token } = useParams()
  const [dados, setDados] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [escolha, setEscolha] = useState(null)
  const [li, setLi] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      const r = await fetch(`/api/publico/proposta-fv/${token}`)
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.erro ?? `Não foi possível abrir a proposta (${r.status}).`)
      setDados(j)
      const ops = j?.snapshot?.opcoes ?? []
      if (ops.length === 1) setEscolha(String(ops[0].projeto_ref))
    } catch (e) {
      setErro(e.message)
    } finally {
      setCarregando(false)
    }
  }, [token])

  useEffect(() => { carregar() }, [carregar])

  async function aceitar() {
    if (!escolha || !li) return
    setOcupado(true)
    setErro(null)
    try {
      const r = await fetch(`/api/publico/proposta-fv/${token}/aceitar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projeto_ref: escolha }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.erro ?? `Não foi possível registrar o aceite (${r.status}).`)
      await carregar()
    } catch (e) {
      setErro(e.message)
    } finally {
      setOcupado(false)
    }
  }

  if (carregando && !dados) {
    return <p className="p-8 text-center text-sm text-brand-muted">Carregando proposta…</p>
  }
  if (erro && !dados) {
    return (
      <main className="mx-auto max-w-lg p-8 text-center">
        <h1 className="text-lg font-semibold text-brand-ink">Proposta indisponível</h1>
        <p className="mt-2 text-sm text-red-700">{erro}</p>
      </main>
    )
  }

  const snap = dados?.snapshot ?? {}
  const opcoes = snap.opcoes ?? []
  const aceita = dados?.aceita ?? null
  const urlPdf = `/api/publico/proposta-fv/${token}/pdf`
  const rotulo = (o) => o?.opcao_rotulo ?? o?.nome ?? 'Opção'

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-brand-line pb-4">
        <div>
          {dados?.empresa?.nome && (
            <p className="text-xs uppercase tracking-wide text-brand-muted">{dados.empresa.nome}</p>
          )}
          <h1 className="mt-1 text-xl font-semibold text-brand-ink">Sua proposta de energia solar</h1>
          {snap.cliente?.nome && <p className="mt-1 text-sm text-brand-muted">{snap.cliente.nome}</p>}
          <p className="mt-1 text-xs text-brand-muted">
            {opcoes.length > 1 ? `${opcoes.length} opções` : '1 opção'}
            {dados?.validade && ` · válida até ${new Date(dados.validade).toLocaleDateString('pt-BR')}`}
          </p>
        </div>
        <a href={urlPdf} target="_blank" rel="noreferrer" data-testid="abrir-pdf"
          className="shrink-0 rounded bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800">
          Abrir PDF da proposta
        </a>
      </header>

      {/* 1 · O documento. Celular não exibe PDF embutido: lá vale o botão. */}
      <section className="mt-4">
        <iframe title="Proposta em PDF" src={urlPdf} data-testid="pdf-proposta"
          className="hidden h-[80vh] w-full rounded border border-brand-line sm:block" />
        <p className="text-sm text-brand-muted sm:hidden">
          Toque em <strong>Abrir PDF da proposta</strong> para ler o documento completo.
        </p>
      </section>

      {/* 2 · Termo de aceite, no fim. */}
      <section className="mt-6 rounded-lg border border-brand-line bg-white p-5" data-testid="termo-de-aceite">
        <h2 className="text-base font-semibold text-brand-ink">Termo de aceite</h2>

        {aceita ? (
          <p className="mt-3 rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
            Proposta aceita: <strong>{aceita.opcao_rotulo}</strong>
            {aceita.aceita_em && ` em ${new Date(aceita.aceita_em).toLocaleString('pt-BR')}`}.
            Obrigado! A equipe entrará em contato para os próximos passos.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-brand-ink">
              {opcoes.length > 1 ? 'Escolha a opção e confirme o aceite.' : 'Confirme o aceite da proposta.'}
            </p>
            <fieldset className="mt-3 space-y-2">
              <legend className="sr-only">Opção escolhida</legend>
              {opcoes.map((o) => {
                const id = String(o.projeto_ref)
                return (
                  <label key={id}
                    className={`flex cursor-pointer items-start gap-3 rounded border p-3 text-sm ${
                      escolha === id ? 'border-emerald-500 bg-emerald-50' : 'border-brand-line'}`}>
                    <input type="radio" name="opcao" value={id} checked={escolha === id}
                      onChange={() => setEscolha(id)} className="mt-1" />
                    <span>
                      <span className="font-medium text-brand-ink">{rotulo(o)}</span>
                      <span className="block text-xs text-brand-muted">{resumoDaOpcao(o)}</span>
                    </span>
                  </label>
                )
              })}
            </fieldset>
            <label className="mt-3 flex items-start gap-2 text-sm text-brand-ink">
              <input type="checkbox" checked={li} onChange={(e) => setLi(e.target.checked)} className="mt-1" />
              <span>Li a proposta e aceito as condições da opção escolhida.</span>
            </label>
            <button type="button" onClick={aceitar} disabled={ocupado || !escolha || !li}
              className="mt-4 w-full rounded bg-brand-deep px-4 py-2 text-sm font-medium text-white
                hover:bg-brand-forest disabled:bg-brand-muted sm:w-auto">
              {ocupado ? 'Registrando…' : 'Aceitar a proposta'}
            </button>
          </>
        )}
        {erro && <p role="alert" className="mt-3 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
      </section>

      <footer className="mt-8 border-t border-brand-line pt-4 text-xs text-brand-muted">
        Proposta emitida em{' '}
        {dados?.criado_em ? new Date(dados.criado_em).toLocaleDateString('pt-BR') : '—'}.
        Documento de referência {dados?.snapshot_hash?.slice(0, 12)}.
      </footer>
    </main>
  )
}
