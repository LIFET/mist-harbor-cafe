import type { Building, BuildingType, Rotation, Tile } from '../types'
import { center, footprint } from './Catalog'
import { Grid, SPRING, islandAt, tileKey } from './Grid'

type Site = Pick<Building, 'type' | 'x' | 'z' | 'rot'>
export interface SynergyLink { label: string; target?: Site }
export interface Bonuses {
  price: number; speed: number; seats: number; rep: number; landmarkRep: number
  festivalRep: number; patience: number; lamp: boolean; view: boolean; spring: boolean
  gelato: boolean; export: boolean; boat: number; storage: number
}
export interface Synergies extends Bonuses { links: SynergyLink[] }
export const PRODUCERS: ReadonlySet<BuildingType> = new Set(['garden', 'farm', 'dairy', 'mill', 'icehouse', 'roastery', 'kitchen'])
export const SHOPS: ReadonlySet<BuildingType> = new Set(['cafe', 'parlor', 'bakery'])
const cardinals = [[0, -1], [0, 1], [-1, 0], [1, 0]]
const LANDMARKS = {
  bookstore: [.25, '书店'], fountain: [.15, '喷泉'], bandstand: [.25, '音乐亭'], wheel: [.4, '摩天轮'],
} as const

function blank(): Synergies {
  return { links: [], price: 0, speed: 1, seats: 0, rep: 0, landmarkRep: 0, festivalRep: 0, patience: 1,
    lamp: false, view: false, spring: false, gelato: false, export: false, boat: 1, storage: 0 }
}

function gap(a: Site, b: Site) {
  const [aw, ah] = footprint(a.type, a.rot), [bw, bh] = footprint(b.type, b.rot)
  return Math.max(0, a.x - (b.x + bw - 1), b.x - (a.x + aw - 1), a.z - (b.z + bh - 1), b.z - (a.z + ah - 1))
}

function apply(a: Site, b: Site, out: Synergies) {
  const label = (name: string) => out.links.push({ label: name, target: b })
  const p = center(a), q = center(b)
  const distance = (p.x - q.x) ** 2 + (p.z - q.z) ** 2
  const shop = SHOPS.has(a.type)
  if ((a.type === 'pier' || a.type === 'harbor') && b.type === 'lighthouse' && distance <= 100) {
    out.boat = .8
    label('−20% 船间隔')
  }
  if (shop && b.type === 'lamp' && distance <= 9) {
    out.lamp = true
    label('夜间耐心 +40%')
  }
  if (shop && Object.hasOwn(LANDMARKS, b.type) && distance <= 16) {
    const [rep, name] = LANDMARKS[b.type as keyof typeof LANDMARKS]
    if (b.type === 'bookstore') {
      out.rep += rep
      out.patience = 1.3
    } else {
      out.landmarkRep += rep
      if (b.type === 'wheel') out.festivalRep += rep
    }
    label('+' + rep + ' 声望 · ' + name)
  }
  if (gap(a, b) > 1) return
  const counter = a.type === 'cafe' || a.type === 'parlor'
  if (counter && b.type === 'flower') { out.price += .12; label('+12% 花箱') }
  if (counter && b.type === 'terrace') { out.price += .18; out.seats += 2; label('+18% 露台 · +2 席') }
  if (shop && b.type === 'florist') { out.price += .15; out.rep += .3; label('+15% 花房 · +0.3 声望') }
  if (a.type === 'bakery' && b.type === 'mill') { out.speed = 1.35; label('+35% 风车加速') }
  if (a.type === 'roastery' && b.type === 'garden') { out.speed = 1.25; label('+25% 豆田加速') }
  if (a.type === 'mill' && b.type === 'farm') { out.speed = 1.3; label('+30% 麦田加速') }
  if (a.type === 'parlor' && (b.type === 'dairy' || b.type === 'icehouse')) {
    out.speed = 1.2; out.gelato = true; label('+20% 冰饮加速 · 解锁冰淇淋')
  }
  if (a.type === 'warehouse' && PRODUCERS.has(b.type)) { out.storage += 12; label('+12 岛仓') }
  if (a.type === 'trader' && (b.type === 'harbor' || b.type === 'warehouse')) { out.export = true; label('解锁远洋出口') }
}

export class Synergy {
  private version = -1
  private cache = new Map<number, Synergies>()
  private sites = new Map<BuildingType, Building[]>()
  constructor(private grid: Grid) {}

  private sync() {
    if (this.version === this.grid.pathVersion) return
    this.version = this.grid.pathVersion
    this.cache.clear()
    this.sites.clear()
    for (const b of this.grid.buildings.values()) {
      const list = this.sites.get(b.type)
      if (list) list.push(b)
      else this.sites.set(b.type, [b])
    }
  }

  list(type: BuildingType): readonly Building[] {
    this.sync()
    return this.sites.get(type) ?? []
  }

  for(b: Building) {
    this.sync()
    let result = this.cache.get(b.id)
    if (!result) {
      result = this.calculate(b, b.id)
      this.cache.set(b.id, result)
    }
    return result
  }

  preview(type: BuildingType, tile: Tile, rot: Rotation) {
    return this.calculate({ ...tile, type, rot })
  }

  private calculate(site: Site, exclude?: number) {
    const out = blank()
    const [w, h] = footprint(site.type, site.rot)
    const edge = () => {
      for (let dz = 0; dz < h; dz++) for (let dx = 0; dx < w; dx++) {
        if (cardinals.some(([x, z]) => !this.grid.indices.has(tileKey(site.x + dx + x, site.z + dz + z)))) return true
      }
      return false
    }
    if ((site.type === 'cafe' || site.type === 'parlor') && edge()) {
      out.view = true
      out.price += .25
      out.links.push({ label: '+25% 海景' })
    }
    if (SHOPS.has(site.type) && islandAt(site.x, site.z)?.id === 'market'
      && site.x <= SPRING.x + 2 && site.x + w - 1 >= SPRING.x - 2
      && site.z <= SPRING.z + 2 && site.z + h - 1 >= SPRING.z - 2) {
      out.spring = true
      out.links.push({ label: '+15% 客流与售价 · 温泉', target: { ...SPRING, type: 'path', rot: 0 } })
    }
    const radius = site.type === 'lighthouse' || site.type === 'pier' || site.type === 'harbor' ? 11
      : SHOPS.has(site.type) || site.type === 'lamp' || Object.hasOwn(LANDMARKS, site.type) ? 5 : 1
    const ids = new Set<number>()
    for (let z = site.z - radius; z < site.z + h + radius; z++) for (let x = site.x - radius; x < site.x + w + radius; x++) {
      const id = this.grid.at(x, z)
      if (id > 0 && id !== exclude) ids.add(id)
    }
    for (const id of ids) {
      const neighbor = this.grid.buildings.get(id)!
      const before = out.links.length
      apply(site, neighbor, out)
      if (out.links.length === before) {
        const reverse = blank()
        apply(neighbor, site, reverse)
        for (const link of reverse.links) out.links.push({ label: link.label, target: neighbor })
      }
    }
    out.price = Math.min(.45, out.price)
    return out
  }
}
