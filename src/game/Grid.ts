import type { Building, BuildingType, Rotation, Tile } from '../types'
import { footprint } from './Catalog'

export const LEVEL_HEIGHT = .35
export const ISLANDS = [
  { id: 'main', name: '主港咖啡岛', short: '主岛', x: -8, z: -8, width: 17, depth: 17, bit: 0, cx: .5, cz: .5, radius: 9.8, square: 1 },
  { id: 'estate', name: '梯田庄园岛', short: '庄园', x: -28, z: -5, width: 13, depth: 13, bit: 4, cx: -21.5, cz: 1.5, radius: 7.4, square: 1 },
  { id: 'workshop', name: '风车工坊岛', short: '工坊', x: 15, z: -2, width: 11, depth: 11, bit: 8, cx: 20.5, cz: 3.5, radius: 6.5, square: 1 },
  { id: 'market', name: '观星温泉市集岛', short: '市集', x: -24, z: -23, width: 13, depth: 11, bit: 16, cx: -17.5, cz: -17.5, radius: 7, square: .75 },
  { id: 'oceanport', name: '灯塔远洋港', short: '远洋港', x: 11, z: -25, width: 9, depth: 9, bit: 32, cx: 15.5, cz: -20.5, radius: 5.5, square: 1 },
] as const
export type Island = typeof ISLANDS[number]
export const isOpen = (island: Island, mask: number) => !island.bit || Boolean(island.bit & mask)
export const islandAt = (x: number, z: number) => ISLANDS.find(i => x >= i.x && x < i.x + i.width && z >= i.z && z < i.z + i.depth)
export const mainRadius = (mask: number) => mask & 2 ? ISLANDS[0].radius : mask & 1 ? 7.5 : 6.15
export const SAVE_MASK = 63
export const MAX_BUILDINGS = ISLANDS.reduce((total, island) => total + island.width * island.depth, 0)
export const BRIDGES = [
  { bit: 4, cells: Array.from({ length: 7 }, (_, i) => ({ x: -15 + i, z: 1 })) },
  { bit: 8, cells: Array.from({ length: 6 }, (_, i) => ({ x: 9 + i, z: 3 })) },
]
export const SPRING = { x: -18, z: -18 }
export const FERRY_ROUTES = [
  { from: 0, to: 3, bit: 16, start: { x: -6.2, z: -9.9 }, stop: { x: -14.5, z: -9.3 }, bend: { x: -1, z: -13 }, night: false },
  { from: 3, to: 4, bit: 48, start: { x: -9.1, z: -18 }, stop: { x: 8.9, z: -21 }, bend: { x: -.5, z: -23.8 }, night: true },
  { from: 0, to: 4, bit: 32, start: { x: 4.5, z: -10.8 }, stop: { x: 13.5, z: -14 }, bend: { x: 11.6, z: -9 }, night: true },
] as const
export const ferryOpen = (route: typeof FERRY_ROUTES[number], mask: number) => (mask & route.bit) === route.bit
export const FERRY_LANDINGS = [
  { island: 0, bit: 16, x: -6, z: -8 },
  { island: 0, bit: 32, x: 4, z: -8 },
  { island: 3, bit: 16, x: -15, z: -13 },
  { island: 3, bit: 48, x: -12, z: -18 },
  { island: 4, bit: 32, x: 13, z: -17 },
  { island: 4, bit: 48, x: 11, z: -21 },
]
export const landingFor = (route: typeof FERRY_ROUTES[number], destination: boolean) => {
  const island = destination ? route.to : route.from
  const berth = destination ? route.stop : route.start
  return FERRY_LANDINGS.find(landing => landing.island === island
    && Math.hypot(landing.x + .5 - berth.x, landing.z + .5 - berth.z) < 4.5)!
}
export function ferryPosition(route: typeof FERRY_ROUTES[number], t: number, out: Tile) {
  const u = 1 - t
  out.x = u * u * route.start.x + 2 * u * t * route.bend.x + t * t * route.stop.x
  out.z = u * u * route.start.z + 2 * u * t * route.bend.z + t * t * route.stop.z
  return out
}
const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]]
export const tileKey = (x: number, z: number) => `${x},${z}`
const distance = (a: Tile, b: Tile) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z)

