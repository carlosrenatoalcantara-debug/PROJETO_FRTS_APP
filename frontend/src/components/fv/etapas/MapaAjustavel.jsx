/**
 * MapaAjustavel.jsx — Mapa interativo com pin ajustável para E3Localizacao
 * Permite operador confirmar/ajustar coordenadas geograficamente.
 */
import { useState } from 'react'
import { Map, Marker, useApiIsLoaded } from '@vis.gl/react-google-maps'
import { AlertCircle } from 'lucide-react'

function extrairLatLng(event) {
  const latLng = event?.detail?.latLng ?? event?.latLng
  if (!latLng) return null
  const lat = typeof latLng.lat === 'function' ? latLng.lat() : latLng.lat
  const lng = typeof latLng.lng === 'function' ? latLng.lng() : latLng.lng
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat: Number(lat), lng: Number(lng) } : null
}

function MapComponent({ center, zoom, onMapClick, markerPos, onMarkerDrag }) {
  return (
    <Map center={center} zoom={zoom} onClick={onMapClick} style={{ width: '100%', height: '350px' }}>
      {markerPos && (
        <Marker
          position={{ lat: markerPos.lat, lng: markerPos.lng }}
          draggable
          onDragEnd={onMarkerDrag}
        />
      )}
    </Map>
  )
}

export default function MapaAjustavel({ lat, lon, onCoordenadaAjustada }) {
  const [markerPos, setMarkerPos] = useState({ lat, lng: lon })
  const apiIsLoaded = useApiIsLoaded()

  function handleMapClick(e) {
    const newPos = extrairLatLng(e)
    if (newPos) {
      setMarkerPos({ lat: newPos.lat, lng: newPos.lng })
      onCoordenadaAjustada(newPos.lat, newPos.lng)
    }
  }

  function handleMarkerDrag(e) {
    const newPos = extrairLatLng(e)
    if (newPos) {
      setMarkerPos({ lat: newPos.lat, lng: newPos.lng })
      onCoordenadaAjustada(newPos.lat, newPos.lng)
    }
  }

  if (!apiIsLoaded) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-sm text-amber-900 flex items-start gap-2">
        <AlertCircle size={16} className="shrink-0 mt-0.5" />
        <span>Carregando mapa... Verifique sua chave do Google Maps.</span>
      </div>
    )
  }

  return (
    <div className="rounded-lg overflow-hidden border border-brand-line">
      <MapComponent
        center={{ lat: markerPos.lat, lng: markerPos.lng }}
        zoom={18}
        onMapClick={handleMapClick}
        markerPos={markerPos}
        onMarkerDrag={handleMarkerDrag}
      />
      <div className="bg-brand-cream p-3 text-xs text-brand-muted border-t border-brand-line">
        <p>👆 Clique no mapa ou arraste o marcador para ajustar as coordenadas.</p>
        <p className="mt-1 font-mono">
          Lat: {markerPos.lat.toFixed(6)} | Lon: {markerPos.lng.toFixed(6)}
        </p>
      </div>
    </div>
  )
}
