/**
 * IconeEstrutura — desenho esquemático do tipo de estrutura/telhado (Orçamento compacto).
 * Só ilustra: o valor gravado continua sendo o `valor` de TIPOS_ESTRUTURA.
 * Tipo desconhecido (gravado fora da lista) cai no desenho de "Outro".
 */
const AGUAS = <polygon points="4,20 28,5 52,20" />
const PAREDE = <path d="M10 20v11h36V20" />

const DESENHOS = {
  Fibrocimento: (
    <>
      {AGUAS}{PAREDE}
      <path d="M12 17q2-2 4 0t4 0t4 0t4 0t4 0t4 0t4 0" opacity=".7" />
    </>
  ),
  Madeira: (
    <>
      {AGUAS}{PAREDE}
      <path d="M28 5v15M20 10v10M36 10v10M12 15v5M44 15v5" opacity=".7" />
    </>
  ),
  'Cerâmico': (
    <>
      {AGUAS}{PAREDE}
      <path d="M14 18q1.5 2 3 0t3 0t3 0t3 0t3 0t3 0t3 0t3 0M20 13.5q1.5 2 3 0t3 0t3 0t3 0t3 0M25 9.5q1.5 2 3 0t3 0" opacity=".7" />
    </>
  ),
  'Metálico': (
    <>
      {AGUAS}{PAREDE}
      <path d="M13 18l9-9M18 20l9-9M25 20l8-8M32 20l8-8M39 20l6-6" opacity=".7" />
    </>
  ),
  Solo: (
    <>
      <path d="M3 31h50" />
      <path d="M12 24l32-10" strokeWidth="3" />
      <path d="M18 31V22.5M38 31V16.5" />
    </>
  ),
  Laje: (
    <>
      <rect x="4" y="25" width="48" height="6" />
      <path d="M14 22l28-8" strokeWidth="3" />
      <path d="M18 25v-4M38 25v-9" />
    </>
  ),
  Outro: (
    <>
      <rect x="6" y="6" width="44" height="24" rx="3" strokeDasharray="3 3" />
      <path d="M24 15a4 4 0 118 0c0 3-4 3-4 6M28 25v.5" />
    </>
  ),
}

export default function IconeEstrutura({ tipo, className = 'h-9 w-14' }) {
  return (
    <svg viewBox="0 0 56 34" className={className} aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {DESENHOS[tipo] ?? DESENHOS.Outro}
    </svg>
  )
}
