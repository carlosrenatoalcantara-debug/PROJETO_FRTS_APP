import { useState } from 'react'
import { CheckCircle, XCircle, AlertTriangle, RotateCcw, Map } from 'lucide-react'
import { useProjetoFV } from '../../../contexts/ProjetoFVContext'
import Input from '../../ui/Input'
import Select from '../../ui/Select'
import Button from '../../ui/Button'
import MapaTelhado from '../MapaTelhado'
import PlanejadorTelhado from '../PlanejadorTelhado'
import EditorTelhadoMapa from '../EditorTelhadoMapa'
import { calcularAreaSuficiente } from '../../../utils/calcDimensionamento'
import { consolidarPanos, dimensoesModulo } from '../../../utils/geoEngine'

const ORIENTACOES = ['Norte','Sul','Leste','Oeste','Nordeste','Noroeste','Sudeste','Sudoeste','Plano']
  .map(v => ({ valor: v, rotulo: v }))

export default function E6Area() {
  const { state, dispatch, proxima, anterior } = useProjetoFV()
  const { area, dimensionamento: dim, localizacao, equipamentos } = state
  const [erroForm, setErroForm] = useState('')
  const painelSel = equipamentos?.painel || null
  const moduloDims = dimensoesModulo(painelSel)

  function set(campo, valor) {
    const novaArea = { ...area, [campo]: valor }
    if (campo === 'areaDisponivel' && dim.areaMinima) {
      novaArea.suficiente = calcularAreaSuficiente(valor, dim.areaMinima)
    }
    dispatch({ type: 'SET_AREA', payload: novaArea })
  }

  // S6: atualiza panos e deriva área útil + capacidade máxima (alimenta E7/engenharia)
  function setPanos(panos) {
    const c = consolidarPanos(panos, { moduloDims })
    const novaArea = {
      ...area,
      panos,
      areaUtil: c.area_util_total,
      areaBruta: c.area_bruta_total,
      capacidadeMaxModulos: c.max_modulos_total,
      fatorGeracaoMedio: c.fator_geracao_medio,
      fatorSombraMedio: c.fator_sombra_medio,
    }
    // Mantém compatibilidade: areaDisponivel reflete a área bruta total dos panos
    if (c.area_bruta_total > 0) {
      novaArea.areaDisponivel = String(c.area_bruta_total)
      if (dim.areaMinima) novaArea.suficiente = calcularAreaSuficiente(c.area_bruta_total, dim.areaMinima)
    }
    dispatch({ type: 'SET_AREA', payload: novaArea })
  }

  const panos = area.panos || []
  const capacidade = area.capacidadeMaxModulos ?? 0
  const capacidadeExcedida = capacidade > 0 && dim.numPaineis > capacidade

  function validar() {
    if (!area.areaDisponivel || Number(area.areaDisponivel) <= 0) {
      setErroForm('Informe a área disponível em m²')
      return false
    }
    setErroForm('')
    return true
  }

  const suficiente  = area.suficiente
  const faltaArea   = suficiente === false ? (dim.areaMinima - Number(area.areaDisponivel)).toFixed(1) : 0
  const sobra       = suficiente === true  ? (Number(area.areaDisponivel) - dim.areaMinima).toFixed(1) : 0

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-brand-ink">Validação de Área</h2>
        <p className="text-sm text-brand-muted mt-1">
          Informe a área disponível no telhado para verificar se comporta os{' '}
          <strong>{dim.numPaineis} painéis</strong> calculados.
        </p>
      </div>

      {/* Card área necessária */}
      <div className="p-4 bg-brand-cream border border-brand-line rounded-xl flex items-center gap-4">
        <div className="text-center px-4 border-r border-brand-line">
          <p className="text-xs text-brand-muted">Área necessária</p>
          <p className="text-2xl font-bold text-brand-ink">{dim.areaMinima} <span className="text-sm font-normal">m²</span></p>
          <p className="text-xs text-brand-muted">{dim.numPaineis} painéis × 2 m²</p>
        </div>
        <div className="text-sm text-brand-muted space-y-1">
          <p>• Considera painéis de <strong>{dim.potenciaPainelW} W</strong></p>
          <p>• Área mínima por painel: <strong>2,0 m²</strong></p>
          <p>• Recomendado: adicionar 20% de folga</p>
        </div>
      </div>

      {/* Formulário */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Input
          rotulo="Área disponível (m²)"
          type="number"
          min="0"
          step="0.5"
          placeholder={`Mín. ${dim.areaMinima}`}
          value={area.areaDisponivel}
          onChange={e => set('areaDisponivel', e.target.value)}
          erro={erroForm}
        />
        <Select
          rotulo="Orientação do telhado"
          opcoes={ORIENTACOES}
          value={area.orientacao}
          onChange={e => set('orientacao', e.target.value)}
        />
        <div>
          <Input
            rotulo={`Inclinação do telhado (°): ${area.inclinacao}°`}
            type="range"
            min="0"
            max="45"
            step="5"
            value={area.inclinacao}
            onChange={e => set('inclinacao', e.target.value)}
            className="pt-1"
          />
          <div className="flex justify-between text-xs text-brand-muted mt-1">
            <span>0° (plano)</span><span>45°</span>
          </div>
        </div>
      </div>

      {/* Google Maps — pino de localização */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Map size={18} className="text-brand-muted" />
          <p className="text-sm font-semibold text-brand-ink">Localização (satélite)</p>
        </div>
        <MapaTelhado
          onAreaCalculada={(areaM2) => { if (panos.length === 0) set('areaDisponivel', String(areaM2)) }}
          endereco={localizacao?.endereco}
          latitude={localizacao?.lat}
          longitude={localizacao?.lon}
        />
      </div>

      {/* S6: Planejador geoespacial multi-pano */}
      <div className="p-4 bg-white border border-brand-line rounded-xl space-y-3">
        <PlanejadorTelhado panos={panos} onChange={setPanos} painel={painelSel} />
        {/* S6.1: desenho real dos polígonos no satélite */}
        {panos.length > 0 && (
          <EditorTelhadoMapa
            panos={panos}
            onChange={setPanos}
            center={{ lat: localizacao?.lat, lng: localizacao?.lon }}
          />
        )}
      </div>

      {/* S6: sincronização layout ↔ engenharia */}
      {capacidade > 0 && (
        <div className={`flex items-start gap-2 p-3 rounded-lg text-sm border ${
          capacidadeExcedida ? 'bg-red-50 border-red-200 text-red-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          {capacidadeExcedida ? <XCircle size={16} className="shrink-0 mt-0.5" /> : <CheckCircle size={16} className="shrink-0 mt-0.5" />}
          <div>
            <strong>Capacidade do telhado: {capacidade} módulos.</strong>
            {capacidadeExcedida
              ? ` A engenharia (E5/E7) prevê ${dim.numPaineis} módulos — excede o layout em ${dim.numPaineis - capacidade}. Ajuste os panos ou reduza o sistema.`
              : ` Comporta os ${dim.numPaineis} módulos previstos (${Math.round((dim.numPaineis / capacidade) * 100)}% de ocupação).`}
          </div>
        </div>
      )}

      {/* Resultado da verificação */}
      {area.areaDisponivel && suficiente !== null && (
        <div className={`flex items-start gap-3 p-4 rounded-xl border-2 ${
          suficiente
            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
            : 'bg-red-50 border-red-300 text-red-800'
        }`}>
          {suficiente
            ? <CheckCircle size={22} className="shrink-0 mt-0.5" />
            : <XCircle    size={22} className="shrink-0 mt-0.5" />
          }
          <div>
            <p className="font-semibold">
              {suficiente ? 'Área suficiente!' : 'Área insuficiente'}
            </p>
            <p className="text-sm mt-1">
              {suficiente
                ? `Sobram ${sobra} m² em relação ao mínimo necessário.`
                : `Faltam ${faltaArea} m². Considere reduzir o sistema, usar painéis de maior potência ou dividir em mais de uma área.`
              }
            </p>
          </div>
        </div>
      )}

      {suficiente === false && (
        <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <div>
            <strong>Sugestões:</strong>
            <ul className="list-disc list-inside mt-1 space-y-1">
              <li>Use painéis de maior potência (ex: 600 W ou 665 W) e recalcule</li>
              <li>Reduza o sistema para a área disponível</li>
              <li>Verifique outras áreas no imóvel</li>
            </ul>
          </div>
        </div>
      )}

      <div className="flex justify-between pt-2">
        <Button variante="secundario" onClick={anterior}>← Anterior</Button>
        <Button onClick={() => validar() && proxima()}>Próxima →</Button>
      </div>
    </div>
  )
}
