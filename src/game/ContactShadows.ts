import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

export const CONTACT_LAYER = 4
const vertex = `
  varying vec2 p;
  void main() { p = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
`

export class ContactShadows {
  private size = 256
  private depth = new T.WebGLRenderTarget(this.size, this.size)
  private horizontal = new T.WebGLRenderTarget(this.size, this.size, { depthBuffer: false })
  private finished = new T.WebGLRenderTarget(this.size, this.size, { depthBuffer: false })
  private camera = new T.OrthographicCamera(-7.2, 7.2, 7.2, -7.2, .01, 4.1)
  private silhouette = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexShader: `
      varying float groundDistance;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.);
        groundDistance = p.y;
        gl_Position = projectionMatrix * viewMatrix * p;
      }
    `,
    fragmentShader: `
      varying float groundDistance;
      void main() { gl_FragColor = vec4(1. - smoothstep(.05, 2.85, groundDistance), 0., 0., 1.); }
    `,
  })
  private blur = new T.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { source: { value: this.depth.texture }, stepSize: { value: new T.Vector2() } },
    vertexShader: vertex,
    fragmentShader: `
      varying vec2 p;
      uniform sampler2D source;
      uniform vec2 stepSize;
      void main() {
        float sum = texture2D(source,p).r*.227027;
        sum += (texture2D(source,p+stepSize*1.384615).r+texture2D(source,p-stepSize*1.384615).r)*.316216;
        sum += (texture2D(source,p+stepSize*3.230769).r+texture2D(source,p-stepSize*3.230769).r)*.070270;
        gl_FragColor = vec4(vec3(sum),1.);
      }
    `,
  })
  private quad = new FullScreenQuad(this.blur)
  private plane = new T.Mesh(new T.PlaneGeometry(14.4, 14.4).rotateX(-Math.PI / 2), new T.ShaderMaterial({
    depthWrite: false, transparent: true,
    uniforms: { map: { value: this.finished.texture } },
    vertexShader: vertex,
    fragmentShader: `
      varying vec2 p;
      uniform sampler2D map;
      void main() {
        float a = texture2D(map,vec2(1.-p.x,p.y)).r;
        gl_FragColor = vec4(.075,.097,.068,.27*a);
      }
    `,
  }))
  private previous = new T.Vector2(Infinity, Infinity)
  private dirty = true

  constructor(scene: T.Scene) {
    this.camera.layers.set(CONTACT_LAYER)
    this.camera.up.set(0, 0, -1)
    this.plane.position.y = .013
    this.plane.visible = false
    scene.add(this.plane)
  }

  invalidate() { this.dirty = true }

  update(renderer: T.WebGLRenderer, scene: T.Scene, focus: T.Vector3, enabled: boolean) {
    this.plane.visible = enabled
    if (!enabled) return
    const x = Math.round(focus.x / 2) * 2 + .5, z = Math.round(focus.z / 2) * 2 + .5
    if (!this.dirty && this.previous.x === x && this.previous.y === z) return
    this.previous.set(x, z)
    this.camera.position.set(x, -.065, z)
    this.camera.lookAt(x, 1, z)
    this.plane.position.set(x, .013, z)
    const target = renderer.getRenderTarget()
    const clear = renderer.getClearColor(new T.Color())
    const alpha = renderer.getClearAlpha()
    const override = scene.overrideMaterial
    const shadow = renderer.shadowMap.enabled
    renderer.shadowMap.enabled = false
    renderer.setClearColor(0, 0)
    renderer.setRenderTarget(this.depth)
    scene.overrideMaterial = this.silhouette
    renderer.render(scene, this.camera)
    scene.overrideMaterial = override
    this.blur.uniforms.source.value = this.depth.texture
    this.blur.uniforms.stepSize.value.set(1.3 / this.size, 0)
    renderer.setRenderTarget(this.horizontal)
    this.quad.render(renderer)
    this.blur.uniforms.source.value = this.horizontal.texture
    this.blur.uniforms.stepSize.value.set(0, 1.3 / this.size)
    renderer.setRenderTarget(this.finished)
    this.quad.render(renderer)
    renderer.setRenderTarget(target)
    renderer.setClearColor(clear, alpha)
    renderer.shadowMap.enabled = shadow
    this.dirty = false
  }
}
