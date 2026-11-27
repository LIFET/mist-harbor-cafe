import type { Building, BuildingType, Command, Inventory, PriceTier, Recipe, SaveV2, TechId, Tile } from '../types'
import { center } from './Catalog'
import { CONTRACTS, Events } from './Events'
import { Grid, islandAt } from './Grid'
import { Industry, stocked } from './Industry'
import { crew, dailyWages, efficiency, roleFor, staffCost } from './Staff'
import { Synergy, SHOPS } from './Synergy'
import { TECH, canResearch } from './Tech'
import type { HarborTime } from './TimeOfDay'

export const RECIPES = {
  americano: { fair: 12, seconds: 3.5, name: '美式', need: '原豆或烘焙豆' },
  latte: { fair: 20, seconds: 5, name: '拿铁', need: '原豆 + 牛奶' },
  pourover: { fair: 26, seconds: 5.5, name: '精品手冲', need: '烘焙豆' },
  croissant: { fair: 18, seconds: 4, name: '黄金可颂', need: '面粉 · 基础面团售价 ×0.75' },
  cake: { fair: 34, seconds: 6, name: '海盐芝士蛋糕', need: '面粉 + 芝士' },
  gelato: { fair: 28, seconds: 4.5, name: '海港冰淇淋', need: '牛奶 + 冰块 · 奶昔替代' },
  combo: { fair: 40, seconds: 6, name: '精品下午茶套餐', need: '原豆或烘焙豆 + 牛奶 + 面粉' },
} satisfies Record<Recipe, { fair: number; seconds: number; name: string; need: string }>
export const RECIPE_IDS = Object.keys(RECIPES) as Recipe[]
export const PRICE_TIERS: readonly PriceTier[] = ['friendly', 'standard', 'gourmet']
export const PRICE_NAMES: Record<PriceTier, string> = { friendly: '亲民', standard: '标准', gourmet: '精品' }
export const priceFactor = (state: SaveV2, tier: PriceTier) => tier === 'friendly' ? .85 : tier === 'standard' ? 1 : state.tech.grand_harbor ? 1.35 : 1.25
export const demand = (factor: number) => Math.min(1.35, Math.max(.45, 1.35 - factor))
export const BOAT_INTERVAL = 18
export const OFFLINE_LIMIT = 8 * 3600
export const softCap = (coins: number) => 1 / (1 + coins / 8000)
export const MILESTONES = [
  { rep: 8, bit: 1, island: 0, name: '主岛开垦', detail: '主岛开放至 11×11' },
  { rep: 18, bit: 2 | 4, island: 1, name: '主岛与庄园木桥', detail: '主岛开放至 17×17，西桥连通梯田庄园岛' },
  { rep: 35, bit: 8, island: 2, name: '通往工坊的木桥', detail: '东桥连通风车工坊岛' },
  { rep: 55, bit: 16, island: 3, name: '市集渡轮', detail: '开通观星温泉市集岛渡轮' },
  { rep: 80, bit: 32, island: 4, name: '远洋港夜航', detail: '开通灯塔远洋港夜航渡轮' },
]
export const QUESTS: Record<string, { name: string; target: number }> = {
  service: { name: '今日服务 12 位客人', target: 12 },
  lattes: { name: '卖出 5 杯拿铁', target: 5 },
  reputation: { name: '声望达到 8，扩建主岛', target: 8 },
  lighthouse: { name: '建一座灯塔，让夜船更快', target: 1 },
  bridge: { name: '开通通往庄园的木桥', target: 1 },
  synergy: { name: '为店铺激活一项价格协同', target: 1 },
  industry: { name: '累计加工 5 份货物', target: 5 },
  staff: { name: '为港口雇用一名员工', target: 1 },
  tech: { name: '研发一项经营科技', target: 1 },
  export: { name: '完成首单远洋出口', target: 1 },
}
export function offlineAward(state: SaveV2, now: number) {
  const away = Math.min(OFFLINE_LIMIT, Math.max(0, (now - state.lastSettledAt) / 1000))
  return { away, amount: state.lastIncomePerSec * away * 0.5 }
}

