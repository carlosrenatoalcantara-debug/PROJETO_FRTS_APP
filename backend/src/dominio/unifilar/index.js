/**
 * dominio/unifilar — motor canônico de Unifilar FV — FV-DOM-007B.
 *
 * Fluxo aprovado:
 *
 *   engenharia normativa FV → domínio/Core → motor canônico → API → nova UX
 *
 * O cálculo elétrico (NBR 16690 / 5410 / 5419 / 16800) e o desenho vivem em
 * `@fortesolar/fv-shared/engenharia`. Aqui fica o que é do DOMÍNIO: traduzir um
 * ProjetoFV para a entrada do motor e declarar o que foi assumido.
 *
 * ── O que este módulo NÃO faz ────────────────────────────────────────────────
 * Não persiste. Gerar o diagrama é derivação pura (INV-58): o SVG sai dos dados
 * do projeto e não é um fato novo. O cache `ProjetoFV.unifilar` continua sendo
 * gravado por quem já o gravava — esta sprint não muda quem escreve.
 *
 * Também não decide congelamento: quem quiser o desenho da baseline lê
 * `governanca.snapshot_unifilar`. Este módulo sempre desenha o estado ATUAL, e
 * diz isso em `origem`.
 */
import { gerarUnifilarSVG } from '@fortesolar/fv-shared/engenharia/unifilar-svg'
import { gerarUnifilarMicroSVG } from '@fortesolar/fv-shared/engenharia/unifilar-micro-svg'
import { gerarUnifilarOtimizadorSVG } from '@fortesolar/fv-shared/engenharia/unifilar-otimizador-svg'
import { montarModeloMicro } from '@fortesolar/fv-shared/engenharia/microinversores'
import { montarModeloEletrico } from '@fortesolar/fv-shared/engenharia/normativa'
import { adaptarProjetoParaUnifilar, lacunasDaProveniencia } from './adaptarProjeto.js'
import { avaliarIntegridade, avaliarIntegridadeArranjo, avaliarVocContraInversor, avaliarIscContraInversor, avaliarRedeDoInversor, avisosLimiteHerdado, modulosDosMicros, MOTIVOS_UNIFILAR } from './integridade.js'
import { composicaoUnifilarDoProjeto, entradaDoArranjo, MODO, MOTIVO_COMPOSICAO } from './composicaoUnifilar.js'
import { comporUnifilarMultiarranjo } from './composicaoSVG.js'
import { aplicarQuedaCAString, aplicarQuedaCAMicro, avaliarQuedaCCString } from './quedaTensaoCA.js'

export { adaptarProjetoParaUnifilar, lacunasDaProveniencia }
export { avaliarIntegridade, avaliarIntegridadeArranjo, avaliarVocContraInversor, avaliarIscContraInversor, modulosDosMicros, MOTIVOS_UNIFILAR }
export { composicaoUnifilarDoProjeto, entradaDoArranjo, MODO, MOTIVO_COMPOSICAO }

/**
 * Recusa do desenho — FV-DOM-056. Mesmo formato de retorno do sucesso, com
 * `svg: null` e o motivo técnico. Não é erro: é o estado real do projeto.
 */
function recusar(impedimento, proveniencia) {
  return {
    svg: null,
    origem: 'dados_atuais',
    proveniencia,
    lacunas: lacunasDaProveniencia(proveniencia),
    impedimento,
    modelo: null,
    especificacoes: null,
  }
}

/** Rótulos dos campos de ficha que o motor estrito pode cobrar. */
const CAMPO_FICHA = {
  voc: 'Voc', vmpp: 'Vmpp', isc: 'Isc', potencia_w: 'potência (W)', coef_temp_voc: 'coef. de temperatura do Voc',
  potencia_kw: 'potência (kW)', corrente_ac_saida: 'corrente CA máxima de saída',
  tensao_max_entrada: 'tensão máx. de entrada', potencia_max_entrada_cc: 'potência máx. de entrada CC',
  corrente_isc_max: 'Isc máx. de entrada', corrente_max_saida: 'corrente máx. de saída', modulos_max: 'módulos por otimizador',
}

const ROTULO_TOPOLOGIA = { micro: 'microinversor', string: 'string', otimizador: 'otimizador' }
const NOME_EQUIPAMENTO = { modulo: 'módulo', inversor: 'inversor', otimizador: 'otimizador' }
/** Tela de edição de cada equipamento; o otimizador se edita no catálogo geral. */
const linkEdicao = (f) => (!f.equipamento_id ? null
  : f.equipamento === 'otimizador' ? '/catalogo'
    : `/equipamentos/${f.equipamento === 'modulo' ? 'modulos' : 'inversores'}?editar=${f.equipamento_id}`)

/**
 * Recusa por dado de FICHA faltando (2026-12-06, itens 8 e 9): o motor não
 * inventa Voc, Isc, potência nem corrente CA. A tela mostra o que falta e o
 * link para editar o equipamento no catálogo.
 */
