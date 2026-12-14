import { useEffect, useState } from 'react'
import { useProjetosOpcional } from '../providers/ProjetosProvider'
import { listarClientes, criarProjeto, listarEnderecosDoCliente } from '../api/agregadosFvApi'
import { lerDadosDaConta, MIMETYPES_CONTA } from '../../services/contasClienteApi'

/**
 * FormNovoProjeto — cria um Projeto FV — FV-UX-014.
 *
 * Criação = cliente + nome + ONDE é a instalação (2026-12-08, regra do usuário):
 *   • 1º projeto do cliente → endereço e UC do cadastro do cliente, sem pergunta;
 *   • cliente que já tem projeto → projeto novo = endereço e UC NOVOS: conta
 *     de energia arrastada, colada, escolhida ou digitada. UC/endereço já
 *     usados são recusados pelo servidor;
 *   • mesmo endereço NÃO é projeto novo: é ampliação, pelo botão "Ampliar" do
 *     projeto existente (fluxo que já existia) — não passa por aqui.
 *
 * Nenhuma regra vive aqui: obrigatoriedades e recusas são do servidor; o erro
 * exibido é o do domínio, sem reinterpretação.
 *
 * `clienteIdInicial` fixa o cliente (entrada pela ficha do cliente).
 */
const CAMPOS_CONTA = [
  ['numero_cliente', 'UC / nº do cliente', 'sm:col-span-1'],
  ['endereco_completo', 'Endereço (rua e número)', 'sm:col-span-2'],
  ['cidade', 'Cidade', ''],
  ['estado', 'UF', ''],
  ['cep', 'CEP', ''],
]
const CONTA_VAZIA = Object.fromEntries(CAMPOS_CONTA.map(([k]) => [k, '']))
const inp = 'mt-1 w-full rounded border border-brand-line px-2 py-1'

