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