function impedimentoDadosFaltando(faltando, arranjoId = null) {
  const partes = faltando.map((f) => `${NOME_EQUIPAMENTO[f.equipamento] ?? f.equipamento}`
    + `${f.rotulo ? ` ${f.rotulo}` : ''}: ${f.campos.map((c) => CAMPO_FICHA[c] ?? c).join(', ')}`)
  return {
    codigo: 'DADOS_EQUIPAMENTO_FALTANDO',
    motivo: `Faltam dados na ficha do equipamento — ${partes.join('; ')}. `
      + 'Nenhum valor é suposto: complete a ficha no catálogo e gere de novo.',
    detalhe: {
      arranjo_id: arranjoId,
      faltando: faltando.map((f) => ({
        ...f,
        campos_rotulos: f.campos.map((c) => CAMPO_FICHA[c] ?? c),
        link_edicao: linkEdicao(f),
      })),
    },
  }
}

/**
 * Gera o unifilar de um ProjetoFV.
 *
 * @param {object} projeto        documento (lean ou hidratado)
 * @param {object} [opts]
 * @param {Array}  [opts.ativos]  AtivoEquipamento do projeto — tornam os símbolos
 *                                clicáveis (gêmeo digital). Ausentes: desenho estático.
 * @param {string} [opts.nomeCliente]
 * @returns {{ svg, origem, proveniencia, lacunas, modelo, especificacoes }}
 */
