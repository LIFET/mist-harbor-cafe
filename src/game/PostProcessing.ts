import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { tiltShift } from './Shaders'
import type { HarborTime } from './TimeOfDay'
import { BLOOM, QUALITY, type Tier } from './Quality'

class TiltShiftPass extends ShaderPass {
  private half: T.WebGLRenderTarget
  private composite = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, original: { value: null } },
    vertexShader: tiltShift.vertexShader,
    fragmentShader: `
      uniform sampler2D tDiffuse, original;
      varying vec2 uvScreen;
      void main() {
        float amount = smoothstep(.275, .50, abs(uvScreen.y - .47));
        gl_FragColor = mix(texture2D(original, uvScreen), texture2D(tDiffuse, uvScreen), amount);
      }`,
  })

  constructor(type: T.TextureDataType) {
    super(tiltShift)
    this.half = new T.WebGLRenderTarget(1, 1, { type, depthBuffer: false })
  }

  override setSize(w: number, h: number) {
    this.half.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)))
    this.uniforms.resolution.value.set(this.half.width, this.half.height)
  }

  override render(renderer: T.WebGLRenderer, write: T.WebGLRenderTarget, read: T.WebGLRenderTarget, dt: number, mask: boolean) {
    super.render(renderer, this.half, read, dt, mask)
    this.composite.uniforms.original.value = read.texture
    this.composite.render(renderer, write, this.half, dt, mask)
  }

  override dispose() {
    super.dispose()
    this.half.dispose()
    this.composite.dispose()
  }
}

export class PostProcessing {
  renderer: T.WebGLRenderer
  composer!: EffectComposer
  renderPass: RenderPass
  private bloom!: UnrealBloomPass
  private tilt!: TiltShiftPass
  private output!: OutputPass
  private fxaa!: FXAAPass
  tier!: Tier
  tiltShift = false

  constructor(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, scene: T.Scene, camera: T.Camera, tier: Tier) {
    this.renderer = new T.WebGLRenderer({ canvas, context, alpha: false, powerPreference: 'high-performance' })
    this.renderer.outputColorSpace = T.SRGBColorSpace
    this.renderer.toneMapping = T.NeutralToneMapping
    // r187 folds the former PCFSoftShadowMap behavior into PCFShadowMap.
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.shadowMap.enabled = true
    this.renderPass = new RenderPass(scene, camera)
    this.setTier(tier)
  }

  setTier(tier: Tier) {
    if (this.tier === tier) return
    if (this.composer) {
      this.composer.dispose()
      this.bloom.dispose()
      this.tilt.dispose()
      this.output.dispose()
      this.fxaa.dispose()
    }
    this.tier = tier
    const budget = QUALITY[tier]
    const type = budget.bloom ? T.HalfFloatType : T.UnsignedByteType
    const target = new T.WebGLRenderTarget(1, 1, { type, samples: budget.msaa })
    this.composer = new EffectComposer(this.renderer, target)
    this.bloom = new UnrealBloomPass(new T.Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold)
    this.bloom.enabled = budget.bloom
    this.tilt = new TiltShiftPass(type)
    this.tilt.enabled = this.tiltShift || budget.tiltShift
    this.output = new OutputPass()
    this.fxaa = new FXAAPass()
    // Linear HalfFloat buffers preserve HDR until OutputPass reads renderer tone mapping and exposure.
    for (const pass of [this.renderPass, this.bloom, this.tilt, this.output, this.fxaa]) this.composer.addPass(pass)
    this.renderer.shadowMap.enabled = budget.shadowMapSize > 0
    const canvas = this.renderer.domElement
    this.resize(canvas.clientWidth || 1, canvas.clientHeight || 1)
  }

  resize(width: number, height: number) {
    const ratio = Math.min(devicePixelRatio, QUALITY[this.tier].maxDpr)
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(width, height, false)
    this.composer.setPixelRatio(ratio)
    this.composer.setSize(width, height)
    const bloomWidth = Math.max(1, Math.floor(width * ratio * BLOOM.scale))
    const bloomHeight = Math.max(1, Math.floor(height * ratio * BLOOM.scale))
    this.bloom.setSize(bloomWidth * 2, bloomHeight * 2)
  }

  setTiltShift(enabled: boolean) {
    this.tiltShift = enabled
    this.tilt.enabled = enabled
  }

  draw(dt: number, time: HarborTime) {
    this.renderer.toneMappingExposure = time.exposure
    this.bloom.strength = BLOOM.strength + time.night * 0.32
    this.bloom.radius = BLOOM.radius + time.night * 0.22
    this.bloom.threshold = BLOOM.threshold - time.night * 0.22
    this.composer.render(dt)
  }
}
