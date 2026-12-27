const HELD = {
  close: 'Not closed, because something could not be saved. Close again to leave without it.',
  page: 'This page stays open, because something could not be saved. Choose the other one again to leave without it.',
}

/**
 * Knows whether closing, or opening another page, would lose something that could not be saved. The first try is held back,
 * so that the user hears of it, once for each of the two. The second goes through, because a full disk must not keep Magenta open.
 */
export function unsaved() {
  let why = '', lost = false
  /** What the user was trying to do when they were told. */
  let told: keyof typeof HELD | null = null
  return {
    /** Runs a save, and remembers whether it was refused. */
    async save<T>(action: () => Promise<T>): Promise<T> {
      try {
        const answer = await action()
        told = null
        return answer
      } catch (e) {
        why = String(e)
        lost = true
        throw e
      }
    },
    /** Call it before the last saves are asked for. `refused` says that a field still holds a value refused earlier. */
    closing(refused: boolean) { lost = refused },
    /** Call it after those saves. Says why not to leave yet, or null to go on. */
    objection(leaving: keyof typeof HELD): string | null {
      const hold = lost && told !== leaving
      told = hold ? leaving : null
      return hold ? `${HELD[leaving]} ${why}` : null
    },
  }
}