export function gerarUnifilarDoProjeto(projeto, { ativos = [], nomeCliente = null, moduloCatalogo = null, modulosCatalogo = {}, instalacao = null, catalogo = null, inversoresCatalogo = {}, otimizadoresCatalogo = {} } = {}) {
  const composicao = composicaoUnifilarDoProjeto(projeto, { nomeCliente, moduloCatalogo, modulosCatalogo, instalacao, catalogo, inversoresCatalogo, otimizadoresCatalogo })
  const { proveniencia } = composicao
  // Lado CC do string: proteção integrada ao inversor é o padrão; string box é
  // opção do projeto (2026-12-05). Micro não tem proteção CC.
  const protecaoCC = projeto?.unifilar_opcoes?.protecao_cc === 'string_box' ? 'string_box' : 'integrada'
  // Distância CA (m) inversor/junção → quadro (2026-12-15). Sem ela: queda não avaliada.
  const distanciaCA = projeto?.unifilar_opcoes?.distancia_ca_m ?? null

  // ── Representabilidade — F14-6B ───────────────────────────────────────────
  // Antes de qualquer cálculo: o documento consegue representar ESTE projeto?
  // Topologia mista não é suportada, e a decisão da sprint é explícita — não se
  // escolhe um arranjo nem se classifica o projeto inteiro por maioria.
  if (composicao.modo === MODO.NAO_REPRESENTAVEL) {
    return recusar(impedimentoDaComposicao(composicao), proveniencia)
  }

  if (composicao.modo === MODO.SINGLE) {
    const arranjo = composicao.arranjos[0]
    const entrada = entradaDoArranjo(composicao, arranjo)

    // 2026-12-22: otimizador tem modelo e desenho próprios; o portão de MPPT
    // (contagem de strings por MPPT, Voc da string) não se aplica.
    if (entrada.topologia === 'otimizador') {
      return { ...gerarUnifilarOtimizador(entrada, arranjo, proveniencia, protecaoCC, distanciaCA), arranjo_id: arranjo.id ?? null }
    }

    /**
     * FV-DOM-056 — o portão. Sem topologia que sustente o desenho, o domínio
     * DECLARA o impedimento em vez de desenhar. Antes desta guarda,
     * `montarModeloEletrico` caía no ramo de compatibilidade e produzia um
     * sistema plausível e impossível (T07/T09: Voc 3933 V num inversor de 1000 V).
     *
     * Arranjo único continua avaliado pelo portão de PROJETO, campo a campo
     * como sempre: é o mesmo escopo, e mudá-lo aqui mudaria o veredito de todo
     * projeto que hoje desenha.
     */
    const impedimento = avaliarIntegridade(projeto, entrada, { instalacao, catalogo })
    if (impedimento) return recusar(impedimento, proveniencia)

    // FV-DOM-031C: microinversor tem desenho e modelo PRÓPRIOS. A bifurcação é
    // aqui, no domínio, e não dentro dos motores.
    if (entrada.topologia === 'micro') return { ...gerarUnifilarMicro(entrada, proveniencia, distanciaCA), arranjo_id: arranjo.id ?? null }

    if (arranjo.modeloEletrico?.incompleto) {
      return recusar(impedimentoDadosFaltando(arranjo.modeloEletrico.faltando), proveniencia)
    }

    // BUG-QA-02 · barreira elétrica própria, com o Voc que o motor calculou.
    const voc = avaliarVocContraInversor({
      vocMax: arranjo.modeloEletrico?.resumo?.vocMaxGlobal,
      limite: arranjo.limiteTensaoEntrada,
      inversor: entrada.inversor?.modelo ?? null,
    })
    if (voc) return recusar(voc, proveniencia)
    // Auditoria 2026-12-20 · a mesma barreira para a corrente de curto por MPPT.
    const iscPortao = avaliarIscContraInversor({
      mppts: arranjo.modeloEletrico?.mppts,
      isc: arranjo.modeloEletrico?.modulos?.isc,
      limites: arranjo.limitesCorrente ?? null,
      inversor: entrada.inversor?.modelo ?? null,
    })
    if (iscPortao) return recusar(iscPortao, proveniencia)
    const rede = avaliarRedeDoInversor({
      especificacoes: arranjo.especificacoesInversor,
      tensaoRede: tensaoRedeDaEntrada(entrada, arranjo.modeloEletrico),
      inversor: entrada.inversor?.modelo ?? null,
    })
    if (rede.impedimento) return recusar(rede.impedimento, proveniencia)

    // O memorial de cálculo confronta o Voc com o MESMO limite que o portão usou.
    return { ...comAvisos(gerarUnifilarString(entrada, ativos, proveniencia, arranjo.modeloEletrico, protecaoCC, distanciaCA), arranjo, entrada),
      arranjo_id: arranjo.id ?? null, limite_tensao_entrada: Number(arranjo.limiteTensaoEntrada) > 0 ? Number(arranjo.limiteTensaoEntrada) : null,
      janela_mppt: arranjo.janelaMppt ?? null, limites_corrente: arranjo.limitesCorrente ?? null,
      rede_ca: rede.avaliacao ?? null }
  }

  // ── MULTI — um diagrama por arranjo, num documento só ─────────────────────
  const blocos = []
  const resultados = []
  const redePorArranjo = new Map()
  for (const arranjo of composicao.arranjos) {
    const entrada = entradaDoArranjo(composicao, arranjo)
    const canonico = composicao.canonico.arranjos.find((x) => x.id === arranjo.id) ?? null

    if (entrada.topologia === 'otimizador') {
      const r = gerarUnifilarOtimizador(entrada, arranjo, proveniencia, protecaoCC, distanciaCA)
      if (r.impedimento) return r
      if (r.rede_ca) redePorArranjo.set(arranjo.id, r.rede_ca)
      resultados.push({ arranjo, resultado: r })
      blocos.push({ titulo: arranjo.rotulo || arranjo.id || `Arranjo ${arranjo.ordem + 1}`,
        subtitulo: [`${r.especificacoes.num_paineis} módulos`, `${entrada.inversor?.marca ?? ''} ${entrada.inversor?.modelo ?? ''}`.trim()].filter(Boolean).join(' · '),
        svg: r.svg })
      continue
    }

    // Regras 3 e 4 do portão passam a valer POR ARRANJO (ver integridade.js).
    // Um arranjo irrepresentável recusa o DOCUMENTO inteiro: desenhar só a
    // parte que fecha entregaria um unifilar que descreve menos do que existe,
    // que é exatamente o defeito que esta sprint fecha.
    const impedimento = avaliarIntegridadeArranjo(projeto, entrada, canonico)
    if (impedimento) return recusar(impedimento, proveniencia)

    if (entrada.topologia !== 'micro' && arranjo.modeloEletrico?.incompleto) {
      return recusar(impedimentoDadosFaltando(arranjo.modeloEletrico.faltando, arranjo.id), proveniencia)
    }

    // BUG-QA-02 · a mesma barreira, por arranjo.
    if (entrada.topologia !== 'micro') {
      const voc = avaliarVocContraInversor({
        vocMax: arranjo.modeloEletrico?.resumo?.vocMaxGlobal,
        limite: arranjo.limiteTensaoEntrada,
        inversor: entrada.inversor?.modelo ?? null,
        arranjo: arranjo.id,
      })
      if (voc) return recusar(voc, proveniencia)
      // Auditoria 2026-12-20 · a mesma barreira para a corrente de curto por MPPT.
      const iscPortao = avaliarIscContraInversor({
        mppts: arranjo.modeloEletrico?.mppts,
        isc: arranjo.modeloEletrico?.modulos?.isc,
        limites: arranjo.limitesCorrente ?? null,
        inversor: entrada.inversor?.modelo ?? null,
        arranjo: arranjo.id,
      })
      if (iscPortao) return recusar(iscPortao, proveniencia)
      const rede = avaliarRedeDoInversor({
        especificacoes: arranjo.especificacoesInversor,
        tensaoRede: tensaoRedeDaEntrada(entrada, arranjo.modeloEletrico),
        inversor: entrada.inversor?.modelo ?? null,
        arranjo: arranjo.id,
      })
      if (rede.impedimento) return recusar(rede.impedimento, proveniencia)
      redePorArranjo.set(arranjo.id, rede.avaliacao)
    }

    const r = entrada.topologia === 'micro'
      ? gerarUnifilarMicro(entrada, proveniencia, distanciaCA)
      : comAvisos(gerarUnifilarString(entrada, ativosDoArranjo(ativos, arranjo.id), proveniencia, arranjo.modeloEletrico, protecaoCC, distanciaCA), arranjo, entrada)
    if (r.impedimento) return r

    resultados.push({ arranjo, resultado: r })
    blocos.push({
      titulo: arranjo.rotulo || arranjo.id || `Arranjo ${arranjo.ordem + 1}`,
      subtitulo: [
        r.especificacoes?.num_paineis != null ? `${r.especificacoes.num_paineis} módulos` : null,
        entrada.inversor?.modelo ? `${entrada.inversor.marca ?? ''} ${entrada.inversor.modelo}`.trim() : null,
      ].filter(Boolean).join(' · '),
      svg: r.svg,
    })
  }

  // ── INTEGRADO — a instalação inteira num diagrama só (2026-12-06) ─────────
  // Ampliação/multiarranjo de MICRO com o MESMO módulo: todos os micros, os
  // ramais por fase e a proteção geral de um quadro só. É o que a
  // concessionária vê ligado no padrão. Módulos diferentes ou string: não
  // se inventa o integrado — ficam só os diagramas por arranjo.
  const integrado = unifilarIntegradoMicro(composicao, proveniencia, distanciaCA)
  if (integrado) {
    blocos.unshift({
      titulo: 'Sistema completo — todos os arranjos integrados',
      subtitulo: [
        integrado.especificacoes?.num_paineis != null ? `${integrado.especificacoes.num_paineis} módulos` : null,
        integrado.especificacoes?.num_microinversores != null ? `${integrado.especificacoes.num_microinversores} microinversores` : null,
        integrado.especificacoes?.disjuntor_ac_a != null ? `disjuntor geral ${integrado.especificacoes.disjuntor_ac_a} A` : null,
      ].filter(Boolean).join(' · '),
      svg: integrado.svg,
    })
  }
  const especificacoes = agregarEspecificacoes(resultados)
  if (integrado) {
    // A proteção e o cabo CA de conexão SÃO do sistema inteiro: valem os do integrado.
    especificacoes.corrente_ac_a = integrado.especificacoes.corrente_ac_a ?? especificacoes.corrente_ac_a
    especificacoes.disjuntor_ac_a = integrado.especificacoes.disjuntor_ac_a ?? null
    especificacoes.cabo_ac_mm2 = integrado.especificacoes.cabo_ac_mm2 ?? null
    especificacoes.integrado = integrado.especificacoes
    especificacoes.queda_ca = integrado.especificacoes.queda_ca ?? null
  }

  return {
    svg: comporUnifilarMultiarranjo(blocos),
    uf: resultados[0]?.resultado?.uf ?? null,
    origem: 'dados_atuais',
    proveniencia,
    lacunas: [...new Set(resultados.flatMap(({ resultado }) => resultado.lacunas ?? []))],
    // Não existe UM modelo elétrico do projeto: existem N. Devolver um agregado
    // com a forma de modelo único seria fabricar um sistema que não é nenhum
    // dos arranjos — por isso `modelo: null` e a coleção declarada à parte.
    modelo: null,
    modelos: resultados.map(({ arranjo, resultado }) => ({
      arranjo_id: arranjo.id,
      rotulo: arranjo.rotulo,
      topologia: arranjo.topologia,
      modelo: resultado.modelo,
      limite_tensao_entrada: Number(arranjo.limiteTensaoEntrada) > 0 ? Number(arranjo.limiteTensaoEntrada) : null,
      janela_mppt: arranjo.janelaMppt ?? null,
      limites_corrente: arranjo.limitesCorrente ?? null,
      rede_ca: redePorArranjo.get(arranjo.id) ?? null,
      limites_micro: resultado.limites_micro ?? null,
    })),
    // Modelo do diagrama integrado (todos os micros num quadro): é dele que
    // saem a corrente, o disjuntor e o cabo de conexão do sistema inteiro.
    modelo_integrado: integrado?.modelo ?? null,
    especificacoes,
  }
}

