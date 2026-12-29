/** Makes a function that runs actions one at a time, in the order they were asked for. A failed one does not stop the rest. */
export function queue() {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(action: () => Promise<T>): Promise<T> => {
    const result = last.then(action)
    last = result.catch(() => {})
    return result
  }
}

/** Makes a function that runs an action. When it is asked for again while that runs, it runs once more after it, and all who asked wait for that. */
export function merged<T>(action: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null, next: Promise<T> | null = null
  const run = () => running = action().finally(() => { running = null })
  return () => {
    if (next) return next
    if (!running) return run()
    return next = running.then(() => {}, () => {}).then(() => { next = null; return run() })
  }
}