export class Grid {
  readonly tiles: Tile[] = []
  readonly height: Uint8Array
  readonly occupancy: Int16Array
  readonly buildings = new Map<number, Building>()
  readonly indices = new Map<string, number>()
  private bridgeCells = new Set<string>()
  private paths = new Map<string, Tile[] | null>()
  pathVersion = 0

  constructor(public islets = 0) {
    const add = (x: number, z: number) => {
      const key = tileKey(x, z)
      if (this.indices.has(key)) return
      this.indices.set(key, this.tiles.length)
      this.tiles.push({ x, z })
    }
    for (const island of ISLANDS) {
      for (let z = island.z; z < island.z + island.depth; z++) {
        for (let x = island.x; x < island.x + island.width; x++) add(x, z)
      }
    }
    for (const bridge of BRIDGES) for (const tile of bridge.cells) add(tile.x, tile.z)
    this.occupancy = new Int16Array(this.tiles.length)
    this.height = Uint8Array.from(this.tiles, ({ x, z }) => {
      const island = islandAt(x, z)
      if (!island) return 0
      const dx = x + .5 - island.cx, dz = z + .5 - island.cz
      switch (island.id) {
        case 'estate': return dx <= -2 ? 2 : dx <= 1 ? 1 : 0
        case 'workshop': return dz <= -1 ? 1 : 0
        case 'market': return Math.max(Math.abs(dx), Math.abs(dz)) >= 4 ? 1 : 0
        case 'oceanport': return dz <= -1 ? 2 : 1
        default: return 0
      }
    })
    this.unlock(islets)
  }

  private invalidate() {
    this.pathVersion++
    this.paths.clear()
  }

  unlock(mask: number) {
    this.islets = mask
    this.bridgeCells.clear()
    for (const bridge of BRIDGES) if (mask & bridge.bit) {
      for (const tile of bridge.cells) this.bridgeCells.add(tileKey(tile.x, tile.z))
    }
    const radius = mask & 2 ? 8 : mask & 1 ? 5 : 3
    this.tiles.forEach(({ x, z }, index) => {
      const main = Math.abs(x) <= radius && Math.abs(z) <= radius
      const starter = x === 0 && z >= 3 && z <= 4
      const island = islandAt(x, z)
      const satellite = island?.bit && isOpen(island, mask)
      if (this.occupancy[index] < 0 || this.buildings.size === 0) {
        this.occupancy[index] = main || starter || satellite || this.bridgeCells.has(tileKey(x, z)) ? -1 : -2
      }
    })
    this.invalidate()
  }

  at(x: number, z: number) {
    const index = this.indices.get(tileKey(x, z))
    return index === undefined ? -2 : this.occupancy[index]
  }

  elevation(x: number, z: number) {
    const index = this.indices.get(tileKey(x, z))
    return index === undefined ? 0 : this.height[index] * LEVEL_HEIGHT
  }

  buildingElevation(type: BuildingType, x: number, z: number, rot: Rotation) {
    const [w, h] = footprint(type, rot)
    let elevation = 0
    for (let dz = 0; dz < h; dz++) for (let dx = 0; dx < w; dx++) {
      elevation = Math.max(elevation, this.elevation(x + dx, z + dz))
    }
    return elevation
  }

  isReservedLanding(x: number, z: number) {
    return FERRY_LANDINGS.some(landing => x === landing.x && z === landing.z)
  }

  isLanding(x: number, z: number) {
    return FERRY_LANDINGS.some(landing => x === landing.x && z === landing.z && (this.islets & landing.bit) === landing.bit)
  }

  isLandmark(x: number, z: number) {
    return Math.abs(x - SPRING.x) <= 1 && Math.abs(z - SPRING.z) <= 1
  }

