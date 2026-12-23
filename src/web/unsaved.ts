/**
 * Knows whether closing would lose something that could not be saved. The first try to close is held back,
 * so that the user hears of it. The second goes through, because a full disk must not keep Magenta open.
 */
export function unsaved() {
  let why = '', lost = false, told = false
  return {
    /** Runs a save, and remembers whether it was refused. */
    async save<T>(action: () => Promise<T>): Promise<T> {
      try {
        const answer = await action()
        told = false
        return answer
      } catch (e) {
        why = String(e)
        lost = true
        throw e
      }
    },
    /** Call it before the last saves are asked for. `refused` says that a field still holds a value refused earlier. */
    closing(refused: boolean) { lost = refused },
    /** Call it after those saves. Says why not to close yet, or null to go on. */
    objection(): string | null {
      const hold = lost && !told
      told = hold
      return hold ? `Not closed, because something could not be saved. Close again to leave without it. ${why}` : null
    },
  }
}
