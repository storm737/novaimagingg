import { sampleBrain } from './brainField'

/** Samples the cloud off the main thread so the page never stalls on load. */
self.onmessage = (event: MessageEvent<{ count: number }>) => {
  const cloud = sampleBrain(event.data.count)
  const transfer = [cloud.positions, cloud.scatter, cloud.seeds, cloud.surface, cloud.ridge].map((a) => a.buffer)
  ;(self as unknown as Worker).postMessage(cloud, transfer)
}
