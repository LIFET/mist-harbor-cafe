import { QUALITY } from './Quality'
import type { Building, Command, Tile } from '../types'
import { center, footprint } from './Catalog'
import { BOAT_INTERVAL, Economy, type Order } from './Economy'
import { FERRY_ROUTES, Grid, ISLANDS, ferryOpen, ferryPosition, islandAt, landingFor, mainRadius } from './Grid'
import { SHOPS } from './Synergy'
import type { HarborTime } from './TimeOfDay'

type Stage = 'ferry' | 'spawn' | 'walk' | 'queue' | 'order' | 'sit' | 'leave' | 'despawn'

export interface Boat extends Tile {
  kind: 'guest' | 'ferry' | 'cargo'; route?: number; reverse?: boolean; passengers?: Guest[]; pace?: number; departing?: boolean; exit?: number
  id: number; pier: number; stop: Tile; start: Tile
  lastX: number; lastZ: number; age: number; heading: number; docked: boolean; first: boolean; lean: number
}
export interface Guest extends Tile {
  lastX: number; lastZ: number; id: number; stage: Stage; heading: number; cafe: number; pier: number
  route: Tile[]; index: number; clock: number; order?: Order; shop?: Building; paid: boolean
  landing?: Tile; table?: number; hungry: boolean; version: number; check: number; target?: Tile; rejected?: boolean; first?: boolean; retryOrderAt?: number
}
const cell = (p: Tile) => ({ x: Math.floor(p.x), z: Math.floor(p.z) })
const gExit = (grid: Grid, from: Tile, landing?: Tile) => landing && grid.route(from, landing) ? landing : undefined

export class Agents {
  boats: Boat[] = []
  guests: Guest[] = []
  queues = new Map<number, number[]>()
  needsPath: Tile | null = null
  private next = 1
  private arrivals = new Map<number, number>()
  private first = true
  private nextFerryRoute = 0
  private ferryDirection = [false, false, false]
  maxGuests: number = QUALITY.High.maxGuests
  maxBoats: number = QUALITY.High.maxBoats

  setBudget(guests: number, boats: number) {
    this.maxGuests = guests
    this.maxBoats = boats
    // Ferry seats use the visual budget first; existing cafe orders still finish.
    let excess = this.boats.length - boats
    for (let i = this.boats.length - 1; i >= 0 && excess > 0; i--) {
      if (this.boats[i].first) continue
      this.boats.splice(i, 1)
      excess--
    }
  }

  constructor(private grid: Grid, private economy: Economy, private emit: (cmd: Command) => void) {}

  begin() {
    this.first = true
    const first = [...this.grid.buildings.values()].find(b => b.type === 'pier')
    if (first) this.arrivals.set(first.id, .05)
  }

  private pierTiles(b: Building) {
    const [w, h] = footprint(b.type, b.rot)
    const island = islandAt(b.x, b.z) ?? ISLANDS[0]
    return Array.from({ length: w * h }, (_, i) => ({ x: b.x + i % w, z: b.z + Math.floor(i / w) }))
      .sort((a, b) => Math.hypot(b.x + .5 - island.cx, b.z + .5 - island.cz) - Math.hypot(a.x + .5 - island.cx, a.z + .5 - island.cz))
  }

  private connection(start: Tile) {
    const cafes = [...this.grid.buildings.values()].filter(b => SHOPS.has(b.type))
    for (const cafe of cafes) for (const entrance of this.grid.entrances(cafe)) {
      const route = this.grid.route(start, entrance)
      if (route) return { cafe, route, entrance }
    }
    return null
  }

  private assignment(start: Tile) {
    let best: { cafe: Building; route: Tile[]; entrance: Tile; score: number } | null = null
    for (const cafe of this.grid.buildings.values()) {
      if (!SHOPS.has(cafe.type)) continue
      const booked = this.guests.filter(g => g.cafe === cafe.id && ['walk', 'queue', 'order'].includes(g.stage)).length
      const synergy = this.economy.synergy.for(cafe)
      if (booked >= 4 + cafe.level + synergy.seats) continue
      for (const entrance of this.grid.entrances(cafe)) {
        const route = this.grid.route(start, entrance)
        if (!route) continue
        const score = (booked * 4 + route.length + (cafe.type === 'cafe' ? 0 : 1)) / (synergy.spring ? 1.15 : 1)
        if (!best || score < best.score) best = { cafe, route, entrance, score }
      }
    }
    return best
  }

