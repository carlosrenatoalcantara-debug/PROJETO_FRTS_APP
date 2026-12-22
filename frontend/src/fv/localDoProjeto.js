/**
 * localDoProjeto — regras do local da instalação na tela (2026-12-22).
 *
 * Espelha backend/src/dominio/projeto/pontoConfirmado.js (o servidor é quem
 * decide; aqui só se mostra). Mudou lá, muda aqui.
 *   • a confirmação vale enquanto as coordenadas do projeto ficarem a até
 *     300 m do ponto confirmado;
 *   • 'exato' põe a foto aérea na proposta; 'aproximado' (cidade) libera a
 *     proposta sem foto;
 *   • obrigatório só para projetos criados a partir de 23/12/2026 (opção A).
 *
 * Área mínima (decisão do usuário): 5 m² por kWp — estimativa, só para orientar.
 */
export const TOLERANCIA_M = 300
export const LOCAL_OBRIGATORIO_DESDE = new Date('2026-12-23T03:00:00.000Z')
export const M2_POR_KWP = 5

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

export function distanciaM(lat1, lon1, lat2, lon2) {
  const a1 = num(lat1), o1 = num(lon1), a2 = num(lat2), o2 = num(lon2)
  if ([a1, o1, a2, o2].includes(null)) return null
  const r = (g) => (g * Math.PI) / 180
  const h = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** O ponto confirmado que ainda vale para as coordenadas do projeto (com a precisão), ou null. */
export function pontoConfirmado(localizacao) {
  const p = localizacao?.ponto_confirmado
  if (!p?.confirmado_em) return null
  const d = distanciaM(p.latitude, p.longitude, localizacao.latitude, localizacao.longitude)
  if (d === null || d > TOLERANCIA_M) return null
  return { ...p, precisao: p.precisao === 'aproximado' ? 'aproximado' : 'exato' }
}

/** O projeto está sob a regra do local obrigatório? */
export function localExigido(projeto) {
  const criado = projeto?.createdAt ? new Date(projeto.createdAt) : null
  return Boolean(criado && !Number.isNaN(criado.getTime()) && criado >= LOCAL_OBRIGATORIO_DESDE)
}

/** Falta marcar o local (e isso bloqueia a proposta)? */
export const faltaLocal = (projeto) => localExigido(projeto) && !pontoConfirmado(projeto?.localizacao)

/**
 * Área mínima estimada. Usa a potência da Necessidade quando já calculada;
 * antes disso, consumo ÷ (HSP × 30 × eficiência).
 * @returns {{ kwp:number, area_m2:number, origem:'necessidade'|'estimativa' } | { falta: string[] }}
 */
export function areaMinima({ potenciaKwp = null, consumo = null, hsp = null, eficiencia = null } = {}) {
  const kwpNec = num(potenciaKwp)
  if (kwpNec !== null && kwpNec > 0) {
    return { kwp: +kwpNec.toFixed(2), area_m2: Math.ceil(kwpNec * M2_POR_KWP), origem: 'necessidade' }
  }
  const c = num(consumo), h = num(hsp), e = num(eficiencia)
  const falta = [
    ...(c === null || c <= 0 ? ['consumo'] : []),
    ...(h === null || h <= 0 ? ['HSP do local'] : []),
    ...(e === null || e <= 0 || e > 1 ? ['eficiência'] : []),
  ]
  if (falta.length) return { falta }
  const kwp = c / (h * 30 * e)
  return { kwp: +kwp.toFixed(2), area_m2: Math.ceil(kwp * M2_POR_KWP), origem: 'estimativa' }
}
