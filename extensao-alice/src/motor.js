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
        acao: campo.acao, escopo: parte ? 'linha' : (campo.portal_escopo ?? null), alternativas: campo.alternativas ?? [] })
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

  /** O que é para digitar (sem valor e que o portal não traz) e o que o portal traz sozinho. */
  /** Tipo da linha de equipamento pelo id do portal (cada tipo tem a sua tabela de linhas). */
  const tipoLinha = (id) => (/MicroInversor/.test(id) ? 'micro' : /Inversor/.test(id) ? 'inversor' : /ModuloSolar|qtdGer/.test(id) ? 'modulo' : null)

  /**
   * Campos que o portal CALCULA depois do modelo (travados no portal real, 22/12/2026): potência
   * unitária, quantidade e potência totais. Não se digita: só se confere na releitura.
   */
  const CALCULADO = /^(potKwpModulo(Solar|Inversor|MicroInversor)|qtdeModulo|potenciaModulo|qtdeInversor|potenciaInversor|qtdeMicroInversor|potenciaMicroInversor)$/

  function classificar(itens) {
    const digitar = []; const portal = []; const preencher = []; const linhasExtras = []; const calculados = []
    // O id da linha tem prefixo dinâmico (j_idtNNN:0:): só a 1ª linha de cada tipo é alcançável com segurança.
    // Preenche a 1ª linha NOVA; as demais (outras novas e as do existente) o operador adiciona no portal.
    const primeira = {}
    for (const i of itens) {
      const t = i.escopo === 'linha' && /\./.test(i.chave) ? tipoLinha(i.id) : null
      if (t && !String(i.campo).startsWith('existente_') && !primeira[t]) primeira[t] = i.campo
    }
    for (const i of itens) {
      const t = i.escopo === 'linha' && /\./.test(i.chave) ? tipoLinha(i.id) : null
      if (t && i.campo !== primeira[t]) {
        if (!linhasExtras.some((x) => x.campo === i.campo)) linhasExtras.push({ campo: i.campo, partes: [] })
        linhasExtras.find((x) => x.campo === i.campo).partes.push(`${i.chave.split('.').pop()}: ${i.valor ?? '—'}`)
        continue
      }
      if (i.acao === 'portal') portal.push(i)
      else if (CALCULADO.test(i.id)) calculados.push(i)
      else if (i.valor === null || i.valor === '') digitar.push(i)
      else preencher.push(i)
    }
    return { preencher, digitar, portal, linhasExtras, calculados }
  }

  const todos = (doc) => [...doc.querySelectorAll('input,select,textarea')]
  /** Reencontra o elemento a cada uso (o JSF o troca). Linhas de equipamento têm prefixo dinâmico. */
  function achar(doc, id) {
    return doc.getElementById(`solicitacao:${id}`) ?? todos(doc).find((e) => e.id.endsWith(`:${id}`)) ?? null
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
    if (marcarRadioSeGrupo(doc, id, valor)) { await esperar(); return 'ok' }
    const el = achar(doc, id)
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
  function marcarRadioSeGrupo(doc, id, valor) {
    if (!doc.getElementById(`solicitacao:${id}:0`)) return false
    return marcarRadio(doc, id, valor)
  }

  /** Espera o select de modelos carregar depois de escolher o fabricante (lista vem por ajax). */
  async function esperarOpcoes(doc, id, { esperar, tentativas = 20 }) {
    for (let t = 0; t < tentativas; t++) {
      const el = achar(doc, id)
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
    const el0 = achar(doc, item.id)
    if (!el0) return 'ausente'
    if (el0.disabled) return 'travado'
    const alvo = opcaoPorTexto(el0, item.valor)
    if (!alvo) return 'sem_opcao'
    const nome = norm(alvo.text)
    const indices = [...el0.options].map((o, i) => (norm(o.text) === nome ? i : -1)).filter((i) => i >= 0)
    const idModelo = item.id.replace('fabricante', 'modelo')
    for (const idx of indices) {
      const el = achar(doc, item.id)
      el.selectedIndex = idx; dispara(el, ['change'])
      await esperar()
      await esperarOpcoes(doc, idModelo, { esperar })
      const m = achar(doc, idModelo)
      if (!modeloItem || (m && opcaoPorTexto(m, modeloItem.valor))) return 'ok'
    }
    if (indices.length > 1) {
      const el = achar(doc, item.id)
      el.selectedIndex = indices[0]; dispara(el, ['change'])
      await esperar(); await esperarOpcoes(doc, idModelo, { esperar })
    }
    return 'ok'
  }

  /**
   * Preenche. `esperar(ms)` é injetado (teste: instantâneo; portal: setTimeout).
   * Para na primeira falha estrutural de fabricante/modelo? Não: registra e segue; o operador vê o relatório.
   */
  async function preencher(doc, folha, { esperar = (ms = 1200) => new Promise((r) => setTimeout(r, ms)), aoProgredir = () => {} } = {}) {
    const { preencher: lista, digitar, portal, linhasExtras, calculados } = classificar(itensDaFolha(folha))
    const relatorio = { feitos: [], falhas: [], digitar: digitar.map((i) => i.chave), portal: portal.map((i) => i.chave),
      calculados: calculados.map((i) => i.chave),
      linhasExtras: linhasExtras.map((x) => `${x.campo}: ${x.partes.join(' · ')}`) }
    // As linhas de inversor/micro só aparecem com "Possui Inversor"/"Possui Micro Inversor" marcado.
    const caixaDoTipo = { inversor: 'haveraInversor', micro: 'haveraMicroInversor' }
    const abertas = new Set()
    for (const item of lista) {
      const t = item.escopo === 'linha' || item.escopo === 'micro' ? (item.escopo === 'micro' ? 'micro' : tipoLinha(item.id)) : null
      if (caixaDoTipo[t] && !abertas.has(t)) {
        abertas.add(t)
        const cx = achar(doc, caixaDoTipo[t])
        if (!cx || cx.disabled) relatorio.falhas.push({ chave: caixaDoTipo[t], motivo: cx ? 'travado' : 'ausente', valor: 'Sim' })
        else if (!cx.checked) { marcarCaixa(cx, true); await esperar(); relatorio.feitos.push(caixaDoTipo[t]) }
      }
      const ehFab = /fabricante/.test(item.id)
      const modeloItem = ehFab ? lista.find((x) => x.campo === item.campo && x.id === item.id.replace('fabricante', 'modelo')) : null
      let r = ehFab ? await escolherFabricante(doc, item, modeloItem, { esperar }) : await preencherUm(doc, item, { esperar })
      if (ehFab && r === 'sem_opcao') r = 'fabricante_fora_da_lista'
      if (/modelo/.test(item.id) && r === 'sem_opcao') r = 'modelo_fora_da_lista'
      if (r === 'ok') relatorio.feitos.push(item.chave)
      else relatorio.falhas.push({ chave: item.chave, motivo: r, valor: item.valor })
      aoProgredir(item, r)
    }
    return relatorio
  }

  /** Lê de volta e compara com a folha (o portal às vezes devolve valor diferente do digitado). */
  function verificar(doc, folha) {
    const { preencher: digitados, calculados } = classificar(itensDaFolha(folha))
    const divergencias = []
    for (const i of [...digitados, ...calculados]) {
      const el = achar(doc, i.id)
      if (!el) continue
      if (el.type === 'checkbox') {
        const quer = simNao(i.valor)
        if (quer !== null && el.checked !== quer) divergencias.push({ chave: i.chave, esperado: i.valor, lido: el.checked ? 'Sim' : 'Não' })
        continue
      }
      const atual = el.tagName === 'SELECT' ? (el.options[el.selectedIndex]?.text ?? '') : el.value
      if (el.type === 'radio' || doc.getElementById(`solicitacao:${i.id}:0`)) continue
      if (mesmoValor(atual, i.valor)) continue
      if (norm(atual) !== norm(i.valor) && !(/^\d+\./.test(String(i.valor)) && norm(atual).startsWith(norm(i.valor).slice(0, 2)))) {
        divergencias.push({ chave: i.chave, esperado: i.valor, lido: atual })
      }
    }
    return divergencias
  }

  const api = { itensDaFolha, classificar, preencher, verificar, achar, norm, existentes }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else raiz.AliceMotor = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
