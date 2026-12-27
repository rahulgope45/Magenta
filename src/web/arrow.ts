/** How large the head of an arrow is. Large enough to see on a thin line, and it grows with a thick one. */
export const head = (thick: number) => ({ w: 6 + 3 * thick, h: 5 + 2.5 * thick })

/**
 * What a line with a head at its start or end is cut to, from a box as high as the head. One shape, because where two
 * lie over each other a color that can be seen through would be darker. Undefined for a line without heads.
 */
export function silhouette(thick: number, start: boolean, end: boolean): string | undefined {
  if (!start && !end) return undefined
  // On a line that is shorter than its heads, they are as long as there is room.
  const long = `min(${head(thick).w}px, ${start && end ? 50 : 100}%)`, back = `calc(100% - ${long})`
  const over = `calc(50% - ${thick / 2}px)`, under = `calc(50% + ${thick / 2}px)`
  return `polygon(${[
    ...(start ? ['0px 50%', `${long} 0px`, `${long} ${over}`] : [`0px ${over}`]),
    ...(end ? [`${back} ${over}`, `${back} 0px`, '100% 50%', `${back} 100%`, `${back} ${under}`] : [`100% ${over}`, `100% ${under}`]),
    ...(start ? [`${long} ${under}`, `${long} 100%`] : [`0px ${under}`]),
  ].join(', ')})`
}

/** The same outline in pixels, for a file. The line itself is from 0 to `thick`, and the heads reach outside that. */
export function points(long: number, thick: number, start: boolean, end: boolean): { x: number; y: number }[] {
  const { w, h } = head(thick), room = Math.min(w, start && end ? long / 2 : long), back = long - room
  const middle = thick / 2, top = middle - h / 2, bottom = middle + h / 2, at = (x: number, y: number) => ({ x, y })
  return [
    ...(start ? [at(0, middle), at(room, top), at(room, 0)] : [at(0, 0)]),
    ...(end ? [at(back, 0), at(back, top), at(long, middle), at(back, bottom), at(back, thick)] : [at(long, 0), at(long, thick)]),
    ...(start ? [at(room, thick), at(room, bottom)] : [at(0, thick)]),
  ]
}
