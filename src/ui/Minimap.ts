import * as T from 'three'
import type { BuildingType } from '../types'
import type { CameraRig } from '../game/CameraRig'
import { BRIDGES, FERRY_ROUTES, Grid, ISLANDS, SPRING, ferryOpen, ferryPosition, isOpen, mainRadius, type Island } from '../game/Grid'

const SIZE = 124
const SCALE = 1.85
const CENTER_X = -1.5
const CENTER_Z = -7.5
const colors: Record<BuildingType, string> = {
  path: '#ead8a5', cafe: '#a95742', kitchen: '#b77a4d', bakery: '#bd754a',
  garden: '#4b7445', dairy: '#e3dbb9', mill: '#f7e1a1', table: '#d59152',
  lamp: '#f9dc80', flower: '#b86878', lighthouse: '#a34037', pier: '#735746',
  farm: '#d6a34c', roastery: '#8e533e', icehouse: '#55889a', warehouse: '#926746',
  parlor: '#cf8f9b', terrace: '#c39360', bookstore: '#956b4d', florist: '#81ab8b',
  trader: '#9f856d', harbor: '#784f40', ferry: '#427e88', fountain: '#7bc4d0',
  wheel: '#dfb46a', bandstand: '#3b8174',
}
const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const
const mapX = (x: number) => SIZE / 2 + (x - CENTER_X) * SCALE
const mapY = (z: number) => SIZE / 2 + (z - CENTER_Z) * SCALE

export class Minimap {
  private canvas = document.createElement('canvas')
  private ctx = this.canvas.getContext('2d')
  private shortcuts: HTMLButtonElement[]
  private dirty = true
  private clock = .5
  private lastMask = -1
  private lastFocus?: Island
  private ratio = 1
  private point = new T.Vector3()
  private tip = new T.Vector3()
  private routePoint = { x: 0, z: 0 }

  constructor(parent: HTMLElement, private grid: Grid, private rig: CameraRig,
    jump: (index: number) => void, pan: (x: number, z: number) => void) {
    this.canvas.setAttribute('aria-label', '群岛小地图，点按移动镜头')
    const nav = document.createElement('nav')
    nav.className = 'island-jumps'
    nav.setAttribute('aria-label', '快速跳岛')
    this.shortcuts = ISLANDS.map((island, i) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = island.short
      button.title = `${island.name} · ${i + 1}`
      button.setAttribute('aria-keyshortcuts', String(i + 1))
      button.addEventListener('click', () => jump(i))
      nav.append(button)
      return button
    })
    this.canvas.addEventListener('click', event => {
      const rect = this.canvas.getBoundingClientRect()
      pan(CENTER_X + ((event.clientX - rect.left) / rect.width * SIZE - SIZE / 2) / SCALE,
        CENTER_Z + ((event.clientY - rect.top) / rect.height * SIZE - SIZE / 2) / SCALE)
    })
    parent.append(this.canvas, nav)
  }

  invalidate() { this.dirty = true }

  update(dt: number, focus: Island) {
    this.clock += dt
    const mask = this.grid.islets
    if (mask !== this.lastMask || focus !== this.lastFocus) {
      this.lastMask = mask
      this.lastFocus = focus
      this.shortcuts.forEach((button, i) => {
        button.disabled = !isOpen(ISLANDS[i], mask)
        button.setAttribute('aria-pressed', String(focus === ISLANDS[i]))
      })
      this.dirty = true
    }
    const c = this.ctx
    if (!c || (!this.dirty && this.clock < .5)) return
    this.clock = 0
    this.dirty = false
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    if (this.ratio !== ratio || this.canvas.width !== SIZE * ratio) {
      this.ratio = ratio
      this.canvas.width = Math.round(SIZE * ratio)
      this.canvas.height = Math.round(SIZE * ratio)
    }
    c.setTransform(this.canvas.width / SIZE, 0, 0, this.canvas.height / SIZE, 0, 0)
    c.fillStyle = '#b9d0c6'
    c.fillRect(0, 0, SIZE, SIZE)
    c.lineWidth = 1
    for (const island of ISLANDS) {
      const open = isOpen(island, mask)
      const radius = island.id === 'main' ? mainRadius(mask) : island.radius
      c.beginPath()
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16
        const x = Math.cos(angle), z = Math.sin(angle)
        const square = island.id === 'main' && !(mask & 3) ? 0 : island.square
        const r = radius * (1 + square * (1 / (x ** 4 + z ** 4) ** .25 - 1))
        const px = mapX(island.cx + x * r), py = mapY(island.cz + z * r)
        if (i === 0) c.moveTo(px, py)
        else c.lineTo(px, py)
      }
      c.closePath()
      c.fillStyle = open ? '#879a6d' : '#d6e2d8'
      c.strokeStyle = open ? '#6d886b' : '#e5ede1'
      c.fill()
      c.stroke()
    }
    c.strokeStyle = '#7d6348'
    c.lineWidth = 1.7
    for (const bridge of BRIDGES) if (mask & bridge.bit) {
      const a = bridge.cells[0], b = bridge.cells[bridge.cells.length - 1]
      c.beginPath()
      c.moveTo(mapX(a.x), mapY(a.z + .5))
      c.lineTo(mapX(b.x + 1), mapY(b.z + .5))
      c.stroke()
    }
    c.lineWidth = 1.2
    c.strokeStyle = '#fff9e7'
    c.setLineDash([2.5, 2])
    for (const route of FERRY_ROUTES) if (ferryOpen(route, mask)) {
      c.beginPath()
      for (let i = 0; i <= 16; i++) {
        const p = ferryPosition(route, i / 16, this.routePoint)
        if (i === 0) c.moveTo(mapX(p.x), mapY(p.z))
        else c.lineTo(mapX(p.x), mapY(p.z))
      }
      c.stroke()
    }
    c.setLineDash([])
    if (mask & 16) {
      c.fillStyle = '#d1fff2'
      c.fillRect(mapX(SPRING.x) - 1, mapY(SPRING.z) - 1, 3, 3)
    }
    for (const b of this.grid.buildings.values()) {
      c.fillStyle = colors[b.type]
      c.beginPath()
      c.arc(mapX(b.x + .5), mapY(b.z + .5), b.type === 'path' ? .75 : 1.65, 0, Math.PI * 2)
      c.fill()
    }
    const camera = this.rig.camera
    c.beginPath()
    for (const [i, [x, y]] of corners.entries()) {
      const a = this.point.set(x, y, -1).unproject(camera)
      const d = this.tip.set(x, y, .5).unproject(camera).sub(a)
      const t = d.y < -.0001 ? Math.max(0, -a.y / d.y) : 100
      const px = mapX(a.x + d.x * t), py = mapY(a.z + d.z * t)
      if (i === 0) c.moveTo(px, py)
      else c.lineTo(px, py)
    }
    c.closePath()
    c.fillStyle = '#fff8dc17'
    c.strokeStyle = '#455e52'
    c.fill()
    c.stroke()
  }
}
