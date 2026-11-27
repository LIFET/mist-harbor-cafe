import * as T from 'three'
import type { Command, Tile } from '../types'
import { SEA_Y } from './Shaders'

type Effect = Extract<Command, { count: number }>['kind']
interface Particle {
  floor: number; life: number; age: number; x: number; y: number; z: number
  dx: number; dy: number; dz: number; size: number; color: T.Color; effect: Effect
}
const shape = new T.IcosahedronGeometry(1, 0)
const limits: Record<Effect, number> = { dust: 64, steam: 48, smoke: 64, firework: 64, spark: 64, splash: 48, debris: 48 }
const dye: Record<Effect, string[]> = {
  dust: ['#e0bd90', '#dbc7a2', '#eed4aa'], steam: ['#fff0dd', '#ead9c3'], smoke: ['#b5a493', '#e0cabb'],
  firework: ['#f4b557', '#e28d92', '#e4b7eb', '#f6e2ac', '#7dd7ab'],
  spark: ['#ffdf8a', '#ffe9ba'], splash: ['#a5e7e0', '#e0f6e6'], debris: ['#a77950', '#d7a577'],
}
export class Particles {
  private pool = Array.from({ length: 336 }, (): Particle => ({
    floor: 0, life: 0, age: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, size: 0, color: new T.Color(), effect: 'dust',
  }))
  private mesh = new T.InstancedMesh(shape, new T.MeshBasicMaterial({ transparent: true, opacity: .82, depthWrite: false }), this.pool.length)
  private rain = new T.InstancedMesh(new T.PlaneGeometry(.018, 1), new T.MeshBasicMaterial({
    color: '#c8e3ea', transparent: true, opacity: .43, depthWrite: false, side: T.DoubleSide,
  }), 400)
  private marker = new T.Object3D()
  private rainPattern = Array.from({ length: 400 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random(), length: .25 + Math.random() * .36 }))
  private paint = new T.Color()

  constructor(scene: T.Scene, private mobile: boolean, private elevation: (x: number, z: number) => number) {
    this.mesh.frustumCulled = this.rain.frustumCulled = false
    this.mesh.count = this.rain.count = 0
    this.mesh.renderOrder = 6
    this.rain.renderOrder = 7
    scene.add(this.mesh, this.rain)
  }

  spawn(effect: Effect, at: Tile, count: number) {
    let active = 0
    for (const p of this.pool) if (p.life > p.age && p.effect === effect) active++
    const slots = Math.min(count, limits[effect] - active)
    const ground = effect === 'splash' ? SEA_Y : this.elevation(at.x, at.z)
    for (let i = 0; i < slots; i++) {
      const p = this.pool.find(p => p.life <= p.age)
      if (!p) break
      const angle = i / Math.max(1, slots) * Math.PI * 2 + Math.random() * .36
      const lift = Math.random()
      const soft = effect === 'steam' || effect === 'smoke'
      p.effect = effect
      p.life = effect === 'dust' ? .45 : effect === 'smoke' ? 1.6 : soft ? .9 : .7 + lift * .38
      p.age = 0
      p.x = at.x + Math.cos(angle) * (effect === 'dust' ? .21 : .10)
      p.z = at.z + Math.sin(angle) * (effect === 'dust' ? .21 : .10)
      p.floor = ground
      p.y = ground + (effect === 'splash' ? 0 : effect === 'steam' ? .89 : effect === 'smoke' ? 1.86 : effect === 'firework' ? 1.8 : .10)
      const outward = soft ? .18 : effect === 'dust' ? 2.7 : 1.35 + lift * 1.05
      p.dx = Math.cos(angle) * outward + (soft ? .22 : 0)
      p.dz = Math.sin(angle) * outward
      p.dy = soft ? .54 + lift * .18 : effect === 'dust' ? .32 + lift * .6 : .9 + lift * 2.5
      p.size = soft ? .055 + lift * .055 : .035 + lift * .059
      p.color.set(dye[effect][i % dye[effect].length])
    }
  }

  update(dt: number, t: number, rain: number, focus: T.Vector3, extras: boolean) {
    let n = 0
    for (const p of this.pool) {
      if (p.life <= p.age) continue
      p.age += dt
      const f = Math.max(0, 1 - p.age / p.life)
      const floating = p.effect === 'steam' || p.effect === 'smoke'
      p.x += p.dx * dt
      p.y += p.dy * dt
      p.z += p.dz * dt
      if (!floating) p.dy -= (p.effect === 'dust' ? 2.25 : 4.2) * dt
      if (!extras && (p.effect === 'smoke' || p.effect === 'steam')) continue
      this.marker.position.set(p.x, Math.max(p.floor + .018, p.y), p.z)
      this.marker.rotation.set(p.age * 2, p.age * 5, p.age * 2)
      const scale = p.size * (floating ? Math.sin(Math.PI * f) * .8 + f * .48 : f ** .45)
      this.marker.scale.set(scale, scale, scale)
      this.marker.updateMatrix()
      this.mesh.setMatrixAt(n, this.marker.matrix)
      this.mesh.setColorAt(n, this.paint.copy(p.color))
      n++
    }
    this.mesh.count = n
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
    this.rain.count = Math.floor((this.mobile ? 120 : 400) * rain)
    for (let i = 0; i < this.rain.count; i++) {
      const p = this.rainPattern[i]
      const f = (p.y + t * 1.17) % 1
      this.marker.position.set(focus.x + (p.x - .5) * 26 + f * 1.1, 9 - f * 9.8, focus.z + (p.z - .5) * 25)
      this.marker.scale.set(1, p.length, 1)
      this.marker.rotation.set(.08, .52, -.24)
      this.marker.updateMatrix()
      this.rain.setMatrixAt(i, this.marker.matrix)
    }
    this.rain.instanceMatrix.needsUpdate = true
  }
}
