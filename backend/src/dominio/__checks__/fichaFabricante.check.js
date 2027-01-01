/**
 * fichaFabricante.check.js — busca na ficha do fabricante (AE, modo web).
 *
 *   node backend/src/dominio/__checks__/fichaFabricante.check.js
 *
 * Sem rede, sem banco, sem IA: download e extração são injetados.
 */
import {
  escolherVariante, variantesParecidas, urlPermitida, ehPdf, fontesDaFicha, mesclarFonteDados, ORIGEM_DOCUMENTO,
} from '../equipamento/fichaFabricante.js'
import { buscarFicha, baixarPdf } from '../../services/fichaFabricanteService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const rejeita = async (p, codigo) => { try { await p; return false } catch (e) { return e.codigo === codigo } }

const FAMILIA = [
  { modelo: 'SUN1300G3-US-220', especificacoes: { potencia_kw: 1.3 } },
  { modelo: 'SUN1600G3-US-220', especificacoes: { potencia_kw: 1.6 } },
  { modelo: 'SUN2000G3-US-220', especificacoes: { potencia_kw: 2.0, tensao_partida: 25 } },
]

// ── variante ────────────────────────────────────────────────────────────────
ok(escolherVariante(FAMILIA, 'SUN2000G3-US-220')?.especificacoes.potencia_kw === 2, 'ficha de família: pega o modelo exato')
ok(escolherVariante(FAMILIA, 'sun 2000 g3 us 220')?.modelo === 'SUN2000G3-US-220', 'grafia diferente do mesmo modelo casa')
ok(escolherVariante(FAMILIA, 'SUN2000G-US-220') === null, 'modelo parecido mas diferente: não escolhe sozinho')
ok(escolherVariante([{ modelo: 'X1' }], 'Y9') === null, 'variante única de outro nome NÃO é aceita')
ok(escolherVariante(FAMILIA, 'qualquer', 'SUN1600G3-US-220')?.especificacoes.potencia_kw === 1.6, 'escolha do operador manda')

// ── nome de faixa e nome parecido (2027-01-01) ──────────────────────────────
const placa = (modelo, wp, fabricante = 'Pulling Energy Co., Ltd') => ({ modelo, fabricante, especificacoes: { potencia_wp: wp } })
const faixa = [placa('TPS535-550M-144H1', 545), placa('TPS535-550M-144H1', 550), placa('TPS535-550M-144H1-DG', 550)]
ok(escolherVariante(faixa, 'TPS 550M-144H1', null, { potenciaWp: 550 })?.modelo === 'TPS550M-144H1', 'título com a faixa: pega a coluna da potência, com o nome da etiqueta')
ok(escolherVariante(faixa, 'TPS 560M-144H1', null, { potenciaWp: 560 }) === null, 'potência fora da faixa não casa')
const alvoPU = { fabricante: 'PULLING ENERGY', modelo: 'PU-625-DNM101', potenciaWp: 625 }
const lidasPU = [placa('PU610-625WNM101', 620), placa('PU610-625WNM101', 625), placa('XYZ-900-QQ', 625), placa('PU625DNM102', 625, 'Outra Marca')]
ok(escolherVariante(lidasPU, alvoPU.modelo, null, { potenciaWp: 625 }) === null, 'nome parecido nunca é adotado sozinho')
ok(variantesParecidas(lidasPU, alvoPU).map((x) => x.variante.modelo).join() === 'PU625WNM101', 'parecida: mesma marca, mesma potência, nome próximo')
ok(variantesParecidas(lidasPU, { ...alvoPU, potenciaWp: null }).length === 0 && variantesParecidas([{ ...lidasPU[1], fabricante: null }], alvoPU).length === 0, 'sem potência ou sem marca na ficha: não sugere')
ok(escolherVariante(lidasPU.slice(1), 'x', 'PU625WNM101')?.especificacoes.potencia_wp === 625, 'escolha do operador acha a coluna de nome em faixa')

