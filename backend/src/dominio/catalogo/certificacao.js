/**
 * certificacao.js — fonte única: o que o equipamento tem de certificação e se
 * basta para a homologação (2026-12-26). Puro: sem banco.
 *
 * Regra do operador: inversor MONOFÁSICO exige registro INMETRO; TRIFÁSICO é
 * aceito com IEC. Módulo exige INMETRO. A Portaria INMETRO 140/2022 cobre
 * inversores até 75 kW sem separar por fase, então trifásico até 75 kW só com
 * IEC fica aceito, com o lembrete de confirmar com a concessionária.
 *
 * Ninguém lê os campos direto: tudo passa por aqui. O que conta:
 *   - `documentos_tecnicos[]` de tipo inmetro/iec: o certificado (documento ou link);
 *   - `certificacao`: campo antigo, preenchido à mão no painel do catálogo;
 *   - `especificacoes.certificacoes`: o que o fabricante DECLARA na ficha.
 */
import { valorCampo } from '@fortesolar/fv-shared/inversores/dicionario'

export const LIMITE_INMETRO_KW = 75

const RE_REGISTRO_INMETRO = /(?<!\d)0\d{5}\/20\d{2}(?!\d)/g
const texto = (v) => (Array.isArray(v) ? v.map(texto).join(', ') : v && typeof v === 'object' ? texto(Object.values(v)) : String(v ?? ''))
const unicos = (l) => [...new Set(l.filter(Boolean))]

/** "IEC6 1000-6/3, IEC 62109-1/2" → ['IEC 61000', 'IEC 62109']. */
export function normasNoTexto(valor) {
  const t = texto(valor).toUpperCase().replace(/(?<!\d)6 (\d{4})(?!\d)/g, '6$1')
  const iec = /IEC|\bEN\b|EN6/.test(t) ? (t.match(/(?<!\d)6[1-3]\d{3}(?!\d)/g) ?? []).map((n) => `IEC ${n}`) : []
  const nbr = /NBR/.test(t) ? (t.match(/(?<!\d)161(?:49|50)(?!\d)/g) ?? []).map((n) => `NBR ${n}`) : []
  return unicos([...iec, ...nbr])
}

/** Os certificados do cadastro: documentos técnicos de tipo inmetro ou iec. */
export const certificadosDe = (eq) => (Array.isArray(eq?.documentos_tecnicos) ? eq.documentos_tecnicos : [])
  .filter((d) => ['inmetro', 'iec'].includes(String(d?.tipo ?? '').toLowerCase()))

const vencido = (validade, hoje) => {
  if (!validade) return false
  const v = new Date(validade)
  return !Number.isNaN(v.getTime()) && v.getTime() < hoje.getTime()
}

/** @returns {{ inmetro: string|null, iec: string[], vencidos: string[] }} */
export function lerCertificacoes(eq, hoje = new Date()) {
  const esp = eq?.especificacoes ?? {}
  const declarado = [esp.certificacoes, esp.certificacao, esp.registro_inmetro].map(texto).join(' ; ')
  const inmetro = []; const iec = []; const vencidos = []
  for (const c of certificadosDe(eq)) {
    const ehInmetro = String(c.tipo).toLowerCase() === 'inmetro'
    const rotulo = ehInmetro ? `INMETRO ${c.numero ?? ''}`.trim() : (c.norma ?? c.nome ?? 'IEC')
    if (vencido(c.validade, hoje)) { vencidos.push(rotulo); continue }
    // Documento enviado sem número ou norma: tenta o nome do arquivo; se não, vale o anexo.
    if (ehInmetro) inmetro.push(c.numero || (texto(c.nome).match(RE_REGISTRO_INMETRO)?.[0] ?? '(documento anexado)'))
    else { const n = normasNoTexto(c.norma || `IEC ${c.nome ?? ''}`); iec.push(...(n.length ? n : ['IEC (documento anexado)'])) }
  }
  const proprio = eq?.certificacao?.inmetro
  if (proprio?.numero) (vencido(proprio.validade, hoje) ? vencidos : inmetro).push(String(proprio.numero))
  for (const n of Array.isArray(eq?.certificacao?.normas_iec) ? eq.certificacao.normas_iec : []) {
    if (vencido(n?.validade, hoje)) vencidos.push(texto(n?.norma ?? n))
    else iec.push(...normasNoTexto(n?.norma ?? n))
  }
  inmetro.push(...(declarado.match(RE_REGISTRO_INMETRO) ?? []))
  iec.push(...normasNoTexto(declarado))
  return { inmetro: unicos(inmetro)[0] ?? null, iec: unicos(iec), vencidos: unicos(vencidos) }
}

/** Só o que tem documento ou registro no cadastro, sem o que a ficha apenas declara. */
export const certificacoesDocumentadas = (eq, hoje = new Date()) => lerCertificacoes({ ...eq, especificacoes: null }, hoje)

function fasesDe(eq) {
  const v = valorCampo(eq?.especificacoes, 'fases')
  if (/tri/i.test(String(v ?? ''))) return 3
  if (/mono|bi/i.test(String(v ?? ''))) return 1
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * @returns {{ situacao: 'ok'|'confirmar'|'falta'|'nao_se_aplica', motivo: string|null, inmetro, iec, vencidos }}
 */
export function avaliarCertificacao(eq, hoje = new Date()) {
  const lidas = lerCertificacoes(eq, hoje)
  const r = (situacao, motivo = null) => ({ situacao, motivo, ...lidas })
  if (!['inversor', 'modulo'].includes(eq?.tipo)) return r('nao_se_aplica')
  if (lidas.inmetro) return r('ok')
  const vencidos = lidas.vencidos.length ? ` (vencido: ${lidas.vencidos.join(', ')})` : ''
  const temIec = lidas.iec.length > 0
  const comIec = temIec ? `; na ficha há só ${lidas.iec.join(', ')}` : ''
  if (eq.tipo === 'modulo') return r('falta', `falta o registro INMETRO${comIec}${vencidos}`)

  const fases = fasesDe(eq)
  if (fases === 3) {
    if (!temIec) return r('falta', `trifásico sem IEC nem registro INMETRO${vencidos}`)
    const kw = Number(valorCampo(eq.especificacoes, 'potencia_kw') ?? NaN)
    if (kw > LIMITE_INMETRO_KW) return r('ok')
    return r('confirmar', `tem ${lidas.iec.join(', ')}; confirme se a concessionária pede INMETRO`)
  }
  if (fases === null) return r('falta', `falta o registro INMETRO e o número de fases no cadastro${comIec}${vencidos}`)
  return r('falta', `monofásico exige o registro INMETRO${comIec}${vencidos}`)
}

/** A ficha do fabricante pode estar em qualquer um destes lugares. */
export function temFichaTecnica(eq) {
  const docs = Array.isArray(eq?.documentos_tecnicos) ? eq.documentos_tecnicos : []
  return docs.some((d) => String(d?.tipo ?? '').toLowerCase().trim() === 'datasheet')
    || Boolean(eq?.datasheet_original?.hash || eq?.ficha_pdf?.caminho || eq?.ficha_fabricante?.formato)
    || /^https?:\/\//i.test(String(eq?.datasheet_url ?? ''))
}
