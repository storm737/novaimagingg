import * as THREE from 'three'
import { DETECTOR_SIZE, MASK_CELLS, MASK_SIZE } from './camera'
import { PHANTOM } from './phantomShape'
import { createRandom, type Random } from './random'
import type { Shapes } from './shapes'
import { ADDITIVE } from './xray'

/** What a cloud of events can be. The numbers are read by the shader. */
export const KIND = { word: 0, body: 1, photons: 2, phantom: 3 } as const
export type Kind = keyof typeof KIND

export const TEX_WIDTH = 512

/** The wordmark, sampled from the real font. Width is 1; negative glow marks stray events. */
function fillWord(out: Float32Array, r: Random) {
  const canvas = document.createElement('canvas')
  canvas.width = 1600
  canvas.height = 520
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.font = '400 400px "Special Gothic Expanded One"'
  const box = ctx.measureText('NOVA')
  const width = box.actualBoundingBoxLeft + box.actualBoundingBoxRight
  const height = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent
  const fit = (canvas.width - 8) / width
  ctx.setTransform(fit, 0, 0, fit, 4, 4)
  ctx.fillText('NOVA', box.actualBoundingBoxLeft, box.actualBoundingBoxAscent)
  const rows = Math.min(Math.ceil(height * fit) + 8, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, rows).data
  const inside: number[] = []
  for (let i = 0; i < canvas.width * rows; i++) if (pixels[i * 4 + 3] > 127) inside.push(i)

  for (let i = 0; i < out.length; i += 4) {
    if (r.next() < 0.1) {
      out.set([r.range(-1, 1), r.range(-1, 1), 0, -1], i)
      continue
    }
    const p = inside[Math.floor(r.next() * inside.length)]
    out[i] = ((p % canvas.width) + r.next()) / canvas.width - 0.5
    out[i + 1] = (rows / 2 - Math.floor(p / canvas.width) - r.next()) / canvas.width
    out[i + 2] = r.gauss() * 0.006
    out[i + 3] = 1
  }
}

const vertex = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec4 position; // four random numbers per event
uniform mat4 viewMatrix, projectionMatrix;
uniform sampler2D uShapeA, uShapeB, uMask;
uniform int uKindA, uKindB;
uniform mat4 uMatA, uMatB;
uniform float uMix, uChaos, uTime, uCount, uPixel, uSizeA, uSizeB, uGainA, uGainB;
uniform float uFill, uCollapse, uMaskZ, uDetectorZ;
uniform vec3 uSource;
uniform vec2 uView, uPointer;
uniform float uPush;
out float vGlow;

/** A hit flares up fast and fades; the short attack keeps it from popping. */
float flare(float beat, float decay) {
  float f = fract(beat);
  return exp(-decay * f) * smoothstep(0.0, 0.025, f);
}

vec2 hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}

vec4 word(vec4 s, mat4 m) {
  float beat = uTime * 0.16 + position.z * 7.0;
  float flash = flare(beat, 6.0);
  float settled = smoothstep(1.0, 0.9, fract(beat));
  if (s.w > 0.0) return vec4((m * vec4(s.xyz, 1.0)).xyz, 0.62 + flash * 1.5);
  // Stray events land somewhere new on every beat; half of them gather at the pointer.
  vec2 h = hash2(position.xy * 811.0 + floor(beat));
  vec2 at = s.xy * uView * 1.05 + (h - 0.5) * 0.6;
  if (position.x < 0.5) {
    float a = h.x * 6.2832;
    at = uPointer + vec2(cos(a), sin(a)) * 1.15 * h.y * sqrt(h.y);
  }
  return vec4(at, 0.0, (0.15 * smoothstep(0.0, 0.025, fract(beat)) + flash * 2.4) * settled);
}