// ── URL ─────────────────────────────────────────────────────────────────────
ok(urlPermitida('https://www.deyeinverter.com/ficha.pdf').ok, 'link https público é aceito')
for (const u of ['http://localhost/x.pdf', 'http://127.0.0.1/x', 'http://10.0.0.5/x', 'http://192.168.1.1/x',
  'http://169.254.169.254/latest', 'http://[::1]/x', 'file:///etc/passwd', 'https://u:p@site.com/x', 'http://2130706433/']) {
  ok(!urlPermitida(u).ok, `recusa ${u}`)
}
ok(urlPermitida('https://fdsolar.com/ficha.pdf').ok, 'domínio que começa com "fd" não é confundido com IPv6')

// ── fontes ──────────────────────────────────────────────────────────────────
const deye = { modelo: 'SUN2000G3-US-220', especificacoes: { datasheet_url: 'https://www.deyeinverter.com (Microinverter SUN(1300-2000)G3)' } }
ok(fontesDaFicha(deye).length === 0, 'texto descritivo no lugar do link não vira fonte')
ok(fontesDaFicha(deye, { urlInformada: 'https://x.com/a.pdf' })[0]?.origem === ORIGEM_DOCUMENTO.URL_INFORMADA, 'link do operador vem primeiro')
ok(fontesDaFicha({ datasheet_original: { conteudo_base64: 'AAA' } })[0]?.origem === ORIGEM_DOCUMENTO.CATALOGO, 'PDF guardado no cadastro é usado')

// ── PDF ─────────────────────────────────────────────────────────────────────
const PDF = Buffer.from('%PDF-1.7\n...')
ok(ehPdf(PDF) && !ehPdf(Buffer.from('<html>')), 'reconhece PDF pela assinatura')

// ── proveniência ────────────────────────────────────────────────────────────
const fd = mesclarFonteDados({ potencia_kw: { fonte: 'manual' } }, {
  tensao_partida: { fonte: 'ficha_fabricante', url: 'https://x.com/a.pdf', modelo_datasheet: 'SUN2000G3-US-220' },
  'campo inválido': { fonte: 'x' }, corrente_isc_max: { url: 'sem fonte' },
})
ok(fd.potencia_kw.fonte === 'manual' && fd.tensao_partida.fonte === 'ficha_fabricante', 'mescla sem apagar o que já havia')
ok(!('campo inválido' in fd) && !('corrente_isc_max' in fd), 'ignora chave ou forma inválida')

// ── serviço (extração injetada) ─────────────────────────────────────────────
const extrair = async () => ({ itens: FAMILIA })
const r = await buscarFicha({ equipamento: { modelo: 'SUN2000G3-US-220' }, pdf: PDF, extrair })
ok(r.origem === ORIGEM_DOCUMENTO.ENVIADO && r.especificacoes.tensao_partida === 25 && r.variantes.length === 3, 'PDF enviado → proposta da variante certa')
const amb = await buscarFicha({ equipamento: { modelo: 'SUN2000G-US-220' }, pdf: PDF, extrair })
ok(amb.especificacoes === null && /Escolha/.test(amb.motivo), 'ambíguo: devolve as variantes e pede a escolha')
ok(await rejeita(buscarFicha({ equipamento: deye, extrair, localizar: null }), 'SEM_FICHA'), 'sem ficha, sem link e sem busca: diz o que anexar')

// ── busca na web (buscadores e download injetados) ──────────────────────────
const PAGINA = '<a href="/files/SUN2000G3-US-220-datasheet.pdf">Datasheet</a><a href="/x/catalogo.pdf">x</a>'
const web = await buscarFicha({
  equipamento: deye, extrair,
  localizar: async () => ({ candidatos: [{ url: 'https://www.deyeinverter.com/produto/sun-g3' }], buscadores: ['gemini'] }),
  baixarDoc: async (u) => (u.endsWith('.pdf') ? { pdf: PDF, url: u } : { html: PAGINA, url: u }),
})
ok(web.origem === ORIGEM_DOCUMENTO.BUSCA_WEB && web.url === 'https://www.deyeinverter.com/files/SUN2000G3-US-220-datasheet.pdf'
  && web.especificacoes?.tensao_partida === 25, 'busca web: página do produto → PDF do modelo → proposta')
