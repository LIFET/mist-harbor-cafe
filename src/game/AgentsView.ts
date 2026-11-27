import { QUALITY, type Tier } from './Quality'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Building, SaveV2 } from '../types'
import { center } from './Catalog'
import { Grid } from './Grid'
import { crew } from './Staff'
import { Agents } from './Agents'
import { SEA_Y, clay, surface } from './Shaders'
import { project } from './Juice'

const flatWater = { y: SEA_Y, dx: 0, dz: 0 }
const color = new T.Color()
const coats = ['#dc896e', '#719d92', '#d9ae68', '#7f8eb7', '#b97e8a', '#829a6d', '#e3bba5']
const shade = ['#583e33', '#504b47', '#7b4f35', '#ac7950', '#423b3e']
interface Bubble { node: HTMLElement; label: string }

function hullGeometry() {
  const vertices: number[] = [], indices: number[] = []
  const sections = 22
  for (const [y, factor] of [[-.25, .52], [-.17, .78], [.02, 1], [.15, 1.04], [.145, .88], [-.07, .72]]) {
    for (let i = 0; i < sections; i++) {
      const a = i / sections * Math.PI * 2
      vertices.push(Math.cos(a) * .49 * factor * (.86 + .14 * Math.sin(a)), y + .13 * Math.abs(Math.sin(a)) ** 4, Math.sin(a) * .98 * factor)
    }
  }
  for (let ring = 0; ring < 5; ring++) for (let i = 0; i < sections; i++) {
    const a = ring * sections + i, b = ring * sections + (i + 1) % sections
    indices.push(a, b, a + sections, b, b + sections, a + sections)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function canopyGeometry() {
  const geo = new T.SphereGeometry(.32, 12, 4, 0, Math.PI * 2, 0, Math.PI * .44)
  geo.scale(1, .49, 1)
  return geo
}

export class AgentsView {
  private node = new T.Object3D()
  private local = new T.Object3D()
  private guests: T.InstancedMesh[]
  private boats: T.InstancedMesh[]
  private workers: T.InstancedMesh[]
  private stations: { x: number; y: number; z: number; angle: number; level: number }[] = []
  private bubbles = new Map<number, Bubble>()
  private layer = document.createElement('div')
  private bubbleRain = false

  constructor(scene: T.Scene, private agents: Agents, private canvas: HTMLCanvasElement) {
    const batch = (g: T.BufferGeometry, m: T.Material, n: number) => {
      const mesh = new T.InstancedMesh(g, m, n)
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.receiveShadow = !m.transparent
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      scene.add(mesh)
      return mesh
    }
    const { maxGuests, maxBoats } = QUALITY.High
    this.guests = [
      batch(new T.CapsuleGeometry(.10, .15, 4, 8), clay('#ffffff'), maxGuests),
      batch(new T.SphereGeometry(.101, 10, 7), clay('#ffffff'), maxGuests),
      batch(new T.SphereGeometry(.102, 9, 6, 0, Math.PI * 2, 0, Math.PI * .54), clay('#ffffff'), maxGuests),
      batch(new T.CapsuleGeometry(.037, .09, 3, maxBoats * 2), clay('#584a42'), maxGuests * 2),
      batch(new T.SphereGeometry(.018, 6, 4), clay('#4a3c34'), maxGuests * 2),
      batch(canopyGeometry(), clay('#ffffff', { transparent: true, opacity: .75, depthWrite: false, side: T.DoubleSide }, .034), maxGuests),
      batch(new T.CylinderGeometry(.012, .012, .48, 5), clay('#946c51'), maxGuests),
    ]
    this.workers = [
      batch(new T.CapsuleGeometry(.092, .18, 3, 7), clay('#7a9c8c'), QUALITY.High.maxWorkers),
      batch(new T.SphereGeometry(.084, 8, 5), clay('#edc39e'), QUALITY.High.maxWorkers),
      batch(new RoundedBoxGeometry(.105, .153, .042, 1, .015), clay('#fff0cf'), QUALITY.High.maxWorkers),
    ]
    this.boats = [
      batch(hullGeometry(), clay('#ffffff', { side: T.DoubleSide }), maxBoats),
      batch(new RoundedBoxGeometry(.75, .105, 1.14, 2, .06), clay('#c99660'), maxBoats),
      batch(new RoundedBoxGeometry(.64, .47, .58, 2, .08), clay('#f0d4af'), maxBoats),
      batch(new RoundedBoxGeometry(.78, .12, .67, 2, .055), clay('#ffffff'), maxBoats),
      batch(new RoundedBoxGeometry(.195, .215, .055, 2, .025), clay('#47767b'), maxBoats * 2),
      batch(new T.CylinderGeometry(.033, .038, .57, 6), clay('#6c5341'), maxBoats),
      batch(new T.PlaneGeometry(.28, .16), clay('#d7886a', { side: T.DoubleSide }, .035), maxBoats),
      batch(new T.TorusGeometry(.132, .037, 5, 12), clay('#dc824d'), maxBoats),
      batch(new T.BoxGeometry(.105, .025, .68), clay('#fff3dc'), maxBoats * 4),
      batch(new RoundedBoxGeometry(.235, .14, .24, 1, .019), clay('#ffffff'), maxBoats * 4),
    ]
    this.layer.className = 'agent-layer'
    this.layer.setAttribute('aria-hidden', 'true')
    document.body.append(this.layer)
  }

  syncWorkers(state: SaveV2, grid: Grid, focus: { x: number; z: number }) {
    this.stations = []
    const buildings = Object.keys(state.staff).map(id => grid.buildings.get(Number(id))).filter((b): b is Building => Boolean(b))
    buildings.sort((a, b) => (a.x - focus.x) ** 2 + (a.z - focus.z) ** 2 - (b.x - focus.x) ** 2 - (b.z - focus.z) ** 2)
    for (const b of buildings) {
      const c = center(b), angle = b.rot * Math.PI / 180
      for (const [i, level] of crew(state, b.id).entries()) {
        const offset = i * .29 - .17
        this.stations.push({
          x: c.x + Math.cos(angle) * .92 + Math.sin(angle) * offset,
          y: grid.buildingElevation(b.type, b.x, b.z, b.rot),
          z: c.z - Math.sin(angle) * .92 + Math.cos(angle) * offset,
          angle: angle - Math.PI / 2, level,
        })
      }
      if (this.stations.length >= QUALITY.High.maxWorkers) break
    }
  }

  private place(mesh: T.InstancedMesh, index: number, x: number, y: number, z: number, scale = 1, paint?: string, tilt = 0, rx = 0) {
    this.local.position.set(x, y, z)
    this.local.scale.setScalar(scale)
    this.local.rotation.set(rx, 0, tilt)
    this.local.updateMatrix()
    this.local.matrix.premultiply(this.node.matrix)
    mesh.setMatrixAt(index, this.local.matrix)
    if (paint) mesh.setColorAt(index, color.set(paint))
  }

  private bubble(id: number, label: string, x: number, y: number, z: number, camera: T.Camera, gray = false) {
    let entry = this.bubbles.get(id)
    if (!entry) {
      const node = document.createElement('span')
      entry = { node, label: '' }
      this.bubbles.set(id, entry)
      this.layer.append(node)
    }
    if (entry.label !== label) {
      entry.node.replaceChildren()
      const span = document.createElement('span')
      span.textContent = label
      entry.node.append(span)
      entry.label = label
    }
    const p = project(x, y, z, camera, this.canvas)
    entry.node.className = 'agent-bubble' + (gray ? ' hungry' : '') + (id === -1 ? ' wants-path' : '')
    entry.node.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-110%)`
  }

  update(t: number, rain: number, camera: T.Camera, alpha: number, tier: Tier) {
    const seen = new Set<number>()
    this.bubbleRain = rain > .28
    const [body, head, hair, legs, eyes, umbrella, stem] = this.guests
    const count = Math.min(this.agents.guests.length, QUALITY[tier].maxGuests)
    for (let i = 0; i < count; i++) {
      const g = this.agents.guests[i]
      const walking = g.stage === 'walk' || g.stage === 'leave' || g.stage === 'sit' && !g.paid
      const p = walking ? { x: T.MathUtils.lerp(g.lastX, g.x, alpha), z: T.MathUtils.lerp(g.lastZ, g.z, alpha) } : this.agents.position(g)
      const step = walking ? Math.sin(t * 16 + i) : 0
      const sitting = g.stage === 'sit' && g.paid
      const y = this.agents.elevation(p.x, p.z)
      this.node.position.set(p.x, y + .069 + Math.abs(step) * .03 + (sitting ? .095 : 0), p.z)
      this.node.rotation.set(0, g.heading, step * .12)
      this.node.scale.setScalar(.9 + (g.id % 4) * .045)
      this.node.updateMatrix()
      this.place(body, i, 0, .242, 0, 1, coats[g.id % coats.length])
      this.place(head, i, 0, .443, 0, 1, g.id % 4 === 0 ? '#bd8766' : '#ecc4a1')
      this.place(hair, i, 0, .477, .01, 1, shade[g.id % shade.length])
      this.place(legs, i * 2, -.05, .073, step * .042, 1, undefined, 0, step * .43)
      this.place(legs, i * 2 + 1, .05, .073, -step * .042, 1, undefined, 0, -step * .43)
      this.place(eyes, i * 2, -.035, .447, -.093)
      this.place(eyes, i * 2 + 1, .035, .447, -.093)
      if (this.bubbleRain) {
        this.place(umbrella, i, .071, .596, -.04, 1, ['#edbca1', '#88bfb7', '#ecd38c', '#c8a5c0'][g.id % 4], -.09)
        this.place(stem, i, .106, .404, -.04, 1, undefined, -.09)
      }
      const label = g.hungry && g.stage === 'queue' ? '☕' : g.stage === 'queue' ? '☕'
        : g.stage === 'order' ? (g.clock < .42 ? '☕' : '⏱')
          : g.rejected ? '💢' : g.paid ? '💛' : ''
      if (label) {
        this.bubble(g.id, label, p.x, y + (this.bubbleRain ? .88 : .68), p.z, camera, g.hungry && g.stage === 'queue')
        seen.add(g.id)
      }
    }
    if (this.agents.needsPath) {
      this.bubble(-1, '需要小路', this.agents.needsPath.x, this.agents.elevation(this.agents.needsPath.x, this.agents.needsPath.z) + .78, this.agents.needsPath.z, camera)
      seen.add(-1)
    }
    for (const [id, b] of this.bubbles) if (!seen.has(id)) {
      b.node.remove()
      this.bubbles.delete(id)
    }
    this.guests.forEach((m, i) => { m.count = i >= 5 ? (this.bubbleRain ? count : 0) : i === 3 || i === 4 ? count * 2 : count })
    const workerCount = Math.min(this.stations.length, QUALITY[tier].maxWorkers)
    for (let i = 0; i < workerCount; i++) {
      const station = this.stations[i]
      this.node.position.set(station.x, station.y + .08 + Math.sin(t * 2.2 + i) * .025, station.z)
      this.node.rotation.set(0, station.angle, 0)
      this.node.scale.setScalar(.94)
      this.node.updateMatrix()
      this.place(this.workers[0], i, 0, .20, 0)
      this.place(this.workers[1], i, 0, .414, 0)
      this.place(this.workers[2], i, 0, .219, -.09, 1, station.level === 3 ? '#f3c46d' : '#fff0cf')
    }
    for (const m of this.workers) {
      m.count = workerCount
      if (workerCount) m.instanceMatrix.needsUpdate = true
      if (m.instanceColor && workerCount) m.instanceColor.needsUpdate = true
    }
    const [hull, deck, cabin, roof, windows, mast, flag, ring, stripes, crates] = this.boats
    let stripeCount = 0, crateCount = 0, ferries = 0, cargoCount = 0
    this.agents.boats.forEach((boat, i) => {
      const x = T.MathUtils.lerp(boat.lastX, boat.x, alpha), z = T.MathUtils.lerp(boat.lastZ, boat.z, alpha)
      const water = tier === 'Low' ? flatWater : surface(x, z, t, rain)
      const ferry = boat.kind === 'ferry', cargo = boat.kind === 'cargo'
      this.node.position.set(x, water.y + .18, z)
      const localX = Math.cos(boat.heading) * water.dx - Math.sin(boat.heading) * water.dz
      const localZ = Math.sin(boat.heading) * water.dx + Math.cos(boat.heading) * water.dz
      this.node.rotation.set(-localZ * .55, boat.heading, localX * .60 + boat.lean, 'YXZ')
      this.node.scale.setScalar(cargo ? 1.85 : ferry ? 1.25 : 1)
      this.node.updateMatrix()
      this.place(hull, i, 0, 0, 0, 1, cargo ? '#3c6269' : ferry ? '#386c68' : ['#98613f', '#955d4b', '#707f71'][i % 3])
      this.place(deck, i, 0, .055, 0)
      this.place(cabin, i, 0, .31, .13)
      this.place(roof, i, 0, .56, .13, 1, ferry ? '#b95745' : ['#6b9b91', '#c77d63', '#dbb777'][i % 3])
      if (cargo) {
        cargoCount++
        for (let n = 0; n < 4; n++) this.place(crates, crateCount++, n % 2 * .24 - .12, .24, -.42 - Math.floor(n / 2) * .19,
          1, ['#bc654b', '#e7bd79', '#709f92', '#dd9074'][n])
      }
      if (ferry) {
        ferries++
        for (let band = 0; band < 4; band++) this.place(stripes, stripeCount++, -.27 + band * .175, .62, .13)
      }
      this.place(windows, i * 2, -.17, .35, -.17)
      this.place(windows, i * 2 + 1, .17, .35, -.17)
      this.place(mast, i, 0, .74, .31)
      this.place(flag, i, .13, .97, .31, 1, undefined, -.1)
      this.place(ring, i, .47, .11, .20)
    })
    this.boats.forEach((m, i) => { m.count = this.agents.boats.length * (i === 4 ? 2 : 1) })
    stripes.count = stripeCount
    crates.count = crateCount
    this.canvas.dataset.workers = String(workerCount)
    this.canvas.dataset.cargo = String(cargoCount)
    this.canvas.dataset.ferries = String(ferries)
    for (const mesh of [...this.guests, ...this.boats]) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    this.canvas.dataset.guests = String(count)
    this.canvas.dataset.boats = String(this.agents.boats.length)
    this.canvas.dataset.umbrellas = String(this.bubbleRain ? count : 0)
  }
}
