/**
 * camposTemplate.js — catálogo FIXO de campos dos templates (2026-12-05).
 *
 * Um template é texto com campos `{{grupo.campo}}`. Só valem os campos deste
 * catálogo: campo desconhecido é ERRO no cadastro (nunca vira texto literal no
 * documento do cliente). Quem resolve o valor de cada campo é o gerador do
 * documento, a partir do projeto — o template não executa nada.
 *
 * origem:
 *   'sistema' → vem do projeto/empresa/baseline; o usuário não digita;
 *   'manual'  → preenchido na geração; o template pode trazer um valor padrão.
 *
 * Puro: sem I/O.
 */

export const TIPOS_TEMPLATE = Object.freeze(['contrato', 'orcamento'])
export const MODULOS_TEMPLATE = Object.freeze(['fv', 'ev', 'geral'])

/** Blocos que o SISTEMA monta (o template só posiciona e dá título/introdução). */
export const BLOCOS_SISTEMA = Object.freeze({
  resumo_financeiro: 'Resumo financeiro (payback, TIR, economia) — com aviso obrigatório de que a geração não é garantida',
  projeto: 'Projeto: kit, arranjo e identificação do unifilar',
  homologacao: 'Dados de homologação enviados à concessionária',
  assinaturas: 'Local, data, assinaturas das partes e testemunhas',
})

export const CAMPOS = Object.freeze([
  // Empresa (Configurações → Empresa)
  { chave: 'empresa.razao_social',        rotulo: 'Razão social da empresa',        grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.nome_fantasia',       rotulo: 'Nome fantasia',                  grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.cnpj',                rotulo: 'CNPJ da empresa',                grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.endereco_completo',   rotulo: 'Endereço da empresa',            grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.cidade_uf',           rotulo: 'Cidade/UF da empresa',           grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.telefone',            rotulo: 'Telefone da empresa',            grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.email',               rotulo: 'E-mail da empresa',              grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.representante_nome',  rotulo: 'Representante legal',            grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.representante_cpf',   rotulo: 'CPF do representante',           grupo: 'Empresa', origem: 'sistema' },
  { chave: 'empresa.representante_cargo', rotulo: 'Cargo do representante',         grupo: 'Empresa', origem: 'sistema' },
  // Cliente (cadastro do cliente do projeto)
  { chave: 'cliente.nome',                rotulo: 'Nome/razão social do cliente',   grupo: 'Cliente', origem: 'sistema' },
  { chave: 'cliente.documento',           rotulo: 'CPF/CNPJ do cliente',            grupo: 'Cliente', origem: 'sistema' },
  { chave: 'cliente.endereco_completo',   rotulo: 'Endereço do cliente',            grupo: 'Cliente', origem: 'sistema' },
  { chave: 'cliente.telefone',            rotulo: 'Telefone do cliente',            grupo: 'Cliente', origem: 'sistema' },
  { chave: 'cliente.email',               rotulo: 'E-mail do cliente',              grupo: 'Cliente', origem: 'sistema' },
  { chave: 'cliente.contato',             rotulo: 'Telefone e e-mail do cliente',   grupo: 'Cliente', origem: 'sistema' },
  // Obra
  { chave: 'obra.endereco_completo',      rotulo: 'Endereço da obra',               grupo: 'Obra', origem: 'sistema' },
  // Kit (acordo aprovado / baseline)
  { chave: 'kit.modulos',                 rotulo: 'Módulos (qtd × marca modelo potência)', grupo: 'Kit', origem: 'sistema' },
  { chave: 'kit.inversores',              rotulo: 'Inversores (qtd × marca modelo)', grupo: 'Kit', origem: 'sistema' },
  { chave: 'kit.potencia_cc_kwp',         rotulo: 'Potência CC (kWp)',              grupo: 'Kit', origem: 'sistema' },
  { chave: 'kit.potencia_ca_kw',          rotulo: 'Potência CA (kW)',               grupo: 'Kit', origem: 'sistema' },
  { chave: 'kit.estrutura',               rotulo: 'Estrutura de fixação',           grupo: 'Kit', origem: 'sistema' },
  // Serviço (valores do acordo aprovado — só o serviço; o kit é pago ao fornecedor)
  { chave: 'servico.valor_total',         rotulo: 'Preço dos serviços (R$)',        grupo: 'Serviço', origem: 'sistema' },
  { chave: 'servico.sinal',               rotulo: 'Sinal (R$)',                     grupo: 'Serviço', origem: 'sistema' },
  { chave: 'servico.parcelas',            rotulo: 'Parcelas (valores e marcos)',    grupo: 'Serviço', origem: 'sistema' },
  // Proposta e unifilar
  { chave: 'proposta.numero',             rotulo: 'Nº da proposta',                 grupo: 'Proposta', origem: 'sistema' },
  { chave: 'proposta.data',               rotulo: 'Data da proposta',               grupo: 'Proposta', origem: 'sistema' },
  { chave: 'unifilar.identificacao',      rotulo: 'Unifilar (identificação/revisão/data)', grupo: 'Proposta', origem: 'sistema' },
  // Contrato
  { chave: 'contrato.data_extenso',       rotulo: 'Data do contrato, por extenso',  grupo: 'Contrato', origem: 'sistema' },
  { chave: 'contrato.cidade_uf',          rotulo: 'Local de assinatura (cidade/UF)', grupo: 'Contrato', origem: 'sistema' },
  // Preenchidos na geração (padrão vem do template)
  { chave: 'manual.escopo_servicos',      rotulo: 'Serviços contratados',           grupo: 'Na geração', origem: 'manual' },
  { chave: 'manual.marco_sinal',          rotulo: 'Quando o sinal é pago',          grupo: 'Na geração', origem: 'manual' },
  { chave: 'manual.prazo_execucao',       rotulo: 'Prazo de execução',              grupo: 'Na geração', origem: 'manual' },
  { chave: 'manual.marco_inicio',         rotulo: 'Início da contagem do prazo',    grupo: 'Na geração', origem: 'manual' },
  { chave: 'manual.cabos_protecoes',      rotulo: 'Cabos e proteções',              grupo: 'Na geração', origem: 'manual' },
  { chave: 'manual.condicoes_especiais',  rotulo: 'Exclusões/condições especiais',  grupo: 'Na geração', origem: 'manual' },
])