const outroModelo = async () => ({ itens: [{ modelo: 'XYZ-9000', especificacoes: {} }] })
let extracoes = 0
ok(await rejeita(buscarFicha({
  equipamento: deye, extrair: async (b) => { extracoes++; return outroModelo(b) },
  localizar: async () => ({ candidatos: ['a', 'b', 'c'].map((n) => ({ url: `https://x.com/${n}.pdf` })), buscadores: ['gemini', 'claude'] }),
  baixarDoc: async (u) => ({ pdf: PDF, url: u }),
}), 'SEM_FICHA'), 'busca web achou só PDF de outro modelo: NÃO propõe nem oferece dado alheio')
const fam = await buscarFicha({
  equipamento: { modelo: 'SUN2000G-US-220' }, extrair,
  localizar: async () => ({ candidatos: [{ url: 'https://x.com/g3.pdf' }], buscadores: ['gemini'] }),
  baixarDoc: async (u) => ({ pdf: PDF, url: u }),
})
ok(fam.especificacoes === null && fam.variantes.length === 3 && fam.url === 'https://x.com/g3.pdf', 'mesma família sem casar: pede a escolha e devolve o link achado')
ok(extracoes >= 1 && extracoes <= 3, 'no máximo 3 leituras de PDF por busca; mesmo arquivo em 2 links é lido 1 vez')
// LV (rede 127/220) é outro produto (2026-12-31, Deye SUN-35K-G02 × SUN-33~50K-G-LV)
const fichaLV = async () => ({ itens: ['33', '35', '40'].map((k) => ({ modelo: `SUN-${k}K-G-LV`, especificacoes: { potencia_kw: Number(k) } })) })
ok(await rejeita(buscarFicha({
  equipamento: { fabricante: 'Deye', modelo: 'SUN-35K-G02' }, extrair: fichaLV,
  localizar: async () => ({ candidatos: [{ url: 'https://x.com/sun-g-lv.pdf' }], buscadores: ['gemini'] }),
  baixarDoc: async (u) => ({ pdf: PDF, url: u }),
}), 'SEM_FICHA'), 'ficha só de modelos LV não serve ao modelo sem LV (nem como "escolher modelo")')
const lvCerto = await buscarFicha({
  equipamento: { fabricante: 'Deye', modelo: 'SUN-35K-G-LV' }, extrair: fichaLV,
  localizar: async () => ({ candidatos: [{ url: 'https://x.com/sun-g-lv.pdf' }], buscadores: ['gemini'] }),
  baixarDoc: async (u) => ({ pdf: PDF, url: u }),
})
ok(lvCerto.especificacoes?.potencia_kw === 35, 'modelo LV acha a própria ficha LV')
ok(escolherVariante([{ modelo: 'SUN-35K-G-LV' }], 'SUN-35K-G') === null, '"SUN-35K-G" não escolhe "SUN-35K-G-LV" por estar contido')
const naoAcha = buscarFicha({ equipamento: deye, extrair, localizar: async () => ({ candidatos: [], buscadores: ['gemini', 'claude'] }) })
ok(await rejeita(naoAcha, 'SEM_FICHA'), 'busca web sem resultado: pede o PDF')
ok(await rejeita(buscarFicha({ equipamento: deye, pdf: Buffer.from('oi'), extrair }), 'NAO_E_PDF'), 'arquivo que não é PDF é recusado')
ok(await rejeita(buscarFicha({ equipamento: deye, url: 'http://10.0.0.1/a.pdf', extrair }), 'URL_RECUSADA'), 'link interno é recusado antes de baixar')
const viaLink = await buscarFicha({ equipamento: deye, url: 'https://x.com/a.pdf', extrair, baixar: async () => PDF })
ok(viaLink.origem === ORIGEM_DOCUMENTO.URL_INFORMADA && viaLink.url === 'https://x.com/a.pdf', 'link informado → baixa e propõe')

// ── download: redirecionamento para rede interna é barrado ──────────────────
const fetchRedireciona = async () => ({ status: 302, ok: false, headers: new Map([['location', 'http://127.0.0.1/x.pdf']]) })
ok(await rejeita(baixarPdf('https://93.184.215.14/a.pdf', { fetchFn: fetchRedireciona }), 'URL_RECUSADA'), 'redirecionamento para 127.0.0.1 é recusado')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
