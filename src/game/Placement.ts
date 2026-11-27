import * as T from 'three'
import type { BuildingType, Rotation, Tile } from '../types'
import { Buildings, PICK_LAYER } from './Buildings'
import { CameraRig } from './CameraRig'
import { GUIDE, center, footprint } from './Catalog'
import { Synergy } from './Synergy'
import { Grid, LEVEL_HEIGHT } from './Grid'

type Mode = BuildingType | 'demolish' | null
interface Pointer { x: number; y: number; t: number; sx: number; sy: number; dragged: boolean; button: number }
interface Actions { place: (type: BuildingType, tile: Tile, rot: Rotation) => boolean; select: (id: number | null) => void; demolish: (id: number) => void; invalid: () => void; update: () => void; preview: (labels: string[]) => void }

export class Placement {
  mode: Mode = null
  rot: Rotation = 0
  guide = true
  selected: number | null = null
  tile: Tile | null = null
  valid = true
  synergyAnchor: T.Vector3 | null = null
  private previewKey = ''
  private dirty = true
  private ndc = new T.Vector2()
  private hitPoint = new T.Vector3()
  private hits: T.Intersection[] = []
  private ray = new T.Raycaster()
  private plane = new T.Plane(new T.Vector3(0, 1, 0), 0)
  private pointers = new Map<number, Pointer>()
  private gesture = false
  private gestureStart = 0
  private gestureMoved = false
  private hover: { x: number; y: number } | null = null

  constructor(private canvas: HTMLCanvasElement, private rig: CameraRig, private grid: Grid, private views: Buildings, private synergy: Synergy, private actions: Actions) {
    this.ray.layers.set(PICK_LAYER)
    canvas.addEventListener('contextmenu', e => e.preventDefault())
    canvas.addEventListener('pointerdown', this.down)
    canvas.addEventListener('pointermove', this.move)
    canvas.addEventListener('pointerup', this.up)
    canvas.addEventListener('pointercancel', this.cancel)
    canvas.addEventListener('lostpointercapture', this.cancel)
    canvas.addEventListener('pointerleave', () => { if (!this.pointers.size) { this.hover = null; this.dirty = true } })
    canvas.addEventListener('wheel', e => {
      e.preventDefault()
      this.rig.zoomBy(Math.exp(-e.deltaY * .0014))
    }, { passive: false })
    window.addEventListener('keydown', e => {
      if (e.repeat || document.querySelector('dialog[open]') || (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return
      if (e.key.toLowerCase() === 'r') this.rotate()
      if (e.key === 'Escape') this.choose(null)
    })
  }

  choose(mode: Mode) {
    this.dirty = true
    this.mode = mode
    this.rot = 0
    this.selected = null
    this.actions.select(null)
    this.actions.update()
  }

  rotate() {
    if (!this.mode || this.mode === 'demolish') return
    this.dirty = true
    this.rot = ((this.rot + 90) % 360) as Rotation
    this.actions.update()
  }

  invalidate() { this.dirty = true }

  private cast(x: number, y: number, pick = false) {
    const b = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(this.ndc.set((x - b.left) / b.width * 2 - 1, -(y - b.top) / b.height * 2 + 1), this.rig.camera)
    let point: T.Vector3 | null = null
    for (let level = 2; level >= 0; level--) {
      const elevation = level * LEVEL_HEIGHT
      this.plane.constant = -elevation
      const hit = this.ray.ray.intersectPlane(this.plane, this.hitPoint)
      if (hit && this.grid.elevation(Math.floor(hit.x), Math.floor(hit.z)) === elevation) {
        point = hit
        break
      }
    }
    if (!point) {
      this.plane.constant = 0
      point = this.ray.ray.intersectPlane(this.plane, this.hitPoint)
    }
    this.hits.length = 0
    if (pick) this.ray.intersectObjects(this.views.picks.children, false, this.hits)
    const hit = this.hits[0]
    return { point, id: hit ? hit.object.userData.id as number : null }
  }

  private anchor(type: BuildingType, point: T.Vector3) {
    const [w, h] = footprint(type, this.rot)
    return { x: Math.floor(point.x - (w - 1) / 2), z: Math.floor(point.z - (h - 1) / 2) }
  }

  private down = (e: PointerEvent) => {
    if (e.button > 2) return
    this.canvas.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp, dragged: false, button: e.button })
    this.dirty = true
    this.hover = { x: e.clientX, y: e.clientY }
    if (this.pointers.size > 1) {
      if (!this.gesture) {
        this.gestureStart = e.timeStamp
        this.gestureMoved = e.pointerType !== 'touch'
      } else if (this.pointers.size > 2) this.gestureMoved = true
      this.gesture = true
      this.hover = null
    }
  }