/**
 * Tensão fase-fase da rede para a conferência do inversor: a informada no
 * projeto (220/380/127/440); senão a que o modelo elétrico adotou (tri = 380).
 */
function tensaoRedeDaEntrada(entrada, modelo) {
  const t = Number(String(entrada?.tensao ?? '').match(/\d+/)?.[0])
  if ([127, 220, 380, 440].includes(t)) {
    // "220" num trifásico do RN é o fase-neutro do sistema 220/380.
    return modelo?.sistema?.fasesAC === 3 && t === 220 ? 380 : t
  }
  return Number(modelo?.sistema?.tensaoAC) > 0 ? Number(modelo.sistema.tensaoAC) : null
}

/** Pior avaliação de queda CA: a de maior ΔU; sem nenhuma avaliada, a primeira (não avaliada). */
function piorQuedaCA(quedas) {
  const lista = quedas.filter(Boolean)
  const avaliadas = lista.filter((q) => Number.isFinite(q.queda_pct))
  if (!avaliadas.length) return lista[0] ?? null
  return avaliadas.reduce((a, b) => (b.queda_pct > a.queda_pct ? b : a))
}

/** Mesmo módulo em todos os arranjos (por catálogo, senão por modelo). */
function _mesmoModulo(arranjos) {
  const chave = (a) => String(a.painel?.equipamento_id ?? a.painel?.id ?? a.painel?.modelo ?? '').trim().toUpperCase()
  const chaves = new Set(arranjos.map(chave))
  return chaves.size === 1 && !chaves.has('')
}

