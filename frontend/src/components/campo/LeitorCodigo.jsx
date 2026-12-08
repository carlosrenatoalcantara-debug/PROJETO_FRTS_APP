import { useEffect, useRef, useState } from 'react'

/**
 * Leitor de código de barras / QR pela câmera — 2026-12-07.
 *
 * Lê na hora e devolve só o TEXTO do código: nenhuma foto é gravada nem sai do
 * aparelho. Android/Chrome usa o leitor nativo (BarcodeDetector); iPhone e o
 * resto usam a ZXing (Code128, Code39, EAN, QR, DataMatrix…).
 */
const FORMATOS = ['code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'upc_e', 'qr_code', 'data_matrix', 'pdf417']

export default function LeitorCodigo({ titulo = 'Aponte para o código de barras', onLer, onFechar }) {
  const video = useRef(null)
  const [erro, setErro] = useState(null)

  useEffect(() => {
    let vivo = true
    let stream = null
    let controles = null
    let timer = null
    const entregar = (texto) => {
      if (!vivo || !texto) return
      vivo = false
      try { navigator.vibrate?.(80) } catch { /* sem vibração */ }
      onLer(String(texto).trim())
    }
    ;(async () => {
      try {
        if ('BarcodeDetector' in window) {
          const suportados = await window.BarcodeDetector.getSupportedFormats?.().catch(() => null)
          const formatos = suportados ? FORMATOS.filter((f) => suportados.includes(f)) : FORMATOS
          const detector = new window.BarcodeDetector({ formats: formatos })
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } })
          if (!vivo) return
          video.current.srcObject = stream
          await video.current.play()
          const ciclo = async () => {
            if (!vivo) return
            try {
              const achados = await detector.detect(video.current)
              if (achados[0]?.rawValue) return entregar(achados[0].rawValue)
            } catch { /* quadro ainda sem imagem */ }
            timer = setTimeout(ciclo, 200)
          }
          ciclo()
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser')
          const leitor = new BrowserMultiFormatReader()
          controles = await leitor.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, video.current,
            (res) => { if (res) entregar(res.getText()) })
          if (!vivo) controles.stop()
        }
      } catch (e) {
        if (vivo) setErro(e?.name === 'NotAllowedError' ? 'Sem permissão para a câmera. Libere nas configurações do navegador ou digite o número.' : 'Não foi possível abrir a câmera. Digite o número.')
      }
    })()
    return () => {
      vivo = false
      clearTimeout(timer)
      controles?.stop()
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onLer])

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-label="Leitor de código">
      <div className="flex items-center justify-between p-3 text-white">
        <span className="text-sm">{titulo}</span>
        <button type="button" className="rounded bg-white/20 px-3 py-1 text-sm" onClick={onFechar}>Fechar</button>
      </div>
      {erro
        ? <p className="m-4 rounded bg-white p-4 text-sm text-red-700" role="alert">{erro}</p>
        : (
          <div className="relative flex-1">
            <video ref={video} className="h-full w-full object-cover" muted playsInline />
            <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded border-2 border-emerald-400" />
          </div>
        )}
      <p className="p-3 text-center text-xs text-white/70">Só o número lido é guardado. Nenhuma foto sai do celular.</p>
    </div>
  )
}