  private spawn(pier: Building, first: boolean) {
    const start = this.pierTiles(pier)[0]
    if (!this.connection(start)) {
      this.needsPath = { x: start.x + 0.5, z: start.z + 0.5 }
      return
    }
    this.needsPath = null
    const cap = Math.min(this.maxGuests, 4 + this.economy.count('table') * 2 + this.economy.count('pier') * 3 + this.economy.count('terrace') * 2)
    const starter = pier.id === 4 && pier.x === 0 && pier.z === 3 && pier.rot === 90
    const count = Math.min(cap - this.guests.length, first ? 1 : 1 + this.next % 3)
    for (let i = 0; i < count; i++) {
      const assignment = this.assignment(start)
      const route = assignment?.route ?? []
      this.guests.push({
        id: this.next++, x: start.x + 0.5, z: start.z + (starter && assignment ? 1.86 : .5),
        lastX: start.x + .5, lastZ: start.z + (starter && assignment ? 1.86 : .5), stage: 'spawn',
        heading: 0, clock: i * 0.35, cafe: assignment?.cafe.id ?? 0, pier: pier.id,
        route: starter && assignment ? [start, ...route] : route, index: 0, target: assignment?.entrance,
        hungry: false, paid: false, first, version: this.grid.pathVersion, check: 0.5,
      })
    }
  }

  private sendBoat(pier: Building, cargo = false) {
    if (this.boats.length >= this.maxBoats || this.boats.some(boat => boat.pier === pier.id)) return false
    const pos = center(pier)
    const island = islandAt(pier.x, pier.z) ?? ISLANDS[0]
    const dx = pos.x - island.cx, dz = pos.z - island.cz
    const length = Math.hypot(dx, dz)
    const nx = length > .01 ? dx / length : 0, nz = length > .01 ? dz / length : 1
    const starter = pier.id === 4 && pier.x === 0 && pier.z === 3 && pier.rot === 90
    const r = island.id === 'main' ? mainRadius(this.grid.islets) : island.radius
    const roundedReach = 1 / (nx ** 4 + nz ** 4) ** .25
    const square = island.id === 'main' && !(this.grid.islets & 3) ? 0 : island.square
    const reach = r * (1 + (roundedReach - 1) * square) + 1.05
    const stop = starter ? { x: 1.36, z: r + 1.2 }
      : { x: island.cx + nx * reach - .47 * nz, z: island.cz + nz * reach + .47 * nx }
    const start = { x: stop.x + nx * 2.85 + .58 * nz, z: stop.z + nz * 2.85 - .58 * nx }
    this.boats.push({
      kind: cargo ? 'cargo' : 'guest', id: this.next++, pier: pier.id, stop, start, ...start, lastX: start.x, lastZ: start.z, age: 0,
      heading: Math.atan2(start.x - stop.x, start.z - stop.z),
      docked: false, first: !cargo && this.first, lean: 0,
    })
    if (!cargo) this.first = false
    return true
  }

  private sendFerries(time: HarborTime) {
    const limit = Math.min(2, this.maxBoats - 1)
    let active = this.boats.reduce((n, boat) => n + Number(boat.kind === 'ferry'), 0)
    for (let i = 0; i < FERRY_ROUTES.length && active < limit && this.boats.length < this.maxBoats; i++) {
      const index = this.nextFerryRoute++ % FERRY_ROUTES.length
      const route = FERRY_ROUTES[index]
      if (!ferryOpen(route, this.grid.islets) || (route.night && time.night <= .1 && time.dusk <= .15)
        || this.boats.some(boat => boat.route === index)) continue
      const reverse = this.ferryDirection[index]
      const start = reverse ? route.stop : route.start
      const stop = reverse ? route.start : route.stop
      const landing = landingFor(route, !reverse)
      const assignment = this.grid.walkable(landing) ? this.assignment(landing) : null
      const ferry = this.economy.synergy.list('ferry').find(b => ISLANDS[route.from] === islandAt(b.x, b.z) || ISLANDS[route.to] === islandAt(b.x, b.z))
      const spring = assignment && this.economy.synergy.for(assignment.cafe).spring
      const seats = ferry ? 3 : 1
      const springBonus = spring && (this.next * .61803398875 % 1) < .15 * seats ? 1 : 0
      const capacity = seats + springBonus
      const pace = (ferry ? 1 + .2 * this.economy.work(ferry).speed : 1) * (this.economy.state.tech.ferry_net ? 1.3 : 1)
      const passengers: Guest[] = []
      for (let seat = 0; assignment && seat < capacity && this.guests.length + seat < this.maxGuests; seat++) {
        passengers.push({
          id: this.next++, x: landing.x + .5, z: landing.z + .5, lastX: landing.x + .5, lastZ: landing.z + .5,
          stage: 'ferry', heading: 0, cafe: assignment.cafe.id, pier: 0, landing,
          route: assignment.route, index: 0, target: assignment.entrance, clock: -seat * .32,
          hungry: false, paid: false, version: this.grid.pathVersion, check: .5,
        })
      }
      this.boats.push({
        kind: 'ferry', route: index, reverse, passengers, pace, id: this.next++, pier: 0, ...start, start, stop,
        lastX: start.x, lastZ: start.z, age: 0, heading: Math.atan2(start.x - stop.x, start.z - stop.z),
        docked: false, first: false, lean: 0,
      })
      active++
    }
  }