export function unifilarIntegradoMicro(composicao, proveniencia, distanciaCA = null) {
  const arranjos = composicao?.arranjos ?? []
  if (arranjos.length < 2 || !arranjos.every((a) => a.topologia === 'micro') || !_mesmoModulo(arranjos)) return null
  const entradas = arranjos.map((a) => entradaDoArranjo(composicao, a))
  const micros = entradas.flatMap((e) => e.micros ?? [])
  if (!micros.length) return null
  const r = gerarUnifilarMicro({ ...entradas[0], micros }, proveniencia, distanciaCA)
  return r?.impedimento || !r?.svg ? null : r
}

/** Ativos do gêmeo digital que pertencem a ESTE arranjo — nunca os dos outros. */
function ativosDoArranjo(ativos, id) {
  if (!Array.isArray(ativos) || !id) return []
  return ativos.filter((x) => String(x?.arranjo_id ?? '') === String(id))
}

/** Recusa por não-representabilidade, no mesmo formato dos demais impedimentos. */
function impedimentoDaComposicao(composicao) {
  if (composicao.motivo === MOTIVO_COMPOSICAO.OTIMIZADOR_NAO_SUPORTADO) {
    return {
      codigo: MOTIVO_COMPOSICAO.OTIMIZADOR_NAO_SUPORTADO,
      motivo: 'Este projeto usa inversor com otimizadores, mas não tem a composição por arranjo '
        + '(projeto antigo). Abra a etapa Equipamentos, escolha o otimizador e salve: o unifilar '
        + 'passa a ser calculado pela regra de string da ficha.',
      detalhe: null,
    }
  }
  return {
    codigo: MOTIVO_COMPOSICAO.TOPOLOGIA_MISTA_NAO_SUPORTADA,
    motivo: `O projeto mistura topologias (${[...new Set(composicao.arranjos.map((a) => ROTULO_TOPOLOGIA[a.topologia] ?? a.topologia))].join(', ')}) no mesmo sistema. `
      + 'O diagrama não representa topologias diferentes no mesmo documento, e escolher '
      + 'uma delas descreveria um sistema diferente do projeto.',
    detalhe: {
      topologias_por_arranjo: composicao.arranjos.map((a) => ({ arranjo_id: a.id, topologia: a.topologia })),
    },
  }
}

/**
 * Unifilar de UM arranjo de strings.
 *
 * O `modelo` recebido é o que a composição já montou (F14-6B, Tarefa 3): o
 * motor desenha COM ele em vez de remontar a mesma engenharia. Sem ele, monta
 * aqui — é o caminho de quem chama esta função sem passar pela composição.
 */
