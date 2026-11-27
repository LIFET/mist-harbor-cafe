import type { Building, EventId, Inventory, SaveV2 } from '../types'
import { stocked } from './Industry'
import { Synergy } from './Synergy'
import type { HarborTime } from './TimeOfDay'

export const EVENTS: Record<EventId, { name: string; detail: string }> = {
  cruise: { name: '贵族游轮靠岸', detail: '客流 ×2.2，每单声望翻倍' },
  harvest: { name: '丰收微风', detail: '原料产出 ×1.6' },
  fair: { name: '星夜市集狂欢', detail: '客单价 ×1.35，地标声望翻倍' },
  export: { name: '远洋货船大单', detail: '备齐货物后即可装船发货' },
  fog: { name: '海港轻雾', detail: '客流降至 75%，灯塔可恢复至 95%' },
  pirates: { name: '夜海袭扰', detail: '船只减速，灯塔驱散后奖励 2 声望' },
}

export const CONTRACTS: readonly { need: Inventory; pay: number }[] = [
  { need: { roast: 10 }, pay: 480 },
  { need: { flour: 8, cheese: 4 }, pay: 620 },
  { need: { roast: 10, flour: 8, cheese: 4 }, pay: 890 },
]

export class Events {
  constructor(private state: SaveV2, private synergy: Synergy, private repel: (at: Building) => void) {}

  berth() {
    const traders = this.synergy.list('trader').filter(b => this.synergy.for(b).export)
    if (!traders.length) return undefined
    const harbors = this.synergy.list('harbor')
    const active = this.state.event?.id === 'export' ? this.state.event.berth : undefined
    const candidates = harbors.length ? harbors : traders
    return candidates.find(b => b.id === active)
      ?? harbors.find(b => traders.some(t => this.synergy.for(t).links.some(l => l.target === b)))
      ?? candidates[0]
  }

  update(dt: number, time: HarborTime) {
    const s = this.state
    if (s.eventDay !== time.day) { s.eventDay = time.day; s.eventsToday = 0 }
    if (s.event) {
      const lighthouse = s.event.id === 'pirates' ? this.synergy.list('lighthouse')[0] : undefined
      if (lighthouse) {
        this.repel(lighthouse)
        s.event = null
      } else if (s.event.id === 'export' && !this.berth()) s.event = null
      else if ((s.event.remaining -= dt) <= 0) s.event = null
      return
    }
    if (s.tutorial < 3 || s.eventsToday >= 2 || (s.eventCooldown -= dt) > 0) return
    const berth = this.berth()
    const contracts = CONTRACTS.map((contract, i) => stocked(s, contract.need) ? i : -1).filter(i => i >= 0)
    const night = time.night > .5
    const options: EventId[] = []
    if (berth && contracts.length) options.push('export')
    if (!night && s.rep >= 15) options.push('cruise')
    if (this.synergy.list('farm').length + this.synergy.list('garden').length + this.synergy.list('dairy').length >= 2) options.push('harvest')
    if (s.islets & 16 || time.festival) options.push('fair')
    if (night && time.weather === 'rain') options.push('fog')
    if (night && s.islets & 32) options.push('pirates')
    const roll = (s.seed + Math.floor(s.simTime) * 137 + s.eventsToday * 71) >>> 0
    s.eventCooldown = options.length ? 23 + roll % 22 : 8
    if (!options.length) return
    const id = options.includes('export') ? 'export' : options[roll % options.length]
    const duration = 45 + roll % 46
    s.event = { id, duration, remaining: duration,
      ...(id === 'export' && berth ? { berth: berth.id, contract: contracts.at(-1)! } : {}) }
    s.eventsToday++
  }

  traffic() {
    switch (this.state.event?.id) {
      case 'cruise': return 2.2
      case 'fog': return this.synergy.list('lighthouse').length ? .95 : .75
      case 'pirates': return this.synergy.list('lighthouse').length ? 1 : .55
      default: return 1
    }
  }
}
