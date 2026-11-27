import * as T from 'three'
import type { Tile } from '../types'

export function overshoot(t: number) {
  // Closed form of x'' = -180(x-1) - 12x', at rest before release.
  if (t >= .87) return 1
  return 1 - Math.exp(-6 * t) * (Math.cos(12 * t) + .5 * Math.sin(12 * t))
}

const projected = new T.Vector3()
export function project(x: number, y: number, z: number, camera: T.Camera, canvas: HTMLElement) {
  const p = projected.set(x, y, z).project(camera)
  const rect = canvas.getBoundingClientRect()
  return { x: rect.left + (p.x + 1) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 }
}

interface Float { node: HTMLElement; at: Tile; age: number; coin: boolean; duration: number }
export class Juice {
  private active: Float[] = []
  private layer: HTMLElement

  constructor(parent: HTMLElement, private canvas: HTMLCanvasElement, private elevation: (x: number, z: number) => number) {
    this.layer = document.createElement('div')
    this.layer.className = 'juice-layer'
    this.layer.setAttribute('aria-hidden', 'true')
    parent.append(this.layer)
  }

  add(at: Tile, text: string, coin = false) {
    if (this.active.length >= 32) return
    const node = document.createElement('span')
    node.className = coin ? 'float-label float-coin' : 'float-label'
    node.textContent = text
    this.layer.append(node)
    this.active.push({ node, at, coin, age: 0, duration: coin ? .86 : .92 })
  }

  update(dt: number, camera: T.Camera) {
    if (!this.active.length) return
    const target = document.querySelector('#hud-coins')
    const box = target?.getBoundingClientRect()
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i]
      p.age += dt
      const life = Math.min(1, p.age / p.duration)
      if (life >= 1) {
        if (p.coin && target) target.animate([{ transform: 'scale(.96)' }, { transform: 'scale(1.13)' }, { transform: 'scale(1)' }], { duration: 360 })
        p.node.remove()
        this.active.splice(i, 1)
        continue
      }
      const start = project(p.at.x, .82 + this.elevation(p.at.x, p.at.z), p.at.z, camera, this.canvas)
      const travel = life * life
      const x = p.coin && box ? T.MathUtils.lerp(start.x, box.left + box.width / 2, travel) : start.x
      const y = p.coin && box ? T.MathUtils.lerp(start.y, box.top + box.height / 2, travel) - Math.sin(life * Math.PI) * 70 : start.y - life * 54
      p.node.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) scale(${1.04 - travel * .22})`
      p.node.style.opacity = String(1 - Math.max(0, life - .8) * 4)
    }
  }
}