const CHAVES = new Set(CAMPOS.map((c) => c.chave))
export const CAMPOS_MANUAIS = Object.freeze(CAMPOS.filter((c) => c.origem === 'manual').map((c) => c.chave))

const RE_CAMPO = /\{\{\s*([a-z_]+\.[a-z_]+)\s*\}\}/g

/** Campos citados num texto, na ordem, sem repetir. */
export function camposDoTexto(texto) {
  const vistos = []
  for (const m of String(texto ?? '').matchAll(RE_CAMPO)) if (!vistos.includes(m[1])) vistos.push(m[1])
  return vistos
}

/**
 * Problemas de sintaxe/campo num texto. `{{` sem fechamento, ou com conteúdo
 * fora do formato `grupo.campo`, é erro — senão sairia literal no documento.
 */
export function problemasDoTexto(texto) {
  const t = String(texto ?? '')
  const erros = []
  const desconhecidos = camposDoTexto(t).filter((c) => !CHAVES.has(c))
  if (desconhecidos.length) erros.push(`campo(s) desconhecido(s): ${desconhecidos.map((c) => `{{${c}}}`).join(', ')}`)
  const semCampos = t.replace(RE_CAMPO, '')
  if (semCampos.includes('{{') || semCampos.includes('}}')) erros.push('há "{{" ou "}}" fora do formato {{grupo.campo}}')
  return erros
}

const LIMITES = Object.freeze({ nome: 120, descricao: 500, titulo: 200, texto: 20000, secoes: 60, notas: 4000, padrao: 1000 })
const TIPOS_SECAO = Object.freeze(['clausula', 'anexo', 'bloco'])
const texto = (v) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '')

/**
 * Valida e NORMALIZA um template vindo do formulário.
 * @returns {{ ok: true, template } | { ok: false, erros: string[] }}
 */
