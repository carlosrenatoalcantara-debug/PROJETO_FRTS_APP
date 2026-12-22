/**
 * Alice IA — caricatura (SVG) usada no painel do portal e no botão do Forte Solar.
 * Rosto afilado, olhos verdes marcados, cabelo preto comprido (abaixo do ombro) com franja de lado, batom vermelho, brinco dourado.
 */
(function (raiz) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" role="img" aria-label="Alice IA">
  <defs>
    <radialGradient id="af-fundo" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#fde68a"/><stop offset="1" stop-color="#f59e0b"/></radialGradient>
    <linearGradient id="af-cabelo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2b30"/><stop offset="1" stop-color="#0d0d10"/></linearGradient>
    <radialGradient id="af-pele" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#fde7d6"/><stop offset="1" stop-color="#f3c9ab"/></radialGradient>
  </defs>
  <circle cx="60" cy="60" r="58" fill="url(#af-fundo)"/>
  <!-- cabelo comprido, solto, abaixo do ombro (atrás) -->
  <path d="M25 54 q0 -42 35 -42 q35 0 35 42 l4 64 h-78z" fill="url(#af-cabelo)"/>
  <!-- ombros -->
  <path d="M20 120 q6 -22 40 -22 q34 0 40 22z" fill="#b91c1c"/>
  <!-- mechas caindo pela frente dos ombros -->
  <path d="M27 50 q-7 38 1 70 h17 q-9 -28 -4 -62z" fill="url(#af-cabelo)"/>
  <path d="M93 50 q7 38 -1 70 h-17 q9 -28 4 -62z" fill="url(#af-cabelo)"/>
  <!-- pescoço -->
  <path d="M52 92 q8 5 16 0 v12 h-16z" fill="#f3c9ab"/>
  <!-- rosto afilado: oval alongado, queixo fino -->
  <path d="M35 52 q0 -28 25 -28 q25 0 25 28 q0 17 -8 29 q-8 13 -17 15 q-9 -2 -17 -15 q-8 -12 -8 -29z" fill="url(#af-pele)"/>
  <!-- franja varrida para o lado -->
  <path d="M33 54 q2 -32 29 -30 q22 2 26 24 q-12 -12 -32 -9 q-14 3 -23 15z" fill="url(#af-cabelo)"/>
  <path d="M40 34 q14 -10 34 -6" stroke="#4a4a55" stroke-width="2" fill="none" opacity=".8"/>
  <!-- sobrancelhas -->
  <path d="M38 50 q8 -5 16 -1" stroke="#121214" stroke-width="2.6" fill="none" stroke-linecap="round"/>
  <path d="M66 49 q8 -4 16 1" stroke="#121214" stroke-width="2.6" fill="none" stroke-linecap="round"/>
  <!-- olhos grandes com sombra esfumada -->
  <ellipse cx="46" cy="59" rx="9" ry="6" fill="#8b6b7b" opacity=".35"/>
  <ellipse cx="74" cy="59" rx="9" ry="6" fill="#8b6b7b" opacity=".35"/>
  <ellipse cx="46" cy="60" rx="6.5" ry="4.6" fill="#fff"/>
  <ellipse cx="74" cy="60" rx="6.5" ry="4.6" fill="#fff"/>
  <circle cx="47" cy="60.5" r="3.6" fill="#4f8a3c"/><circle cx="73" cy="60.5" r="3.6" fill="#4f8a3c"/><circle cx="47" cy="60.5" r="1.7" fill="#1c2a14"/><circle cx="73" cy="60.5" r="1.7" fill="#1c2a14"/>
  <circle cx="48.2" cy="59.3" r="1.1" fill="#fff"/><circle cx="74.2" cy="59.3" r="1.1" fill="#fff"/>
  <path d="M38.5 58.5 q7.5 -6.5 15.5 0" stroke="#111" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  <path d="M66 58.5 q7.5 -6.5 15.5 0" stroke="#111" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  <path d="M38.5 58.5 l-3 -2" stroke="#111" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M81.5 58.5 l3 -2" stroke="#111" stroke-width="1.8" stroke-linecap="round"/>
  <!-- nariz -->
  <path d="M60 63 q-2 7 -4 9 q3 2 7 0" stroke="#d9a184" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  <!-- bochechas -->
  <ellipse cx="42" cy="72" rx="5" ry="3" fill="#f9a8a8" opacity=".55"/>
  <ellipse cx="78" cy="72" rx="5" ry="3" fill="#f9a8a8" opacity=".55"/>
  <!-- sorriso largo com batom vermelho -->
  <path d="M48 79 q12 12 24 0 q-12 3.5 -24 0z" fill="#c1121f"/>
  <path d="M50.5 80 q9.5 6 19 0 q-9.5 2.3 -19 0z" fill="#fff"/>
  <path d="M48 79 q6 -3 12 -1 q6 -2 12 1" stroke="#9b0d17" stroke-width="1.6" fill="none" stroke-linecap="round"/>
  <!-- brincos dourados em gota -->
  <circle cx="34" cy="68" r="2.2" fill="#d4a017"/>
  <path d="M34 70 l-3.5 9 q3.5 4 7 0z" fill="#e6b422" stroke="#a87b0c" stroke-width=".8"/>
  <circle cx="86" cy="68" r="2.2" fill="#d4a017"/>
  <path d="M86 70 l-3.5 9 q3.5 4 7 0z" fill="#e6b422" stroke="#a87b0c" stroke-width=".8"/>
</svg>`
  const api = { svg, img: (px = 32) => `<img alt="Alice IA" width="${px}" height="${px}" style="border-radius:50%;vertical-align:middle" src="data:image/svg+xml;utf8,${encodeURIComponent(svg)}">` }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else raiz.AliceAvatar = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
