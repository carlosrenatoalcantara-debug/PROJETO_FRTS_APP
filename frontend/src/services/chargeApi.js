/** chargeApi.js — Forte Charge. O token entra pelo interceptor de services/http.js. */
async function pedir(rota, opcoes = {}) {
  const form = opcoes.body instanceof FormData
  const res = await fetch(`/api/charge${rota}`, { ...opcoes, headers: form ? {} : { 'Content-Type': 'application/json' } })
  if (!res.ok) {
    const e = await res.json().catch(() => ({}))
    throw Object.assign(new Error(e.erro || `Erro ${res.status}`), { codigo: e.codigo })
  }
  return res
}
const json = (rota, opcoes) => pedir(rota, opcoes).then((r) => r.json())
const enviar = (rota, metodo, corpo) => json(rota, { method: metodo, body: JSON.stringify(corpo) })
const formulario = (campos) => { const f = new FormData(); for (const [k, v] of Object.entries(campos)) f.append(k, v); return f }

function salvar(conteudo, nome) {
  const url = URL.createObjectURL(conteudo)
  const a = document.createElement('a')
  a.href = url; a.download = nome; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const chargeApi = {
  locais: () => json('/locais').then((d) => d.itens),
  salvarLocal: (id, dados) => enviar(id ? `/locais/${id}` : '/locais', id ? 'PUT' : 'POST', dados),
  importar: (local, csv, pdf, gravar) => json('/importar', { method: 'POST', body: formulario({ local_id: local, csv, pdf, gravar: gravar ? 'sim' : 'nao' }) }),
  entrada: (local, arquivos) => { const f = new FormData(); f.append('local_id', local); for (const a of arquivos) f.append('arquivos', a, a.name); return json('/entrada', { method: 'POST', body: f }).then((d) => d.itens) },
  pastas: () => json('/pastas').then((d) => d.itens),
  guardarDocumento: (local, arquivo, conta = null) => { const f = new FormData(); f.append('tipo', conta ? 'conta' : 'documento'); if (conta) f.append('referencia', conta); f.append('arquivo', arquivo, arquivo.name); return json(`/locais/${local}/documentos`, { method: 'POST', body: f }) },
  excluirDocumento: (id) => json(`/documentos/${id}`, { method: 'DELETE' }),
  baixarDaPasta: (a) => pedir(a.tipo === 'relatorio' ? `/fechamentos/${a._id}/pdf?tipo=cliente` : `/documentos/${a._id}`).then((r) => r.blob()),
  salvarDaPasta: async (a) => salvar(await chargeApi.baixarDaPasta(a), a.caminho.at(-1)),
  mes: (local, mes) => json(`/locais/${local}/mes/${mes}`),
  lerFatura: (local, fatura) => json(`/locais/${local}/fatura/ler`, { method: 'POST', body: formulario({ fatura }) }),
  confirmarFatura: (local, dados) => enviar(`/locais/${local}/fatura`, 'PUT', dados),
  complementar: (recarga, dados) => enviar(`/recargas/${recarga}`, 'PUT', dados),
  fechar: (local, mes, dados) => enviar(`/locais/${local}/mes/${mes}/fechar`, 'POST', dados),
  pagar: (fechamento, dados) => enviar(`/fechamentos/${fechamento}/pagamento`, 'PUT', dados),
  acessos: () => json('/acessos').then((d) => d.itens),
  criarAcesso: (dados) => enviar('/acessos', 'POST', dados),
  salvarAcesso: (id, dados) => enviar(`/acessos/${id}`, 'PUT', dados),
  linkAcesso: (id) => enviar(`/acessos/${id}/link`, 'POST', {}),
  envios: () => json('/envios').then((d) => d.itens),
  ligarEnvio: (local, ativo) => enviar(`/locais/${local}/envio`, 'PUT', { ativo }),
  async baixarPdf({ fechamento, local, mes, tipo }) {
    const res = await pedir(fechamento ? `/fechamentos/${fechamento}/pdf?tipo=${tipo}` : `/locais/${local}/mes/${mes}/previa?tipo=${tipo}`)
    salvar(await res.blob(), res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? `forte-charge-${mes}-${tipo}.pdf`)
  },
}
