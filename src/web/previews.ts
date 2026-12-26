import type { DesignInfo } from './design.ts'

/** Where the window gets the small picture of a design. Another one after each change, so that the old picture is not kept. */
export const previewAddress = ({ name, modified, preview }: DesignInfo) => `preview://localhost/${encodeURIComponent(name)}?${modified}-${preview}`

/**
 * Draws the small pictures that are missing or old, one after the other, because each takes a hidden window. `shown` hears
 * of each one that is ready, and of each design that has none because it is empty or damaged.
 */
export function drawer(draw: (name: string) => Promise<boolean>, shown: (design: DesignInfo, preview: 'none' | 'new') => void) {
  /** What was tried since the last list came. A design that comes back from the trash has the same name and date. */
  let tried = new Set<string>()
  const key = ({ name, modified }: DesignInfo) => `${modified} ${name}`
  let wanted: DesignInfo[] = [], drawing: DesignInfo | null = null
  const next = async () => {
    const design = wanted.find((one) => one.preview !== 'new' && !tried.has(key(one)))
    if (drawing || !design) return
    drawing = design
    tried.add(key(design))
    // One that took too long keeps what it had. Nobody waits for it, and the next list tries it again.
    await draw(design.name).then((drawn) => shown(design, drawn ? 'new' : 'none'), () => {})
    drawing = null
    void next()
  }
  return {
    /** Takes the newest list. An empty one stops it after the picture it is at. */
    draw(designs: DesignInfo[]) {
      wanted = designs
      tried = new Set(drawing && [key(drawing)])
      void next()
    },
  }
}
