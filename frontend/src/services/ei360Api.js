/** ei360Api.js — conexão com cada fabricante (monitoramento). A credencial só vai, nunca volta. */
async function pedir(caminho, opcoes = {}) {
  const res = await fetch(`/api/ei360${caminho}`, { headers: { 'Content-Type': 'application/json' }, ...opcoes })
  const corpo = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(corpo.erro || `HTTP ${res.status}`), { codigo: corpo.codigo, empresas: corpo.empresas })
  return corpo
}

/** `fabricante`: 'deye' ou 'growatt'. */
export const buscarConexao = (fabricante) => pedir(`/${fabricante}`)
export const salvarConexao = (fabricante, dados) => pedir(`/${fabricante}`, { method: 'PUT', body: JSON.stringify(dados) })
export const removerConexao = (fabricante) => pedir(`/${fabricante}`, { method: 'DELETE' })
/** Equipamentos das contas conectadas, com o cliente de cada um ou uma sugestão. */
export const buscarEquipamentos = (atualizar) => pedir(`/equipamentos${atualizar ? '?atualizar=1' : ''}`)
export const vincularEquipamentos = (itens) => pedir('/equipamentos/vincular', { method: 'POST', body: JSON.stringify({ itens }) })
/** Energia já coletada, por cliente e usina. Sem `mes`, o servidor usa o do último dia fechado. */
export const buscarGeracao = (mes) => pedir(`/geracao${mes ? `?mes=${mes}` : ''}`)
export const coletarAgora = (fabricante) => pedir(`/${fabricante}/coletar`, { method: 'POST' })