  isBridge(x: number, z: number) { return this.bridgeCells.has(tileKey(x, z)) }

  private cells(type: BuildingType, tile: Tile, rot: Rotation) {
    const [w, h] = footprint(type, rot)
    return Array.from({ length: w * h }, (_, i) => ({ x: tile.x + i % w, z: tile.z + Math.floor(i / w) }))
  }

  canPlace(type: BuildingType, tile: Tile, rot: Rotation) {
    return this.cells(type, tile, rot).every(({ x, z }) => this.at(x, z) === -1 && !this.isBridge(x, z) && !this.isLandmark(x, z) && !this.isReservedLanding(x, z))
  }

  add(building: Building) {
    if (this.buildings.has(building.id) || !this.canPlace(building.type, building, building.rot)) return false
    this.buildings.set(building.id, building)
    for (const tile of this.cells(building.type, building, building.rot)) this.occupancy[this.indices.get(tileKey(tile.x, tile.z))!] = building.id
    this.invalidate()
    return true
  }

  remove(building: Building) {
    for (const tile of this.cells(building.type, building, building.rot)) this.occupancy[this.indices.get(tileKey(tile.x, tile.z))!] = -1
    this.buildings.delete(building.id)
    this.invalidate()
  }

  walkable(tile: Tile) {
    const type = this.buildings.get(this.at(tile.x, tile.z))?.type
    return type === 'path' || type === 'pier' || type === 'harbor' || type === 'ferry' || this.isBridge(tile.x, tile.z) || (this.at(tile.x, tile.z) === -1 && this.isLanding(tile.x, tile.z))
  }

  entrances(b: Building): Tile[] {
    const [w, h] = footprint(b.type, b.rot)
    const edges: Tile[][] = [
      Array.from({ length: h }, (_, i) => ({ x: b.x + w, z: b.z + h - 1 - i })),
      Array.from({ length: w }, (_, i) => ({ x: b.x + w - 1 - i, z: b.z - 1 })),
      Array.from({ length: h }, (_, i) => ({ x: b.x - 1, z: b.z + i })),
      Array.from({ length: w }, (_, i) => ({ x: b.x + i, z: b.z + h })),
    ]
    const front = b.rot / 90
    return [...edges[front], ...edges.flatMap((edge, i) => i === front ? [] : edge)].filter(t => this.walkable(t))
  }

  route(from: Tile, to: Tile): Tile[] | null {
    const start = this.indices.get(tileKey(from.x, from.z))
    const end = this.indices.get(tileKey(to.x, to.z))
    if (start === undefined || end === undefined || !this.walkable(to)) return null
    const key = `${start}:${end}`
    if (this.paths.has(key)) return this.paths.get(key)!
    const open = [start]
    const costs = new Float32Array(this.tiles.length).fill(Infinity)
    const previous = new Int16Array(this.tiles.length).fill(-1)
    costs[start] = 0
    while (open.length) {
      let best = 0
      for (let i = 1; i < open.length; i++) {
        if (costs[open[i]] + distance(this.tiles[open[i]], to) < costs[open[best]] + distance(this.tiles[open[best]], to)) best = i
      }
      const current = open.splice(best, 1)[0]
      if (current === end) {
        const route: Tile[] = []
        for (let at = end; at !== start; at = previous[at]) route.push(this.tiles[at])
        route.reverse()
        this.paths.set(key, route)
        return route
      }
      const { x, z } = this.tiles[current]
      for (const [dx, dz] of NEIGHBORS) {
        const next = { x: x + dx, z: z + dz }
        const index = this.indices.get(tileKey(next.x, next.z))
        if (index === undefined || !this.walkable(next) || costs[index] <= costs[current] + 1) continue
        costs[index] = costs[current] + 1
        previous[index] = current
        if (!open.includes(index)) open.push(index)
      }
    }
    this.paths.set(key, null)
    return null
  }
}