export interface Order { recipe: Recipe; need: Inventory; pay: number; seconds: number; fallback?: string }
const MENUS: Partial<Record<BuildingType, Recipe[]>> = {
  cafe: ['americano', 'latte', 'pourover', 'combo', 'croissant'],
  bakery: ['croissant', 'cake', 'combo'],
  parlor: ['gelato'],
}

export class Economy {
  readonly synergy: Synergy
  readonly industry: Industry
  readonly events: Events
  private earnings = 0
  private elapsed = 0
  private questClock = 1
  private day = 0

  constructor(public state: SaveV2, private grid: Grid, private emit: (command: Command) => void) {
    this.synergy = new Synergy(grid)
    this.industry = new Industry(state, grid, this.synergy)
    this.events = new Events(state, this.synergy, b => {
      this.state.rep += 2
      this.emit({ kind: 'firework', at: center(b), count: 20 })
      this.emit({ kind: 'toast', text: '灯塔驱散夜海袭扰 · +2 声望' })
    })
  }

  grant(amount: number, reason: 'order' | 'refund' | 'offline' | 'export', at?: Tile) {
    if (!Number.isFinite(amount) || amount <= 0) return
    const wage = reason === 'order' ? Math.min(amount, this.state.wageDue) : 0
    this.state.wageDue -= wage
    this.state.coins += amount - wage
    if (at && amount > wage) {
      this.emit({ kind: 'spawnCoin', at, amount: amount - wage })
      this.emit({ kind: 'playSfx', sound: 'coin' })
    }
  }

  spend(amount: number) {
    if (this.state.coins < amount) return false
    this.state.coins -= amount
    return true
  }

  count(type: BuildingType) { return this.synergy.list(type).length }
  work(b: Building, first = false) { return efficiency(this.state, b, first) }

  staff(b: Building, slot: number) {
    if (!roleFor(b.type)) return false
    const levels = crew(this.state, b.id)
    const cost = staffCost(levels, slot)
    if (cost === null || !this.spend(cost)) return false
    const updated = [...levels]
    updated[slot] = (levels[slot] ?? 0) + 1
    this.state.staff[b.id] = updated
    return true
  }

  research(id: TechId) {
    if (!canResearch(this.state, id)) return false
    this.spend(TECH[id].coins)
    this.state.rep -= TECH[id].rep
    this.state.tech[id] = true
    return true
  }

  price(recipe: Recipe) { return priceFactor(this.state, this.state.prices[recipe] ?? 'standard') }

  recipeUnlocked(recipe: Recipe) {
    switch (recipe) {
      case 'americano': return true
      case 'latte': return this.count('kitchen') > 0
      case 'pourover': return this.state.tech.pourover === true
      case 'croissant': return this.count('bakery') > 0
      case 'cake': case 'combo': return this.count('kitchen') > 0 && this.count('bakery') > 0
      case 'gelato': return this.count('parlor') > 0
    }
  }

  patience(b: Building, time: HarborTime) {
    const synergy = this.synergy.for(b)
    return synergy.patience / (time.night > .5 && synergy.lamp ? .6 : 1)
  }

