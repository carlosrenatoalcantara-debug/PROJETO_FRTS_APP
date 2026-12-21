import { useState } from 'react'
import { Map, Marker, useApiIsLoaded } from '@vis.gl/react-google-maps'
import { temChaveGoogleMaps } from '../../utils/googleMapsKey'

/**
 * LocalInstalacao — "é aqui" no mapa, dentro da Necessidade (2026-12-20).
 *
 * Opcional: quem não abre o mapa segue sem ele, e a proposta sai sem foto
 * aérea. A foto só vai ao cliente depois que o operador confirma o ponto,
 * porque a busca pelo endereço às vezes cai na rua ou no centro da cidade.
 */

// Origens que não garantem nem a rua: o mapa abre mais aberto e avisa.
const APROXIMADAS = { cidade_estado: 14, nominatim_parcial: 17 }
const ZOOM_PADRAO = 19
const ZOOM_MIN = 16
const ZOOM_MAX = 21

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const igual = (a, b) => num(a) !== null && num(b) !== null && Math.abs(num(a) - num(b)) < 1e-6

/** O ponto confirmado que ainda corresponde às coordenadas do projeto, ou null. */
export function pontoConfirmado(localizacao) {
  const p = localizacao?.ponto_confirmado
  return p?.confirmado_em && igual(p.latitude, localizacao.latitude) && igual(p.longitude, localizacao.longitude) ? p : null
}

function lerPonto(ev) {
  const p = ev?.detail?.latLng ?? ev?.latLng
  if (!p) return null
  const lat = num(typeof p.lat === 'function' ? p.lat() : p.lat)
  const lng = num(typeof p.lng === 'function' ? p.lng() : p.lng)
  return lat === null || lng === null ? null : { lat, lng }
}

function Mapa({ ponto, zoomInicial, onPonto, onZoom }) {
  const carregado = useApiIsLoaded()
  if (!temChaveGoogleMaps()) {
    return <p className="p-3 text-xs text-amber-700">Mapa sem chave: configure em Configurações › Integrações.</p>
  }
  if (!carregado) return <p className="p-3 text-xs text-slate-500">Carregando mapa…</p>
  return (
    <Map
      defaultCenter={ponto} defaultZoom={zoomInicial} mapTypeId="satellite" tilt={0}
      streetViewControl={false} mapTypeControl={false} gestureHandling="greedy"
      onClick={(e) => { const p = lerPonto(e); if (p) onPonto(p) }}
      onZoomChanged={(e) => onZoom(e.detail.zoom)}
      style={{ width: '100%', height: 380 }}
    >
      <Marker position={ponto} draggable onDragEnd={(e) => { const p = lerPonto(e); if (p) onPonto(p) }} />
    </Map>
  )
}

export default function LocalInstalacao({ localizacao, latitude, longitude, origem, endereco, salvar }) {
  const confirmado = pontoConfirmado(localizacao)
  const [aberto, setAberto] = useState(false)
  const [ponto, setPonto] = useState(null)
  const [zoom, setZoom] = useState(ZOOM_PADRAO)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)

  if (latitude === null || longitude === null) return null   // a tela já avisa que falta o local

  const aproximado = !confirmado && APROXIMADAS[origem] !== undefined
  const zoomInicial = confirmado?.zoom ?? APROXIMADAS[origem] ?? ZOOM_PADRAO
  // Longe demais o telhado não aparece: a foto não serviria ao cliente.
  const longe = zoom < ZOOM_MIN

  function abrir() {
    setPonto({ lat: latitude, lng: longitude })
    setZoom(zoomInicial)
    setErro(null)
    setAberto(true)
  }

  async function gravar(dados) {
    setSalvando(true); setErro(null)
    try {
      await salvar({ ...(localizacao ?? {}), ...dados })
      setAberto(false)
    } catch (e) {
      setErro(e.message || 'Não foi possível salvar o local.')
    } finally {
      setSalvando(false)
    }
  }

  const confirmar = () => gravar({
    latitude: ponto.lat, longitude: ponto.lng,
    geocoding_origem: 'usuario_manual', geocoding_confianca: 1,
    geocodificado_em: new Date().toISOString(),
    ponto_confirmado: { latitude: ponto.lat, longitude: ponto.lng, zoom: Math.min(ZOOM_MAX, Math.round(zoom)) },
  })

  return (
    <div className="mt-3" data-testid="local-instalacao">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <button type="button" onClick={() => (aberto ? setAberto(false) : abrir())} aria-expanded={aberto}
          className="rounded border border-slate-300 px-2 py-1 text-slate-800 hover:bg-slate-50">
          {aberto ? 'Fechar mapa' : 'Visualizar mapa'}
        </button>
        {confirmado ? (
          <>
            <span className="text-emerald-700">Local confirmado: a foto aérea sai no orçamento.</span>
            <button type="button" disabled={salvando} onClick={() => gravar({ ponto_confirmado: null })}
              className="text-slate-600 underline disabled:opacity-50">
              Tirar a foto do orçamento
            </button>
          </>
        ) : (
          <span className="text-slate-500">Opcional. Sem confirmar o local, o orçamento sai sem foto aérea.</span>
        )}
      </div>

      {aberto && (
        <div className="mt-2 overflow-hidden rounded border border-slate-300">
          {(endereco || aproximado) && (
            <div className="space-y-0.5 border-b border-slate-200 px-3 py-2 text-xs">
              {endereco && <p className="text-slate-700">{endereco}</p>}
              {aproximado && (
                <p className="text-amber-700">
                  {origem === 'cidade_estado'
                    ? 'Endereço não localizado: o mapa abriu no centro da cidade. Procure o local.'
                    : 'O endereço foi achado só em parte. Confira se é a casa certa.'}
                </p>
              )}
            </div>
          )}
          <Mapa ponto={ponto} zoomInicial={zoomInicial} onPonto={setPonto} onZoom={setZoom} />
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-3 py-2 text-xs">
            <button type="button" onClick={confirmar} disabled={salvando || longe}
              className="rounded bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-700 disabled:bg-slate-400">
              {salvando ? 'Salvando…' : 'É aqui'}
            </button>
            <span className="text-slate-500">
              {longe ? 'Aproxime até ver o telhado.' : 'Clique no telhado ou arraste o marcador.'}
            </span>
          </div>
        </div>
      )}
      {erro && <p role="alert" className="mt-1 text-xs text-red-600">{erro}</p>}
    </div>
  )
}
