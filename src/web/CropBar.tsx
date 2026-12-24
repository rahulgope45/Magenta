import { useEffect, useRef } from 'react'
import type { Picture } from './generated/Picture.ts'

/**
 * Shown while a photo is cropped. It has the focus, so leaving it in any way ends the cropping: with Enter, with a press
 * somewhere else, or because the window is closed. Only Escape does not save.
 */
export function CropBar({ picture, zoom, done }: { picture: Picture; zoom: (next: number) => void; done: (save: boolean) => void }) {
  const over = useRef(false), slider = useRef<HTMLInputElement>(null)
  useEffect(() => slider.current!.focus({ preventScroll: true }), [])
  const finish = (save: boolean) => {
    if (over.current) return
    over.current = true
    done(save)
  }
  return (
    <div className="crop" role="group" aria-label="Crop the picture" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) finish(true) }}
      onKeyDown={(e) => {
        // The window's own keys, such as Delete, are not for the photo.
        e.stopPropagation()
        if (e.key === 'Escape') finish(false)
        else if (e.key === 'Enter') { e.preventDefault(); finish(true) }
      }}>
      <span>Drag to move, scroll to zoom</span>
      {/* From 1 to 10 times, and each step looks as large as the one before. */}
      <input ref={slider} type="range" min="0" max="1" step="0.01" aria-label="Zoom" aria-valuetext={`${Math.round(picture.zoom * 100)}%`} value={Math.log10(picture.zoom)} onChange={(e) => zoom(10 ** Number(e.currentTarget.value))} />
      <button onClick={() => finish(true)}>Done</button>
    </div>
  )
}