export function validarTemplate(entrada = {}) {
  const erros = []
  const tipo = entrada.tipo
  const modulo = entrada.modulo ?? 'geral'
  const nome = texto(entrada.nome)
  if (!TIPOS_TEMPLATE.includes(tipo)) erros.push(`tipo inválido (use: ${TIPOS_TEMPLATE.join(', ')})`)
  if (!MODULOS_TEMPLATE.includes(modulo)) erros.push(`módulo inválido (use: ${MODULOS_TEMPLATE.join(', ')})`)
  if (!nome) erros.push('nome obrigatório')
  if (nome.length > LIMITES.nome) erros.push(`nome com mais de ${LIMITES.nome} caracteres`)
  const descricao = texto(entrada.descricao)
  if (descricao.length > LIMITES.descricao) erros.push(`descrição com mais de ${LIMITES.descricao} caracteres`)
  const titulo = texto(entrada.titulo)
  if (titulo.length > LIMITES.titulo) erros.push(`título com mais de ${LIMITES.titulo} caracteres`)
  erros.push(...problemasDoTexto(titulo).map((e) => `título: ${e}`))
  const notas = texto(entrada.notas_internas)
  if (notas.length > LIMITES.notas) erros.push(`notas internas com mais de ${LIMITES.notas} caracteres`)

  const brutas = Array.isArray(entrada.secoes) ? entrada.secoes : []
  if (!brutas.length) erros.push('o template precisa de ao menos uma seção')
  if (brutas.length > LIMITES.secoes) erros.push(`no máximo ${LIMITES.secoes} seções`)
  const ids = new Set()
  const secoes = brutas.slice(0, LIMITES.secoes).map((s, i) => {
    const n = i + 1
    const tipoSecao = s?.tipo ?? 'clausula'
    const id = texto(s?.id) || `s${n}`
    const sec = {
      id, tipo: tipoSecao,
      titulo: texto(s?.titulo),
      texto: texto(s?.texto),
      bloco: tipoSecao === 'bloco' || tipoSecao === 'anexo' ? (s?.bloco ?? null) : null,
      // Anexo é marcável na geração; `marcado_padrao` é só a sugestão inicial.
      marcado_padrao: tipoSecao === 'anexo' ? s?.marcado_padrao !== false : true,
    }
    if (!TIPOS_SECAO.includes(tipoSecao)) erros.push(`seção ${n}: tipo inválido`)
    if (!/^[a-z0-9_-]{1,40}$/i.test(id)) erros.push(`seção ${n}: identificador inválido`)
    if (ids.has(id)) erros.push(`seção ${n}: identificador repetido (${id})`)
    ids.add(id)
    if (sec.titulo.length > LIMITES.titulo) erros.push(`seção ${n}: título longo demais`)
    if (sec.texto.length > LIMITES.texto) erros.push(`seção ${n}: texto com mais de ${LIMITES.texto} caracteres`)
    if (sec.bloco != null && !Object.hasOwn(BLOCOS_SISTEMA, sec.bloco)) erros.push(`seção ${n}: bloco do sistema desconhecido (${sec.bloco})`)
    if (tipoSecao === 'bloco' && !sec.bloco) erros.push(`seção ${n}: seção do tipo bloco precisa indicar qual bloco`)
    if (tipoSecao === 'clausula' && !sec.texto) erros.push(`seção ${n}: cláusula sem texto`)
    for (const e of [...problemasDoTexto(sec.titulo), ...problemasDoTexto(sec.texto)]) erros.push(`seção ${n}: ${e}`)
    return sec
  })

  const padroes = {}
  const brutoPadroes = entrada.valores_padrao && typeof entrada.valores_padrao === 'object' ? entrada.valores_padrao : {}
  for (const [k, v] of Object.entries(brutoPadroes)) {
    if (!CAMPOS_MANUAIS.includes(k)) { erros.push(`valor padrão para campo que não é manual: ${k}`); continue }
    const t = texto(v)
    if (t.length > LIMITES.padrao) erros.push(`valor padrão de ${k} longo demais`)
    erros.push(...problemasDoTexto(t).map((e) => `valor padrão de ${k}: ${e}`))
    if (t) padroes[k] = t
  }

  if (erros.length) return { ok: false, erros }
  return { ok: true, template: { tipo, modulo, nome, descricao, titulo, notas_internas: notas, secoes, valores_padrao: padroes } }
}

/** Campos usados pelo template inteiro (título, seções e padrões). */
export function camposDoTemplate(t) {
  const partes = [t?.titulo, ...(t?.secoes ?? []).flatMap((s) => [s.titulo, s.texto]), ...Object.values(t?.valores_padrao ?? {})]
  return camposDoTexto(partes.join('\n'))
}
