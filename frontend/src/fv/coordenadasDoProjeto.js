/**
 * Coordenadas do projeto para consultar a irradiância — sem pedir ao operador
 * o que o projeto já sabe.
 *
 * Ordem (a primeira que responder vence):
 *   1. `localizacao.latitude/longitude` já gravadas;
 *   2. `fatura_extracao.latitude/longitude` lidas da conta de energia;
 *   3. geocodificação do ENDEREÇO (localização ou conta) + cidade/UF;
 *   4. geocodificação do CENTRO DA CIDADE/UF (zona rural, sem CEP, endereço
 *      não encontrado) — origem `cidade_estado`, declarada como tal.
 *   5. nada → null, e a tela pede o HSP manual.
 *
 * Irradiância varia pouco dentro de um município; o centro da cidade é um
 * substituto honesto do ponto exato — desde que a origem fique registrada.
 *
 * `geocodificar(texto)` é injetado (Nominatim no app; stub nos testes) e deve
 * devolver `{ lat, lon, geocoding_origem, geocoding_confianca }` ou null.
 */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const txt = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Cidade e UF conhecidas, em ordem de confiança. */
export function cidadeUfDoProjeto(projeto) {
  const l = projeto?.localizacao ?? {}
  const f = projeto?.fatura_extracao ?? {}
  const r = projeto?.local_resolvido ?? {}
  return {
    cidade: txt(l.cidade) ?? txt(r.cidade) ?? txt(f.cidade),
    uf: txt(l.estado) ?? txt(r.estado) ?? txt(f.estado) ?? txt(f.uf),
  }
}

export async function resolverCoordenadas(projeto, geocodificar) {
  const l = projeto?.localizacao ?? {}
  const f = projeto?.fatura_extracao ?? {}

  if (num(l.latitude) !== null && num(l.longitude) !== null) {
    return { latitude: num(l.latitude), longitude: num(l.longitude), origem: l.geocoding_origem ?? 'gravada', gravar: false }
  }
  if (num(f.latitude) !== null && num(f.longitude) !== null) {
    // Origem gravada = a que a conta declarou (ou nenhuma); o rótulo diz "conta de energia".
    return { latitude: num(f.latitude), longitude: num(f.longitude), origem: 'conta', origemGravar: f.geocoding_origem ?? null, confianca: num(f.geocoding_confianca), gravar: true }
  }

  const { cidade, uf } = cidadeUfDoProjeto(projeto)
  const local = [cidade, uf].filter(Boolean).join(', ')
  const endereco = txt(l.endereco_completo) ?? txt(projeto?.endereco_completo) ?? txt(f.endereco)

  if (endereco) {
    const comCidade = local && !endereco.toLowerCase().includes(String(cidade ?? '').toLowerCase())
      ? `${endereco}, ${local}` : endereco
    const g = await geocodificar(`${comCidade}, Brasil`)
    if (g && num(g.lat) !== null && num(g.lon) !== null) {
      return { latitude: num(g.lat), longitude: num(g.lon), origem: g.geocoding_origem ?? 'nominatim_completo', confianca: num(g.geocoding_confianca), gravar: true }
    }
  }

  if (cidade && uf) {
    const g = await geocodificar(`${cidade}, ${uf}, Brasil`)
    if (g && num(g.lat) !== null && num(g.lon) !== null) {
      return { latitude: num(g.lat), longitude: num(g.lon), origem: 'cidade_estado', confianca: 0.5, gravar: true }
    }
  }
  return null
}

export const ROTULO_ORIGEM_COORDENADAS = {
  gravada: 'coordenadas gravadas no projeto',
  conta: 'coordenadas lidas da conta de energia',
  gemini_vision: 'coordenadas lidas da conta de energia',
  nominatim_completo: 'endereço do projeto',
  nominatim_parcial: 'endereço do projeto (correspondência parcial)',
  cidade_estado: 'centro da cidade (endereço não localizado)',
  usuario_manual: 'ajuste manual no mapa',
}
