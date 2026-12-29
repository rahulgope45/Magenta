import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Gradient } from './generated/Gradient.ts'
import type { Linear } from './generated/Linear.ts'
import type { Node } from './node.ts'
import { add, aim, angled, area, axis, css, drop, ends, even, line, pointed, shift, turnInto } from './gradient.ts'

const tokens = { brand: '#D6006C' }
const stops = [{ at: 0, color: '$brand' }, { at: 1, color: '#FFFFFF00' }]
const linear: Gradient = { type: 'linear', angle: 90, stops }
const radial: Gradient = { type: 'radial', x: 0.25, y: 0.5, radius: 0.75, stops }

test('a fill is CSS, without the names of tokens', () => {
  assert.equal(css(tokens, '$brand'), '#D6006C')
  assert.equal(css(tokens, linear), 'linear-gradient(90deg, #D6006C 0%, #FFFFFF00 100%)')
  assert.equal(css(tokens, radial), 'radial-gradient(75% 75% at 25% 50%, #D6006C 0%, #FFFFFF00 100%)')
  assert.equal(css(tokens, undefined), undefined)
})

const round = (points: number[][]) => points.map((point) => point.map((n) => Math.round(n * 100) / 100 + 0))
test('a gradient in a vector runs along the same line as in CSS', () => {
  assert.deepEqual(round(line(180, 100, 50)), [[50, 0], [50, 50]])
  assert.deepEqual(round(line(90, 100, 50)), [[0, 25], [100, 25]])
  assert.deepEqual(round(line(0, 100, 50)), [[50, 50], [50, 0]])
  // From corner to corner in a square, and further than the box in others.
  assert.deepEqual(round(line(135, 100, 100)), [[0, 0], [100, 100]])
})

test('a color becomes a gradient that starts with it, and can be seen', () => {
  for (const color of ['$brand', '#3366CC', '#FFFFFF', '#000000', '#808080']) {
    const made = turnInto(tokens, color, 'linear') as Gradient
    assert.equal(made.type, 'linear')
    assert.equal(made.stops[0]!.color, color)
    assert.notEqual(css(tokens, made.stops[1]!.color), css(tokens, color))
  }
  assert.equal((turnInto(tokens, undefined, 'radial') as Gradient).stops.length, 2)
})
test('its transparency stays', () => {
  assert.match(String((turnInto(tokens, '#3366CC80', 'linear') as Gradient).stops[1]!.color), /^#.{6}80$/)
})
test('another type keeps the stops, and a color is the first of them', () => {
  assert.deepEqual(turnInto(tokens, linear, 'radial'), { type: 'radial', x: 0.5, y: 0.5, radius: 0.5, stops })
  assert.deepEqual(turnInto(tokens, radial, 'linear'), { type: 'linear', angle: 180, stops })
  assert.equal(turnInto(tokens, linear, 'color'), '$brand')
  assert.equal(turnInto(tokens, linear, 'linear'), linear)
})

test('a new stop has the color that was there', () => {
  const [made, place] = add(tokens, [{ at: 0, color: '#000000' }, { at: 0.5, color: '#FF0000' }, { at: 1, color: '#FFFFFF00' }], 0.25)
  assert.deepEqual([made[1], place, made.length], [{ at: 0.25, color: '#800000' }, 1, 4])
  assert.deepEqual(add(tokens, [{ at: 0.4, color: '$brand' }, { at: 1, color: '#FFFFFF' }], 0.1)[0][0], { at: 0.1, color: '#D6006C' })
  assert.deepEqual(add(tokens, [{ at: 0, color: '#FFFFFF' }, { at: 0.6, color: '$brand' }], 0.9)[0][2], { at: 0.9, color: '#D6006C' })
})
test('there are never more than eight stops, or fewer than two', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ at: i / 7, color: '#000000' }))
  assert.equal(add(tokens, many, 0.5)[0], many)
  assert.equal(drop(stops, 0), stops)
  assert.equal(drop(many, 3).length, 7)
})
test('a stop stays between the ones next to it', () => {
  const three = [{ at: 0.1, color: '#000000' }, { at: 0.5, color: '#FF0000' }, { at: 0.8, color: '#FFFFFF' }]
  const at = (i: number, to: number) => shift(three, i, to)[i]!.at
  assert.deepEqual([at(1, 0.3), at(1, 0), at(1, 1), at(0, -1), at(2, 2)], [0.3, 0.1, 0.8, 0, 1])
  assert.equal(at(1, 0.333333), 0.333)
})

