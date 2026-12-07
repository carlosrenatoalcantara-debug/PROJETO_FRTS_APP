/**
 * Número da unidade consumidora (UC) — fonte única, 2026-12-07.
 *
 * Padrão atual das faturas: "NÚMERO DA UNIDADE CONSUMIDORA". Padrão antigo:
 * "CONTA CONTRATO". A leitura da fatura (faturaController) grava os dois em
 * `numero_cliente`; `codigo_instalacao` é campo legado dos leitores antigos.
 * Antes, contrato, proposta, folha e memorial liam `codigo_instalacao`
 * PRIMEIRO — a ordem invertida.
 *
 * Precedência:
 *   1. o que o operador conferiu na folha de homologação (`uc_codigo`);
 *   2. `numero_cliente` da fatura do projeto (número da UC / conta contrato);
 *   3. `codigo_instalacao` da fatura (legado);
 *   4. os mesmos dois campos do cadastro do cliente.
 */
export const ROTULO_UC = 'Número da unidade consumidora (antiga conta contrato)'

const txt = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim())

/** @returns {{ valor: string|null, fonte: string|null }} */
export function unidadeConsumidora({ projeto = null, cliente = null } = {}) {
  const fe = projeto?.fatura_extracao ?? {}
  const candidatos = [
    ['folha', projeto?.homologacao?.folha?.dados?.uc_codigo],
    ['fatura', fe.numero_cliente],
    ['fatura_legado', fe.codigo_instalacao],
    ['cliente', cliente?.numero_cliente],
    ['cliente_legado', cliente?.codigo_instalacao],
  ]
  for (const [fonte, v] of candidatos) if (txt(v)) return { valor: txt(v), fonte }
  return { valor: null, fonte: null }
}

/** Atalho: só o valor. */
export const numeroDaUC = (opts) => unidadeConsumidora(opts).valor