  order(shop: Building, guest: number, time: HarborTime, first: boolean): Order | null {
    const s = this.state
    const synergy = this.synergy.for(shop)
    const menu = first ? ['americano'] as const : MENUS[shop.type] ?? []
    const available: (Order & { weight: number })[] = []
    for (const recipe of menu) {
      if (!this.recipeUnlocked(recipe)) continue
      const bean = s.beans >= 1 ? 'beans' : 'roast'
      let need: Inventory
      let fallback: string | undefined
      let multiplier = 1
      switch (recipe) {
        case 'americano': need = { [bean]: 1 }; break
        case 'latte': need = { beans: 1, milk: 1 }; break
        case 'pourover': need = { roast: 1 }; break
        case 'croissant':
          need = s.flour >= 1 ? { flour: 1 } : {}
          if (s.flour < 1) { multiplier = .75; fallback = '基础面团' }
          break
        case 'cake': need = { flour: 1, cheese: 1 }; break
        case 'gelato':
          need = { milk: 1 }
          if (synergy.gelato && s.ice >= 1) need.ice = 1
          else { multiplier = .65; fallback = '海港奶昔' }
          break
        case 'combo': need = { [s.roast >= 1 ? 'roast' : bean]: 1, milk: 1, flour: 1 }; break
      }
      if (!stocked(s, need)) continue
      const factor = first ? 1 : this.price(recipe)
      const weight = demand(factor) * (recipe === 'gelato' && time.weather === 'sunny' ? 1.55 : 1)
      available.push({ recipe, need, pay: RECIPES[recipe].fair * factor * multiplier, fallback, weight, seconds: RECIPES[recipe].seconds })
    }
    if (!available.length) return null
    const roll = (guest * .61803398875) % 1
    let pick = roll * available.reduce((sum, entry) => sum + entry.weight, 0)
    let order = available[available.length - 1]
    for (const entry of available) {
      pick -= entry.weight
      if (pick < 0) { order = entry; break }
    }
    const price = this.price(order.recipe)
    const willingness = 1 - (guest * .41421356237 % 1)
    if (!first && price > 1 && willingness < price - .95) {
      const cheap = available.find(entry => this.price(entry.recipe) <= 1)
      if (cheap) order = cheap
      else return null
    }
    this.industry.take(order.need, islandAt(shop.x, shop.z)?.id)
    const oven = order.recipe === 'croissant' || order.recipe === 'cake' || order.recipe === 'combo'
    const bakery = shop.type === 'bakery' ? shop : this.synergy.list('bakery')[0]
    const ovenSpeed = oven && bakery ? Math.max(this.count('mill') ? 1.25 : 1, this.synergy.for(bakery).speed)
      * (bakery.id === shop.id ? 1 : this.work(bakery).speed) : 1
    const kitchen = shop.type === 'cafe' && this.count('kitchen') ? .7 : 1
    const chain = shop.type === 'cafe' && s.tech.chain_ops ? 1.2 : 1
    const shopSpeed = shop.type === 'bakery' ? 1 : synergy.speed
    order.seconds *= kitchen / (ovenSpeed * shopSpeed * chain * this.work(shop, first).speed * (1 + (shop.level - 1) * .15))
    return order
  }

  serve(order: Order, shop: Building, seated: boolean, at: Tile, time: HarborTime, first: boolean) {
    const synergy = this.synergy.for(shop), event = this.state.event?.id
    const weather = time.weather === 'rain' && shop.type === 'cafe' ? 1.5 : 1
    const base = order.pay * (1 + synergy.price) * (synergy.spring ? 1.15 : 1) * this.work(shop, first).quality
      * (seated ? 1.4 : 1) * weather * (time.festival && event !== 'fair' ? 1.3 : 1) * softCap(this.state.coins)
    const amount = base * (event === 'fair' ? 1.35 : 1)
    if (!event) {
      const net = Math.max(0, amount - this.state.wageDue)
      this.earnings += net
      if (this.state.lastIncomePerSec === 0) this.state.lastIncomePerSec = net / BOAT_INTERVAL
    }
    this.grant(amount, 'order', at)
    const landmarkRep = event === 'fair' ? synergy.landmarkRep * 2
      : synergy.landmarkRep + (time.festival ? synergy.festivalRep : 0)
    this.state.rep += (1 + synergy.rep + landmarkRep + (time.night > .5 && synergy.lamp ? .1 : 0)) * (event === 'cruise' ? 2 : 1)
    this.state.dayServed++
    if (order.recipe === 'latte') this.state.dayLattes++
    if (order.fallback) this.emit({ kind: 'floatText', at, text: order.fallback })
    this.emit({ kind: 'steam', at, count: 6 })
    this.emit({ kind: 'playSfx', sound: 'cup' })
    if (this.state.tutorial < 3) this.state.tutorial = 3
  }