function gerarUnifilarString(entrada, ativos, proveniencia, modeloPronto = null, protecaoCC = 'integrada', distanciaCA = null) {
  const modeloBase = modeloPronto ?? montarModeloEletrico({
    painel: entrada.painel,
    inversor: entrada.inversor,
    arranjoMPPTs: entrada.arranjoMPPTs,
    dimensionamento: entrada.dimensionamento,
    dadosConsumo: { tipoLigacao: entrada.tipo_ligacao, tensao: entrada.tensao },
    uf: entrada.uf,
    temperaturas: entrada.temperaturas ?? null,
    estrito: true,
  })
  if (modeloBase.incompleto) return recusar(impedimentoDadosFaltando(modeloBase.faltando), proveniencia)
  // Queda CA pela distância informada: pode subir o cabo CA ANTES do desenho,
  // para o SVG, o memorial e a lista de material lerem a mesma seção.
  const { modelo: modeloCA, queda: quedaCA } = aplicarQuedaCAString(modeloBase, distanciaCA)
  // Queda CC (2 m por módulo por cor): sempre avaliada; vai no modelo para o memorial.
  const quedaCC = avaliarQuedaCCString(modeloCA)
  const modelo = { ...modeloCA, queda_cc: quedaCC }

  const svg = gerarUnifilarSVG({ ...entrada, modeloEletrico: modelo, protecaoCC }, ativos)

  return {
    svg,
    uf: entrada.uf ?? null,
    origem: 'dados_atuais',
    proveniencia,
    lacunas: lacunasDaProveniencia(proveniencia),
    modelo,
    especificacoes: {
      potencia_cc_kwp: modelo.sistema.potenciaCC,
      potencia_ca_kw: modelo.sistema.potenciaCA,
      num_paineis: modelo.resumo.numPaineis,
      num_strings: modelo.resumo.numStrings,
      num_mppts: modelo.mppts.length,
      voc_max_v: modelo.resumo.vocMaxGlobal,
      isc_total_a: modelo.resumo.iscTotalDC,
      corrente_ac_a: modelo.iac,
      cabo_dc_mm2: modelo.cabos.dc.secao,
      cabo_ac_mm2: modelo.cabos.ac.secao,
      disjuntor_ac_a: modelo.protecoes.djACamp,
      dps: protecaoCC === 'integrada' && modelo.protecoes.dps
        ? { ...modelo.protecoes.dps, modelo: 'Integrado ao inversor' } : modelo.protecoes.dps,
      protecao_cc: protecaoCC,
      // Fusível gPV por string (NBR 16690), quando exigido — é a "corrente de proteção CC" da string box.
      fusivel_string_a: Number(modelo.protecoes?.fusivelString?.corrente_a) > 0 ? Number(modelo.protecoes.fusivelString.corrente_a) : null,
      corrente_ac_origem: modelo.corrente_ac_origem,
      // Avisos sem bloqueio (ex.: NOCT não cadastrado), com o link de edição.
      avisos: (modelo.avisos ?? []).map((a) => ({ ...a,
        link_edicao: a.equipamento_id ? `/equipamentos/${a.equipamento === 'modulo' ? 'modulos' : 'inversores'}?editar=${a.equipamento_id}` : null })),
      fases: modelo.sistema.fasesAC,
      tensao_ac_v: modelo.sistema.tensaoAC,
      queda_ca: quedaCA,
      queda_cc: quedaCC,
    },
  }
}

/** Junta às especificações o aviso de MPPT conferido com o limite de outro. */
function comAvisos(r, arranjo, entrada) {
  if (!r?.especificacoes) return r
  const novos = avisosLimiteHerdado({
    mppts: arranjo.modeloEletrico?.mppts, limites: arranjo.limitesCorrente ?? null, inversor: entrada.inversor?.modelo ?? null,
  }).map((a) => ({ ...a, link_edicao: a.equipamento_id ? `/equipamentos/inversores?editar=${a.equipamento_id}` : null }))
  return novos.length ? { ...r, especificacoes: { ...r.especificacoes, avisos: [...(r.especificacoes.avisos ?? []), ...novos] } } : r
}

/**
 * Especificações do PROJETO a partir das de cada arranjo — F14-6B.
 *
 * Como cada grandeza compõe (Tarefa 1): tensão compõe por MÁXIMO, corrente e
 * potência por SOMA. Cabo, disjuntor e DPS são dimensionados por trecho e não
 * têm valor de projeto: ficam `null`, com o valor de cada arranjo em
 * `por_arranjo`. Declarar um número único ali seria inventar um trecho que não
 * existe.
 */
function agregarEspecificacoes(resultados) {
  const specs = resultados.map(({ resultado }) => resultado.especificacoes ?? {})
  const soma = (campo) => {
    const vs = specs.map((s) => s?.[campo]).filter((v) => Number.isFinite(v))
    return vs.length > 0 ? +vs.reduce((a, b) => a + b, 0).toFixed(2) : null
  }
  const maximo = (campo) => {
    const vs = specs.map((s) => s?.[campo]).filter((v) => Number.isFinite(v))
    return vs.length > 0 ? Math.max(...vs) : null
  }
  // Grandeza do PROJETO (ligação e tensão da rede): só se todos concordarem.
  const unanime = (campo) => {
    const vs = [...new Set(specs.map((s) => s?.[campo]).filter((v) => v !== null && v !== undefined))]
    return vs.length === 1 ? vs[0] : null
  }

  return {
    potencia_cc_kwp: soma('potencia_cc_kwp'),
    potencia_ca_kw: soma('potencia_ca_kw'),
    num_paineis: soma('num_paineis'),
    num_strings: soma('num_strings'),
    num_mppts: soma('num_mppts'),
    num_microinversores: soma('num_microinversores'),
    num_otimizadores: soma('num_otimizadores'),
    voc_max_v: maximo('voc_max_v'),
    isc_total_a: soma('isc_total_a'),
    corrente_ac_a: soma('corrente_ac_a'),
    cabo_dc_mm2: null,
    cabo_ac_mm2: null,
    disjuntor_ac_a: null,
    dps: null,
    fases: unanime('fases'),
    tensao_ac_v: unanime('tensao_ac_v'),
    n_arranjos: resultados.length,
    // Queda CA do projeto = a PIOR entre os arranjos (cada inversor tem seu trecho).
    queda_ca: piorQuedaCA(specs.map((s) => s?.queda_ca)),
    // Avisos de cada arranjo no topo, onde a tela lê; o mesmo inversor em dois arranjos avisa uma vez.
    avisos: [...new Map(specs.flatMap((s) => s?.avisos ?? []).map((a) => [`${a.equipamento_id}|${a.mensagem}`, a])).values()],
    por_arranjo: resultados.map(({ arranjo, resultado }) => ({
      arranjo_id: arranjo.id,
      rotulo: arranjo.rotulo,
      topologia: arranjo.topologia,
      especificacoes: resultado.especificacoes,
    })),
  }
}

