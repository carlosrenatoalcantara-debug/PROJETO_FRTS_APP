/**
 * unidadeConsumidora.cjs — Frente B.1 Test Suite (CommonJS)
 *
 * Valida contrato UC:
 * - Precedência: ANEEL novo > legacy instalação > null
 * - Normalização: espaços, zeros
 * - Backward compatibility
 */

// Mock helpers
function findLine(linhas, pattern) {
  return linhas.findIndex(l => pattern.test(l))
}

function nextLine(linhas, idx) {
  return idx >= 0 && idx + 1 < linhas.length ? linhas[idx + 1] : null
}

// Implementação da função (copiar de faturaController.js)
function extrairNumeroUnidadeConsumidora(linhas) {
  // ANEEL REN 1.095/2024 — precedência: novo > codigo_instalacao > null

  const idxUC = findLine(linhas, /^N[ÚU]MERO\s*DA\s*UNIDADE\s*CONSUMIDORA\s*$/i)
  if (idxUC >= 0) {
    const val = nextLine(linhas, idxUC)
    if (val && /^\d+$/.test(val.trim())) return val.trim()
  }

  for (const linha of linhas) {
    // Qualquer sequência após "NÚMERO DA UNIDADE CONSUMIDORA"
    const m = linha.match(/N[ÚU]MERO\s*DA\s*UNIDADE\s*CONSUMIDORA[\s:]+([0-9A-Z\-]{5,})/i)
    if (m) return m[1]
  }

  // Fallback: CÓDIGO DA INSTALAÇÃO
  const codigoInst = linhas.find(l => {
    const idx = findLine(linhas, /^C[ÓO]DIGO\s*DA\s*INSTALA[ÇC][ÃA]O\s*$/i)
    if (idx >= 0) {
      const val = nextLine(linhas, idx)
      if (val && /^\d+$/.test(val.trim())) return true
    }
    return false
  })

  if (codigoInst) {
    const idx = findLine(linhas, /^C[ÓO]DIGO\s*DA\s*INSTALA[ÇC][ÃA]O\s*$/i)
    const val = nextLine(linhas, idx)
    if (val) return val.trim()
  }

  for (const linha of linhas) {
    const m = linha.match(/INSTALA[ÇC][ÃA]O[\s:]+(\d{5,15})/i)
    if (m) return m[1]
  }

  return null
}

// ─────────────────────────────────────────────────────────────────────────
// TESTES
// ─────────────────────────────────────────────────────────────────────────

const tests = [
  {
    name: 'T1 — Legacy instalação',
    linhas: ['CÓDIGO DA INSTALAÇÃO', '12345678'],
    expected: '12345678',
  },
  {
    name: 'T2 — ANEEL novo',
    linhas: ['NÚMERO DA UNIDADE CONSUMIDORA: 001234567891234'],
    expected: '001234567891234',
  },
  {
    name: 'T3 — Hybrid (ANEEL vence)',
    linhas: [
      'NÚMERO DA UNIDADE CONSUMIDORA: UC-ANEEL-2026',
      'CÓDIGO DA INSTALAÇÃO: LEGACY-INST',
    ],
    expected: 'UC-ANEEL-2026',
  },
  {
    name: 'T4 — Sem UC',
    linhas: ['NEOENERGIA COSERN', 'CLIENTE: João Silva'],
    expected: null,
  },
  {
    name: 'T5 — Zeros à esquerda preservados',
    linhas: ['CÓDIGO DA INSTALAÇÃO: 00012345'],
    expected: '00012345',
    validate: (result) => typeof result === 'string',
  },
  {
    name: 'T6 — Nacional (case-insensitive)',
    linhas: ['Código da instalação: 98765432'],
    expected: '98765432',
  },
  {
    name: 'T7 — Migration fixture',
    linhas: [],
    expected: null,
  },
  {
    name: 'T8 — Backward compat (inline)',
    linhas: ['INSTALAÇÃO: 11111111'],
    expected: '11111111',
  },
]

// Executar testes
console.log('\n📊 FRENTE B.1 — TESTE UC CANONICAL CONTRACT\n')

let passed = 0
let failed = 0

for (const test of tests) {
  try {
    const result = extrairNumeroUnidadeConsumidora(test.linhas)

    let ok = result === test.expected
    if (test.validate && ok) {
      ok = test.validate(result)
    }

    if (ok) {
      console.log(`✓ ${test.name}`)
      passed++
    } else {
      console.log(`✗ ${test.name}`)
      console.log(`  Expected: ${test.expected}`)
      console.log(`  Got: ${result}`)
      failed++
    }
  } catch (e) {
    console.log(`✗ ${test.name} (erro)`)
    console.log(`  ${e.message}`)
    failed++
  }
}

console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
console.log(`Resultado: ${passed}/${tests.length} PASS`)
console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)

if (failed === 0) {
  console.log('\n✓ FRENTE B.1 VALIDADA\n')
  process.exit(0)
} else {
  console.log(`\n✗ ${failed} testes falharam\n`)
  process.exit(1)
}
