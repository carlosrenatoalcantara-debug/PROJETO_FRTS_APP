import { useState, useEffect, useRef } from 'react'
import { Search, MapPin, CheckCircle, AlertCircle } from 'lucide-react'
import { useProjetoFV } from '../../../contexts/ProjetoFVContext'
import Input from '../../ui/Input'
import Button from '../../ui/Button'
import { geocodificarEndereco } from '../../../services/geocodingApi'
import { detectarUF, getRegiao } from '../../../data/regioesBrasil'
import { montarConsultasEndereco } from '../../../utils/consultaEndereco'

export default function E3Localizacao() {
  const { state, dispatch, proxima, anterior } = useProjetoFV()
  const loc = state.localizacao

  const [buscando, setBuscando] = useState(false)
  const [erroBusca, setErroBusca] = useState('')
  const [erroForm, setErroForm]   = useState('')

  // Busca sozinha ao entrar quando há cadastro e ainda não há coordenada.
  // Uma vez por montagem: não repete se o usuário apagar o resultado.
  const buscouAuto = useRef(false)
  useEffect(() => {
    if (buscouAuto.current || loc.lat || loc.lon) return
    if (montarConsultasEndereco(loc).length === 0) return
    buscouAuto.current = true
    buscarEndereco({ automatica: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function set(campo, valor) {
    dispatch({ type: 'SET_LOCALIZACAO', payload: { [campo]: valor } })
  }

  async function buscarEndereco({ automatica = false } = {}) {
    const consultas = montarConsultasEndereco(loc)
    if (consultas.length === 0) { setErroBusca('Digite um endereço'); return }
    setBuscando(true)
    setErroBusca('')
    try {
      let res = null
      for (const q of consultas) {
        res = await geocodificarEndereco(q)
        if (res) break
      }
      if (!res) {
        throw new Error(
          `Não encontrei "${consultas[0]}". Ajuste o endereço (confira rua, cidade e UF) e clique em Buscar, ou informe as coordenadas manualmente.`,
        )
      }
      const uf  = detectarUF(res.enderecoFormatado) || loc.uf || null
      const reg = uf ? getRegiao(uf) : null
      dispatch({
        type: 'SET_LOCALIZACAO',
        payload: {
          lat:          res.lat,
          lon:          res.lon,
          cidadeEstado: res.cidadeEstado,
          endereco:     res.enderecoFormatado,
          uf:           uf,
          geocoding_origem: res.geocoding_origem || 'nominatim',
          geocoding_confianca: res.geocoding_confianca ?? null,
          geocodificado_em: res.geocodificado_em || new Date().toISOString(),
        },
      })
      // Sugere concessionária e tensão baseada no estado
      if (reg && reg.concessionarias.length > 0) {
        dispatch({ type: 'SET_CONSUMO', payload: { concessionaria: reg.concessionarias[0] } })
      }
    } catch (e) {
      dispatch({
        type: 'SET_LOCALIZACAO',
        payload: {
          lat: null,
          lon: null,
          geocoding_origem: 'nao_encontrado',
          geocoding_confianca: 0,
          geocodificado_em: new Date().toISOString(),
        },
      })
      setErroBusca(automatica ? `Busca automática sem resultado. ${e.message}` : e.message)
    } finally {
      setBuscando(false)
    }
  }

  function validar() {
    if (!loc.lat || !loc.lon) {
      setErroForm('Localização não definida automaticamente. Você pode continuar e ajustar depois.')
      return true
    }
    setErroForm('')
    return true
  }

  const mapaUrl = loc.lat
    ? `https://www.openstreetmap.org/?mlat=${loc.lat}&mlon=${loc.lon}#map=15/${loc.lat}/${loc.lon}`
    : null

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-brand-ink">Localização do Cliente</h2>
        <p className="text-sm text-brand-muted mt-1">
          Pesquise o endereço para obter as coordenadas geográficas automaticamente.
        </p>
      </div>

      {/* Busca */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-brand-ink">Endereço completo</label>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Ex: Rua das Flores, 100, Natal, RN"
            value={loc.endereco}
            onChange={e => { set('endereco', e.target.value); set('lat', null); set('lon', null) }}
            onKeyDown={e => e.key === 'Enter' && buscarEndereco()}
            className="flex-1 px-3 py-2 text-sm rounded-lg border border-brand-line
                       focus:outline-none focus:ring-2 focus:ring-brand-forest"
          />
          <Button
            icone={Search}
            onClick={() => buscarEndereco()}
            carregando={buscando}
            tamanho="md"
          >
            Buscar
          </Button>
        </div>
        {erroBusca && (
          <p className="flex items-center gap-1.5 text-sm text-amber-700">
            <AlertCircle size={14} /> {erroBusca}
          </p>
        )}
      </div>

      {!loc.lat && !loc.lon && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900">
          Localização não definida automaticamente
        </div>
      )}

      {/* Resultado */}
      {loc.lat && (
        <div className="space-y-3">
          <div className="flex items-start gap-3 p-4 bg-emerald-50 border border-emerald-200 rounded-lg">
            <CheckCircle size={18} className="text-emerald-600 mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-brand-ink">{loc.cidadeEstado}</p>
              <p className="text-xs text-brand-muted mt-0.5 truncate">{loc.endereco}</p>
              <div className="flex gap-4 mt-2">
                <span className="text-xs bg-white border border-brand-line px-2 py-1 rounded font-mono">
                  Lat: {loc.lat.toFixed(6)}
                </span>
                <span className="text-xs bg-white border border-brand-line px-2 py-1 rounded font-mono">
                  Lon: {loc.lon.toFixed(6)}
                </span>
              </div>
            </div>
            <a
              href={mapaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-xs text-blue-600 hover:underline shrink-0"
            >
              <MapPin size={13} /> Ver mapa
            </a>
          </div>

          {/* Lat/lon manual override */}
          <details className="text-sm">
            <summary className="cursor-pointer text-brand-muted hover:text-brand-ink">
              Ajustar coordenadas manualmente
            </summary>
            <div className="grid grid-cols-2 gap-3 mt-3">
              <Input
                rotulo="Latitude"
                type="number"
                step="0.000001"
                value={loc.lat ?? ''}
                onChange={e => dispatch({
                  type: 'SET_LOCALIZACAO',
                  payload: {
                    lat: parseFloat(e.target.value),
                    geocoding_origem: 'manual_coordenadas',
                    geocoding_confianca: 1,
                    geocodificado_em: new Date().toISOString(),
                  },
                })}
              />
              <Input
                rotulo="Longitude"
                type="number"
                step="0.000001"
                value={loc.lon ?? ''}
                onChange={e => dispatch({
                  type: 'SET_LOCALIZACAO',
                  payload: {
                    lon: parseFloat(e.target.value),
                    geocoding_origem: 'manual_coordenadas',
                    geocoding_confianca: 1,
                    geocodificado_em: new Date().toISOString(),
                  },
                })}
              />
            </div>
          </details>
        </div>
      )}

      {erroForm && (
        <p className="flex items-center gap-1.5 text-sm text-red-600">
          <AlertCircle size={14} /> {erroForm}
        </p>
      )}

      <div className="flex justify-between pt-2">
        <Button variante="secundario" onClick={anterior}>← Anterior</Button>
        <Button onClick={() => validar() && proxima()}>Próxima →</Button>
      </div>
    </div>
  )
}