/**
 * Unifilar de um arranjo com OTIMIZADORES — 2026-12-22, parte 2.
 *
 * O modelo vem pronto da composição (`montarModeloOtimizador`). Aqui: recusas
 * do motor (ficha faltando, regra que não fecha), conferência da rede CA do
 * inversor, queda CA pela distância e o desenho. Mesmo contrato de retorno dos
 * outros caminhos; `num_mppts` não aparece (a entrada é uma só, de tensão fixa).
 */
function gerarUnifilarOtimizador(entrada, arranjo, proveniencia, protecaoCC = 'integrada', distanciaCA = null) {
  const base = arranjo.modeloEletrico
  if (!base) return recusar({ codigo: MOTIVO_COMPOSICAO.OTIMIZADOR_NAO_SUPORTADO, motivo: 'Sem modelo elétrico do arranjo com otimizador.', detalhe: null }, proveniencia)
  if (base.incompleto) return recusar(impedimentoDadosFaltando(base.faltando, arranjo.id ?? null), proveniencia)
  if (base.impedimento) return recusar({ ...base.impedimento, detalhe: { ...(base.impedimento.detalhe ?? {}), arranjo_id: arranjo.id ?? null } }, proveniencia)
  const rede = avaliarRedeDoInversor({
    especificacoes: arranjo.especificacoesInversor,
    tensaoRede: tensaoRedeDaEntrada(entrada, base),
    inversor: entrada.inversor?.modelo ?? null,
    arranjo: arranjo.id ?? null,
  })
  if (rede.impedimento) return recusar(rede.impedimento, proveniencia)
  const { modelo, queda: quedaCA } = aplicarQuedaCAString(base, distanciaCA)
  const svg = gerarUnifilarOtimizadorSVG(modelo, {
    painel: entrada.painel, inversor: entrada.inversor, nome: entrada.nome, nomeCliente: entrada.nomeCliente,
    distribuidora: entrada.distribuidora, protecaoCC,
  })
  const q = modelo.inversor.quantidade
  return {
    svg,
    uf: entrada.uf ?? null,
    origem: 'dados_atuais',
    proveniencia,
    lacunas: lacunasDaProveniencia(proveniencia),
    modelo,
    rede_ca: rede.avaliacao ?? null,
    especificacoes: {
      topologia: 'otimizador',
      potencia_cc_kwp: modelo.sistema.potenciaCC,
      potencia_ca_kw: modelo.sistema.potenciaCA,
      num_paineis: modelo.resumo.numPaineis,
      num_strings: modelo.resumo.numStrings,
      num_otimizadores: modelo.resumo.numOtimizadores,
      otimizador: `${modelo.otimizador.marca ?? ''} ${modelo.otimizador.modelo} (${modelo.otimizador.ligacao}/1)`.trim(),
      tensao_string_v: modelo.resumo.tensaoString,
      corrente_string_a: modelo.resumo.correnteString,
      // Corrente CA do sistema: a de cada inversor × quantidade (soma, como no multiarranjo).
      corrente_ac_a: +(modelo.iac * q).toFixed(2),
      cabo_dc_mm2: modelo.cabos.dc.secao,
      cabo_ac_mm2: modelo.cabos.ac.secao,
      disjuntor_ac_a: modelo.protecoes.djACamp,
      dps: protecaoCC === 'integrada' && modelo.protecoes.dps
        ? { ...modelo.protecoes.dps, modelo: 'Integrado ao inversor' } : modelo.protecoes.dps,
      protecao_cc: protecaoCC,
      fusivel_string_a: Number(modelo.protecoes?.fusivelString?.corrente_a) > 0 ? Number(modelo.protecoes.fusivelString.corrente_a) : null,
      corrente_ac_origem: modelo.corrente_ac_origem,
      avisos: (modelo.avisos ?? []).map((a) => ({ ...a, link_edicao: linkEdicao(a) })),
      fases: modelo.sistema.fasesAC,
      tensao_ac_v: modelo.sistema.tensaoAC,
      queda_ca: quedaCA,
      fontes: modelo.regra?.fontes ?? [],
    },
  }
}

