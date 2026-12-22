/**
 * Alice IA — caricatura (SVG) usada no painel do portal, no botão do Forte Solar e no cartão da Homologação.
 * Simétrica no eixo x=60: rosto afilado, olhos verdes amendoados, cabelo preto na altura do ombro com risca no meio,
 * batom vermelho, brincos dourados.
 */
(function (raiz) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" role="img" aria-label="Alice IA">
  <defs>
    <radialGradient id="af-fundo" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#fde68a"/><stop offset="1" stop-color="#f59e0b"/></radialGradient>
    <linearGradient id="af-cabelo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2b30"/><stop offset="1" stop-color="#0d0d10"/></linearGradient>
    <radialGradient id="af-pele" cx="50%" cy="42%" r="60%"><stop offset="0" stop-color="#fde9da"/><stop offset="1" stop-color="#f1c6a6"/></radialGradient>
    <radialGradient id="af-iris" cx="50%" cy="45%" r="55%"><stop offset="0" stop-color="#7cc46a"/><stop offset=".7" stop-color="#3f8f4a"/><stop offset="1" stop-color="#22552a"/></radialGradient>
    <clipPath id="af-circulo"><circle cx="60" cy="60" r="58"/></clipPath>
  </defs>
  <g clip-path="url(#af-circulo)">
  <circle cx="60" cy="60" r="58" fill="url(#af-fundo)"/>
  <!-- cabelo atrás, até o ombro -->
  <path d="M24 56 Q24 12 60 12 Q96 12 96 56 L97 102 Q60 108 23 102 Z" fill="url(#af-cabelo)"/>
  <!-- pescoço e ombros -->
  <path d="M53 88 Q60 94 67 88 V104 H53 Z" fill="#ecbc9b"/>
  <path d="M18 120 Q22 99 60 99 Q98 99 102 120 Z" fill="#b91c1c"/>
  <path d="M50 99 Q60 108 70 99" fill="#f1c6a6"/>
  <!-- rosto afilado -->
  <path d="M36 52 Q36 24 60 24 Q84 24 84 52 Q84 70 76 82 Q68 94 60 95 Q52 94 44 82 Q36 70 36 52 Z" fill="url(#af-pele)"/>
  <!-- cabelo da frente, risca no meio -->
  <path d="M60 19 C44 19 33 30 32 58 C36 42 46 31 60 28 Z" fill="url(#af-cabelo)"/>
  <path d="M60 19 C76 19 87 30 88 58 C84 42 74 31 60 28 Z" fill="url(#af-cabelo)"/>
  <!-- mechas terminando no ombro -->
  <path d="M33 48 Q27 80 30 104 Q38 107 45 103 Q39 84 36 56 Z" fill="url(#af-cabelo)"/>
  <path d="M87 48 Q93 80 90 104 Q82 107 75 103 Q81 84 84 56 Z" fill="url(#af-cabelo)"/>
  <path d="M46 24 Q38 30 35 44" stroke="#4a4a55" stroke-width="1.4" fill="none" opacity=".7"/>
  <path d="M74 24 Q82 30 85 44" stroke="#4a4a55" stroke-width="1.4" fill="none" opacity=".7"/>
  <!-- sobrancelhas -->
  <path d="M39 48.5 Q46 43.5 53.5 46.5" stroke="#121214" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path d="M81 48.5 Q74 43.5 66.5 46.5" stroke="#121214" stroke-width="2" fill="none" stroke-linecap="round"/>
  <!-- sombra -->
  <ellipse cx="47" cy="56" rx="8.5" ry="4.5" fill="#a77b8f" opacity=".3"/>
  <ellipse cx="73" cy="56" rx="8.5" ry="4.5" fill="#a77b8f" opacity=".3"/>
  <!-- olhos amendoados -->
  <path d="M40 59 Q47 53 54 59 Q47 64 40 59 Z" fill="#fff"/>
  <path d="M80 59 Q73 53 66 59 Q73 64 80 59 Z" fill="#fff"/>
  <circle cx="47" cy="59" r="3.7" fill="url(#af-iris)"/><circle cx="73" cy="59" r="3.7" fill="url(#af-iris)"/>
  <circle cx="47" cy="59" r="1.6" fill="#101810"/><circle cx="73" cy="59" r="1.6" fill="#101810"/>
  <circle cx="48.2" cy="57.8" r="1" fill="#fff"/><circle cx="71.8" cy="57.8" r="1" fill="#fff"/>
  <path d="M39.5 59 Q47 52.2 54.5 59" stroke="#111" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path d="M80.5 59 Q73 52.2 65.5 59" stroke="#111" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path d="M39.5 59 L36.5 57" stroke="#111" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M80.5 59 L83.5 57" stroke="#111" stroke-width="1.6" stroke-linecap="round"/>
  <!-- nariz -->
  <path d="M57 70 Q60 72.5 63 70" stroke="#d29a7b" stroke-width="1.6" fill="none" stroke-linecap="round"/>
  <!-- bochechas -->
  <ellipse cx="43" cy="70.5" rx="5" ry="2.8" fill="#f9a8a8" opacity=".45"/>
  <ellipse cx="77" cy="70.5" rx="5" ry="2.8" fill="#f9a8a8" opacity=".45"/>
  <!-- boca: batom vermelho, sorriso suave -->
  <path d="M51 79 Q55 75.8 60 77.6 Q65 75.8 69 79 Q60 80.6 51 79 Z" fill="#b5121b"/>
  <path d="M51 79 Q60 80.6 69 79 Q60 87.5 51 79 Z" fill="#d62839"/>
  <ellipse cx="60" cy="82.6" rx="3.2" ry=".9" fill="#fff" opacity=".35"/>
  <!-- brincos -->
  <circle cx="36" cy="69" r="1.8" fill="#d4a017"/>
  <path d="M36 70.5 L33 78 Q36 81.5 39 78 Z" fill="#e6b422" stroke="#a87b0c" stroke-width=".7"/>
  <circle cx="84" cy="69" r="1.8" fill="#d4a017"/>
  <path d="M84 70.5 L81 78 Q84 81.5 87 78 Z" fill="#e6b422" stroke="#a87b0c" stroke-width=".7"/>
  </g>
</svg>`
  const api = { svg, img: (px = 32) => `<img alt="Alice IA" width="${px}" height="${px}" style="border-radius:50%;vertical-align:middle" src="data:image/svg+xml;utf8,${encodeURIComponent(svg)}">` }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else raiz.AliceAvatar = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
