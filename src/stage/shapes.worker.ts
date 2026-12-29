import { buildShapes } from './shapes'

self.onmessage = (e: MessageEvent<number>) => {
  const shapes = buildShapes(e.data)
  self.postMessage(shapes, { transfer: [shapes.body.buffer, shapes.phantom.buffer] })
}