  ship() {
    const event = this.state.event
    const contract = event?.id === 'export' ? CONTRACTS[event.contract ?? -1] : undefined
    const berth = this.events.berth()
    if (!contract || !berth || !this.industry.take(contract.need, islandAt(berth.x, berth.z)?.id)) return false
    this.state.event = null
    this.state.exports++
    this.state.rep += 6
    const at = center(berth)
    this.grant(contract.pay, 'export', at)
    this.emit({ kind: 'firework', at, count: 30 })
    this.emit({ kind: 'toast', text: `货船启航 · +${contract.pay} 金币 · +6 声望` })
    return true
  }

  update(dt: number, time: HarborTime) {
    const state = this.state
    if (this.day !== time.day) {
      if (this.day !== 0) {
        state.dayServed = 0
        state.dayLattes = 0
        state.quests = state.quests.filter(quest => quest.id !== 'service' && quest.id !== 'lattes')
      }
      this.day = time.day
    }
    if (state.wageDay !== time.day) {
      if (state.wageDay > 0) {
        const wage = dailyWages(state)
        if (wage && !this.spend(wage)) {
          state.wageDue += wage
          this.emit({ kind: 'toast', text: `今日薪资 ${wage} 金币将在营业收入中补扣` })
        }
      }
      state.wageDay = time.day
    }
    if (!state.event) this.elapsed += dt
    if (this.elapsed >= 8) {
      const rate = this.earnings / this.elapsed
      state.lastIncomePerSec = state.lastIncomePerSec === 0 ? rate : state.lastIncomePerSec * .75 + rate * .25
      this.earnings = 0
      this.elapsed = 0
    }
    this.events.update(dt, time)
    this.industry.update(dt, state.event?.id === 'harvest' ? 1.6 : 1, this.productionSpeed)
    this.questClock -= dt
    if (this.questClock <= 0) { this.questClock = .5; this.updateQuests() }
  }

  private productionSpeed = (b: Building) => this.work(b).speed

  private updateQuests() {
    const state = this.state
    const values: Record<string, number> = {
      service: state.dayServed, lattes: state.dayLattes, reputation: state.rep,
      lighthouse: this.count('lighthouse'), bridge: Number(Boolean(state.islets & 4)),
      synergy: Number([...SHOPS].some(type => this.synergy.list(type).some(b => this.synergy.for(b).price > 0))),
      industry: state.processed, staff: Object.keys(state.staff).length, tech: Object.keys(state.tech).length, export: state.exports,
    }
    state.quests = state.quests.filter(q => !q.done || state.simTime < q.progress)
    const candidates = ['reputation', 'service', 'synergy', 'staff', 'tech', 'industry', 'bridge', 'lighthouse', 'lattes', 'export']
    for (const quest of state.quests) {
      if (quest.done) continue
      quest.progress = values[quest.id] ?? 0
      if (quest.progress < QUESTS[quest.id].target) continue
      quest.done = true
      quest.progress = state.simTime + 6
      state.rep += .5
      this.emit({ kind: 'firework', at: { x: .5, z: .5 }, count: 16 })
      this.emit({ kind: 'playSfx', sound: 'quest' })
    }
    const eligible = new Set(candidates.slice(0, state.tutorial >= 3 ? candidates.length : 2))
    if (!this.count('kitchen')) eligible.delete('lattes')
    if (!this.count('trader')) eligible.delete('export')
    if (state.rep < 1) { eligible.delete('industry'); eligible.delete('tech') }
    const outstanding = candidates.filter(id => eligible.has(id) && !state.quests.some(q => q.id === id) && values[id] < QUESTS[id].target)
    const index = Math.floor(state.simTime / 45) % Math.max(1, outstanding.length)
    for (let i = 0; i < outstanding.length && state.quests.length < 2; i++) {
      const id = outstanding[(index + i) % outstanding.length]
      state.quests.push({ id, progress: values[id], done: false })
    }
    // Rotate unfinished objectives so long-term goals cannot block the journal.
    if (Math.floor(state.simTime / 45) !== Math.floor((state.simTime - .5) / 45) && outstanding.length) {
      const replace = state.quests.findIndex(q => !q.done)
      if (replace >= 0) state.quests[replace] = { id: outstanding[index], progress: values[outstanding[index]], done: false }
    }
  }
}
