/**
 * Saves values that are changed one property at a time, but only as a whole, such as a text style. A change can follow
 * before the last one is on screen. It has that one in it, so that the old value does not come back.
 */
export function whole() {
  const waiting: { name: string; key: string; value: unknown }[] = []
  /** `shown` is the value on screen. `save` answers once its change is on screen, or with false if it was refused. */
  return async (name: string, shown: object, key: string, value: unknown, save: (value: object) => Promise<boolean>) => {
    const mine = { name, key, value }
    waiting.push(mine)
    try {
      return await save({ ...shown, ...Object.fromEntries(waiting.filter((one) => one.name === name).map((one) => [one.key, one.value])) })
    } finally {
      waiting.splice(waiting.indexOf(mine), 1)
    }
  }
}
