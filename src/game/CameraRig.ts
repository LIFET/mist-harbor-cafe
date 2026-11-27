import * as T from 'three'
import { ISLANDS, isOpen, mainRadius } from './Grid'

const PITCH = 35.264 * Math.PI / 180
const smooth = (dt: number, rate = 8) => 1 - Math.exp(-dt * rate)
export class CameraRig {
  readonly ortho = new T.OrthographicCamera(-10, 10, 8, -8, .1, 215)
  readonly perspective = new T.PerspectiveCamera(22, 1, .1, 340)
  focus = new T.Vector3(.3, 0, .75)
  target = this.focus.clone()
  direction = new T.Vector3()
  private yaw = Math.PI / 4
  private targetYaw = this.yaw
  private pitch = PITCH
  private targetPitch = this.pitch
  private scratch = new T.Vector3()
  private visibleHeight = 16
  overview = 0
  private forward = new T.Vector3()
  private zoom = 1
  private targetZoom = 1
  private width = 1
  private height = 1
  private frameHeight = 16
  private opened = 0
  private punch = 0
  private shake = 0
  private bounds = { minX: -5, maxX: 6, minZ: -5, maxZ: 6 }
  isPerspective = false

  get moving() {
    return this.focus.distanceToSquared(this.target) > .0004 || Math.abs(this.zoom - this.targetZoom) > .002
      || Math.abs(this.yaw - this.targetYaw) > .002 || Math.abs(this.pitch - this.targetPitch) > .002
  }

  get camera() { return this.isPerspective ? this.perspective : this.ortho }

  resize(w: number, h: number) {
    this.width = w
    this.height = h
    const ratio = w / h
    this.frameHeight = ratio > 1 ? 15.7 : 18.2 / Math.max(.57, ratio)
    this.ortho.left = -this.frameHeight * ratio / 2
    this.ortho.right = -this.ortho.left
    this.ortho.top = this.frameHeight / 2
    this.ortho.bottom = -this.ortho.top
    this.perspective.aspect = ratio
    this.ortho.updateProjectionMatrix()
    this.perspective.updateProjectionMatrix()
  }

  setBounds(mask: number) {
    const radius = mainRadius(mask)
    this.bounds = { minX: .5 - radius - 4, maxX: .5 + radius + 4, minZ: .5 - radius - 4, maxZ: .5 + radius + 4 }
    for (const island of ISLANDS.slice(1)) if (isOpen(island, mask)) {
      this.bounds.minX = Math.min(this.bounds.minX, island.x - 4)
      this.bounds.maxX = Math.max(this.bounds.maxX, island.x + island.width + 4)
      this.bounds.minZ = Math.min(this.bounds.minZ, island.z - 4)
      this.bounds.maxZ = Math.max(this.bounds.maxZ, island.z + island.depth + 4)
    }
    this.moveTo(this.target.x, this.target.z)
  }

  moveTo(x: number, z: number, zoom?: number) {
    this.target.x = T.MathUtils.clamp(x, this.bounds.minX, this.bounds.maxX)
    this.target.z = T.MathUtils.clamp(z, this.bounds.minZ, this.bounds.maxZ)
    if (zoom !== undefined) this.targetZoom = zoom
  }

  pan(dx: number, dy: number) {
    const unit = this.visibleHeight / this.height / this.zoom
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw)
    const depth = dy * unit / Math.sin(this.pitch)
    this.moveTo(this.target.x - cos * dx * unit - sin * depth, this.target.z + sin * dx * unit - cos * depth)
  }

  orbit(yaw: number, pitch = 0) {
    this.targetYaw += yaw
    this.targetPitch = T.MathUtils.clamp(this.targetPitch + pitch, T.MathUtils.degToRad(28), T.MathUtils.degToRad(42))
  }

  zoomBy(factor: number) { this.targetZoom = T.MathUtils.clamp(this.targetZoom * factor, .42, 2.4) }

  home() {
    this.target.set(.3, 0, .75)
    this.targetYaw += Math.atan2(Math.sin(Math.PI / 4 - this.targetYaw), Math.cos(Math.PI / 4 - this.targetYaw))
    this.targetPitch = PITCH
    this.targetZoom = 1
  }

  impact() { this.punch = .18; this.shake = .08 }

  update(dt: number, t: number) {
    if (!this.opened && dt === 0) this.focus.copy(this.target)
    this.opened = Math.min(2, this.opened + dt)
    this.focus.lerp(this.target, smooth(dt))
    this.yaw = T.MathUtils.lerp(this.yaw, this.targetYaw, smooth(dt))
    this.pitch = T.MathUtils.lerp(this.pitch, this.targetPitch, smooth(dt))
    this.zoom = T.MathUtils.lerp(this.zoom, this.targetZoom, smooth(dt))
    const open = 1 - (1 - this.opened / 2) ** 3
    const zoom = this.zoom * (.82 + .18 * open) * (1 + .04 * Math.sin(this.punch / .18 * Math.PI))
    const displayYaw = this.yaw + (1 - open) * .17
    const displayPitch = this.pitch + (1 - open) * .047
    this.direction.set(Math.sin(displayYaw) * Math.cos(displayPitch), Math.sin(displayPitch), Math.cos(displayYaw) * Math.cos(displayPitch))
    const focus = this.scratch.copy(this.focus)
    focus.y += this.width < 600 ? .36 : .22
    focus.x += Math.sin(t * 113) * .04 * this.shake / .08
    focus.z += Math.cos(t * 101) * .04 * this.shake / .08
    this.punch = Math.max(0, this.punch - dt)
    this.shake = Math.max(0, this.shake - dt)
    const overview = this.overview = 1 - T.MathUtils.smoothstep(this.zoom, .42, .82)
    const spanX = this.bounds.maxX - this.bounds.minX
    const spanZ = this.bounds.maxZ - this.bounds.minZ
    const sin = Math.abs(Math.sin(displayYaw)), cos = Math.abs(Math.cos(displayYaw))
    const horizontal = (spanX * cos + spanZ * sin) / (this.width / this.height)
    const vertical = ((spanX * sin + spanZ * cos) * Math.sin(displayPitch) + 12) * 1.14
    this.visibleHeight = T.MathUtils.lerp(this.frameHeight, Math.max(this.frameHeight, .42 * Math.max(horizontal, vertical)), overview)
    this.forward.set(Math.sin(displayYaw), 0, Math.cos(displayYaw))
    focus.addScaledVector(this.forward, overview * this.visibleHeight * .41)
    this.ortho.left = -this.visibleHeight * this.width / this.height / 2
    this.ortho.right = -this.ortho.left
    this.ortho.top = this.visibleHeight / 2
    this.ortho.bottom = -this.ortho.top
    this.ortho.zoom = zoom
    this.ortho.position.copy(focus).addScaledVector(this.direction, 25 + overview * 31)
    this.ortho.lookAt(focus)
    this.ortho.updateProjectionMatrix()
    this.ortho.updateMatrixWorld()
    if (!this.isPerspective) return
    this.perspective.position.copy(focus).addScaledVector(this.direction, this.visibleHeight * .5 / (Math.tan(T.MathUtils.degToRad(11)) * zoom))
    this.perspective.lookAt(focus)
    this.perspective.updateMatrixWorld()
  }
}
