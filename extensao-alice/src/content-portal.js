/**
 * No portal: painel da Alice. O operador faz o login e o captcha, abre "Solicitação" e escolhe o motivo.
 * Daí clica "Preencher Passo 1". A Alice NÃO valida, NÃO avança e NÃO aceita atestação.
 */
(function () {
  if (document.getElementById('alice-painel') || !globalThis.AliceMotor) return
  const M = globalThis.AliceMotor
  const VALIDADE_MS = 2 * 60 * 60 * 1000
  const p = document.createElement('div')
  p.id = 'alice-painel'
  p.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;width:300px;max-height:70vh;overflow:auto;background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:10px;font:12px system-ui;color:#1f2937;box-shadow:0 4px 16px rgba(0,0,0,.18)'
  p.innerHTML = '<b>Alice</b><div id="alice-msg" style="margin:6px 0"></div><button id="alice-ir" style="padding:6px 10px;border:0;border-radius:6px;background:#0f172a;color:#fff;cursor:pointer">Preencher Passo 1</button><div id="alice-rel"></div>'
  document.body.appendChild(p)
  const msg = (t) => { p.querySelector('#alice-msg').textContent = t }
  const rel = p.querySelector('#alice-rel')
  const lista = (titulo, itens) => (itens.length ? `<p style="margin:6px 0 2px"><b>${titulo}</b></p><ul style="margin:0;padding-left:16px">${itens.map((i) => `<li>${i}</li>`).join('')}</ul>` : '')
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))

  async function carregar() {
    const { alice_folha: d } = await chrome.storage.session.get('alice_folha')
    if (!d) { msg('Sem folha. Abra o projeto no Forte Solar e clique "Alice → portal".'); return null }
    if (Date.now() - d.em > VALIDADE_MS) { await chrome.storage.session.remove('alice_folha'); msg('A folha expirou (2 h). Gere de novo no Forte Solar.'); return null }
    return d
  }
  carregar().then((d) => d && msg(`Folha carregada. Faça o login, escolha a solicitação e clique em Preencher.`))

  p.querySelector('#alice-ir').onclick = async () => {
    const d = await carregar()
    if (!d) return
    if (!/NformularioBasico/.test(location.pathname)) { msg('Abra o formulário (Passo 1) antes.'); return }
    msg('Preenchendo… não mexa na página.')
    const r = await M.preencher(document, d.folha, { aoProgredir: (i, s) => msg(`${i.chave}: ${s}`) })
    const div = M.verificar(document, d.folha)
    msg('Pronto. Confira e clique você mesmo em Validar Dados.')
    // Fora da lista: contorna o botão "Manual" da linha (a Alice não clica; quem decide é o operador).
    for (const m of r.manual ?? []) {
      const b = m.botao && document.getElementById(m.botao)
      if (b) { b.style.outline = '3px solid #dc2626'; b.style.outlineOffset = '2px' }
    }
    const NOME = { modulo: 'Módulo', inversor: 'Inversor', micro: 'Micro' }
    rel.innerHTML = lista('Faltou preencher (digite)', r.digitar.map(esc))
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
})()
