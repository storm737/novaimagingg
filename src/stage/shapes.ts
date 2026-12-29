import { fillPhantom } from './phantomShape'
import { createRandom } from './random'
import { fillSkeleton } from './skeleton'

export interface Shapes {
  body: Float32Array<ArrayBuffer>
  phantom: Float32Array<ArrayBuffer>
}

export function buildShapes(count: number): Shapes {
  const body = new Float32Array(count * 4)
  const phantom = new Float32Array(count * 4)
  fillSkeleton(body, createRandom(175))
  fillPhantom(phantom, createRandom(1840))
  return { body, phantom }
}

/** Off the main thread, so the page stays responsive while the clouds are computed. */
export function requestShapes(count: number): Promise<Shapes> {
  return new Promise((resolve) => {
    try {
      const worker = new Worker(new URL('./shapes.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<Shapes>) => {
        resolve(e.data)
        worker.terminate()
      }
      worker.onerror = () => {
        worker.terminate()
        resolve(buildShapes(count))
      }
      worker.postMessage(count)
    } catch {
      resolve(buildShapes(count))
    }
  })
}
