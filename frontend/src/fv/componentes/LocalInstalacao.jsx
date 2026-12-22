import { useEffect, useState } from 'react'
import { Map, Marker, useApiIsLoaded } from '@vis.gl/react-google-maps'
import { temChaveGoogleMaps } from '../../utils/googleMapsKey'
import { apiFetch } from '../../services/http'
import { pontoConfirmado } from '../localDoProjeto'

export { pontoConfirmado }

/**
 * LocalInstalacao — "é aqui" no mapa, na página Projeto (2026-12-22).
 *
 * Antes (20/12) era um botão opcional na Necessidade. Agora fica aberto no
 * Cadastro e marcar o local é obrigatório para gerar a proposta (projetos
 * novos — ver localDoProjeto.js):
 *   • "É aqui (local exato)"       → foto aérea na proposta (zoom mínimo 16);
 *   • "Local aproximado (cidade)"  → libera a proposta, sem foto (sem conta com
 *     o endereço, o operador marca a cidade; clima é por cidade e a COSERN dá
 *     a coordenada exata na homologação).
 * Confirmado, o mapa interativo dá lugar a uma imagem fixa (Static Maps, pelo
 * servidor): o Google cobra por mapa interativo carregado. "Editar" reabre.
 *
 * Reaproveitável: só recebe a localização e quem grava. As etapas seguintes
 * (contorno do telhado, alocar placas, drone) partem do mesmo ponto.
 */

// Origens que não garantem nem a rua: o mapa abre mais aberto e avisa.
const APROXIMADAS = { cidade_estado: 14, nominatim_parcial: 17 }
const ZOOM_PADRAO = 19
const ZOOM_MIN = 16
const ZOOM_MAX = 21

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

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
      style={{ width: '100%', height: 340 }}
    >
      <Marker position={ponto} draggable onDragEnd={(e) => { const p = lerPonto(e); if (p) onPonto(p) }} />
    </Map>
  )
}

/** Imagem fixa do local confirmado (servidor → Static Maps). */
function FotoFixa({ projetoId, versao, rotulo }) {
  const [url, setUrl] = useState(null)
  const [falhou, setFalhou] = useState(false)
  useEffect(() => {
    if (!projetoId) { setFalhou(true); return undefined }
    let vivo = true
    let criado = null
    setFalhou(false); setUrl(null)
    apiFetch(`/api/projetos-fv/${projetoId}/proposta/foto-local?v=${encodeURIComponent(versao ?? '')}`, { method: 'GET' })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status))
        criado = URL.createObjectURL(await r.blob())
        if (vivo) setUrl(criado)
      })
      .catch(() => vivo && setFalhou(true))
    return () => { vivo = false; if (criado) URL.revokeObjectURL(criado) }
  }, [projetoId, versao])
  if (falhou) return <p className="p-3 text-xs text-slate-500" data-testid="foto-fixa-indisponivel">Imagem do mapa indisponível agora. O local continua confirmado.</p>
  if (!url) return <p className="p-3 text-xs text-slate-500">Carregando imagem…</p>
  return <img src={url} alt={rotulo} className="block h-auto w-full" data-testid="foto-fixa" />
}

