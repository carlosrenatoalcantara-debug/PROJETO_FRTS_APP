/**
 * Forte Charge — favorito do painel do Clube Charger (Zee Flow).
 * Roda na sessão de quem clicou: baixa o CSV e o PDF do mês (duas consultas, nada é alterado no painel)
 * e entrega só à aba do Forte Solar que abriu o painel. Não lê nem guarda senha.
 */
;(function () {
  const PAINEL = 'zeeflow.cpomanager.com'
  const forte = new URL(document.currentScript.src).origin   // de onde este arquivo veio
  if (location.hostname !== PAINEL) { alert('Este favorito funciona no painel da Zee Flow. Abra pelo botão "Buscar no Clube Charger", no Forte Charge.'); return }

  document.getElementById('forte-charge-aviso')?.remove()
  const caixa = document.createElement('div')
  caixa.id = 'forte-charge-aviso'
  caixa.setAttribute('role', 'status')
  caixa.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;max-width:320px;background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:12px 14px;font:14px system-ui;color:#1f2937;box-shadow:0 4px 16px rgba(0,0,0,.18);white-space:pre-line'
  document.body.appendChild(caixa)
  const dizer = (t) => { caixa.textContent = `Forte Charge\n${t}` }

  function falar(pedido, resposta, ms, transferir) {
    return new Promise((ok) => {
      const fim = (v) => { clearTimeout(t); window.removeEventListener('message', h); ok(v) }
      const t = setTimeout(() => fim(null), ms)
      function h(e) { if (e.origin === forte && e.data?.tipo === resposta) fim(e.data) }
      window.addEventListener('message', h)
      window.opener.postMessage(pedido, forte, transferir)
    })
  }
  async function baixar(url, tipo, nome) {
    const r = await fetch(url, { credentials: 'same-origin' })
    // Sessão vencida: o painel devolve a página de login no lugar do arquivo.
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes(tipo)) throw new Error('O painel não entregou o arquivo. Entre de novo e clique no favorito.')
    return { nome: r.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? nome, dados: await r.arrayBuffer() }
  }

  async function rodar() {
    const semAba = 'Abra o painel pelo botão "Buscar no Clube Charger", no Forte Charge, e deixe aquela aba aberta.'
    if (!window.opener) return dizer(semAba)
    dizer('Falando com o Forte Charge…')
    const p = await falar({ tipo: 'charge:pedir-periodo' }, 'charge:periodo', 5000)
    if (!p) return dizer(semAba)
    if (p.erro) return dizer(p.erro)
    dizer(`Baixando as recargas de ${p.rotulo}…`)
    // "Relatório geral": o único que detalha cada recarga (station_financial só traz o resumo da estação).
    const relatorio = new URLSearchParams({ active_tab: 'summary', preset: 'custom', start_date: p.de, end_date: p.ate, group_by: 'day', station_id: '0', kind: 'operator_overview' })
    const lista = new URLSearchParams({ q: '', start_date: p.de, end_date: p.csv_ate, show_failed: '' })
    const arquivos = [await baixar(`/painel/recargas/csv?${lista}`, 'csv', 'recargas.csv'), await baixar(`/painel/relatorios/pdf?${relatorio}`, 'pdf', 'relatorio.pdf')]
    dizer('Enviando ao Forte Charge…')
    const r = await falar({ tipo: 'charge:arquivos', arquivos }, 'charge:resultado', 90000, arquivos.map((a) => a.dados))
    dizer(!r ? 'O Forte Charge não respondeu. Confira naquela aba se as recargas entraram.' : r.erro ?? `${r.texto}\nVolte à aba do Forte Charge.`)
  }
  rodar().catch((e) => dizer(e.message))
})()