  private move = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId)
    if (!this.gesture && (!this.hover || (e.clientX - this.hover.x) ** 2 + (e.clientY - this.hover.y) ** 2 > 4)) {
      this.hover = { x: e.clientX, y: e.clientY }
      this.dirty = true
    }
    if (!p) return
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 8) p.dragged = true
    if (this.gesture && p.dragged) this.gestureMoved = true
    if (this.pointers.size === 2 && this.gestureMoved) {
      const other = [...this.pointers.values()].find(p2 => p2 !== p)!
      const ax = p.x - other.x, ay = p.y - other.y
      const bx = e.clientX - other.x, by = e.clientY - other.y
      this.rig.pan(dx * .5, dy * .5)
      const before = Math.hypot(ax, ay)
      if (before > 8) this.rig.zoomBy(Math.hypot(bx, by) / before)
      const angle = Math.atan2(by, bx) - Math.atan2(ay, ax)
      this.rig.orbit(-Math.atan2(Math.sin(angle), Math.cos(angle)))
    } else if (p.dragged && !this.gesture) {
      if (p.button === 2) this.rig.orbit(-dx * .008, dy * .006)
      else if (!this.mode || p.button === 1) this.rig.pan(dx, dy)
    }
    p.x = e.clientX
    p.y = e.clientY
  }

  private up = (e: PointerEvent) => {
    this.dirty = true
    const p = this.pointers.get(e.pointerId)
    this.pointers.delete(e.pointerId)
    const gesture = this.gesture
    if (!this.pointers.size) {
      this.gesture = false
      if (gesture && !this.gestureMoved && e.timeStamp - this.gestureStart < 280) this.rotate()
    }
    if (!p || gesture || p.button !== 0 || p.dragged || Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 8 || e.timeStamp - p.t >= 280) return
    const { point, id } = this.cast(e.clientX, e.clientY, !this.mode || this.mode === 'demolish')
    if (!point) return
    if (!this.mode && this.guide && point.x >= GUIDE.x && point.x < GUIDE.x + 2 && point.z >= GUIDE.z && point.z < GUIDE.z + 2) {
      this.actions.place('cafe', GUIDE, 0)
      return
    }
    if (this.mode === 'demolish') {
      if (id) this.actions.demolish(id)
      else this.actions.invalid()
    } else if (this.mode) {
      this.actions.place(this.mode, this.anchor(this.mode, point), this.rot)
    } else {
      this.selected = id
      this.actions.select(id)
    }
    if (e.pointerType === 'touch') this.hover = null
  }

  private cancel = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return
    this.gestureMoved = true
    if (!this.pointers.size) this.gesture = false
    this.hover = null
    this.dirty = true
  }

  update() {
    if (!this.dirty) return
    this.dirty = false
    const type = this.mode && this.mode !== 'demolish' ? this.mode : null
    const demolishing = this.mode === 'demolish'
    const mouse = (type || demolishing) && !this.rig.moving && !this.gesture && this.hover
      ? this.cast(this.hover.x, this.hover.y, demolishing) : null
    this.tile = type && mouse?.point ? this.anchor(type, mouse.point) : null
    this.valid = Boolean(type && this.tile && this.grid.canPlace(type, this.tile, this.rot))
    if (type) this.views.showGhost(type, this.tile, this.rot, this.valid)
    else if (!this.mode && this.guide && !this.gesture) this.views.showGhost('cafe', GUIDE, 0, true)
    else this.views.showGhost(null, null, 0, false)
    const site = type && this.tile && this.valid ? { ...this.tile, type, rot: this.rot } : null
    const key = site ? `${type}/${site.x}/${site.z}/${site.rot}/${this.grid.pathVersion}` : ''
    if (key !== this.previewKey) {
      this.previewKey = key
      const links = site ? this.synergy.preview(site.type, site, site.rot).links : []
      this.canvas.dataset.synergyLinks = String(this.views.showSynergy(site, links))
      this.actions.preview([...new Set(links.map(link => link.label))])
      if (site && links.length) {
        const p = center(site)
        const y = this.grid.buildingElevation(site.type, site.x, site.z, site.rot) + 2.12
        this.synergyAnchor = new T.Vector3(p.x, y, p.z)
      } else this.synergyAnchor = null
    }
    const id = this.selected ?? (demolishing ? mouse?.id : null)
    this.views.highlight(id ? this.grid.buildings.get(id) : undefined, this.selected !== null)
    this.canvas.dataset.preview = this.tile ? this.valid ? 'valid' : 'invalid' : ''
    this.canvas.style.cursor = type || this.mode === 'demolish' ? 'crosshair' : 'grab'
  }
}