export default function LocalInstalacao({
  localizacao, latitude, longitude, origem, endereco, salvar, projetoId = null, obrigatorio = false,
}) {
  const confirmado = pontoConfirmado(localizacao)
  const [editando, setEditando] = useState(!confirmado)
  const [ponto, setPonto] = useState(null)
  const [zoom, setZoom] = useState(ZOOM_PADRAO)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)

  const temCoord = latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined
  const aproximado = !confirmado && APROXIMADAS[origem] !== undefined
  const zoomInicial = confirmado?.zoom ?? APROXIMADAS[origem] ?? ZOOM_PADRAO
  const aberto = temCoord && (editando || !confirmado)

  // Coordenadas mudaram (endereço novo, outro projeto): o mapa recomeça nelas.
  useEffect(() => {
    if (!temCoord) return
    setPonto({ lat: latitude, lng: longitude })
    setZoom(zoomInicial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latitude, longitude])
  useEffect(() => { if (!confirmado) setEditando(true) }, [confirmado])

  async function gravar(precisao) {
    setSalvando(true); setErro(null)
    try {
      await salvar({
        ...(localizacao ?? {}),
        latitude: ponto.lat, longitude: ponto.lng,
        geocoding_origem: 'usuario_manual', geocoding_confianca: precisao === 'exato' ? 1 : 0.5,
        geocodificado_em: new Date().toISOString(),
        ponto_confirmado: { latitude: ponto.lat, longitude: ponto.lng, zoom: Math.min(ZOOM_MAX, Math.round(zoom)), precisao },
      })
      setEditando(false)
    } catch (e) {
      setErro(e.message || 'Não foi possível salvar o local.')
    } finally {
      setSalvando(false)
    }
  }

  const longe = zoom < ZOOM_MIN
  const status = confirmado?.precisao === 'exato'
    ? { cor: 'text-emerald-700', texto: 'Local exato confirmado: a foto aérea sai na proposta.' }
    : confirmado
      ? { cor: 'text-sky-700', texto: 'Local aproximado (cidade): a proposta sai sem foto aérea.' }
      : obrigatorio
        ? { cor: 'text-amber-700', texto: 'Obrigatório: marque o local no mapa para gerar a proposta.' }
        : { cor: 'text-slate-500', texto: 'Projeto anterior à regra: sem o local, a proposta sai sem foto aérea.' }

  return (
    <div data-testid="local-instalacao" className="overflow-hidden rounded border border-slate-300 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <h4 className="text-sm font-semibold text-slate-900">Local no mapa{obrigatorio && !confirmado ? ' *' : ''}</h4>
        {confirmado && !editando && (
          <button type="button" onClick={() => { setPonto({ lat: latitude, lng: longitude }); setZoom(zoomInicial); setEditando(true) }}
            className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50">
            Editar local
          </button>
        )}
      </div>
      <p className={`px-3 pt-2 text-xs ${status.cor}`} data-testid="status-local">{status.texto}</p>

      {!temCoord ? (
        <p className="px-3 py-3 text-xs text-slate-500">
          Preencha o endereço ou a cidade e a UF e salve: o mapa abre no local encontrado.
        </p>
      ) : !aberto ? (
        <div className="mt-2 border-t border-slate-200">
          <FotoFixa projetoId={projetoId} versao={confirmado?.confirmado_em}
            rotulo={`Vista aérea do local ${confirmado?.precisao === 'exato' ? 'confirmado' : 'aproximado'}`} />
        </div>
      ) : (
        <div className="mt-2 border-t border-slate-200">
          {(endereco || aproximado) && (
            <div className="space-y-0.5 border-b border-slate-200 px-3 py-2 text-xs">
              {endereco && <p className="text-slate-700">{endereco}</p>}
              {aproximado && (
                <p className="text-amber-700">
                  {origem === 'cidade_estado'
                    ? 'Endereço não localizado: o mapa abriu no centro da cidade. Procure o local ou marque como aproximado.'
                    : 'O endereço foi achado só em parte. Confira se é a casa certa.'}
                </p>
              )}
            </div>
          )}
          {ponto && <Mapa ponto={ponto} zoomInicial={zoomInicial} onPonto={setPonto} onZoom={setZoom} />}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-3 py-2 text-xs">
            <button type="button" onClick={() => gravar('exato')} disabled={salvando || longe || !ponto}
              className="rounded bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-700 disabled:bg-slate-400">
              {salvando ? 'Salvando…' : 'É aqui (local exato)'}
            </button>
            <button type="button" onClick={() => gravar('aproximado')} disabled={salvando || !ponto}
              className="rounded border border-slate-300 px-3 py-1.5 text-slate-800 hover:bg-slate-50 disabled:opacity-50">
              Local aproximado (cidade)
            </button>
            {confirmado && (
              <button type="button" onClick={() => setEditando(false)} disabled={salvando}
                className="px-1 text-slate-600 underline">
                Cancelar
              </button>
            )}
            <span className="basis-full text-slate-500">
              {longe ? 'Para o local exato, aproxime até ver o telhado.' : 'Clique no telhado ou arraste o marcador.'}
              {' '}Sem a conta com o endereço, marque a cidade como aproximado.
            </span>
          </div>
        </div>
      )}
      {erro && <p role="alert" className="px-3 pb-2 text-xs text-red-600">{erro}</p>}
    </div>
  )
}