vec4 photons(mat4 m) {
  if (position.w > 0.34) {
    // Gamma rays leave in every direction. Most never meet the camera.
    float c = position.x * 2.0 - 1.0;
    float a = position.y * 6.2832;
    float d = fract(uTime * 0.2 + position.z);
    vec3 dir = vec3(sqrt(1.0 - c * c) * vec2(cos(a), sin(a)), c);
    return vec4((m * vec4(uSource + dir * d * 3.4, 1.0)).xyz, 0.75 * pow(1.0 - d, 1.6) * smoothstep(0.0, 0.22, d));
  }
  float phase = fract(uTime * 0.17 + position.z);
  vec2 at = (position.xy - 0.5) * ${MASK_SIZE.toFixed(3)};
  float open = texelFetch(uMask, ivec2(position.xy * ${MASK_CELLS.toFixed(1)}), 0).r;
  vec3 ray = vec3(at, uMaskZ) - uSource;
  float reach = (uDetectorZ - uSource.z) / (uMaskZ - uSource.z);
  float k = min(phase * 1.7, 1.0) * reach;
  // Dim in flight, bright on arrival: only a detected ray becomes a count.
  float glow = smoothstep(0.0, 0.04, phase) * smoothstep(1.0, 0.75, phase) * mix(0.42, 1.3, step(0.588, phase));
  if (open < 0.5 && k > 1.0) {
    glow *= exp(-(k - 1.0) * 9.0);
    k = 1.0;
  }
  vec3 p = uSource + ray * k;
  float missed = step(${(DETECTOR_SIZE / 2).toFixed(3)}, max(abs(p.x), abs(p.y))) * step(reach - 0.001, k);
  return vec4((m * vec4(p, 1.0)).xyz, glow * (1.0 - missed));
}

vec4 phantom(vec4 s, mat4 m) {
  float inRods = step(1.5, s.w);
  float level = mix(${(-PHANTOM.height / 2).toFixed(3)}, ${(PHANTOM.height / 2).toFixed(3)}, uFill);
  float wet = smoothstep(level + 0.02, level - 0.02, s.y + 0.02 * sin(s.x * 7.0 + uTime * 2.0) * (1.0 - uFill));
  // Rods run straight up, so pressing their section flat turns it into the image.
  s.y = mix(s.y, ${(PHANTOM.rodTop / 2 - PHANTOM.height / 2).toFixed(3)}, uCollapse * inRods);
  float glow = wet * mix(1.0 - uCollapse, 1.0, inRods);
  glow *= 0.75 + 0.9 * flare(uTime * 0.14 + position.z * 5.0, 5.0);
  return vec4((m * vec4(s.xyz, 1.0)).xyz, glow);
}

vec4 body(vec4 s, mat4 m) {
  float flash = flare(uTime * 0.13 + position.z * 5.0, 6.0);
  return vec4((m * vec4(s.xyz, 1.0)).xyz, s.w * (0.65 + flash * 1.3));
}

vec4 shape(int kind, vec4 s, mat4 m) {
  if (kind == ${KIND.word}) return word(s, m);
  if (kind == ${KIND.body}) return body(s, m);
  if (kind == ${KIND.photons}) return photons(m);
  return phantom(s, m);
}

