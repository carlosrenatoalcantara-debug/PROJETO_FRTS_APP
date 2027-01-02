/**
 * NecessidadeDoGrupoService — replica a necessidade do cliente nas opções irmãs
 * (2026-12-01). A regra (o que é do grupo, o que é do kit) mora em
 * `dominio/necessidade`; aqui só se lê e se grava.
 *
 * Opção congelada (orçamento aprovado / Baseline) NÃO é alterada: o contrato
 * dela não muda por trás. Ela volta em `congeladas`, para a tela dizer.
 */
import { ProjetoFV } from '../models/ProjetoFV.js'
import { aplicarEscopo, tenantDoReq } from '../dominio/tenancy/index.js'
import { resolverCongelamento } from '../dominio/congelamento/resolverCongelamento.js'
import { dimensionamentoDoGrupo, localizacaoDoGrupo } from '../dominio/necessidade/index.js'
import { CotacaoService } from './CotacaoService.js'
import { camposDoTelhado } from '@fortesolar/fv-shared/telhado'

/** Irmãs do grupo (sem a própria), separadas entre editáveis e congeladas. */
async function irmasDoGrupo({ projeto, req }) {
  if (!projeto?.proposta_grupo_id) return { editaveis: [], congeladas: [] }
  const irmas = await ProjetoFV.find(aplicarEscopo({
    proposta_grupo_id: projeto.proposta_grupo_id,
    _id: { $ne: projeto._id },
    excluido: { $ne: true },
  }, req, { contexto: 'projetoFV.necessidadeDoGrupo' }))
    .select('_id empresa_id opcao_rotulo nome governanca dimensionamento localizacao equipamentos.estrutura').lean()
  const editaveis = []
  const congeladas = []
  for (const i of irmas) {
    const c = await resolverCongelamento({ ...i, empresa_id: i.empresa_id ?? tenantDoReq(req) })
    ;(c.congelado ? congeladas : editaveis).push(i)
  }
  return { editaveis, congeladas }
}

const rotulos = (lista) => lista.map((i) => i.opcao_rotulo ?? i.nome)

/**
 * Depois de gravar `dimensionamento` ou `localizacao` numa opção, replica a
 * parte do grupo nas irmãs editáveis. Devolve `null` quando nada se aplica.
 */
async function propagarEtapa({ projeto, etapa, dados, req }) {
  if (!projeto?.proposta_grupo_id) return null
  const parte = etapa === 'dimensionamento' ? dimensionamentoDoGrupo(dados)
    : etapa === 'localizacao' ? localizacaoDoGrupo(dados) : null
  if (!parte || Object.keys(parte).length === 0) return null

  const { editaveis, congeladas } = await irmasDoGrupo({ projeto, req })
  for (const irma of editaveis) {
    const $set = { [etapa]: { ...(irma[etapa] ?? {}), ...parte } }
    if (etapa === 'dimensionamento') {
      if (parte.potencia_kwp !== undefined) $set.potencia_kwp = parte.potencia_kwp
      if (parte.geracao_mensal_kwh !== undefined) $set.geracao_mensal_kwh = parte.geracao_mensal_kwh
    } else {
      if (parte.latitude !== undefined) $set.latitude = parte.latitude
      if (parte.longitude !== undefined) $set.longitude = parte.longitude
      if (parte.irradiancia_kwh_kwp_dia !== undefined) $set.irradiancia_local = parte.irradiancia_kwh_kwp_dia
    }
    await ProjetoFV.updateOne(
      aplicarEscopo({ _id: irma._id }, req, { contexto: 'projetoFV.necessidadeDoGrupo' }), { $set })
  }
  return { atualizadas: rotulos(editaveis), congeladas: rotulos(congeladas) }
}

/**
 * A cotação "necessidade do cliente" (consumo a atender, HSP, tarifa) é criada
 * também nas irmãs editáveis — cada uma tem os próprios agregados, mas a
 * premissa é a mesma.
 */
async function propagarCotacao({ projeto, req, rotulo, tecnologia, premissas, criado_por }) {
  if (!projeto?.proposta_grupo_id) return null
  const { editaveis, congeladas } = await irmasDoGrupo({ projeto, req })
  for (const irma of editaveis) {
    await CotacaoService.criar({
      empresa_id: tenantDoReq(req),
      projeto_ref: irma._id,
      rotulo, tecnologia, premissas,
      criado_por,
    })
  }
  return { atualizadas: rotulos(editaveis), congeladas: rotulos(congeladas) }
}

/**
 * P1-FV-LOCAL-01 — o telhado é do grupo: grava nas irmãs editáveis a fonte e o
 * espelho. `mudaram` traz as opções que tinham OUTRO tipo gravado: o preço extra
 * da estrutura delas precisa ser conferido, e a tela diz quais são.
 */
async function propagarTelhado({ projeto, telhado, req }) {
  if (!projeto?.proposta_grupo_id) return null
  const { editaveis, congeladas } = await irmasDoGrupo({ projeto, req })
  const campos = camposDoTelhado(telhado)
  const mudaram = []
  for (const irma of editaveis) {
    const antes = irma.equipamentos?.estrutura?.tipo
    if (antes && antes !== campos.local_instalacao.tipo) mudaram.push(`${irma.opcao_rotulo ?? irma.nome} (era ${antes})`)
    const filtro = aplicarEscopo({ _id: irma._id }, req, { contexto: 'projetoFV.telhadoDoGrupo' })
    await ProjetoFV.updateOne({ ...filtro, equipamentos: null }, { $set: { equipamentos: {} } })
    await ProjetoFV.updateOne(filtro, { $set: campos })
  }
  return { atualizadas: rotulos(editaveis), congeladas: rotulos(congeladas), mudaram }
}

export const NecessidadeDoGrupoService = { propagarEtapa, propagarCotacao, propagarTelhado }