export default function FormNovoProjeto({ aoCriar, aoCancelar, clienteIdInicial = null, abertoInicial = false }) {
  const ctx = useProjetosOpcional()
  const criar = ctx?.acoes?.criar ?? criarProjeto
  const clienteFixo = Boolean(clienteIdInicial)
  const [aberto, setAberto] = useState(abertoInicial)
  const [clientes, setClientes] = useState([])
  const [clienteId, setClienteId] = useState(clienteIdInicial ?? '')
  const [nome, setNome] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState(null)
  const [erroClientes, setErroClientes] = useState(null)
  const [enderecos, setEnderecos] = useState(null) // null = carregando
  const [conta, setConta] = useState(CONTA_VAZIA)
  const [lida, setLida] = useState(null)           // corpo de /api/fatura/extrair
  const [lendo, setLendo] = useState(false)

  useEffect(() => {
    if (!aberto || clienteFixo) return
    let vivo = true
    listarClientes()
      .then((r) => { if (vivo) setClientes(Array.isArray(r) ? r : (r?.data ?? [])) })
      .catch((e) => { if (vivo) setErroClientes(e.message) })
    return () => { vivo = false }
  }, [aberto, clienteFixo])

  useEffect(() => {
    setEnderecos(null); setConta(CONTA_VAZIA); setLida(null)
    if (!aberto || !clienteId) return
    let vivo = true
    listarEnderecosDoCliente(clienteId)
      .then((r) => { if (vivo) setEnderecos(Array.isArray(r?.enderecos) ? r.enderecos : []) })
      .catch(() => { if (vivo) setEnderecos([]) })
    return () => { vivo = false }
  }, [aberto, clienteId])

  const primeiro = Array.isArray(enderecos) && enderecos.length === 0

  async function lerConta(arquivo) {
    if (!arquivo) return
    if (!MIMETYPES_CONTA.includes(arquivo.type)) { setErro('Envie a conta em PDF ou imagem (JPG, PNG, WEBP).'); return }
    setLendo(true); setErro(null)
    try {
      const r = await lerDadosDaConta(arquivo)
      const d = r?.dados ?? r ?? {}
      setLida(d)
      setConta({
        numero_cliente: d.numeroCliente ?? d.numero_cliente ?? '',
        endereco_completo: d.endereco ?? d.endereco_completo ?? '',
        cidade: d.cidade ?? '', estado: d.estado ?? '', cep: d.cep ?? '',
      })
    } catch (e) { setErro(`Não foi possível ler a conta: ${e.message}. Digite os dados abaixo.`) }
    finally { setLendo(false) }
  }

  function limpar() {
    setAberto(false); setNome(''); setClienteId(clienteIdInicial ?? ''); setErro(null)
  }

  async function enviar(ev) {
    ev.preventDefault()
    setEnviando(true)
    setErro(null)
    try {
      {
        // O que o operador vê/corrigiu vence o que a leitura da conta trouxe
        // (inclusive as chaves camelCase da leitura, que o servidor lê primeiro).
        const t = Object.fromEntries(Object.entries(conta).map(([k, v]) => [k, String(v).trim() || undefined]))
        const endereco_de = primeiro
          ? { origem: 'cliente' }
          : { origem: 'conta', conta: { ...(lida ?? {}), ...t, numeroCliente: t.numero_cliente, endereco: t.endereco_completo } }
        const criado = await criar({ clienteId, nome: nome.trim(), endereco_de })
        limpar()
        aoCriar?.(criado?._id ?? null)
      }
    } catch (e) {
      setErro(e.codigo ? `${e.message} (${e.codigo})` : e.message)
    } finally {
      setEnviando(false)
    }
  }

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-forest"
      >
        Novo projeto
      </button>
    )
  }

  return (
    <form onSubmit={enviar} className="rounded border border-brand-line bg-white p-4">
      <h3 className="text-sm font-semibold text-brand-ink">Novo projeto FV</h3>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {!clienteFixo && <label className="text-sm">
          <span className="text-brand-muted">Cliente</span>
          <select value={clienteId} onChange={(e) => setClienteId(e.target.value)} className={inp}>
            <option value="">— selecione —</option>
            {clientes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.nome}{c.cidade ? ` · ${c.cidade}` : ''}
              </option>
            ))}
          </select>
          {erroClientes && (
            <span className="mt-1 block text-xs text-amber-700">
              Não foi possível carregar clientes: {erroClientes}
            </span>
          )}
        </label>}

        <label className="text-sm">
          <span className="text-brand-muted">Nome do projeto</span>
          <input
            value={nome} onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Residencial 5 kWp"
            className={inp}
          />
        </label>
      </div>

      {clienteId && enderecos === null && <p className="mt-3 text-xs text-brand-muted">Conferindo endereços do cliente…</p>}
      {clienteId && primeiro && (
        <p className="mt-3 text-xs text-brand-muted">1º projeto do cliente: usa o endereço e a UC do cadastro do cliente.</p>
      )}

      {clienteId && enderecos?.length > 0 && (
        <fieldset className="mt-3 rounded border border-brand-line p-3" aria-label="Novo endereço da instalação">
          <legend className="px-1 text-xs font-medium text-brand-ink">Novo endereço da instalação</legend>
          <p className="text-xs text-brand-muted">
            Este cliente já tem projeto. Projeto novo é outro endereço com outra unidade consumidora.
            No mesmo endereço, use o botão <strong>Ampliar</strong> no projeto existente.
          </p>
            <div className="mt-3">
              <div
                tabIndex={0}
                role="button"
                aria-label="Conta de energia do novo endereço"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); lerConta(e.dataTransfer?.files?.[0]) }}
                onPaste={(e) => { const f = e.clipboardData?.files?.[0]; if (f) { e.preventDefault(); lerConta(f) } }}
                className="rounded border-2 border-dashed border-brand-line p-3 text-center text-xs text-brand-muted focus:border-slate-500 focus:outline-none"
              >
                {lendo ? 'Lendo a conta…' : 'Arraste a conta de energia aqui, cole (Ctrl+V) ou '}
                {!lendo && (
                  <label className="cursor-pointer text-brand-ink underline">
                    escolha o arquivo
                    <input type="file" accept={MIMETYPES_CONTA.join(',')} className="hidden" onChange={(e) => lerConta(e.target.files?.[0])} />
                  </label>
                )}
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {CAMPOS_CONTA.map(([k, rotulo, cls]) => (
                  <label key={k} className={`text-xs ${cls}`}>
                    <span className="text-brand-muted">{rotulo}</span>
                    <input value={conta[k]} onChange={(e) => setConta((c) => ({ ...c, [k]: e.target.value }))} className={inp} aria-label={rotulo} />
                  </label>
                ))}
              </div>
            </div>
        </fieldset>
      )}

      {erro && <p role="alert" className="mt-3 text-xs text-red-600">{erro}</p>}

      <div className="mt-4 flex gap-2">
        <button type="submit" disabled={enviando || lendo || (clienteId && enderecos === null)}
          className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-forest disabled:bg-brand-muted">
          {enviando ? 'Criando…' : 'Criar projeto'}
        </button>
        <button type="button" onClick={() => { limpar(); aoCancelar?.() }}
          className="rounded border border-brand-line px-3 py-1.5 text-sm text-brand-ink hover:bg-brand-cream">
          Cancelar
        </button>
      </div>
    </form>
  )
}