const two = (angle: number, from = 0, to = 1): Gradient => ({ type: 'linear', angle, stops: [{ at: from, color: '#000000' }, { at: to, color: '#FFFFFF' }] })
test('the ends are where the first and last color are', () => {
  assert.deepEqual(round(ends(two(180), 100, 50)), [[50, 0], [50, 50]])
  assert.deepEqual(round(ends(two(90, 0.25, 0.75), 100, 50)), [[25, 25], [75, 25]])
  assert.deepEqual(round(ends(radial, 200, 100)), [[50, 50], [200, 50]])
})
test('an end goes to the pointer, and the other one stays', () => {
  const box = [100, 100] as const
  for (const [end, to] of [[1, [100, 50]], [1, [80, 90]], [0, [10, 20]]] as const) {
    const before = ends(two(180), ...box), after = ends(aim(two(180), end, to, ...box), ...box)
    // The colors are the same on a line across, so only how far along they are counts.
    const [a, b] = after, long = Math.hypot(b[0] - a[0], b[1] - a[1]), along = [(b[0] - a[0]) / long, (b[1] - a[1]) / long] as const
    const off = (p: readonly number[], q: readonly number[]) => Math.abs((p[0]! - q[0]!) * along[0] + (p[1]! - q[1]!) * along[1])
    assert.ok(off(after[end], to) < 1 && off(after[1 - end]!, before[1 - end]!) < 1, `${end} to ${to}: ${after}`)
  }
})
test('the angle is whole, and comes to a stop at straight and diagonal lines', () => {
  const angle = (to: [number, number]) => (aim(two(180), 1, to, 100, 100) as { angle: number }).angle
  assert.deepEqual([angle([52, 100]), angle([48, 100]), angle([100, 51]), angle([20, 100])], [180, 180, 135, 197])
})
test('the colors in between keep their share', () => {
  const three: Gradient = { type: 'linear', angle: 180, stops: [{ at: 0, color: '#000000' }, { at: 0.25, color: '#FF0000' }, { at: 1, color: '#FFFFFF' }] }
  assert.deepEqual(aim(three, 1, [50, 40], 100, 100).stops.map(({ at }) => at), [0, 0.1, 0.4])
})
test('an end stays in reach, and not on top of the other', () => {
  assert.deepEqual(aim(two(180), 1, [50, 900], 100, 100), two(180))
  assert.deepEqual(aim(two(180), 1, [50, 0], 100, 100), two(180))
})
test('a round gradient has a middle and an edge to drag', () => {
  assert.deepEqual(aim(radial, 0, [100, 25], 200, 100), { ...radial, x: 0.5, y: 0.25 })
  assert.deepEqual(aim(radial, 1, [150, 80], 200, 100), { ...radial, radius: 0.5 })
  assert.deepEqual(aim(radial, 1, [50, 50], 200, 100), { ...radial, radius: 0.01 })
})

