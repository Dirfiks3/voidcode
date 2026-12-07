type Pending = (html: string | undefined) => void
type Response = { id: number; html: string }

let worker: Worker | undefined
let nextID = 0
const pending = new Map<number, Pending>()

// A crashed worker cannot answer, so settle every caller and let the next request spawn a fresh one.
function stop() {
  worker?.terminate()
  worker = undefined

  for (const resolve of pending.values()) resolve(undefined)

  pending.clear()
}

function getWorker() {
  if (worker) return worker

  const created = new Worker(new URL("./highlight.worker.ts", import.meta.url), { type: "module" })

  created.onmessage = (event: MessageEvent<Response>) => {
    const resolve = pending.get(event.data.id)

    if (!resolve) return

    pending.delete(event.data.id)
    resolve(event.data.html)
  }
  created.onerror = stop
  created.onmessageerror = stop

  worker = created

  return created
}

/** Highlights a file off the main thread. Resolves `undefined` when the worker is unavailable. */
export function highlightInWorker(code: string, path: string) {
  return new Promise<string | undefined>((resolve) => {
    const id = ++nextID
    pending.set(id, resolve)

    try {
      getWorker().postMessage({ id, code, path })
    } catch {
      pending.delete(id)
      stop()
      resolve(undefined)
    }
  })
}
