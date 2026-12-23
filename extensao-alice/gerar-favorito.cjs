/**
 * Gera frontend/public/alice/alice.js: o painel da Alice para o FAVORITO (bookmarklet), sem extensão.
 * Mesmo código da extensão (avatar, motor, pasta, painel), só que carregado do site do Forte Solar.
 *   node extensao-alice/gerar-favorito.cjs
 * O teste tests/favorito.check.cjs falha se o arquivo publicado ficar diferente do gerado.
 */
const fs = require('fs')
const path = require('path')
const ARQS = ['avatar.js', 'motor.js', 'pasta.js', 'content-portal.js']
const DESTINO = path.join(__dirname, '../frontend/public/alice/alice.js')

function gerar() {
  const partes = ARQS.map((a) => `// ── ${a} ──\n${fs.readFileSync(path.join(__dirname, 'src', a), 'utf8').replace(/\r\n/g, '\n')}`)
  return `/* Alice IA — favorito do portal da Cosern. GERADO por extensao-alice/gerar-favorito.cjs: não editar. */
;(function () {
if (location.hostname !== 'gdneoenergiacosern.neoenergia.com') { alert('A Alice IA funciona no portal da Cosern. Abra o portal pelo Forte Solar e clique no favorito lá.'); return }
${partes.join('\n;\n')}
})();
`
}

if (require.main === module) {
  fs.mkdirSync(path.dirname(DESTINO), { recursive: true })
  fs.writeFileSync(DESTINO, gerar())
  console.log('ok', path.relative(process.cwd(), DESTINO))
}
module.exports = { gerar, DESTINO }
