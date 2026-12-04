import { useEffect, useRef, useState } from 'react'
import { Keyboard } from 'lucide-react'

interface Props {
  onCode: (code: string) => void
}

declare global {
  interface Window {
    BarcodeDetector?: {
      new (opts?: { formats: string[] }): { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
      getSupportedFormats?: () => Promise<string[]>
    }
  }
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code']

/** Camera barcode scanner. Uses the built-in detector where available (Android Chrome), else ZXing. */
export function Scanner({ onCode }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string>()
  const [manual, setManual] = useState('')
  const [typing, setTyping] = useState(false)
  const done = useRef(false)

  useEffect(() => {
    let stream: MediaStream | undefined
    let raf = 0
    let stopZxing: (() => void) | undefined
    let cancelled = false
    const found = (code: string) => {
      if (done.current) return
      done.current = true
      navigator.vibrate?.(30)
      onCode(code)
    }
    ;(async () => {
      try {
        const native = window.BarcodeDetector
        const supported = native?.getSupportedFormats ? await native.getSupportedFormats() : []
        if (native && supported.includes('ean_13')) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          })
          if (cancelled || !video.current) return
          video.current.srcObject = stream
          await video.current.play()
          const detector = new native({ formats: FORMATS.filter((f) => supported.includes(f)) })
          const tick = async () => {
            if (cancelled || done.current || !video.current) return
            try {
              const codes = await detector.detect(video.current)
              if (codes[0]?.rawValue) return found(codes[0].rawValue)
            } catch {
              /* frame not ready */
            }
            raf = requestAnimationFrame(() => void tick())
          }
          void tick()
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser')
          const reader = new BrowserMultiFormatReader()
          if (cancelled || !video.current) return
          const controls = await reader.decodeFromConstraints(
            { video: { facingMode: { ideal: 'environment' } }, audio: false },
            video.current,
            (result) => result && found(result.getText()),
          )
          stopZxing = () => controls.stop()
        }
      } catch (e) {
        const name = (e as Error).name
        setError(
          name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow the camera for this app in your browser settings, or type the barcode.'
            : name === 'NotFoundError'
              ? 'No camera found on this device. Type the barcode number instead.'
              : 'The camera could not start. Type the barcode number instead.',
        )
        setTyping(true)
      }
    })()
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      stopZxing?.()
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])

  return (
    <div className="col gap-16">
      {!error && (
        <div className="video-box">
          <video ref={video} playsInline muted />
          <div className="reticle" />
        </div>
      )}
      {error && <div className="card flat small muted">{error}</div>}
      {!typing ? (
        <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'center' }} onClick={() => setTyping(true)}>
          <Keyboard /> Type the number instead
        </button>
      ) : (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (manual.trim().length >= 6) onCode(manual.trim())
          }}
        >
          <input className="input grow" inputMode="numeric" placeholder="Barcode number" value={manual} onChange={(e) => setManual(e.target.value.replace(/\D/g, ''))} autoFocus />
          <button className="btn btn-primary" disabled={manual.length < 6}>
            Look up
          </button>
        </form>
      )}
    </div>
  )
}
