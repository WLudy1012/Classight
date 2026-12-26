import {
  BufferAttribute, BufferGeometry, GLSL3, HalfFloatType, Mesh, NearestFilter, NoBlending,
  OrthographicCamera, Scene, ShaderMaterial, WebGLRenderTarget,
  type DataTexture, type IUniform, type Texture, type WebGLRenderer,
} from 'three'
import { ultraSimulationShader } from './shaders'

const fullscreenVertex = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`

export class UltraSimulation {
  private readonly targets: [WebGLRenderTarget, WebGLRenderTarget]
  private readonly uniforms: Record<string, IUniform>
  private readonly material: ShaderMaterial
  private readonly triangle = new BufferGeometry().setAttribute('position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera()
  private writeIndex: 0 | 1 = 0
  private velocity: Texture
  position: Texture
  previous: Texture

  constructor(private readonly renderer: WebGLRenderer, width: number, height: number,
    private readonly initialPosition: DataTexture, private readonly initialVelocity: DataTexture,
    forces: Record<string, IUniform>) {
    const target = () => new WebGLRenderTarget(width, height, {
      count: 2, type: HalfFloatType, depthBuffer: false, stencilBuffer: false,
      minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false,
    })
    this.targets = [target(), target()]
    this.position = this.previous = initialPosition
    this.velocity = initialVelocity
    this.uniforms = { ...forces, tPosition: { value: initialPosition }, tVelocity: { value: initialVelocity } }
    this.material = new ShaderMaterial({
      uniforms: this.uniforms, vertexShader: fullscreenVertex, fragmentShader: ultraSimulationShader,
      glslVersion: GLSL3, depthTest: false, depthWrite: false, blending: NoBlending,
    })
    const mesh = new Mesh(this.triangle, this.material)
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }

  initialize(): boolean {
    const gl = this.renderer.getContext()
    const original = this.renderer.getRenderTarget()
    try {
      return this.targets.every((target) => {
        this.renderer.setRenderTarget(target)
        return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
      })
    } finally {
      this.renderer.setRenderTarget(original)
    }
  }

  step() {
    const renderer = this.renderer
    const original = renderer.getRenderTarget()
    const autoClear = renderer.autoClear
    const target = this.targets[this.writeIndex]
    this.uniforms.tPosition!.value = this.position
    this.uniforms.tVelocity!.value = this.velocity
    try {
      renderer.autoClear = false
      renderer.setRenderTarget(target)
      renderer.render(this.scene, this.camera)
    } finally {
      renderer.setRenderTarget(original)
      renderer.autoClear = autoClear
    }
    this.previous = this.position
    this.position = target.textures[0]!
    this.velocity = target.textures[1]!
    this.writeIndex = this.writeIndex === 0 ? 1 : 0
  }

  dispose() {
    this.targets.forEach((target) => target.dispose())
    this.initialPosition.dispose()
    this.initialVelocity.dispose()
    this.triangle.dispose()
    this.material.dispose()
  }
}