  private updateFerry(boat: Boat, dt: number) {
    const index = boat.route!
    const route = FERRY_ROUTES[index]
    const duration = Math.hypot(route.start.x - route.stop.x, route.start.z - route.stop.z) / (1.45 * (boat.pace ?? 1)) + 1.6
    const progress = Math.max(0, Math.min(1, (boat.age - .75) / duration))
    const eased = progress * progress * (3 - 2 * progress)
    const t = boat.reverse ? 1 - eased : eased
    ferryPosition(route, t, boat)
    const dx = (1 - t) * (route.bend.x - route.start.x) + t * (route.stop.x - route.bend.x)
    const dz = (1 - t) * (route.bend.z - route.start.z) + t * (route.stop.z - route.bend.z)
    boat.heading = Math.atan2(-dx, -dz) + (boat.reverse ? Math.PI : 0)
    if (progress === 1 && !boat.docked) {
      boat.docked = true
      for (const g of boat.passengers ?? []) {
        const assignment = g.landing && this.grid.walkable(g.landing) ? this.assignment(g.landing) : null
        if (assignment && this.guests.length < this.maxGuests) {
          this.guests.push({ ...g, cafe: assignment.cafe.id, route: assignment.route, target: assignment.entrance,
            stage: 'spawn', version: this.grid.pathVersion })
        }
      }
      boat.passengers = undefined
      this.emit({ kind: 'splash', at: boat.stop, count: 4 })
    }
    if (boat.age < duration + 1.5 + dt) return true
    this.ferryDirection[index] = !boat.reverse
    return false
  }

  elevation(x: number, z: number) {
    return this.grid.elevation(Math.floor(x), Math.floor(z))
  }

  private move(guest: Guest, dt: number, speed: number) {
    const waypoint = guest.route[guest.index]
    if (!waypoint) return true
    const dx = waypoint.x + 0.5 - guest.x, dz = waypoint.z + 0.5 - guest.z
    const distance = Math.hypot(dx, dz)
    if (distance < 0.001) {
      guest.index++
      return guest.index >= guest.route.length
    }
    const step = Math.min(distance, dt * speed)
    guest.x += dx / distance * step
    guest.z += dz / distance * step
    guest.heading = Math.atan2(-dx, -dz)
    return false
  }

  private leave(guest: Guest, rejected = false) {
    const queue = this.queues.get(guest.cafe)
    const index = queue?.indexOf(guest.id) ?? -1
    if (index >= 0) queue!.splice(index, 1)
    const pier = this.grid.buildings.get(guest.pier)
    const start = cell(guest)
    const exit = pier ? this.pierTiles(pier).find(tile => this.grid.route(start, tile)) : gExit(this.grid, start, guest.landing)
    guest.target = exit || undefined
    guest.route = exit ? this.grid.route(start, exit)! : []
    guest.index = 0
    guest.clock = 0
    guest.stage = 'leave'
    guest.rejected = rejected
    guest.table = undefined
    guest.version = this.grid.pathVersion
  }

  private seat(guest: Guest) {
    const start = cell(guest)
    for (const table of this.grid.buildings.values()) {
      if (table.type !== 'table' && table.type !== 'terrace') continue
      if (this.guests.filter(g => g.table === table.id).length >= (table.type === 'terrace' ? 2 : 1)) continue
      const entrance = this.grid.entrances(table).find(t => this.grid.route(start, t))
      if (!entrance) continue
      guest.target = entrance
      guest.route = this.grid.route(start, entrance)!
      guest.index = 0
      guest.table = table.id
      guest.stage = 'sit'
      guest.clock = 0
      return true
    }
    return false
  }