void main() {
  ivec2 id = ivec2(gl_VertexID % ${TEX_WIDTH}, gl_VertexID / ${TEX_WIDTH});
  vec4 a = shape(uKindA, texelFetch(uShapeA, id, 0), uMatA);
  vec4 b = shape(uKindB, texelFetch(uShapeB, id, 0), uMatB);

  // Each event leaves at its own moment.
  float t = clamp(uMix * 1.7 - position.y * 0.7, 0.0, 1.0);
  t = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  vec3 p = mix(a.xyz, b.xyz, t);
  float loose = sin(t * 3.14159);
  vec3 q = p * 0.85 + position.xyz * 2.2;
  p += loose * uChaos * vec3(
    sin(q.y * 1.9 + uTime * 0.5) + sin(q.z * 3.1),
    sin(q.z * 1.7 - uTime * 0.4) + sin(q.x * 2.7),
    sin(q.x * 2.1 + uTime * 0.3) + sin(q.y * 2.3)) * 0.42;

  vec2 away = p.xy - uPointer;
  float r2 = dot(away, away);
  p.xy += away / (sqrt(r2) + 0.02) * exp(-r2 / 0.22) * uPush;

  vec4 view = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  float depth = 10.0 / max(-view.z, 0.5);
  gl_PointSize = clamp(mix(uSizeA, uSizeB, t) * uPixel * depth, 1.0, 24.0 * uPixel);
  vGlow = mix(a.w * uGainA, b.w * uGainB, t) * step(position.w, uCount) * (1.0 - loose * 0.45);
}`

const fragment = /* glsl */ `
precision highp float;
in float vGlow;
out vec4 outCounts;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  outCounts = vec4(vGlow * smoothstep(0.25, 0.05, dot(d, d)), 0.0, 0.0, 0.0);
}`

export function createEvents(rows: number, computed: Shapes, mask: THREE.Texture, source: THREE.Vector3) {
  const count = TEX_WIDTH * rows
  const r = createRandom(20261225)

  const upload = (data: Float32Array<ArrayBuffer>) => {
    const texture = new THREE.DataTexture(data, TEX_WIDTH, rows, THREE.RGBAFormat, THREE.FloatType)
    texture.needsUpdate = true
    return texture
  }
  const letters = new Float32Array(count * 4)
  fillWord(letters, r)
  const word = upload(letters)
  const shapes: Record<Kind, THREE.Texture> = {
    word,
    body: upload(computed.body),
    phantom: upload(computed.phantom),
    photons: word, // computed in the shader, texture unused
  }

  const random = new Float32Array(count * 4)
  for (let i = 0; i < random.length; i++) random[i] = r.next()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(random, 4))

  const uniforms = {
    uShapeA: { value: word as THREE.Texture },
    uShapeB: { value: word as THREE.Texture },
    uMask: { value: mask },
    uKindA: { value: 0 },
    uKindB: { value: 0 },
    uMatA: { value: new THREE.Matrix4() },
    uMatB: { value: new THREE.Matrix4() },
    uMix: { value: 0 },
    uChaos: { value: 1 },
    uTime: { value: 0 },
    uCount: { value: 0 },
    uPixel: { value: 1 },
    uSizeA: { value: 2 },
    uSizeB: { value: 2 },
    uGainA: { value: 1 },
    uGainB: { value: 1 },
    uFill: { value: 0 },
    uCollapse: { value: 0 },
    uMaskZ: { value: 1 },
    uDetectorZ: { value: 0 },
    uSource: { value: source },
    uView: { value: new THREE.Vector2(1, 1) },
    uPointer: { value: new THREE.Vector2(99, 99) },
    uPush: { value: 0 },
  }
  const points = new THREE.Points(
    geometry,
    new THREE.RawShaderMaterial({ ...ADDITIVE, vertexShader: vertex, fragmentShader: fragment, uniforms }),
  )
  points.frustumCulled = false

  let boost = 1
  return {
    points,
    uniforms,
    textures: [word, shapes.body, shapes.phantom],
    /** Draw only part of the cloud, each event a little brighter to compensate. */
    thin(share: number) {
      geometry.setDrawRange(0, Math.floor(count * share))
      boost = 1 / Math.sqrt(share)
    },
    set(side: 'A' | 'B', kind: Kind, matrix: THREE.Matrix4, size: number, gain: number) {
      uniforms[`uShape${side}`].value = shapes[kind]
      uniforms[`uKind${side}`].value = KIND[kind]
      uniforms[`uMat${side}`].value.copy(matrix)
      uniforms[`uSize${side}`].value = size
      uniforms[`uGain${side}`].value = gain * boost
    },
  }
}
