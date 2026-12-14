/**
 * SeletorEstrutura.jsx — FV-09: adicionado precoUnitario (por painel) para E8.
 * Lê estruturas customizadas do MongoDB e mescla com a lista base.
 */
import { useState, useEffect } from 'react'

const ESTRUTURAS_BASE = [
  { id: 'fbco', tipo: 'Fibrocimento',  descricao: 'Estrutura + gancho (fibrocimento)',      garantia: 10, precoUnitario: 120 },
  { id: 'cera', tipo: 'Cerâmico',      descricao: 'Gancho para telha cerâmica',             garantia: 10, precoUnitario: 130 },
  { id: 'meta', tipo: 'Metálico',      descricao: 'Grampo/parafuso para cobertura metálica',garantia: 10, precoUnitario: 110 },
  { id: 'mini', tipo: 'Mini Trilho',   descricao: 'Estrutura com mini trilho',              garantia: 12, precoUnitario: 150 },
  { id: 'laje', tipo: 'Laje',          descricao: 'Estrutura com lastro para laje plana',   garantia: 10, precoUnitario: 160 },
  { id: 'solo', tipo: 'Solo',          descricao: 'Estrutura fixada no solo (ground mount)', garantia: 15, precoUnitario: 250 },
]

function adaptarEstruturaMongo(eq) {
  const g = eq.garantia_produto
  const garantia = (g && typeof g === 'object' ? Number(g.value) : Number(g)) || 10
  return {
    id: String(eq._id),
    tipo: eq.modelo || eq.fabricante || 'Personalizada',
    descricao: `${eq.fabricante || ''} — ${eq.modelo || ''}`.trim().replace(/^—\s*|^|\s*—$/, '') || 'Estrutura personalizada',
    garantia,
    precoUnitario: Number(eq.preco_sugerido) || 0,
    _custom: true,
  }
}

export default function SeletorEstrutura({ onSelecionar, selecionado }) {
  const [estruturasExtra, setEstruturasExtra] = useState([])

  useEffect(() => {
    fetch('/api/equipamentos/engenharia?tipo=estrutura')
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (Array.isArray(d?.equipamentos) && d.equipamentos.length > 0) {
          setEstruturasExtra(d.equipamentos.map(adaptarEstruturaMongo))
        }
      })
      .catch(() => {})
  }, [])

  const ESTRUTURAS = [...ESTRUTURAS_BASE, ...estruturasExtra]

  return (
    <div className="space-y-4 pt-2">
      <h4 className="font-semibold text-brand-ink">Tipo de Estrutura</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {ESTRUTURAS.map(est => (
          <div
            key={est.id}
            onClick={() => onSelecionar(est)}
            className={`p-4 rounded-lg border-2 cursor-pointer transition-all ${
              selecionado?.id === est.id
                ? 'border-blue-600 bg-blue-50'
                : 'border-brand-line hover:border-brand-line'
            }`}
          >
            <div className="flex justify-between items-start">
              <div className="flex-1">
                <p className="font-semibold text-brand-ink">{est.tipo}</p>
                <p className="text-xs text-brand-muted mt-1">{est.descricao}</p>
                <div className="flex items-center justify-between mt-2 text-xs">
                  <span className="text-brand-muted">Garantia: {est.garantia} anos</span>
                  <span className="text-emerald-700 font-medium">≈ R$ {est.precoUnitario}/painel</span>
                </div>
              </div>
              {selecionado?.id === est.id && (
                <div className="text-green-600 font-bold text-lg ml-3 shrink-0">✓</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
