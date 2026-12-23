/**
 * No portal: painel da Alice. O operador faz o login e o captcha, abre "Solicitação" e escolhe o motivo.
 * Daí clica "Preencher Passo 1". A Alice NÃO valida, NÃO avança e NÃO aceita atestação.
 */
(function () {
  if (document.getElementById('alice-painel') || !globalThis.AliceMotor) return
  const M = globalThis.AliceMotor
  const P = globalThis.AlicePasta
  const VALIDADE_MS = 2 * 60 * 60 * 1000
  const p = document.createElement('div')
  p.id = 'alice-painel'
  p.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;width:300px;max-height:70vh;overflow:auto;background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:10px;font:12px system-ui;color:#1f2937;box-shadow:0 4px 16px rgba(0,0,0,.18)'
  const BTN = 'padding:6px 10px;border:0;border-radius:6px;background:#0f172a;color:#fff;cursor:pointer;margin:0 4px 4px 0'
  const foto = globalThis.AliceAvatar?.img(36) ?? ''
  p.innerHTML = `<div style="display:flex;align-items:center;gap:8px">${foto}<b style="font-size:14px">Alice IA</b></div><div id="alice-msg" style="margin:6px 0"></div><button id="alice-ir" style="${BTN}">Preencher Passo 1</button>`
    + `<button id="alice-conferir" style="${BTN}">Conferir este passo</button><button id="alice-salvar" style="${BTN};background:#047857">Salvar documentos na pasta</button><div id="alice-rel"></div>`
  document.body.appendChild(p)
  const msg = (t) => { p.querySelector('#alice-msg').textContent = t }
  const rel = p.querySelector('#alice-rel')
  const lista = (titulo, itens) => (itens.length ? `<p style="margin:6px 0 2px"><b>${titulo}</b></p><ul style="margin:0;padding-left:16px">${itens.map((i) => `<li>${i}</li>`).join('')}</ul>` : '')
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))

  // Extensão: folha no storage.session. Favorito (sem extensão): pede à aba do Forte Solar que abriu o
  // portal (window.opener), por mensagem só para a origem do Forte Solar. Fica só na memória da página.
  const ORIGENS_FORTE = ['https://projeto-frts-app.vercel.app', 'http://localhost:5173']
  const extensao = !!globalThis.chrome?.storage?.session
  function falarComForte(pedido, tipoResposta, ms) {
    return new Promise((ok) => {
      if (!window.opener) return ok(null)
      const fim = (v) => { clearTimeout(t); removeEventListener('message', h); ok(v) }
      const t = setTimeout(() => fim(null), ms)
      function h(e) {
        if (!ORIGENS_FORTE.includes(e.origin) || e.data?.tipo !== tipoResposta) return
        fim(e.data)
      }
      addEventListener('message', h)
      for (const o of ORIGENS_FORTE) { try { window.opener.postMessage(pedido, o) } catch { /* outra origem */ } }
    })
  }
  async function pedirAoForte() {
    const r = await falarComForte({ tipo: 'alice:pedir-folha' }, 'alice:folha', 5000)
    return r?.folha ? { projetoId: r.projetoId, folha: r.folha, em: Date.now() } : null
  }
  async function carregar() {
    if (!extensao) {
      const d = await pedirAoForte()
      if (!d) msg('Sem folha. Abra o portal pelo botão "Enviar ao portal Cosern" da Homologação, no Forte Solar, e deixe aquela aba aberta.')
      return d
    }
    const { alice_folha: d } = await chrome.storage.session.get('alice_folha')
    if (!d) { msg('Sem folha. Abra o projeto no Forte Solar e clique "Alice → portal".'); return null }
    if (Date.now() - d.em > VALIDADE_MS) { await chrome.storage.session.remove('alice_folha'); msg('A folha expirou (2 h). Gere de novo no Forte Solar.'); return null }
    return d
  }
  // Passo pela página: 1 preenche; 2 a 4 só conferem (sozinho ao abrir, não altera nada); 4 também salva.
  const PASSO = /NvalidarDados/.test(location.pathname) ? 2 : /Nrevisao/.test(location.pathname) ? 3 : /Ndownload/.test(location.pathname) ? 4 : 1
  p.querySelector('#alice-ir').style.display = PASSO === 1 ? '' : 'none'
  p.querySelector('#alice-conferir').style.display = PASSO === 1 ? 'none' : ''
  p.querySelector('#alice-salvar').style.display = PASSO === 4 ? '' : 'none'
  if (PASSO === 1) carregar().then((d) => d && msg(`Folha carregada. Faça o login, escolha a solicitação e clique em Preencher.`))

  // ── 2.6: conferência dos passos 2 a 4 ─────────────────────────────────────────────────────────────
  // O protocolo só é gravado no projeto pelo clique do operador, e só na Revisão com o cliente conferido.
  const CONFERIDO = 'alice_conferido'   // sessionStorage desta aba: protocolo → projeto já conferido no Passo 3
  async function conferir() {
    const d = await carregar()
    if (!d) return
    rel.innerHTML = ''
    const texto = document.body.innerText ?? document.body.textContent
    const protocolo = P.protocoloDaPagina(texto)
    if (PASSO === 2) {
      const r = M.conferirPasso2(texto, d.folha)
      const ruins = r.linhas.filter((l) => l.situacao !== 'ok')
      msg(!r.validado ? 'O portal não mostra "Dados validados com sucesso". Leia a mensagem dele.' : ruins.length ? 'Validado, mas confira os itens abaixo.' : 'Validado, e o cálculo do portal bate com a folha.')
      const ROT = { ok: 'bate', diferente: 'DIFERENTE', nao_lido: 'não li na página', sem_base: 'a folha não tem este valor' }
      rel.innerHTML = lista('Cálculo de rede', r.linhas.map((l) => `<b>${esc(l.rotulo)}</b>: portal ${esc(l.portal ?? '—')}, folha ${esc(l.esperado ?? '—')}: ${ROT[l.situacao]}${l.nota ? ` (${esc(l.nota)})` : ''}`))
      return
    }
    if (PASSO === 4) {
      const r = M.conferirPasso4(P.linksDownload(document).map((l) => l.texto))
      let visto = null
      try { visto = JSON.parse(sessionStorage.getItem(CONFERIDO) ?? 'null') } catch { /* segue sem */ }
      const conferido = !!protocolo && visto?.protocolo === protocolo && visto?.projetoId === d.projetoId
      msg(r.faltando.length ? 'Faltam documentos nesta página.' : 'Os 4 documentos estão aqui.')
      rel.innerHTML = lista('Atenção', conferido ? [] : ['Esta página não mostra o cliente, e não conferi este pedido na Revisão. Antes de salvar, confirme que é o do projeto aberto no Forte Solar.'])
        + lista('Faltando', r.faltando.map(esc)) + lista('Documentos', r.presentes.map(esc))
      return
    }
    const r = M.conferirPasso3(document, d.folha)
    msg(r.mesmoCliente === false ? `ATENÇÃO: a ${r.chaveCliente} deste pedido NÃO é a do projeto aberto no Forte Solar.`
      : r.mesmoCliente === null ? `Não consegui ler a ${r.chaveCliente} nesta página: confira o cliente à mão.`
        : r.divergencias.length ? `Cliente confere. ${r.divergencias.length} campo(s) diferente(s) da folha.` : `Cliente confere. ${r.lidos} campos lidos, sem diferença.`)
    rel.innerHTML = lista('O portal mostra diferente da folha', r.divergencias.map((x) => `<b>${esc(x.chave)}</b>: folha ${esc(x.esperado)}, portal ${esc(x.lido || '(vazio)')}`))
      + lista('Não achei na página (confira à mão)', r.naoLidos.map(esc))
    if (r.mesmoCliente !== true) return
    if (!protocolo) { rel.insertAdjacentHTML('beforeend', lista('Protocolo', ['não achei o número na página'])); return }
    try { sessionStorage.setItem(CONFERIDO, JSON.stringify({ protocolo, projetoId: d.projetoId })) } catch { /* só perde o aviso do Passo 4 */ }
    if (extensao || !window.opener) { rel.insertAdjacentHTML('beforeend', lista('Protocolo', [`<b>${esc(protocolo)}</b>: digite na Homologação do projeto`])); return }
    const b = document.createElement('button')
    b.id = 'alice-protocolo'; b.style.cssText = `${BTN};margin-top:6px`
    b.textContent = `Gravar protocolo ${protocolo} no projeto`
    b.onclick = async () => {
      b.disabled = true
      const g = await falarComForte({ tipo: 'alice:gravar-protocolo', projetoId: d.projetoId, protocolo }, 'alice:protocolo', 20000)
      msg(!g ? 'O Forte Solar não respondeu. Confira na Homologação se o protocolo entrou.'
        : g.situacao === 'gravado' ? `Protocolo ${protocolo} gravado no projeto.`
          : g.situacao === 'ja_estava' ? `O projeto já tinha o protocolo ${protocolo}.`
            : g.situacao === 'diferente' ? `Não gravei: o projeto já tem o protocolo ${g.atual}. Se for trocar, faça na Homologação.`
              : `Não gravei: ${g.erro ?? 'erro no Forte Solar'}`)
      b.disabled = !!g && g.situacao !== 'erro'
    }
    rel.append(b)
  }
  const rodarConferencia = () => conferir().catch((e) => msg(`Erro na conferência: ${e.message}`))
  p.querySelector('#alice-conferir').onclick = rodarConferencia

  p.querySelector('#alice-ir').onclick = async () => {
    const d = await carregar()
    if (!d) return
    if (!/NformularioBasico/.test(location.pathname)) { msg('Abra o formulário (Passo 1) antes.'); return }
    msg('Preenchendo… não mexa na página.')
    const r = await M.preencher(document, d.folha, { aoProgredir: (i, s) => msg(`${i.chave}: ${s}`) })
    const div = M.verificar(document, d.folha)
    msg('Pronto. Confira e clique você mesmo em Validar Dados. Se o portal recusar ou zerar as fases, clique Preencher de novo.')
    // Fora da lista: contorna o botão "Manual" da linha (a Alice não clica; quem decide é o operador).
    for (const m of r.manual ?? []) {
      const b = m.botao && document.getElementById(m.botao)
      if (b) { b.style.outline = '3px solid #dc2626'; b.style.outlineOffset = '2px' }
    }
    const NOME = { modulo: 'Módulo', inversor: 'Inversor', micro: 'Micro' }
    const email = r.email ? [r.email.tentando
      ? `O portal recusou ${esc(r.email.recusado || '(vazio)')}; coloquei ${esc(r.email.tentando)}. Clique Validar Dados de novo.`
      : `O portal recusou ${esc(r.email.recusado || '(vazio)')} e acabaram as alternativas: chame o operador.`] : []
    const L = r.lista
    const compensacao = L ? [
      `${L.linhas} beneficiária(s) lançada(s) (${esc(L.tipo)}). Confira e clique você mesmo em <b>Salvar</b> no diálogo.`
        + (L.tipo === 'Prioridade' ? ' Marque a UC para armazenamento do saldo excedente.' : ''),
      ...L.puladas.map((p) => `Pulada: ${esc(p)} (complete o cadastro da beneficiária no Projeto)`),
      ...L.falhas.map((f) => `Não consegui: ${esc(f)}`)] : []
    rel.innerHTML = lista('Atenção', [...(r.avisos ?? []).map(esc), ...email])
      + lista('Lista de Compensação', compensacao)
      + lista('Faltou preencher (digite)', r.digitar.map(esc))
      + lista('Fora da lista do portal: clique "Manual" (contornado em vermelho) e clique Preencher de novo; a Alice digita',
        (r.manual ?? []).map((m) => `${NOME[m.tipo] ?? esc(m.tipo)}, linha ${m.linha + 1}: ${esc(m.fabricante ?? '—')} · ${esc(m.modelo ?? '—')}${m.potencia ? ` · ${esc(m.potencia)} kW` : ''}`))
      + lista('Não consegui', r.falhas.filter((f) => !/fora_da_lista/.test(f.motivo)).map((f) => `${esc(f.chave)} (${esc(f.motivo)}): ${esc(f.valor)}`))
      + lista('O portal mostra diferente do esperado', div.map((x) => `${esc(x.chave)}: esperado ${esc(x.esperado)}, portal ${esc(x.lido)}`))
      + lista('Existente "a confirmar": confirme no Projeto ou lance à mão', (r.linhasExtras ?? []).map(esc))
      + lista('Escolha a fase (A, B ou C) do micro', (r.faseOperador ?? []).map(esc))
      + lista('Totais com o existente: confira no portal (a folha soma só o novo)', (r.totaisComExistente ?? []).map(esc))
      + lista('Sistema existente', M.existentes(d.folha).map((x) => `<b style="color:${x.situacao === 'desinstalado' ? '#b91c1c' : x.situacao === 'mantido' ? '#047857' : '#b45309'}">${esc(x.rotulo)}</b> ${esc(x.descricao)}`))
      + `<p style="margin:6px 0 0;color:#6b7280">${r.feitos.length} campos preenchidos. O portal traz sozinho: ${r.portal.length} campos; calcula ${(r.calculados ?? []).length} (conferidos acima).</p>`
  }

  // ── Passo 4: documentos direto na pasta do cliente ───────────────────────────────────────────────
  // A pasta raiz ("OneDrive\Forte Solar\3 - Projetos") é escolhida UMA vez; o navegador guarda o acesso
  // (IndexedDB deste site). Nas próximas vezes pede só "Permitir".
  const BANCO = 'alice', LOJA = 'pastas'
  function banco() {
    return new Promise((ok, erro) => {
      const r = indexedDB.open(BANCO, 1)
      r.onupgradeneeded = () => r.result.createObjectStore(LOJA)
      r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error)
    })
  }
  async function lerRaiz() {
    const db = await banco()
    return new Promise((ok) => { const g = db.transaction(LOJA).objectStore(LOJA).get('raiz'); g.onsuccess = () => ok(g.result ?? null); g.onerror = () => ok(null) })
  }
  async function guardarRaiz(h) {
    const db = await banco()
    return new Promise((ok) => { const t = db.transaction(LOJA, 'readwrite'); t.objectStore(LOJA).put(h, 'raiz'); t.oncomplete = ok; t.onerror = ok })
  }
  async function pastaRaiz() {
    let h = await lerRaiz()
    if (h && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') h = null
    if (!h) {
      msg('Escolha a pasta "OneDrive › Forte Solar › 3 - Projetos" (só desta vez).')
      h = await showDirectoryPicker({ id: 'alice-projetos', mode: 'readwrite' })
      await guardarRaiz(h)
    }
    return h
  }
  const valorDa = (folha, chave) => (folha?.blocos ?? []).flatMap((b) => b.campos ?? []).find((c) => c.chave === chave)?.valor ?? null

  p.querySelector('#alice-salvar').onclick = async () => {
    try {
      if (!/Ndownload/.test(location.pathname)) { msg('Vá ao Passo 4 (Download) e clique de novo.'); return }
      if (typeof showDirectoryPicker !== 'function') { msg('Este navegador não deixa gravar em pasta. Use Chrome ou Edge.'); return }
      const d = await carregar()
      if (!d) return
      const protocolo = P.protocoloDaPagina(document.body.innerText)
      const links = P.linksDownload(document)
      if (!protocolo || !links.length) { msg('Não achei o protocolo ou os documentos nesta página.'); return }
      const raiz = await pastaRaiz()   // pede a pasta ANTES dos downloads: precisa do clique do operador
      msg(`Baixando ${links.length} documentos do portal…`)
      const arquivos = []
      for (const l of links) {
        const form = document.getElementById(l.form)
        const fd = new FormData(form); fd.append(l.chave, l.chave)
        const r = await fetch(form.action, { method: 'POST', body: new URLSearchParams(fd), credentials: 'include' })
        const blob = await r.blob()
        if (new TextDecoder().decode(await blob.slice(0, 5).arrayBuffer()) !== '%PDF-') throw new Error(`"${l.texto}" não veio como PDF.`)
        arquivos.push({ nome: P.nomeDoArquivo(r.headers.get('content-disposition'), `${l.texto}_${protocolo}.pdf`), blob })
      }
      const s = await P.salvarDocumentos(raiz, { titular: valorDa(d.folha, 'titular'), uc: valorDa(d.folha, 'uc_codigo'), protocolo, arquivos })
      const ROT = { gravado: 'gravado', ja_existia: 'já estava lá', diferente_mantido: 'JÁ EXISTE DIFERENTE: não sobrescrevi' }
      msg('Documentos salvos.')
      rel.innerHTML = `<p style="margin:6px 0 2px"><b>${esc(raiz.name)}\\${esc(s.caminho)}</b>${s.reusouPasta ? ' (pasta do cliente que já existia)' : ''}</p>`
        + `<ul style="margin:0;padding-left:16px">${s.resultado.map((x) => `<li>${esc(x.nome)}: ${ROT[x.situacao]}</li>`).join('')}</ul>`
    } catch (e) {
      msg(e?.name === 'AbortError' ? 'Escolha de pasta cancelada.' : `Erro: ${e.message}`)
    }
  }
  if (PASSO !== 1) rodarConferencia()
})()