/**
 * Unifilar de um sistema com MICROINVERSORES — FV-DOM-031C.
 *
 * Mesmo contrato de retorno do caminho string, para que a API e a UX não
 * precisem saber qual motor desenhou. O que muda é o conteúdo: `num_strings` e
 * `num_mppts` NÃO aparecem, porque não existem nesta topologia — declarar zero
 * seria afirmar um fato falso.
 *
 * As lacunas vêm de duas origens e são unidas: as da PROVENIÊNCIA (o que o
 * projeto não forneceu ao adapter) e as do MODELO (o que o catálogo não
 * declarou sobre módulo e micro).
 */
function gerarUnifilarMicro(entrada, proveniencia, distanciaCA = null) {
  const modeloBase = montarModeloMicro({
    // FV-DOM-031D: os elétricos vêm do CATÁLOGO (`painelMicro`, lido pela SSOT);
    // marca/modelo/potência continuam vindo do projeto. Um objeto só, sem tocar
    // no `painel` que o caminho string consome.
    painel: { ...entrada.painel, ...(entrada.painelMicro ?? {}) },
    micros: entrada.micros,
    dadosConsumo: { tipoLigacao: entrada.tipo_ligacao, tensao: entrada.tensao },
    uf: entrada.uf,
    temperaturas: entrada.temperaturas ?? null,
  })
  const { modelo, queda: quedaCA } = aplicarQuedaCAMicro(modeloBase, distanciaCA)

  const svg = gerarUnifilarMicroSVG(modelo, {
    cliente: entrada.nomeCliente,
    distribuidora: entrada.distribuidora,
    estrutura: entrada.estrutura,
  })

  return {
    svg,
    uf: entrada.uf ?? null,
    origem: 'dados_atuais',
    proveniencia,
    lacunas: [...new Set([...lacunasDaProveniencia(proveniencia), ...(modelo.lacunas ?? [])])],
    modelo,
    // Limites de entrada de cada micro (ficha), para o memorial confrontar.
    limites_micro: (entrada.micros ?? []).map((m) => ({
      modelo: m?.modelo ?? null,
      tensao_max_entrada_v: Number(m?.tensao_max_entrada) > 0 ? Number(m.tensao_max_entrada) : null,
      tensao_mppt_min_v: Number(m?.tensao_mppt_min) > 0 ? Number(m.tensao_mppt_min) : null,
      tensao_mppt_max_v: Number(m?.tensao_mppt_max) > 0 ? Number(m.tensao_mppt_max) : null,
      corrente_max_entrada_a: Number(m?.corrente_max_por_mppt) > 0 ? Number(m.corrente_max_por_mppt) : null,
      corrente_ac_saida_a: Number(m?.corrente_ac_saida) > 0 ? Number(m.corrente_ac_saida) : null,
    })),
    especificacoes: {
      topologia: 'micro',
      potencia_cc_kwp: modelo.sistema.potenciaCC,
      potencia_ca_kw: modelo.sistema.potenciaCA,
      num_paineis: modelo.sistema.numModulos,
      num_microinversores: modelo.sistema.numMicros,
      // Envelope por ENTRADA — o equivalente elétrico da string, nesta topologia.
      modulos_por_entrada: modelo.modelos[0]?.modulos_por_entrada ?? null,
      voc_entrada_v: modelo.modelos[0]?.voc_entrada_frio ?? null,
      vmpp_entrada_v: modelo.modelos[0]?.vmpp_entrada_quente ?? null,
      isc_entrada_a: modelo.modelos[0]?.isc_entrada ?? null,
      // Pior entrada do sistema: é o Voc máx. e a corrente CC que valem aqui.
      // Não há "Icc total" num micro — cada entrada é um circuito isolado.
      voc_max_v: modelo.envelope_cc?.voc_entrada_max ?? null,
      isc_entrada_max_a: modelo.envelope_cc?.isc_entrada_max ?? null,
      cabo_dc_mm2: modelo.cabos?.dc?.secao ?? null,
      corrente_ac_a: modelo.sistema.iac,
      // MESMA FORMA do caminho string, campo a campo: `cabo_ac_mm2` é a seção
      // (texto) e `dps` é o OBJETO, que a UX lê como `.modelo · .nivel`.
      // Divergir aqui quebrou a tela com "Objects are not valid as a React
      // child" — o contrato de `especificacoes` é um só para as duas topologias.
      cabo_ac_mm2: modelo.cabos?.ca?.secao ?? null,
      disjuntor_ac_a: modelo.cabos?.ca?.disj ?? null,
      dps: modelo.protecoes?.dps_cc ?? null,
      fases: modelo.sistema.fasesAC,
      tensao_ac_v: modelo.sistema.tensaoAC,
      queda_ca: quedaCA,
    },
  }
}