  private finish(guest: Guest, time: HarborTime, seated: boolean) {
    if (guest.paid || !guest.order || !guest.shop) return
    guest.paid = true
    this.economy.serve(guest.order, guest.shop, seated, { x: guest.x, z: guest.z }, time, Boolean(guest.first))
  }

  private updateGuest(g: Guest, dt: number, time: HarborTime) {
    g.clock += dt
    g.check -= dt
    const cafe = this.grid.buildings.get(g.cafe)
    if (g.check <= 0 || g.version !== this.grid.pathVersion) {
      g.check = 0.5
      if (g.version !== this.grid.pathVersion) {
        g.version = this.grid.pathVersion
        const anchor = cell(g)
        const targets = g.stage === 'walk' && cafe ? this.grid.entrances(cafe) : g.target ? [g.target] : []
        if (g.stage === 'walk' || g.stage === 'sit' || g.stage === 'leave') {
          const target = targets.find(t => this.grid.route(anchor, t) !== null)
          if (target) {
            g.target = target
            g.route = this.grid.route(anchor, target)!
            g.index = 0
          } else {
            if (g.stage === 'sit') this.finish(g, time, false)
            this.leave(g, !g.paid)
          }
        }
        if (cafe && (g.stage === 'queue' || g.stage === 'order') && (!g.target || !this.grid.walkable(g.target))) this.leave(g, true)
      }
    }
    if (!cafe && g.cafe && !['sit', 'leave', 'despawn'].includes(g.stage)) this.leave(g, true)

    switch (g.stage) {
      case 'spawn': {
        if (g.clock < 0) break
        if (!g.cafe) {
          const assignment = this.assignment(cell(g))
          if (assignment) {
            g.cafe = assignment.cafe.id
            g.route = assignment.route
            g.target = assignment.entrance
          } else if (g.clock >= 6) {
            this.leave(g, true)
            break
          } else break
        }
        g.stage = 'walk'
        break
      }
      case 'walk': {
        if (!this.move(g, dt, g.first ? 3.6 : 1.9)) break
        const queue = this.queues.get(g.cafe) ?? []
        queue.push(g.id)
        this.queues.set(g.cafe, queue)
        g.clock = 0
        g.stage = 'queue'
        this.emit({ kind: 'playSfx', sound: 'order' })
        break
      }
      case 'queue': {
        if (!cafe) break
        const patience = this.economy.patience(cafe, time)
        if (this.queues.get(g.cafe)?.[0] !== g.id) {
          if (g.clock >= 18 * patience) this.leave(g, true)
          break
        }
        if (g.clock < (g.retryOrderAt ?? 0)) break
        g.retryOrderAt = g.clock + .25
        const order = this.economy.order(cafe, g.id, time, Boolean(g.first))
        if (order) {
          g.order = order
          g.shop = cafe
          g.hungry = false
          g.stage = 'order'
          g.clock = 0
        } else {
          g.hungry = true
          if (g.clock >= 8 * patience) {
            const state = this.economy.state
            state.rep = Math.max(0, state.rep - .4)
            this.leave(g, true)
          }
        }
        break
      }
      case 'order': {
        if (g.clock < g.order!.seconds) break
        this.queues.get(g.cafe)?.shift()
        if (this.seat(g)) break
        this.finish(g, time, false)
        this.leave(g)
        break
      }
      case 'sit': {
        const table = this.grid.buildings.get(g.table ?? 0)
        if (!table) {
          this.finish(g, time, false)
          this.leave(g)
        } else if (this.move(g, dt, 1.45)) {
          this.finish(g, time, true)
          if (g.clock >= 4) this.leave(g)
        }
        break
      }
      case 'leave':
        if ((g.target && this.move(g, dt, 1.45)) || (!g.target && g.clock > 0.85)) g.stage = 'despawn'
        break
    }
  }

