import {
  BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry,
  Mesh, ShaderMaterial, type IUniform,
} from 'three'

const vertexShader = /* glsl */ `
uniform sampler2D tPos;
uniform sampler2D tPrevious;
uniform float uBlend;
uniform float uFade;
uniform float uKeep;
uniform float uWake;
uniform float uWidth;
attribute vec2 aRef;
attribute float aSeed;
varying vec2 vRibbon;
varying float vStrength;
varying float vTone;
void main() {
  vec4 old = texture2D(tPrevious, aRef);
  vec4 next = texture2D(tPos, aRef);
  vec4 p = mix(old, next, uBlend);
  vec2 delta = next.xy - old.xy;
  float speed = length(delta);
  float heat = max(old.w, next.w);
  vStrength = uFade * uWake * step(aSeed, uKeep) * smoothstep(0.014, 0.18, speed) * (0.24 + heat * 0.8);
  vRibbon = position.xy;
  vTone = aSeed;
  if (vStrength < 0.008) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 axis = delta / max(0.0001, speed);
  float extent = min(1.1, speed * (4.2 + aSeed * 5.0));
  vec2 across = vec2(-axis.y, axis.x);
  p.xy -= axis * extent * position.x;
  p.xy += across * (0.9 + heat) * uWidth * position.y * (1.0 - 0.67 * position.x);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.xyz, 1.0);
}
`

const fragmentShader = /* glsl */ `
varying vec2 vRibbon;
varying float vStrength;
varying float vTone;
void main() {
  float edge = abs(vRibbon.y);
  float tail = 1.0 - vRibbon.x;
  float core = 1.0 - smoothstep(0.05, 0.48, edge);
  float falloff = (1.0 - smoothstep(0.35, 1.0, edge)) * tail * tail;
  vec3 ion = mix(vec3(0.15, 0.58, 0.96), vec3(0.92, 0.53, 0.22), smoothstep(0.52, 0.96, vTone));
  vec3 light = mix(ion * 0.6, ion * 1.14 + 0.12, core);
  gl_FragColor = vec4(light, falloff * vStrength * (0.13 + core * 0.52));
}
`

export function createUltraWake(ref: Float32Array, seed: Float32Array, uniforms: Record<string, IUniform>) {
  const stride = 16
  const count = Math.floor(seed.length / stride)
  const sampledRef = new Float32Array(count * 2)
  const sampledSeed = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const source = i * stride
    sampledRef[i * 2] = ref[source * 2]!
    sampledRef[i * 2 + 1] = ref[source * 2 + 1]!
    sampledSeed[i] = seed[source]!
  }
  const geometry = new InstancedBufferGeometry()
  geometry.instanceCount = count
  geometry.setIndex([0, 1, 2, 1, 3, 2])
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0]), 3))
  geometry.setAttribute('aRef', new InstancedBufferAttribute(sampledRef, 2))
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(sampledSeed, 1))
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, uniforms: { ...uniforms, uWake: { value: 0 }, uWidth: { value: 0.01 } },
    side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 0.5
  return mesh
}
