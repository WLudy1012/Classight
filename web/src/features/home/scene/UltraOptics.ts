import {
  BufferGeometry,
  Camera,
  Float32BufferAttribute,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  RawShaderMaterial,
  Scene,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'

const vertexShader = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position, 1.0);
}
`

const blur = /* glsl */ `
precision highp float;
uniform sampler2D uSource;
uniform vec2 uAxis;
in vec2 vUv;
out vec4 result;
void main() {
  vec4 light = texture(uSource, vUv) * 0.227027;
  light += (texture(uSource, vUv + uAxis * 1.384615) + texture(uSource, vUv - uAxis * 1.384615)) * 0.316216;
  light += (texture(uSource, vUv + uAxis * 3.230769) + texture(uSource, vUv - uAxis * 3.230769)) * 0.070270;
  result = light;
}
`

const scatter = /* glsl */ `
precision highp float;
uniform sampler2D uNear;
uniform sampler2D uHistory;
uniform vec2 uRadius;
uniform float uDecay;
in vec2 vUv;
out vec4 result;
void main() {
  vec2 x = vec2(uRadius.x, 0.0);
  vec2 y = vec2(0.0, uRadius.y);
  vec4 light = texture(uNear, vUv) * 0.22;
  light += (texture(uNear, vUv + x) + texture(uNear, vUv - x) +
            texture(uNear, vUv + y) + texture(uNear, vUv - y)) * 0.115;
  light += (texture(uNear, vUv + (x + y) * 0.72) + texture(uNear, vUv - (x + y) * 0.72) +
            texture(uNear, vUv + (x - y) * 0.72) + texture(uNear, vUv - (x - y) * 0.72)) * 0.08;
  if (uDecay > 0.0) light = max(light, texture(uHistory, vUv) * uDecay);
  result = light;
}
`

const composite = /* glsl */ `
precision highp float;
uniform sampler2D uBeauty;
uniform sampler2D uNear;
uniform sampler2D uFar;
uniform vec2 uTexel;
uniform float uEnergy;
in vec2 vUv;
out vec4 result;
void main() {
  vec4 body = texture(uBeauty, vUv);
  vec4 nearLight = texture(uNear, vUv);
  float farLight = texture(uFar, vUv).a;
  vec2 prism = (vUv - vec2(0.5, 0.68) + vec2(0.06, -0.07)) * uTexel * (8.0 + 9.0 * uEnergy);
  float coolEdge = max(0.0, texture(uBeauty, vUv + prism).a - body.a);
  float warmEdge = max(0.0, texture(uBeauty, vUv - prism).a - body.a);
  float air = min(0.33, nearLight.a * (0.31 + uEnergy * 0.12) + farLight * (0.23 + uEnergy * 0.12));
  float cold = min(0.22, coolEdge * 0.32);
  float warm = min(0.16, warmEdge * 0.25);
  vec3 tint = mix(vec3(0.16, 0.43, 0.77), vec3(0.45, 0.76, 1.0), clamp(nearLight.b * 1.2, 0.0, 1.0));
  vec3 haze = tint * air + vec3(0.09, 0.67, 0.91) * cold + vec3(0.93, 0.38, 0.18) * warm;
  float transmission = 1.0 - body.a;
  result = vec4(body.rgb + haze * transmission, body.a + (air + cold + warm) * transmission);
}
`

function target(depthBuffer = false) {
  return new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer })
}

function material(fragmentShader: string, uniforms: RawShaderMaterial['uniforms']) {
  return new RawShaderMaterial({ vertexShader, fragmentShader, uniforms, glslVersion: GLSL3, depthTest: false, depthWrite: false, blending: NoBlending })
}

export class UltraOptics {
  private readonly beauty = target(true)
  private readonly horizontal = target()
  private readonly near = target()
  private far = target()
  private history = target()
  private readonly targets = [this.beauty, this.horizontal, this.near, this.far, this.history]
  private readonly axis = new Vector2()
  private readonly radius = new Vector2()
  private readonly texel = new Vector2()
  private readonly blur = material(blur, { uSource: { value: this.beauty.texture }, uAxis: { value: this.axis } })
  private readonly scatter = material(scatter, {
    uNear: { value: this.near.texture }, uHistory: { value: this.history.texture }, uRadius: { value: this.radius }, uDecay: { value: 0 },
  })
  private readonly composite = material(composite, {
    uBeauty: { value: this.beauty.texture }, uNear: { value: this.near.texture }, uFar: { value: this.far.texture },
    uTexel: { value: this.texel }, uEnergy: { value: 0 },
  })
  private readonly geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  private readonly triangle = new Mesh(this.geometry, this.blur)
  private readonly pass = new Scene()
  private readonly camera = new Camera()
  private last: number | undefined

  constructor(private readonly renderer: WebGLRenderer) {
    const gl = renderer.getContext()
    if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) {
      this.dispose()
      throw new Error('Ultra requires renderable half-float textures')
    }
    this.triangle.frustumCulled = false
    this.pass.add(this.triangle)
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.beauty)
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    renderer.setRenderTarget(previous)
    if (!complete) {
      this.dispose()
      throw new Error('Ultra optical framebuffer is incomplete')
    }
  }

  resize(widthPx: number, heightPx: number) {
    const max = this.renderer.capabilities.maxTextureSize
    const scale = Math.min(1, max / widthPx, max / heightPx, Math.sqrt(12_000_000 / (widthPx * heightPx)))
    const width = Math.max(1, Math.floor(widthPx * scale))
    const height = Math.max(1, Math.floor(heightPx * scale))
    if (this.beauty.width === width && this.beauty.height === height && this.texel.x) return
    const halfWidth = Math.ceil(width / 2)
    const halfHeight = Math.ceil(height / 2)
    this.beauty.setSize(width, height)
    this.horizontal.setSize(halfWidth, halfHeight)
    this.near.setSize(halfWidth, halfHeight)
    this.far.setSize(Math.ceil(width / 4), Math.ceil(height / 4))
    this.history.setSize(this.far.width, this.far.height)
    this.texel.set(1 / width, 1 / height)
    this.radius.set(6 / halfWidth, 6 / halfHeight)
    this.last = undefined
  }

  render(scene: Scene, camera: Camera, energy: number, calm: boolean) {
    const renderer = this.renderer
    const previous = renderer.getRenderTarget()
    const autoClear = renderer.autoClear
    const now = performance.now()
    const decay = calm || this.last === undefined ? 0 : Math.exp(-(now - this.last) * 0.009)
    this.last = now
    renderer.autoClear = false
    try {
      renderer.setRenderTarget(this.beauty)
      renderer.clear()
      renderer.render(scene, camera)

      this.blur.uniforms.uSource!.value = this.beauty.texture
      this.axis.set(2.6 * this.texel.x, 0)
      this.draw(this.blur, this.horizontal)
      this.blur.uniforms.uSource!.value = this.horizontal.texture
      this.axis.set(0, 2.6 * this.texel.y)
      this.draw(this.blur, this.near)

      this.scatter.uniforms.uHistory!.value = this.history.texture
      this.scatter.uniforms.uDecay!.value = decay < 0.01 ? 0 : decay
      this.draw(this.scatter, this.far)

      this.composite.uniforms.uFar!.value = this.far.texture
      this.composite.uniforms.uEnergy!.value = Math.max(0, Math.min(1, energy))
      this.draw(this.composite, previous)
      const lastFrame = this.history
      this.history = this.far
      this.far = lastFrame
    } finally {
      renderer.autoClear = autoClear
      renderer.setRenderTarget(previous)
    }
  }

  private draw(shader: RawShaderMaterial, output: WebGLRenderTarget | null) {
    this.triangle.material = shader
    this.renderer.setRenderTarget(output)
    this.renderer.render(this.pass, this.camera)
  }

  dispose() {
    this.geometry.dispose()
    this.blur.dispose()
    this.scatter.dispose()
    this.composite.dispose()
    this.targets.forEach((buffer) => buffer.dispose())
  }
}
