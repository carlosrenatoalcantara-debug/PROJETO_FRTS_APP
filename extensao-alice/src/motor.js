/**
 * Alice — motor de preenchimento do portal da concessionária (2026-12-14).
 *
 * Recebe a FOLHA do sistema (blocos/campos com `portal_id`) e preenche o Passo 1 do formulário.
 * Regras aprendidas no portal Cosern (docs/homologacao/COSERN_FORMULARIO_GD.md):
 *   • o portal é JSF: cada alteração re-renderiza o formulário → sempre reler o elemento pelo id;
 *   • campos com ação "portal" (endereço, classe, carga, coordenadas…) o portal traz da UC: NÃO digitar;
 *   • lista de modelos depende do fabricante e demora a carregar: esperar e ler de volta;
 *   • "Voltar e alterar" corrompe campos: reconferir tudo depois (verificar());
 *   • NUNCA clica em Validar Dados (cria pedido real) nem aceita atestação: isso é do operador.
 * Script clássico (sem import): roda como content script e em testes (CommonJS).
 */
(function (raiz) {
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9,.]+/g, ' ').trim()

  /** Folha → itens de preenchimento, na ordem do portal. Puro (testável sem DOM). */
  function itensDaFolha(folha) {
    const itens = []
    const add = (campo, parte = null) => {
      const id = parte ? parte.portal_id : campo.portal_id
      if (!id) return
      const valor = parte ? parte.valor : campo.valor
      itens.push({ chave: parte ? `${campo.chave}.${parte.rotulo}` : campo.chave, campo: campo.chave, id, valor: valor ?? null,
        acao: campo.acao, escopo: parte ? 'linha' : (campo.portal_escopo ?? null), alternativas: campo.alternativas ?? [],
        situacao: campo.situacao ?? null })
    }
    const chaves = (folha?.blocos ?? []).flatMap((b) => (b.campos ?? []).map((c) => c.chave))
    const temMicro = chaves.some((k) => /^micro_\d+$/.test(k))
    const temInversor = chaves.some((k) => /^inversor_\d+$/.test(k))
    for (const b of folha?.blocos ?? []) {
      for (const c of b.campos ?? []) {
        if (c.partes?.length) c.partes.forEach((p) => add(c, p))
        else if (c.portal_id_micro) {
          // Conexão e proteções: o micro tem ids próprios (MicroInversor_…). Um valor só na folha,
          // vale para o tipo que o projeto tem (os dois, se tiver string e micro).
          if (temInversor || !temMicro) add(c)
          if (temMicro) add({ ...c, chave: `${c.chave}.micro`, portal_id: c.portal_id_micro, portal_escopo: 'micro' })
        } else add(c)
      }
    }
    return itens
  }

  /**
   * Equipamento do sistema existente (ampliação/modificação), com a situação: 'mantido' continua
   * instalado e soma; 'desinstalado' foi retirado ou substituído e não soma. Só conferência (sem portal_id).
   */
  function existentes(folha) {
    const out = []
    for (const b of folha?.blocos ?? []) {
      for (const c of b.campos ?? []) {
        if (c.situacao) out.push({ chave: c.chave, descricao: c.valor, situacao: c.situacao, rotulo: c.situacao_rotulo ?? c.situacao })
      }
    }
    return out
  }

  /** "2,25" / "13.5" → número; vazio ou texto → null. */
  const numBr = (s) => {
    const t = String(s ?? '').trim()
    const n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t
    return /^-?\d+(?:\.\d+)?$/.test(n) ? Number(n) : null
  }
  const brNum = (n, casas = 3) => String(Math.round(n * 10 ** casas) / 10 ** casas).replace('.', ',')
  const FASES = ['A', 'B', 'C']
  /** Recusa do portal ao e-mail do solicitante (texto visto no portal real, 22/12/2026). */
  const RECUSA_EMAIL = /e-?mail do usu[aá]rio logado deve corresponder/i
  // regra: campo que a folha não traz; se o portal não mostra (outro motivo), não é falha.
  const novoItem = (chave, id, valor) => ({ chave, campo: chave, id, valor, acao: undefined, escopo: null, alternativas: [], situacao: null, regra: true })

  /**
   * Regras do portal real (22/12/2026), que a folha não traz:
   *  • UC trifásica com micro monofásico: uma linha por fase (A, B, C). O portal EXIGE a mesma potência
   *    em cada fase; quantidade que não divide por 3 sobe para o múltiplo seguinte (5 → 2/2/2) e avisa;
   *  • demanda máxima = soma da potência dos inversores e micros que ficam (regra do usuário);
   *  • declaração ABNT (preenchimentoObrigatorio1) sempre marcada.
   * Puro: devolve os itens ajustados e os avisos para o operador.
   */
  function ajustarParaPortal(itens) {
    const avisos = []
    const tri = /trif/i.test(String(itens.find((i) => i.campo === 'tipo_conexao')?.valor ?? ''))
    const parte = (campo, re) => itens.find((i) => i.campo === campo && re.test(i.id))
    const dividir = new Map()   // campo → { por, declarados, origem }
    if (tri) {
      for (const f of itens.filter((i) => i.id === 'MicroInversor_fase' && i.escopo === 'linha' && !i.situacao && /monof/i.test(String(i.valor ?? '')))) {
        const q = numBr(parte(f.campo, /^MicroInversor_quantidade$/)?.valor)
        if (!(q > 0)) continue
        const por = Math.ceil(q / 3)
        dividir.set(f.campo, { por, declarados: por * 3, origem: q, kw: numBr(parte(f.campo, /^potKwpModuloMicroInversor$/)?.valor) })
        if (por * 3 !== q) avisos.push(`${f.campo}: ${q} micro(s) no projeto, ${por * 3} declarados (${por} por fase). O portal exige a mesma potência em cada fase; se a Cosern recusar, ajuste com o operador.`)
      }
    }
    const ultimo = new Map()
    itens.forEach((i, k) => { if (dividir.has(i.campo)) ultimo.set(i.campo, k) })
    const out = []
    itens.forEach((i, k) => {
      if (!dividir.has(i.campo)) { out.push(i); return }
      if (ultimo.get(i.campo) !== k) return
      const { por } = dividir.get(i.campo)
      const doCampo = itens.filter((x) => x.campo === i.campo)
      for (const F of FASES) {
        for (const x of doCampo) {
          const valor = x.id === 'MicroInversor_fase' ? F : x.id === 'MicroInversor_quantidade' ? String(por) : x.valor
          out.push({ ...x, campo: `${x.campo}/${F}`, chave: x.chave.replace(x.campo, `${x.campo}/${F}`), valor })
        }
      }
    })
    // Totais do micro (conferência): passam a contar os declarados.
    const extraQ = [...dividir.values()].reduce((t, d) => t + d.declarados - d.origem, 0)
    const extraKw = [...dividir.values()].reduce((t, d) => t + (d.declarados - d.origem) * (d.kw ?? 0), 0)
    if (extraQ) {
      for (const i of out) {
        if (i.id === 'qtdeMicroInversor' && numBr(i.valor) !== null) i.valor = String(numBr(i.valor) + extraQ)
        if (i.id === 'potenciaMicroInversor' && numBr(i.valor) !== null) i.valor = brNum(numBr(i.valor) + extraKw)
      }
    }
    // Demanda máxima: inversores e micros que ficam (o desinstalado não soma).
    const linhasConv = [...new Set(out.filter((i) => i.escopo === 'linha' && /Inversor_quantidade$/.test(i.id) && i.situacao !== 'desinstalado' && i.situacao !== 'a_confirmar').map((i) => i.campo))]
    if (linhasConv.length) {
      let soma = 0; let falta = false
      for (const campo of linhasConv) {
        const q = numBr(out.find((i) => i.campo === campo && /Inversor_quantidade$/.test(i.id))?.valor)
        const kw = numBr(out.find((i) => i.campo === campo && /^potKwpModulo(Micro)?Inversor$/.test(i.id))?.valor)
        if (q === null || kw === null) falta = true; else soma += q * kw
      }
      out.push(novoItem('demanda_maxima', 'demandaMaxima', falta ? null : brNum(soma)))
    }
    if (out.some((i) => i.escopo === 'linha' && tipoLinha(i.id))) out.push(novoItem('declaracao_abnt', 'preenchimentoObrigatorio1', 'Sim'))
    return { itens: out, avisos }
  }
  /** Folha → itens prontos para o portal (com as regras acima). */
  const planejar = (folha) => ajustarParaPortal(itensDaFolha(folha))

  /** O que é para digitar (sem valor e que o portal não traz) e o que o portal traz sozinho. */
  /** Tipo da linha de equipamento pelo id do portal (cada tipo tem a sua tabela de linhas). */
  const tipoLinha = (id) => (/MicroInversor/.test(id) ? 'micro' : /Inversor/.test(id) ? 'inversor' : /ModuloSolar|qtdGer/.test(id) ? 'modulo' : null)

  /**
   * Campos que o portal CALCULA depois do modelo (travados no portal real, 22/12/2026): potência
   * unitária, quantidade e potência totais. Não se digita: só se confere na releitura.
   */
  const CALCULADO = /^(potKwpModulo(Solar|Inversor|MicroInversor)|qtdeModulo|potenciaModulo|qtdeInversor|potenciaInversor|qtdeMicroInversor|potenciaMicroInversor)$/

  /** Totais por seção: com linha do existente no portal, o total do portal soma o existente e a folha não. */
  const TOTAL_DO_TIPO = { modulo: /^(qtdeModulo|potenciaModulo)$/, inversor: /^(qtdeInversor|potenciaInversor)$/, micro: /^(qtdeMicroInversor|potenciaMicroInversor)$/ }
  const SUFIXO_EXISTENTE = /\s*\((existente|desinstalado)\)\s*$/i
  const ORDEM_SITUACAO = { null: 0, mantido: 1, desinstalado: 2 }

  /**
   * 2.2 (22/12/2026): TODAS as linhas vão ao portal. O número da linha no id (`j_idtNNN:<n>:`) é estável;
   * cada tipo (módulo, inversor, micro) tem a sua tabela. Ordem: novo, existente mantido, desinstalado.
   * Desinstalado entra com quantidade 0 (decisão do usuário, 22/12); o resto igual. Existente "a confirmar"
   * fica para o operador. Conexão e proteções (um valor na folha) vão para cada linha do tipo.
   * A fase do micro no portal é A/B/C: valor da folha fora disso fica para o operador.
   */
  function classificar(itens) {
    const digitar = []; const portal = []; const preencher = []; const linhasExtras = []; const calculados = []
    const faseOperador = []; const totaisComExistente = []
    const ehLinha = (i) => i.escopo === 'linha' && /\./.test(i.chave) && !!tipoLinha(i.id)
    const ehPorLinha = (i) => !ehLinha(i) && (i.escopo === 'linha' || i.escopo === 'micro')
    // Linhas por tipo, na ordem novo → mantido → desinstalado.
    const linhas = { modulo: [], inversor: [], micro: [] }
    for (const i of itens) {
      if (!ehLinha(i) || i.situacao === 'a_confirmar') continue
      const t = tipoLinha(i.id)
      if (!linhas[t].some((x) => x.campo === i.campo)) linhas[t].push({ campo: i.campo, situacao: i.situacao })
    }
    for (const t of Object.keys(linhas)) linhas[t].sort((a, b) => (ORDEM_SITUACAO[a.situacao] ?? 0) - (ORDEM_SITUACAO[b.situacao] ?? 0))
    const indice = (t, campo) => linhas[t].findIndex((x) => x.campo === campo)
    const temExistente = (t) => linhas[t].some((x) => x.situacao)
    const rotear = (i) => {
      if (i.acao === 'portal') portal.push(i)
      else if (CALCULADO.test(i.id)) {
        const t = Object.keys(TOTAL_DO_TIPO).find((k) => TOTAL_DO_TIPO[k].test(i.id))
        if (t && temExistente(t)) totaisComExistente.push(i)   // a folha soma só o novo
        else calculados.push(i)
      } else if (i.valor === null || i.valor === '') digitar.push(i)
      else preencher.push(i)
    }
    for (const i of itens) {
      if (ehLinha(i)) {
        const tipo = tipoLinha(i.id)
        if (i.situacao === 'a_confirmar') {
          if (!linhasExtras.some((x) => x.campo === i.campo)) linhasExtras.push({ campo: i.campo, partes: [] })
          linhasExtras.find((x) => x.campo === i.campo).partes.push(`${i.chave.split('.').pop()}: ${i.valor ?? '—'}`)
          continue
        }
        let valor = i.valor
        if (/modelo/.test(i.id) && valor) valor = String(valor).replace(SUFIXO_EXISTENTE, '')
        if (i.situacao === 'desinstalado' && /(quantidade|qtdGer)$/.test(i.id)) valor = '0'
        const it = { ...i, valor, tipo, linha: indice(tipo, i.campo) }
        if (/MicroInversor_fase$/.test(i.id) && !/^[ABC]$/.test(String(valor ?? '').trim())) { faseOperador.push(it); continue }
        rotear(it)
        continue
      }
      if (ehPorLinha(i)) {
        const tipo = i.escopo === 'micro' ? 'micro' : 'inversor'
        const n = linhas[tipo].length
        if (!n) { rotear({ ...i, tipo }); continue }
        for (let k = 0; k < n; k++) rotear({ ...i, tipo, linha: k, chave: n > 1 ? `${i.chave}[${k + 1}]` : i.chave })
        continue
      }
      rotear(i)
    }
    return { preencher, digitar, portal, linhasExtras, calculados, faseOperador, totaisComExistente }
  }

  const todos = (doc) => [...doc.querySelectorAll('input,select,textarea')]
  /**
   * Reencontra o elemento a cada uso (o JSF o troca). Com `linha`, casa pelo sufixo `:<linha>:<id>`
   * (o `j_idtNNN` antes muda; o número da linha não).
   */
  function achar(doc, id, linha = null) {
    if (linha !== null && linha !== undefined) return todos(doc).find((e) => e.id.endsWith(`:${linha}:${id}`)) ?? null
    return doc.getElementById(`solicitacao:${id}`) ?? todos(doc).find((e) => e.id.endsWith(`:${id}`)) ?? null
  }

  const FABRICANTE_DO_TIPO = { modulo: 'fabricanteModuloSolar', inversor: 'fabricanteModuloInversor', micro: 'fabricanteModuloMicroInversor' }

  /**
   * Modo "Manual" da linha: o OPERADOR clica (a Alice nunca); os selects viram texto e a potência passa a
   * ser digitada. Ids lidos no portal real em 22/12 (módulo e micro). Inversor string não foi visto em
   * Manual: tenta os dois padrões.
   */
  const MANUAL = {
    fabricanteModuloSolar: ['fabricanteModuloSolarManual'], modeloModuloSolar: ['modeloModuloSolarManual'], potKwpModuloSolar: ['potKwpModuloSolarManual'],
    fabricanteModuloMicroInversor: ['MicroInversor_fabricante'], modeloModuloMicroInversor: ['MicroInversor_modelo'], potKwpModuloMicroInversor: ['potMicroInversorManual'],
    fabricanteModuloInversor: ['fabricanteModuloInversorManual', 'Inversor_fabricante'], modeloModuloInversor: ['modeloModuloInversorManual', 'Inversor_modelo'],
    potKwpModuloInversor: ['potKwpModuloInversorManual', 'potInversorManual'],
  }
  function campoManual(doc, id, linha) {
    if (typeof linha !== 'number') return null
    for (const m of MANUAL[id] ?? []) { const el = achar(doc, m, linha); if (el) return el }
    return null
  }
  /** Botão "Manual" da linha (só para o painel apontar; a Alice não clica). */
  function botaoManual(doc, tipo, linha) {
    const ref = achar(doc, FABRICANTE_DO_TIPO[tipo], linha) ?? campoManual(doc, FABRICANTE_DO_TIPO[tipo], linha)
    if (!ref) return null
    const marca = `:${linha}:`
    const prefixo = ref.id.slice(0, ref.id.lastIndexOf(marca) + marca.length)
    return [...doc.querySelectorAll('a,button')].find((b) => b.id.startsWith(prefixo) && /inserir\w*Manualmente$/.test(b.id)) ?? null
  }
  /**
   * Garante a linha `linha` do tipo: se não existe, clica o "Adicionar" da linha anterior (só cria a linha
   * no formulário; não envia nada) e espera aparecer. Nunca clica outro botão.
   */
  async function garantirLinha(doc, tipo, linha, { esperar }) {
    const fab = FABRICANTE_DO_TIPO[tipo]
    // A linha existe com o select OU com o campo de texto do Manual.
    const existe = (n) => achar(doc, fab, n) ?? campoManual(doc, fab, n)
    if (!fab || existe(linha)) return true
    if (linha < 1) return false
    if (!(await garantirLinha(doc, tipo, linha - 1, { esperar }))) return false
    const ant = existe(linha - 1)
    if (!ant) return false
    const marca = `:${linha - 1}:`
    const prefixo = ant.id.slice(0, ant.id.lastIndexOf(marca) + marca.length)
    // Portal real (22/12): módulo `:<n>:addGerador`, inversor `:<n>:addInversor`, micro `:<n>:MicroInversor_addInversor`.
    const btn = [...doc.querySelectorAll('a,button')].find((b) => b.id && b.id.startsWith(prefixo)
      && /^(MicroInversor_)?add\w*$/.test(b.id.slice(prefixo.length)))
    if (!btn || norm(btn.textContent) !== 'adicionar') return false
    btn.click()
    for (let t = 0; t < 20; t++) {
      await esperar(400)
      if (existe(linha)) return true
    }
    return false
  }
  const dispara = (el, tipos) => tipos.forEach((t) => el.dispatchEvent(new (el.ownerDocument.defaultView.Event)(t, { bubbles: true })))

  function opcaoPorTexto(sel, texto) {
    const alvo = norm(texto)
    const num = /^(\d+)\s*\./.exec(String(texto))   // motivo: "2. Modificação…" × "2.Modificação…"
    const ops = [...sel.options]
    return ops.find((o) => norm(o.text) === alvo)
      ?? (num ? ops.find((o) => new RegExp(`^${num[1]}\\s*\\.`).test(o.text.trim())) : null)
      ?? ops.find((o) => o.value && norm(o.value) === alvo) ?? null
  }

  /**
   * Grupo de rádio do PrimeFaces (`id:0`, `id:1`…): escolhe pelo texto do <label>.
   * Texto exato primeiro; senão, o único rótulo que CONTÉM o texto da folha
   * (portal: "Empregando conversor eletrônico/inversor" × folha: "Conversor eletrônico/inversor").
   */
  function marcarRadio(doc, id, texto) {
    const alvo = norm(texto)
    const ops = []
    for (let i = 0; i < 12; i++) {
      const r = doc.getElementById(`solicitacao:${id}:${i}`)
      if (!r) break
      ops.push({ r, lab: norm(doc.querySelector(`label[for="${r.id}"]`)?.textContent ?? r.value) })
    }
    const contem = ops.filter((o) => alvo && o.lab.includes(alvo))
    const op = ops.find((o) => o.lab === alvo) ?? (contem.length === 1 ? contem[0] : null)
    if (!op) return false
    if (!op.r.checked) { op.r.click(); dispara(op.r, ['change']) }
    return true
  }

  /**
   * O portal aplica máscara (CPF "716.869.414-63", celular "(84) 994047722") e escreve número com
   * ponto ou vírgula. Mesmo valor = mesmos dígitos (folha só com dígitos) ou mesmo número.
   */
  function mesmoValor(lido, esperado) {
    const e = String(esperado ?? '').trim(); const l = String(lido ?? '').trim()
    if (!e || !l) return false
    if (/^\d+$/.test(e)) return l.replace(/\D/g, '') === e
    const num = (s) => (/^-?\d+(?:[.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN)
    return !Number.isNaN(num(e)) && num(e) === num(l)
  }

  /** "Sim"/"Não" (ou booleano) da folha → marcado? null = não sei (não mexe). */
  function simNao(valor) {
    if (valor === true || valor === false) return valor
    const n = norm(valor)
    return n === 'sim' || n === 'true' ? true : n === 'nao' || n === 'false' ? false : null
  }
  /** Caixa de marcar: clica só se o estado for diferente (clique dispara o ajax do JSF). */
  function marcarCaixa(el, quer) {
    if (quer === null) return 'sem_opcao'
    if (el.checked !== quer) { el.click(); dispara(el, ['change']) }
    return 'ok'
  }

  async function preencherUm(doc, item, { esperar }) {
    const { id, valor } = item
    if (item.linha === undefined && marcarRadioSeGrupo(doc, id, valor)) { await esperar(); return 'ok' }
    const el = achar(doc, id, item.linha)
    if (!el) return 'ausente'
    if (el.readOnly || el.disabled) {
      // Travado mas já no estado pedido (ex.: tarifa branca desmarcada e travada em BT) não é falha.
      if (el.type === 'checkbox') return simNao(valor) === el.checked ? 'ok' : 'travado'
      const atual = el.tagName === 'SELECT' ? (el.options[el.selectedIndex]?.text ?? '') : el.value
      return mesmoValor(atual, valor) || norm(atual) === norm(valor) ? 'ok' : 'travado'
    }
    if (el.type === 'checkbox') {
      const r = marcarCaixa(el, simNao(valor))
      if (r === 'ok') await esperar()
      return r
    }
    if (el.tagName === 'SELECT') {
      const op = opcaoPorTexto(el, valor)
      if (!op) return 'sem_opcao'
      el.value = op.value; dispara(el, ['change'])
    } else {
      el.focus?.(); el.value = String(valor); dispara(el, ['input', 'change', 'blur'])
    }
    await esperar()
    return 'ok'
  }
  async function digitarTexto(el, valor, { esperar }) {
    if (el.readOnly || el.disabled) return mesmoValor(el.value, valor) || norm(el.value) === norm(valor) ? 'ok' : 'travado'
    el.focus?.(); el.value = String(valor ?? ''); dispara(el, ['input', 'change', 'blur'])
    await esperar()
    return 'ok'
  }
  function marcarRadioSeGrupo(doc, id, valor) {
    if (!doc.getElementById(`solicitacao:${id}:0`)) return false
    return marcarRadio(doc, id, valor)
  }

  /** Espera o select de modelos carregar depois de escolher o fabricante (lista vem por ajax). */
  async function esperarOpcoes(doc, id, { esperar, tentativas = 20, linha = null }) {
    for (let t = 0; t < tentativas; t++) {
      const el = achar(doc, id, linha)
      if (el && el.options && el.options.length > 1) return true
      await esperar(400)
    }
    return false
  }

  /**
   * O portal repete fabricantes com o mesmo nome e listas de modelos diferentes (Kehua ×4, Deye ×2).
   * Percorre cada entrada com o nome da folha (pelo ÍNDICE: às vezes o value é igual) até a lista de
   * modelos ter o modelo da folha. Nenhuma tem: fica na 1ª e o modelo sai como "fora da lista".
   */
  async function escolherFabricante(doc, item, modeloItem, { esperar }) {
    const linha = item.linha
    const el0 = achar(doc, item.id, linha)
    if (!el0) return 'ausente'
    if (el0.disabled) return 'travado'
    const alvo = opcaoPorTexto(el0, item.valor)
    if (!alvo) return 'sem_opcao'
    const nome = norm(alvo.text)
    const indices = [...el0.options].map((o, i) => (norm(o.text) === nome ? i : -1)).filter((i) => i >= 0)
    const idModelo = item.id.replace('fabricante', 'modelo')
    for (const idx of indices) {
      const el = achar(doc, item.id, linha)
      el.selectedIndex = idx; dispara(el, ['change'])
      await esperar()
      await esperarOpcoes(doc, idModelo, { esperar, linha })
      const m = achar(doc, idModelo, linha)
      if (!modeloItem || (m && opcaoPorTexto(m, modeloItem.valor))) return 'ok'
    }
    if (indices.length > 1) {
      const el = achar(doc, item.id, linha)
      el.selectedIndex = indices[0]; dispara(el, ['change'])
      await esperar(); await esperarOpcoes(doc, idModelo, { esperar, linha })
    }
    return 'ok'
  }

  /**
   * Preenche. `esperar(ms)` é injetado (teste: instantâneo; portal: setTimeout).
   * Para na primeira falha estrutural de fabricante/modelo? Não: registra e segue; o operador vê o relatório.
   */
  async function preencher(doc, folha, { esperar = (ms = 1200) => new Promise((r) => setTimeout(r, ms)), aoProgredir = () => {} } = {}) {
    const plano = planejar(folha)
    const { preencher: lista, digitar, portal, linhasExtras, calculados, faseOperador, totaisComExistente } = classificar(plano.itens)
    const relatorio = { avisos: plano.avisos, email: null, feitos: [], falhas: [], digitar: digitar.map((i) => i.chave), portal: portal.map((i) => i.chave),
      calculados: calculados.map((i) => i.chave),
      linhasExtras: linhasExtras.map((x) => `${x.campo}: ${x.partes.join(' · ')}`),
      faseOperador: faseOperador.map((i) => `${i.campo} (linha ${i.linha + 1})`),
      totaisComExistente: totaisComExistente.map((i) => i.chave) }
    // As linhas de inversor/micro só aparecem com "Possui Inversor"/"Possui Micro Inversor" marcado.
    const caixaDoTipo = { inversor: 'haveraInversor', micro: 'haveraMicroInversor' }
    const abertas = new Set()
    const linhaFalhou = new Set()
    const foraDaLista = new Set()
    const potFeita = new Set()
    const conexaoFeita = new Set()
    // 2.5: o operador clicou Validar e o portal recusou o e-mail do solicitante.
    const emailRecusado = RECUSA_EMAIL.test(doc.body?.textContent ?? '')
    for (let item of lista) {
      const t = item.tipo ?? null
      if (conexaoFeita.has(item)) continue
      if (item.id === 'emailSol' && emailRecusado) {
        const atual = achar(doc, 'emailSol')?.value ?? ''
        const candidatos = [item.valor, ...(item.alternativas ?? [])].filter(Boolean)
        const prox = candidatos[candidatos.findIndex((c) => norm(c) === norm(atual)) + 1]
        relatorio.email = { recusado: atual, tentando: prox ?? null }
        if (!prox) { relatorio.falhas.push({ chave: item.chave, motivo: 'email_recusado_chamar_operador', valor: atual }); continue }
        item = { ...item, valor: prox }
      }
      if (caixaDoTipo[t] && !abertas.has(t)) {
        abertas.add(t)
        const cx = achar(doc, caixaDoTipo[t])
        if (!cx || cx.disabled) relatorio.falhas.push({ chave: caixaDoTipo[t], motivo: cx ? 'travado' : 'ausente', valor: 'Sim' })
        else if (!cx.checked) { marcarCaixa(cx, true); await esperar(); relatorio.feitos.push(caixaDoTipo[t]) }
      }
      // Linha 2 em diante: cria pelo "Adicionar" da linha anterior.
      if (t && typeof item.linha === 'number' && item.linha > 0) {
        const k = `${t}:${item.linha}`
        if (linhaFalhou.has(k)) { relatorio.falhas.push({ chave: item.chave, motivo: 'linha_nao_criada', valor: item.valor }); continue }
        if (!(await garantirLinha(doc, t, item.linha, { esperar }))) {
          linhaFalhou.add(k); relatorio.falhas.push({ chave: item.chave, motivo: 'linha_nao_criada', valor: item.valor }); continue
        }
      }
      // Fase do micro: a lista A/B/C só carrega depois que o "Tipo de conexão" da linha muda (portal
      // real, 22/12; o Validar recarrega e zera). Escolhe a conexão antes, forçando a troca.
      if (item.id === 'MicroInversor_fase') {
        const f = achar(doc, item.id, item.linha)
        const con = lista.find((x) => x.id === 'MicroInversor_tipoConexao' && x.linha === item.linha)
        if (con && !(f?.options?.length > 1 && opcaoPorTexto(f, item.valor))) {
          const c = achar(doc, con.id, con.linha)
          if (c && !c.disabled) { c.value = ''; dispara(c, ['change']); await esperar() }
          const rc = await preencherUm(doc, con, { esperar })
          conexaoFeita.add(con)
          if (rc === 'ok') relatorio.feitos.push(con.chave); else relatorio.falhas.push({ chave: con.chave, motivo: rc, valor: con.valor })
          await esperarOpcoes(doc, item.id, { esperar, linha: item.linha })
        }
      }
      const ehFab = /fabricante/.test(item.id)
      const manual = campoManual(doc, item.id, item.linha)
      const modeloItem = ehFab ? lista.find((x) => x.campo === item.campo && x.id === item.id.replace('fabricante', 'modelo')) : null
      let r = manual ? await digitarTexto(manual, item.valor, { esperar })
        : ehFab ? await escolherFabricante(doc, item, modeloItem, { esperar }) : await preencherUm(doc, item, { esperar })
      if (ehFab && r === 'sem_opcao') r = 'fabricante_fora_da_lista'
      if (/modelo/.test(item.id) && r === 'sem_opcao') r = 'modelo_fora_da_lista'
      if (r === 'ok') relatorio.feitos.push(item.chave)
      else if (r === 'ausente' && item.regra) continue
      else relatorio.falhas.push({ chave: item.chave, motivo: r, valor: item.valor })
      if (/fora_da_lista/.test(r)) foraDaLista.add(`${t}|${item.linha}|${item.campo}`)
      aoProgredir(item, r)
      // Linha em Manual (o operador clicou): a potência unitária passa a ser digitada, logo depois do
      // modelo — no portal real (22/12) a lista de fase do micro só carrega depois dela.
      if (manual && /^modelo/.test(item.id)) {
        const pot = calculados.find((c) => c.campo === item.campo && c.linha === item.linha && /^potKwp/.test(c.id))
        const man = pot && campoManual(doc, pot.id, pot.linha)
        if (man) {
          const rp = await digitarTexto(man, pot.valor, { esperar }); potFeita.add(pot)
          if (rp === 'ok') relatorio.feitos.push(pot.chave); else relatorio.falhas.push({ chave: pot.chave, motivo: rp, valor: pot.valor })
        }
      }
    }
    for (const c of calculados) {
      const man = /^potKwp/.test(c.id) && !potFeita.has(c) ? campoManual(doc, c.id, c.linha) : null
      if (!man) continue
      const r = await digitarTexto(man, c.valor, { esperar })
      if (r === 'ok') relatorio.feitos.push(c.chave); else relatorio.falhas.push({ chave: c.chave, motivo: r, valor: c.valor })
    }
    // Fora da lista: o que o operador digita depois de clicar "Manual" na linha (ou roda a Alice de novo).
    relatorio.manual = [...foraDaLista].map((k) => {
      const [tipo, l, campo] = k.split('|'); const linha = Number(l)
      const val = (re) => [...lista, ...calculados].find((x) => x.campo === campo && x.linha === linha && re.test(x.id))?.valor ?? null
      return { tipo, linha, campo, botao: botaoManual(doc, tipo, linha)?.id ?? null,
        fabricante: val(/^fabricante/), modelo: val(/^modelo/), potencia: val(/^potKwp/) }
    })
    // 2.4: por último (a modalidade e a UC já estão no formulário).
    relatorio.lista = await preencherLista(doc, folha, { esperar })
    return relatorio
  }

  /**
   * 2.4 — Lista de Compensação (diálogo do portal, levantado em 22/12/2026). Puro.
   * Geradora: em Porcentagem, o % dela é o da linha com a própria UC (se houver) ou 100 − soma das outras;
   * em Prioridade é fixa em 1 e as beneficiárias seguem 2, 3… Sem CPF/CNPJ: pula e avisa.
   */
  function listaDaFolha(folha) {
    const campos = (folha?.blocos ?? []).flatMap((b) => b.campos ?? [])
    const tipo = campos.find((c) => c.chave === 'tipo_compensacao')?.valor ?? null
    const uc = String(campos.find((c) => c.chave === 'uc_codigo')?.valor ?? '').replace(/\D/g, '')
    const benefs = campos.filter((c) => /^benef_\d+$/.test(c.chave)).map((c) => {
      const p = (r) => c.partes?.find((x) => x.rotulo === r)?.valor ?? null
      return { chave: c.chave, uc: p('conta contrato'), doc: p('cpf/cnpj'), pct: p('%') }
    })
    if (!/^(Porcentagem|Prioridade)$/.test(tipo ?? '') || !benefs.length) return null
    const propria = uc ? benefs.find((b) => b.uc === uc) : null
    const outras = benefs.filter((b) => b !== propria)
    const linhas = outras.filter((b) => b.doc && b.uc).map((b, k) => ({ ...b, prioridade: String(k + 2) }))
    const somaOutras = outras.reduce((t, b) => t + (numBr(b.pct) ?? 0), 0)
    const pctGeradora = tipo !== 'Porcentagem' ? null : propria ? numBr(propria.pct) : 100 - somaOutras
    return { tipo, pctGeradora: pctGeradora === null ? null : brNum(pctGeradora, 2), linhas,
      puladas: outras.filter((b) => !(b.doc && b.uc)).map((b) => `${b.chave}: ${b.uc ? 'sem CPF/CNPJ' : 'sem UC'}`) }
  }

  /** Abre o diálogo, escolhe o tipo, liga o Manual e lança as linhas. NÃO clica em Salvar (é do operador). */
  async function preencherLista(doc, folha, { esperar }) {
    const plano = listaDaFolha(folha)
    if (!plano) return null
    const rel = { tipo: plano.tipo, linhas: 0, falhas: [], puladas: plano.puladas }
    const id = (s) => doc.getElementById(`solicitacao:${s}`)
    const btn = id('btnCompensacao')
    if (!btn) { rel.falhas.push('botão Lista de Compensação não encontrado'); return rel }
    if (btn.classList.contains('disabled')) { rel.falhas.push('botão Lista de Compensação travado: confira modalidade e UC'); return rel }
    btn.click(); await esperar()
    const tipo = id('tipoCompensacao')
    const op = tipo && opcaoPorTexto(tipo, plano.tipo)
    if (!op) { rel.falhas.push(`tipo ${plano.tipo} não encontrado`); return rel }
    if (tipo.value !== op.value) { tipo.value = op.value; dispara(tipo, ['change']); await esperar() }
    const linhaGeradora = () => doc.querySelectorAll('[id="solicitacao:gridGeradora_data"] tr td').length > 1
    if (!linhaGeradora()) { id('inserirListaCompManualmente')?.click(); await esperar() }
    if (!linhaGeradora()) { rel.falhas.push('modo Manual não abriu'); return rel }
    if (plano.pctGeradora !== null) {
      const g = doc.querySelector('[id^="solicitacao:gridGeradora:0:"][type="text"]')
      if (g) await digitarTexto(g, plano.pctGeradora, { esperar }); else rel.falhas.push('percentual da geradora não encontrado')
    }
    const campos = (k) => [...doc.querySelectorAll(`[id^="solicitacao:gridBeneficiarias:${k}:"]`)]
    for (let k = 0; k < plano.linhas.length; k++) {
      const b = plano.linhas[k]
      for (let t = 0; t < 10 && !campos(k).some((e) => e.type === 'text'); t++) {
        if (t === 0) id('addListaComp')?.click()
        await esperar(t === 0 ? undefined : 400)
      }
      const texto = () => campos(k).filter((e) => e.tagName === 'INPUT' && e.type === 'text')
      if (!texto().length) { rel.falhas.push(`${b.chave}: linha não criada`); continue }
      await digitarTexto(texto()[0], b.doc, { esperar })
      await digitarTexto(texto()[1], b.uc, { esperar })
      if (plano.tipo === 'Porcentagem') {
        if (texto()[2]) await digitarTexto(texto()[2], b.pct, { esperar }); else rel.falhas.push(`${b.chave}: campo % não encontrado`)
      } else {
        const sel = campos(k).find((e) => e.tagName === 'SELECT')
        const o = sel && opcaoPorTexto(sel, b.prioridade)
        if (o) { sel.value = o.value; dispara(sel, ['change']); await esperar() } else rel.falhas.push(`${b.chave}: prioridade ${b.prioridade} não disponível`)
      }
      rel.linhas++
    }
    return rel
  }

  /**
   * Lê e compara com a folha. `estrito` (Passo 3, campos travados): opção ausente e potência vazia também
   * são divergência, porque ali não há mais o que preencher.
   */
  function comparar(doc, folha, { estrito = false } = {}) {
    const { preencher: digitados, calculados } = classificar(planejar(folha).itens)
    const divergencias = []; const naoLidos = []; let lidos = 0
    for (const i of [...digitados, ...calculados]) {
      const el = campoManual(doc, i.id, i.linha) ?? achar(doc, i.id, i.linha)
      if (!el) { if (!i.regra) naoLidos.push(i.chave); continue }
      if (el.type === 'radio' || doc.getElementById(`solicitacao:${i.id}:0`)) continue
      lidos++
      // Fora da lista (já no relatório como "use o Manual"): não repete como divergência.
      if (!estrito && el.tagName === 'SELECT' && i.linha !== undefined && i.valor && !opcaoPorTexto(el, i.valor)) continue
      if (!estrito && /^potKwp/.test(i.id) && el.value === '') continue
      if (el.type === 'checkbox') {
        const quer = simNao(i.valor)
        if (quer !== null && el.checked !== quer) divergencias.push({ chave: i.chave, esperado: i.valor, lido: el.checked ? 'Sim' : 'Não' })
        continue
      }
      const atual = el.tagName === 'SELECT' ? (el.options[el.selectedIndex]?.text ?? '') : el.value
      if (mesmoValor(atual, i.valor)) continue
      if (i.id === 'codUC' && soDigitos(atual) && soDigitos(atual) === soDigitos(i.valor)) continue   // zeros à esquerda
      // E-mail trocado pela alternativa (2.5) não é divergência.
      if (i.id === 'emailSol' && (i.alternativas ?? []).some((a) => norm(a) === norm(atual))) continue
      if (norm(atual) !== norm(i.valor) && !(/^\d+\./.test(String(i.valor)) && norm(atual).startsWith(norm(i.valor).slice(0, 2)))) {
        divergencias.push({ chave: i.chave, esperado: i.valor, lido: atual })
      }
    }
    return { divergencias, lidos, naoLidos }
  }
  /** Passo 1: só as divergências. */
  const verificar = (doc, folha) => comparar(doc, folha).divergencias

  // ── 2.6 — conferência dos passos 2 a 4 (só leitura: nunca clica nem altera a página) ──────────────
  const valorFolha = (folha, chave) => (folha?.blocos ?? []).flatMap((b) => b.campos ?? []).find((c) => c.chave === chave)?.valor ?? null
  const soDigitos = (s) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '')

  /** Passo 2: cálculo de rede do portal × "Análise de acesso" da folha. Recebe o texto da página. */
  function conferirPasso2(texto, folha) {
    const t = String(texto ?? '').replace(/\s+/g, ' ')
    const kw = (re) => numBr(re.exec(t)?.[1])
    const igual = (a, b) => a !== null && b !== null && Math.abs(a - b) < 0.011
    const br = (n) => (n === null ? null : `${brNum(n, 2)} kW`)
    const linhas = []
    const por = (rotulo, portal, esperado, bate, nota = null) => linhas.push({ rotulo, portal, esperado,
      situacao: portal === null ? 'nao_lido' : esperado === null ? 'sem_base' : bate ? 'ok' : 'diferente', nota })
    const disp = kw(/Pot[eê]ncia Disponibilizada:?\s*([\d.,]+)\s*kW/i)
    const dispF = numBr(valorFolha(folha, 'an_potencia_disponibilizada'))
    por('Potência disponibilizada', br(disp), br(dispF), igual(disp, dispF))
    // Portal real (14 e 22/12): a geração mostrada foi a soma dos MÓDULOS; a folha usa os inversores (CA).
    const ger = kw(/Pot[eê]ncia de Gera[cç][aã]o:?\s*([\d.,]+)\s*kW/i)
    const itens = planejar(folha).itens
    const total = (id) => numBr(itens.find((i) => i.id === id)?.valor)
    const mod = total('potenciaModulo')
    const inv = numBr(valorFolha(folha, 'an_potencia_geracao'))
    const pelosModulos = igual(ger, mod)
    por('Potência de geração', br(ger), br(mod ?? inv), pelosModulos || igual(ger, inv),
      ger !== null && !pelosModulos && igual(ger, inv) ? 'o portal usou a soma dos inversores' : null)
    const cls = /Classifica[cç][aã]o de gera[cç][aã]o:?\s*(Microgera[cç][aã]o|Minigera[cç][aã]o)/i.exec(t)?.[1] ?? null
    const clsF = valorFolha(folha, 'an_classificacao')
    por('Classificação', cls, clsF, !!cls && norm(clsF).startsWith(norm(cls).slice(0, 4)))
    const gar = /garantia de fiel cumprimento\s*\??:?\s*(Sim|N[aã]o)/i.exec(t)?.[1] ?? null
    const garF = valorFolha(folha, 'an_garantia')
    por('Garantia de fiel cumprimento', gar, garF, !!gar && norm(garF).split(' ')[0] === norm(gar))
    return { validado: /Dados validados com sucesso/i.test(t), linhas }
  }

  /**
   * Passo 3 (Revisão): a única página que mostra cliente E protocolo juntos. `mesmoCliente`: UC igual à
   * da folha; ligação nova (sem UC) compara o CPF/CNPJ. Sem ler, é null: não libera gravar o protocolo.
   */
  function conferirPasso3(doc, folha) {
    const ucF = soDigitos(valorFolha(folha, 'uc_codigo'))
    const docF = soDigitos(valorFolha(folha, 'documento'))
    const idDe = (chave) => (folha?.blocos ?? []).flatMap((b) => b.campos ?? []).find((c) => c.chave === chave)?.portal_id
    const chave = ucF ? 'uc_codigo' : 'documento'
    const esperado = ucF || docF
    const id = idDe(chave)
    const lido = id ? soDigitos(achar(doc, id)?.value) : ''
    return { ...comparar(doc, folha, { estrito: true }), chaveCliente: ucF ? 'UC' : 'CPF/CNPJ',
      mesmoCliente: esperado && lido ? esperado === lido : null }
  }

  /** Passo 4: os quatro documentos que o portal gera. Recebe os textos dos links. */
  const DOCS_PASSO4 = ['Memorial Descritivo', 'Formulário de Solicitação', 'Diagrama Unifilar Básico', 'Dados para Geradora Solar Fotovoltaica']
  function conferirPasso4(textos) {
    const tem = (textos ?? []).map(norm)
    return { presentes: DOCS_PASSO4.filter((d) => tem.includes(norm(d))), faltando: DOCS_PASSO4.filter((d) => !tem.includes(norm(d))) }
  }

  const api = { conferirPasso2, conferirPasso3, conferirPasso4, listaDaFolha, preencherLista, itensDaFolha, planejar, ajustarParaPortal, classificar, preencher, verificar, achar, norm, existentes }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else raiz.AliceMotor = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
