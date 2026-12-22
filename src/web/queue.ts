/** Makes a function that runs actions one at a time, in the order they were asked for. A failed one does not stop the rest. */
export function queue() {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(action: () => Promise<T>): Promise<T> => {
    const result = last.then(action)
    last = result.catch(() => {})
    return result
  }
}
