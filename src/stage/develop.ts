import * as THREE from 'three'
import { IRON_FLOOD, createLutTexture, LUT_NAMES, type LutName } from './luts'

/** Turns the counts buffer into the visible picture. */
const vertex = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const blurFragment = /* glsl */ `
precision highp float;
// Samplers default to low precision, which bands on phone GPUs.
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  float sum = texture(uFrom, vUv).r * 0.2270270;
  sum += (texture(uFrom, vUv + uStep * 1.3846154).r + texture(uFrom, vUv - uStep * 1.3846154).r) * 0.3162162;
  sum += (texture(uFrom, vUv + uStep * 3.2307692).r + texture(uFrom, vUv - uStep * 3.2307692).r) * 0.0702703;
  outColor = vec4(sum, 0.0, 0.0, 1.0);
}`

const developFragment = /* glsl */ `
precision highp float;
// Samplers default to low precision, which bands on phone GPUs.
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uCounts, uScatter, uLuts;
uniform vec2 uSize;
uniform float uTime, uPixel, uHalo, uLutA, uLutB, uEdge, uFlood, uSpot, uExpose, uDissolve;
uniform vec2 uSpotAt;
out vec4 outColor;

float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 lut(float v, float row) {
  return texture(uLuts, vec2((clamp(v, 0.0, 1.0) * 255.0 + 0.5) / 256.0, (row + 0.5) / ${LUT_NAMES.length.toFixed(1)})).rgb;
}

void main() {
  vec4 c = texture(uCounts, vUv);
  float scatter = texture(uScatter, vUv).r;
  vec2 px = vUv * uSize;
  float aspect = uSize.x / uSize.y;
  float toSpot = length((vUv - uSpotAt) * vec2(aspect, 1.0));

  float counts = c.r + scatter * uHalo + uSpot * (1.6 * exp(-toSpot * toSpot * 900.0) + 0.42 * exp(-toSpot * 9.0));
  float v = 1.0 - exp(-max(counts + c.g + c.a, 0.0) * uExpose);

  float grain = hash(vec3(floor(px / uPixel), floor(uTime * 14.0))) - 0.5;
  v += grain * (0.018 + 0.05 * v * (1.0 - v));

  // Between scenes the picture changes colour map event by event along the edge.
  float speck = hash(vec3(floor(px / (uPixel * 2.0)), 3.0));
  float fromTop = 1.0 - vUv.y;
  float below = step(speck, smoothstep(uEdge - 0.05, uEdge + 0.05, fromTop));
  if (uDissolve >= 0.0) below = step(speck, uDissolve * 1.001 - 0.0005);

  // Overexposure spreading from the source until it saturates the frame.
  float exposed = 0.0;
  if (uFlood > 0.0) {
    exposed = smoothstep(uFlood * 1.5 + 0.12 * min(uFlood * 8.0, 1.0), uFlood, toSpot);
    v = mix(v, ${IRON_FLOOD.toFixed(3)}, exposed * step(uFlood, toSpot));
    below = step(toSpot, uFlood);
  }
  outColor = vec4(mix(lut(v, uLutA), lut(v, uLutB), below), 1.0);
}`

export function createDeveloper(renderer: THREE.WebGLRenderer, samples: number) {
  const half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false } as const
  const counts = new THREE.WebGLRenderTarget(4, 4, { ...half, samples })
  const scatterA = new THREE.WebGLRenderTarget(4, 4, half)
  const scatterB = new THREE.WebGLRenderTarget(4, 4, half)

  const raw = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: vertex, fragmentShader, uniforms, depthTest: false, depthWrite: false,
    })
  const blur = raw(blurFragment, { uFrom: { value: null }, uStep: { value: new THREE.Vector2() } })
  const uniforms = {
    uCounts: { value: counts.texture },
    uScatter: { value: scatterA.texture },
    uLuts: { value: createLutTexture() },
    uSize: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uPixel: { value: 1 },
    uHalo: { value: 0.35 },
    uLutA: { value: 0 },
    uLutB: { value: 0 },
    uEdge: { value: 9 },
    uFlood: { value: 0 },
    uSpot: { value: 0 },
    /** Overall exposure, and the colour map cross-dissolve (negative when unused). */
    uExpose: { value: 1 },
    uDissolve: { value: -1 },
    uSpotAt: { value: new THREE.Vector2(0.5, 0.5) },
  }
  const develop = raw(developFragment, uniforms)

  const triangle = new THREE.BufferGeometry()
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>(triangle, develop)
  quad.frustumCulled = false
  const quadScene = new THREE.Scene().add(quad)
  const quadCamera = new THREE.Camera()

  const pass = (material: THREE.RawShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
    quad.material = material
    renderer.setRenderTarget(target)
    renderer.render(quadScene, quadCamera)
  }

  return {
    uniforms,
    setSize(width: number, height: number, pixel: number) {
      counts.setSize(width, height)
      const w = Math.max(1, Math.round(width / 4))
      const h = Math.max(1, Math.round(height / 4))
      scatterA.setSize(w, h)
      scatterB.setSize(w, h)
      uniforms.uSize.value.set(width, height)
      uniforms.uPixel.value = pixel
    },
    setSamples(samples: number) {
      if (counts.samples === samples) return
      counts.samples = samples
      counts.dispose()
    },
    setLuts(a: LutName, b: LutName) {
      uniforms.uLutA.value = LUT_NAMES.indexOf(a)
      uniforms.uLutB.value = LUT_NAMES.indexOf(b)
    },
    render(scene: THREE.Scene, camera: THREE.Camera) {
      renderer.setRenderTarget(counts)
      renderer.clear()
      renderer.render(scene, camera)
      const step = blur.uniforms.uStep.value as THREE.Vector2
      blur.uniforms.uFrom.value = counts.texture
      pass(blur, scatterB)
      for (const spread of [1, 2.2]) {
        blur.uniforms.uFrom.value = scatterB.texture
        step.set(spread / scatterA.width, 0)
        pass(blur, scatterA)
        blur.uniforms.uFrom.value = scatterA.texture
        step.set(0, spread / scatterA.height)
        pass(blur, scatterB)
      }
      uniforms.uScatter.value = scatterB.texture
      step.set(0, 0)
      pass(develop, null)
    },
  }
}
