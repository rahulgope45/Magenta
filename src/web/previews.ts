import type { DesignInfo } from './design.ts'

/** Where the window gets the small picture of a design. Another one after each change, so that the old picture is not kept. */
export const previewAddress = ({ name, modified, preview }: DesignInfo) => `preview://localhost/${encodeURIComponent(name)}?${modified}-${preview}`

/**
 * Draws the small pictures that are missing or old, one after the other, because each takes a hidden window. `shown` hears
 * of each one that is ready. What is empty or cannot be drawn is not tried again until it changes.
 */
export function drawer(draw: (name: string) => Promise<boolean>, shown: (design: DesignInfo) => void) {
  const tried = new Set<string>()
  const key = ({ name, modified }: DesignInfo) => `${modified} ${name}`
  let wanted: DesignInfo[] = [], drawing = false
  const next = async () => {
    const design = wanted.find((one) => one.preview !== 'new' && !tried.has(key(one)))
    if (drawing || !design) return
    drawing = true
    tried.add(key(design))
    // Nobody waits for a picture, and a design that is broken says so when it is opened.
    if (await draw(design.name).catch(() => false)) shown(design)
    drawing = false
    void next()
  }
  return {
    /** Takes the newest list. An empty one stops it after the picture it is at. */
    draw(designs: DesignInfo[]) { wanted = designs; void next() },
  }
}