  update(dt: number, time: HarborTime) {
    const event = this.economy.state.event
    const traffic = this.economy.events.traffic()
    const interval = BOAT_INTERVAL * (time.weather === 'rain' ? 1.3 : 1) / (time.traffic * traffic)
    if (event?.id === 'export' && !this.boats.some(boat => boat.kind === 'cargo' && !boat.departing)) {
      const berth = this.economy.events.berth()
      if (berth) this.sendBoat(berth, true)
    }
    let stagger = 2
    for (const pier of this.grid.buildings.values()) {
      if (pier.type !== 'pier' && pier.type !== 'harbor') continue
      const timer = (this.arrivals.get(pier.id) ?? stagger) - dt
      if (timer > 0) this.arrivals.set(pier.id, timer)
      else if (this.sendBoat(pier)) {
        const shop = this.connection(this.pierTiles(pier)[0])?.cafe
        const spring = shop && this.economy.synergy.for(shop).spring ? 1.15 : 1
        this.arrivals.set(pier.id, interval * this.economy.synergy.for(pier).boat / (this.economy.work(pier).speed * spring))
      } else this.arrivals.set(pier.id, .5)
      stagger += 1.8
    }
    for (const id of this.arrivals.keys()) if (!this.grid.buildings.has(id)) this.arrivals.delete(id)
    this.sendFerries(time)
    let count = 0
    for (const boat of this.boats) {
      boat.lastX = boat.x
      boat.lastZ = boat.z
      const previousAge = boat.age
      boat.age += boat.kind === 'ferry' || !boat.first && event?.id === 'pirates' ? dt * Math.min(1, traffic) : dt
      if (boat.kind === 'cargo') {
        if (event?.id !== 'export' || !this.grid.buildings.has(boat.pier)) boat.departing = true
        const progress = boat.departing ? Math.max(0, (boat.exit ?? Math.min(1, previousAge / 2.5)) - dt * .38) : Math.min(1, boat.age / 2.5)
        if (boat.departing) boat.exit = progress
        boat.x = boat.start.x + (boat.stop.x - boat.start.x) * progress
        boat.z = boat.start.z + (boat.stop.z - boat.start.z) * progress
        if (progress > 0) this.boats[count++] = boat
        continue
      }
      if (boat.kind === 'ferry') {
        if (this.updateFerry(boat, dt)) this.boats[count++] = boat
        continue
      }
      const approach = boat.first ? .78 : 1.45
      const departure = approach + 1.2
      const direction = boat.age < departure ? 1 : -1
      const progress = boat.age < approach ? 1 - (1 - boat.age / approach) ** 2
        : boat.age < departure ? 1 : Math.max(0, 1 - ((boat.age - departure) / 5.3) ** 1.5)
      boat.x = boat.start.x + (boat.stop.x - boat.start.x) * progress
      boat.z = boat.start.z + (boat.stop.z - boat.start.z) * progress
      const heading = Math.atan2(boat.start.x - boat.stop.x, boat.start.z - boat.stop.z)
      boat.heading = heading + (direction < 0 ? Math.PI * Math.min(1, (boat.age - departure) / 1.3) : 0)
      boat.lean = boat.age < approach ? 0 : Math.max(0, 1 - (boat.age - approach) * 2) * 0.07
      if (!boat.docked && boat.age >= approach) {
        boat.docked = true
        this.emit({ kind: 'splash', at: boat.stop, count: 8 })
        this.emit({ kind: 'playSfx', sound: 'splash' })
      }
      if (boat.age >= departure && previousAge < departure) {
        const pier = this.grid.buildings.get(boat.pier)
        if (pier) this.spawn(pier, boat.first && this.economy.state.tutorial < 3)
      }
      if (boat.age < 7.95) this.boats[count++] = boat
    }
    this.boats.length = count
    count = 0
    for (const guest of this.guests) {
      guest.lastX = guest.x
      guest.lastZ = guest.z
      this.updateGuest(guest, dt, time)
      if (guest.stage !== 'despawn') this.guests[count++] = guest
    }
    this.guests.length = count
    if (this.needsPath && this.connection(cell(this.needsPath))) this.needsPath = null
  }

  position(guest: Guest) {
    if (guest.stage === 'sit' && guest.paid) {
      const table = this.grid.buildings.get(guest.table ?? 0)
      if (table) {
        const p = center(table)
        const seat = table.type === 'terrace' && this.guests.some(g => g.table === table.id && g.id < guest.id) ? -1 : 1
        return { x: p.x + Math.cos(table.rot * Math.PI / 180) * .3 * seat,
          z: p.z + .25 - Math.sin(table.rot * Math.PI / 180) * .3 * seat }
      }
    }
    if (guest.stage !== 'queue' && guest.stage !== 'order') return guest
    const rank = this.queues.get(guest.cafe)?.indexOf(guest.id) ?? 0
    const distance = Math.max(0, rank) * 0.3
    const previous = guest.route[guest.route.length - 2]
    const dx = previous ? Math.sign(previous.x + 0.5 - guest.x) : 0
    const dz = previous ? Math.sign(previous.z + 0.5 - guest.z) : 1
    return { x: guest.x + dx * distance, z: guest.z + dz * distance }
  }
}
