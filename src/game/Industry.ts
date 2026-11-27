import type { Building, BuildingType, Inventory, SaveV2, Stock } from '../types'
import { Grid, islandAt } from './Grid'
import { Synergy } from './Synergy'

export const STOCK: Record<Stock, { name: string; cap: number }> = {
  beans: { name: '原豆', cap: 20 }, roast: { name: '烘焙豆', cap: 16 },
  wheat: { name: '小麦', cap: 20 }, flour: { name: '面粉', cap: 16 },
  milk: { name: '牛奶', cap: 16 }, cheese: { name: '芝士', cap: 12 }, ice: { name: '冰块', cap: 16 },
}
export const STOCK_IDS = Object.keys(STOCK) as Stock[]
interface RecipeNode { input?: Stock; output: Stock; seconds: number; reserve?: number }
export const PRODUCTION: Partial<Record<BuildingType, RecipeNode>> = {
  garden: { output: 'beans', seconds: 12 }, farm: { output: 'wheat', seconds: 11 },
  dairy: { output: 'milk', seconds: 14 }, icehouse: { output: 'ice', seconds: 13 },
  roastery: { input: 'beans', output: 'roast', seconds: 9 },
  mill: { input: 'wheat', output: 'flour', seconds: 9 },
  kitchen: { input: 'milk', output: 'cheese', seconds: 12, reserve: 3 },
}
export const stocked = (state: SaveV2, need: Inventory) =>
  (Object.keys(need) as Stock[]).every(key => state[key] >= need[key]!)

export class Industry {
  private version = -1
  private producers: { b: Building; recipe: RecipeNode; island: string }[] = []
  private localCaps = new Map<string, number>()
  private globalExtra = 0

  constructor(private state: SaveV2, private grid: Grid, private synergy: Synergy) {}

  private sync() {
    if (this.version === this.grid.pathVersion) return
    this.version = this.grid.pathVersion
    this.producers = []
    this.localCaps.clear()
    this.globalExtra = 0
    for (const b of this.grid.buildings.values()) {
      const island = islandAt(b.x, b.z)?.id ?? 'main'
      const recipe = PRODUCTION[b.type]
      if (recipe) this.producers.push({ b, recipe, island })
      if (b.type !== 'warehouse') continue
      const extra = this.synergy.for(b).storage
      this.localCaps.set(island, (this.localCaps.get(island) ?? 0) + extra)
      this.globalExtra += 15 + extra
    }
  }

  capacity(key: Stock, island?: string) {
    this.sync()
    const tech = this.state.tech.logistics ? 15 : 0
    return STOCK[key].cap + tech + (island ? this.localCaps.get(island) ?? 0 : this.globalExtra)
  }

  take(need: Inventory, island?: string) {
    if (!stocked(this.state, need)) return false
    const bins = this.state.islandStock
    for (const key of Object.keys(need) as Stock[]) {
      let remaining = need[key]!
      this.state[key] -= remaining
      const takeFrom = (bin: Inventory | undefined) => {
        if (!bin || !remaining) return
        const quantity = Math.min(remaining, bin[key] ?? 0)
        bin[key] = (bin[key] ?? 0) - quantity
        remaining -= quantity
      }
      if (island) takeFrom(bins[island])
      for (const [id, bin] of Object.entries(bins)) if (id !== island) takeFrom(bin)
    }
    return true
  }

  update(dt: number, rawMultiplier: number, speed: (b: Building) => number) {
    this.sync()
    const state = this.state
    for (const { b, recipe, island } of this.producers) {
      const { input, output, seconds, reserve = 0 } = recipe
      const bin = state.islandStock[island] ??= {}
      if (state[output] >= this.capacity(output) || (bin[output] ?? 0) >= this.capacity(output, island)) continue
      if (input && state[input] <= reserve) continue
      const progress = (state.production[b.id] ?? 0) + dt * speed(b) * this.synergy.for(b).speed
        * (1 + .15 * (b.level - 1)) * (input ? 1 : rawMultiplier)
      if (progress < seconds) {
        state.production[b.id] = progress
        continue
      }
      if (input) {
        this.take({ [input]: 1 }, island)
        state.processed++
      }
      bin[output] = (bin[output] ?? 0) + 1
      state[output]++
      state.production[b.id] = progress - seconds
    }
  }
}
