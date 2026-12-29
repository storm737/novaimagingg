import * as THREE from 'three'

/**
 * X-ray rendering. Every closed mesh adds the distance its back faces lie from the
 * eye and subtracts its front faces, so what is left per pixel is the thickness of
 * material along that ray. A negative `mu` carves a cavity.
 *
 * Counts buffer layout: r = gamma events, g = thickness, a = grazing edges.
 */
const vertex = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
#ifdef INSTANCED
in mat4 instanceMatrix;
#endif
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
out vec3 vView;
out vec3 vNormal;
void main() {
  mat4 m = modelMatrix;
  #ifdef INSTANCED
  m = m * instanceMatrix;
  #endif
  vec4 v = viewMatrix * m * vec4(position, 1.0);
  vView = v.xyz;
  // Inverse-transpose, because instances are scaled unevenly.
  vNormal = transpose(inverse(mat3(viewMatrix * m))) * normal;
  gl_Position = projectionMatrix * v;
}`

const fragment = /* glsl */ `
precision highp float;
in vec3 vView;
in vec3 vNormal;
uniform float uMu, uEdge, uVisible, uDepth;
out vec4 outCounts;
void main() {
  float d = length(vView) - uDepth;
  float thickness = (gl_FrontFacing ? -d : d) * uMu;
  float facing = abs(dot(normalize(vNormal), normalize(vView)));
  float graze = 1.0 - facing;
  outCounts = vec4(0.0, thickness * uVisible, 0.0, graze * graze * graze * uEdge * uVisible);
}`

/** Adds into the counts buffer, whatever the draw order. */
export const ADDITIVE = {
  glslVersion: THREE.GLSL3,
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneFactor,
} as const

/** Shared by all x-ray meshes: how far the scene centre is, to keep half floats precise. */
export const xrayDepth = { value: 10 }

function material(mu: number, edge: number, instanced: boolean) {
  return new THREE.RawShaderMaterial({
    ...ADDITIVE,
    side: THREE.DoubleSide,
    defines: instanced ? { INSTANCED: 1 } : {},
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { uMu: { value: mu }, uEdge: { value: edge }, uVisible: { value: 1 }, uDepth: xrayDepth },
  })
}

export function xray(geometry: THREE.BufferGeometry, mu: number, edge = 0.5) {
  const mesh = new THREE.Mesh(geometry, material(mu, edge, false))
  mesh.frustumCulled = false
  return mesh
}

export function xrayInstanced(geometry: THREE.BufferGeometry, count: number, mu: number, edge = 0.3) {
  const mesh = new THREE.InstancedMesh(geometry, material(mu, edge, true), count)
  mesh.frustumCulled = false
  return mesh
}

/** Fades a whole object. Skips drawing it when nothing would show. */
export function setVisible(root: THREE.Object3D, amount: number) {
  root.visible = amount > 0.002
  if (!root.visible) return
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.RawShaderMaterial | undefined
    if (m?.uniforms?.uVisible) m.uniforms.uVisible.value = amount
  })
}