test('a gradient with room around it looks the same in the box', () => {
  assert.equal(css(tokens, { ...linear, angle: 90 }, '1em'), 'linear-gradient(90deg, #D6006C calc(1em + 0 * (100% - 2em)), #FFFFFF00 calc(1em + 1 * (100% - 2em)))')
  assert.match(css(tokens, { ...linear, angle: 45 }, '1em')!, /#D6006C calc\(1\.4142em \+ 0 \* \(100% - 2\.8284em\)\)/)
  assert.equal(css(tokens, radial, '1em'),
    'radial-gradient(calc(0.75 * (100% - 2em)) calc(0.75 * (100% - 2em)) at calc(1em + 0.25 * (100% - 2em)) calc(1em + 0.5 * (100% - 2em)), #D6006C 0%, #FFFFFF00 100%)')
})
test('a vector mixes colors as CSS does', () => {
  const stop = (at: number, color: string) => ({ at, color })
  // Equally clear colors need nothing in between.
  assert.deepEqual(even(tokens, [stop(0, '$brand'), stop(1, '#FFFFFF')]), [stop(0, '#D6006C'), stop(1, '#FFFFFF')])
  // A clear end has no color of its own, on either side.
  assert.deepEqual(even(tokens, [stop(0, '#FFFFFF'), stop(0.5, '#00000000'), stop(1, '$brand')]),
    [stop(0, '#FFFFFF'), stop(0.5, '#FFFFFF00'), stop(0.5, '#D6006C00'), stop(1, '#D6006C')])
  const mixed = even(tokens, [stop(0, '#FF0000'), stop(1, '#0000FF80')]), middle = mixed.find(({ at }) => at === 0.5)!
  assert.deepEqual([mixed.length, middle.color], [9, '#AA0055C0'])
})
test('a color that was refused does not stop the panel', () => {
  assert.equal(css(tokens, null as unknown as undefined), undefined)
  assert.equal(add(tokens, [{ at: 0, color: '#f' }, { at: 1, color: '#FFFFFF' }], 0.5)[0].length, 3)
})

const across: Gradient = { type: 'linear', from: [0.25, 0], to: [0.75, 1], stops: [{ at: 0.2, color: '#000000' }, { at: 0.5, color: '#FF0000' }, { at: 0.8, color: '#FFFFFF' }] }
test('a gradient from point to point runs along that line, whatever shape the box has', () => {
  assert.deepEqual(axis(across as Linear, 200, 100), [[50, 0], [150, 100]])
  assert.deepEqual(axis({ angle: 90, stops }, 200, 100), line(90, 200, 100))
  assert.deepEqual(round(ends(across, 200, 100)), [[70, 20], [130, 80]])
})
test('its CSS works with the size that the window writes on the layer', () => {
  /** What a browser makes of it: the angle, and where each color is along the line through the middle. */
  const read = (text: string, w: number, h: number) => {
    const run = (code: string) => new Function('atan2', 'sin', 'cos', 'hypot', `return ${code.replaceAll('var(--w)', `${w}`).replaceAll('var(--h)', `${h}`)}`)(Math.atan2, Math.sin, Math.cos, Math.hypot) as number
    const [, angle, rest] = /^linear-gradient\((atan2\(.*?\)), (#.*)\)$/.exec(text)!
    return { angle: run(angle!), at: [...rest!.matchAll(/#\w+ calc\(50% \+ (.*?)\)(?=, #|$)/g)].map(([, code]) => run(code!)) }
  }
  for (const [w, h] of [[200, 100], [80, 300]] as const) for (const room of [undefined, '1em'] as const) {
    const { angle, at } = read(css(tokens, across, room)!, w, h), found = at.map((far) => [w / 2 + Math.sin(angle) * far, h / 2 - Math.cos(angle) * far])
    // The middle of the box need not be on the line, but a color is the same straight across from it.
    const [[x1, y1], [x2, y2]] = axis(across as Linear, w, h), long = Math.hypot(x2 - x1, y2 - y1), along = (p: number[]) => ((p[0]! - x1) * (x2 - x1) + (p[1]! - y1) * (y2 - y1)) / long ** 2
    assert.deepEqual(found.map((p) => Math.round(along(p) * 1000) / 1000), [0.2, 0.5, 0.8], `${w} x ${h}`)
  }
})
test('an end that is dragged goes exactly there, also outside the box, and the stops stay', () => {
  const box = [200, 100] as const
  for (const [end, to] of [[1, [190, 60]], [0, [-40, 30]]] as const) {
    const before = ends(across, ...box), made = aim(across, end, to, ...box), after = ends(made, ...box)
    assert.ok(Math.hypot(after[end][0] - to[0], after[end][1] - to[1]) < 1, `${after[end]}`)
    assert.ok(Math.hypot(after[1 - end]![0] - before[1 - end]![0], after[1 - end]![1] - before[1 - end]![1]) < 1)
    assert.deepEqual(made.stops, across.stops)
  }
  assert.equal(aim(across, 1, [70.2, 20.2], ...box), across, 'not on top of the other')
  const level = ends(aim(across, 1, [160, 21], ...box), ...box)
  assert.ok(Math.abs(level[1][1] - level[0][1]) < 0.2, 'nearly level becomes level')
})
test('an angle becomes two points that look the same, and back', () => {
  const box = [200, 100] as const, slanted: Gradient = { ...two(60, 0.1, 0.9) }
  const points = pointed(slanted, ...box)
  assert.ok(!('angle' in points) && points.stops === slanted.stops)
  assert.ok(ends(points, ...box).flat().every((n, i) => Math.abs(n - ends(slanted, ...box).flat()[i]!) < 0.3))
  const back = angled(points, ...box) as { angle: number; from?: unknown }
  assert.deepEqual([back.angle, 'from' in back, 'to' in back], [60, false, false])
  assert.deepEqual((back as Gradient).stops.map(({ at }) => Math.round(at * 100) / 100), [0.1, 0.9])
})
test('changing to points and back keeps the angle, also one that is nearly straight', () => {
  for (const angle of [47, 2, 134, 359, 90]) for (const [w, h] of [[200, 100], [37, 410], [1440, 900]] as const) {
    const back = angled(pointed(two(angle), w, h), w, h) as { angle: number }
    assert.ok(Math.abs(back.angle - angle) <= 0.1, `${angle} became ${back.angle} in ${w} x ${h}`)
  }
})
test('changing to points and back keeps every color in its place, also a hard edge', () => {
  const places = (...at: number[]): Gradient => ({ type: 'linear', angle: 60, stops: at.map((at) => ({ at, color: '#000000' })) })
  for (const at of [[0.5, 0.5], [0, 0], [1, 1], [0.2, 0.2, 0.2], [0.1, 0.4, 0.4, 0.9]]) {
    assert.deepEqual(angled(pointed(places(...at), 200, 100), 200, 100).stops.map(({ at }) => at), at)
  }
  // The part outside the box is cut off, and the colors within stay.
  const long: Gradient = { type: 'linear', from: [-0.5, 0], to: [1.5, 0], stops: places(0, 0.5, 0.75, 1).stops }
  assert.deepEqual(angled(long, 200, 100), { type: 'linear', angle: 90, stops: places(0, 0.5, 1, 1).stops })
})
test('ends are never saved in the same place', () => {
  const wide: Gradient = { ...across, from: [0.5, 0.5], to: [1, 0.5], stops: two(0).stops } as Gradient
  for (const far of [1, 1.5, 3, 40]) {
    const made = aim(wide, 1, [20_000 + far, 500], 40_000, 1000) as { from: number[]; to: number[] }
    assert.notDeepEqual(made.from, made.to, `${far} px`)
  }
})
test('a hard edge between two points has its ends apart, and they follow the pointer', () => {
  const edge: Gradient = { type: 'linear', from: [0, 0], to: [1, 0], stops: [{ at: 0.5, color: '#000000' }, { at: 0.5, color: '#FFFFFF' }] }
  assert.deepEqual(ends(edge, 200, 100), [[0, 0], [200, 0]])
  const made = aim(edge, 1, [150, 60], 200, 100)
  assert.deepEqual(round(ends(made, 200, 100)), [[0, 0], [150, 60]])
  assert.deepEqual(made.stops, edge.stops)
})
test('the gradient of an arrow belongs to a box as high as its head', () => {
  const arrow = (more: object) => ({ type: 'line', strokeWidth: '$thin', start: 'none', end: 'arrow', ...more }) as unknown as Node, box = { x: 10, y: 20, w: 300, h: 4 }
  // At 200%: 2 px thick, and the head is 10 px high.
  assert.deepEqual(area(arrow({}), box, { thin: 2 }), { x: 10, y: 12, w: 300, h: 20 })
  assert.deepEqual(area(arrow({ end: 'none' }), box, { thin: 2 }), box)
  assert.deepEqual(area(arrow({}), { ...box, h: 0 }, { thin: 0 }), { ...box, h: 0 })
})
