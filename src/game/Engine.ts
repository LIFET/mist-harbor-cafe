import type { Building, BuildingType, Command, Quality, Rotation, SaveV2, Tile } from '../types'
import { Agents } from './Agents'
import { AgentsView } from './AgentsView'
import { HarborAudio } from './Audio'
import { Buildings } from './Buildings'
import { CameraRig } from './CameraRig'
import { CATALOG, GUIDE, center, refund, upgradeCost } from './Catalog'
import { Economy, MILESTONES, offlineAward } from './Economy'
import { Grid, ISLANDS, isOpen, type Island } from './Grid'
import { Juice, project } from './Juice'
import { Particles } from './Particles'
import { Placement } from './Placement'
import { PostProcessing } from './PostProcessing'
import { AUTO_QUALITY, FRAME_BUDGET_MS, QUALITY, type Tier } from './Quality'
import { decodeSave, newSave, readSave, writeSave } from './Save'
import { requiredTech } from './Tech'
import { DAY_SECONDS, timeOfDay } from './TimeOfDay'
import { World } from './World'
import { HUD } from '../ui/HUD'

const STEP = 1 / 60
const QUALITY_KEY = 'mist-harbor-cafe-quality'
const TILT_KEY = 'mist-harbor-cafe-tilt-shift'
export class Engine {
  private state: SaveV2
  private grid: Grid
  private world: World
  private views: Buildings
  private agents: Agents
  private agentView: AgentsView
  private camera = new CameraRig()
  private post: PostProcessing
  private audio = new HarborAudio()
  private hud: HUD
  private juice: Juice
  private particles: Particles
  private input: Placement
  private economy: Economy
  private commands: Command[] = []
  private nextId = 1
  private accumulator = 0
  private lastFrame = 0
  private saveClock = 0
  private realTime = 0
  private effectClock = 0
  private hudClock = 1
  private hidden = false
  private replacing = false
  private slowFrames = 0
  private fastFrames = 0
  private mills: Building[] = []
  private quality: Quality = 'Auto'
  private mobile = matchMedia('(max-width: 650px) and (pointer: coarse)').matches || innerWidth <= 540
  private cameraMoving = false
  private island: Island = ISLANDS[0]
  private selected: number | null = null
  private guideDismissed = false
  private opening = true
  private pendingLanding = new Map<number, number>()

  constructor(private canvas: HTMLCanvasElement, hudRoot: HTMLElement, context: WebGL2RenderingContext) {
    const saved = readSave()
    this.state = saved ?? newSave()
    this.opening = this.state.tutorial === 0
    this.grid = new Grid(this.state.islets)
    for (const building of this.state.buildings) {
      this.grid.add(building)
      this.nextId = Math.max(this.nextId, building.id + 1)
    }
    this.economy = new Economy(this.state, this.grid, this.emit)
    this.agents = new Agents(this.grid, this.economy, this.emit)
    this.world = new World(this.grid)
    this.views = new Buildings(this.world.scene, this.grid)
    this.particles = new Particles(this.world.scene, this.mobile, (x, z) => this.agents.elevation(x, z))
    this.agentView = new AgentsView(this.world.scene, this.agents, canvas)
    this.camera.setBounds(this.state.islets)
    try {
      const option = localStorage.getItem(QUALITY_KEY)
      if (option === 'Low' || option === 'Medium' || option === 'High') this.quality = option
    } catch { /* local preferences are optional */ }
    this.post = new PostProcessing(canvas, context, this.world.scene, this.camera.camera, this.tier())
    this.applyTier(this.tier())
    try { this.post.setTiltShift(localStorage.getItem(TILT_KEY) === 'true') } catch { /* optional preference */ }
    hudRoot.dataset.tilt = String(this.post.tiltShift)
    this.views.setFocus(this.island)
    this.cacheMills()
    for (const building of this.grid.buildings.values()) this.views.add(building, false)
    this.hud = new HUD(hudRoot, {
      build: mode => this.input.choose(mode), speed: speed => { this.state.speed = speed; this.refreshHUD(); this.save() },
      rotate: () => this.input.rotate(), expand: () => this.expand(),
      weather: () => {
        this.state.weatherOverride = this.currentTime().weather === 'rain' ? 'sunny' : 'rain'
        this.refreshHUD()
        this.save()
      },
      seek: phase => {
        this.state.simTime = Math.floor(this.state.simTime / DAY_SECONDS) * DAY_SECONDS + phase * DAY_SECONDS
        this.refreshHUD()
      },
      zoom: factor => this.camera.zoomBy(factor), home: () => this.camera.home(),
      sound: () => this.audio.toggle(), quality: quality => this.setQuality(quality),
      tilt: enabled => {
        this.post.setTiltShift(enabled)
        hudRoot.dataset.tilt = String(enabled)
        try { localStorage.setItem(TILT_KEY, String(enabled)) } catch { /* optional preference */ }
      },
      jump: index => this.jump(index),
      panTo: (x, z) => { this.camera.moveTo(x, z); this.input.invalidate() },
      perspective: () => {
        this.camera.isPerspective = !this.camera.isPerspective
        hudRoot.dataset.perspective = String(this.camera.isPerspective)
        this.input.invalidate()
        return this.camera.isPerspective
      },
      upgrade: id => this.upgrade(id), demolish: id => this.demolish(id),
      select: id => this.select(id), export: () => { this.save(); return this.state },
      import: raw => this.replace(decodeSave(raw), false), reset: () => this.replace(newSave(), true),
      research: id => {
        if (this.economy.research(id)) { this.audio.play('upgrade'); this.refreshHUD(); this.save() }
      },
      staff: (id, slot) => {
        const b = this.grid.buildings.get(id)
        if (b && this.economy.staff(b, slot)) {
          this.syncWorkers()
          this.audio.play('upgrade')
          this.refreshHUD()
          this.save()
        }
      },
      price: (recipe, tier) => {
        if (!this.economy.recipeUnlocked(recipe)) return
        this.state.prices[recipe] = tier
        this.refreshHUD()
        this.save()
      },
      ship: () => {
        if (this.economy.ship()) { this.refreshHUD(); this.save() }
      },
      focusBuilding: id => {
        const b = this.grid.buildings.get(id)
        if (!b) return
        const at = center(b)
        this.camera.moveTo(at.x, at.z, 1.15)
        this.select(id)
      },
      skip: () => {
        if (this.opening) this.place('cafe', GUIDE, 0)
        else this.guideDismissed = true
      },
    }, this.grid, this.camera, this.economy)
    this.juice = new Juice(hudRoot, canvas, (x, z) => this.agents.elevation(x, z))
    this.input = new Placement(canvas, this.camera, this.grid, this.views, this.economy.synergy, {
      place: (type, tile, rot) => this.place(type, tile, rot), select: id => this.select(id),
      demolish: id => this.demolish(id), invalid: () => this.reject('这里没有可拆除的建筑'),
      preview: labels => this.hud.setSynergy(labels),
      update: () => this.hud.setMode(this.input.mode, this.input.rot),
    })
    this.syncWorkers()
    this.input.guide = this.opening
    this.hud.setMode(null, 0)
    this.resize()
    this.camera.update(0, 0)
    this.refreshHUD()
    if (saved) this.settle()
    this.save()
    window.addEventListener('resize', this.resize)
    window.addEventListener('keydown', e => {
      if (e.repeat || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || document.querySelector('dialog[open]')
        || (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true]'))) return
      if (/^[1-5]$/.test(e.key)) this.jump(Number(e.key) - 1)
    })
    window.addEventListener('pointerdown', this.unlockAudio, { passive: true })
    window.addEventListener('pointerup', this.unlockAudio, { passive: true })
    window.addEventListener('pagehide', () => { if (!this.hidden) this.save() })
    document.addEventListener('visibilitychange', () => this.visibility())
    requestAnimationFrame(this.frame)
  }

  private currentTime() { return timeOfDay(this.state.simTime, this.state.seed, this.state.weatherOverride) }
  private emit = (command: Command) => { this.commands.push(command) }
  private unlockAudio = (event: PointerEvent) => {
    if (event.type === 'pointerup' || event.pointerType === 'mouse') this.audio.unlock()
  }
  private tier(): Tier { return this.quality === 'Auto' ? this.mobile ? 'Medium' : 'High' : this.quality }
  private setQuality(quality: Quality) {
    this.quality = quality
    this.slowFrames = this.fastFrames = 0
    try { localStorage.setItem(QUALITY_KEY, quality) } catch { /* optional preference */ }
    this.applyTier(this.tier())
  }

  private applyTier(tier: Tier) {
    this.post.setTier(tier)
    this.canvas.dataset.quality = tier
    this.world.setTier(tier)
    this.agents.setBudget(QUALITY[tier].maxGuests, QUALITY[tier].maxBoats)
  }

  private cacheMills() {
    this.mills = [...this.grid.buildings.values()].filter(building => building.type === 'mill')
  }

  private resize = () => {
    const { width, height } = this.canvas.getBoundingClientRect()
    this.camera.resize(width, height)
    this.post.resize(width, height)
  }

  private reject(message: string) {
    this.views.reject()
    this.audio.play('invalid')
    this.hud.toast(message)
    return false
  }

  private syncWorkers() { this.agentView.syncWorkers(this.state, this.grid, this.camera.focus) }

  private place(type: BuildingType, tile: Tile, rot: Rotation) {
    const tech = requiredTech(type)
    if (tech && !this.state.tech[tech]) return this.reject('先在经营中心研发所需科技')
    if (!this.grid.canPlace(type, tile, rot)) return this.reject('这里无法建造，换一块空地试试')
    const cost = CATALOG[type].cost
    if (this.state.coins < cost) return this.reject('金币不足')
    if (this.nextId > 32767) {
      this.nextId = 1
      while (this.views.views.has(this.nextId) || this.grid.buildings.has(this.nextId)) this.nextId++
    }
    const b: Building = { ...tile, type, rot, id: this.nextId++, level: 1, spentCoins: cost }
    if (!this.grid.add(b)) return this.reject('这里无法建造')
    this.economy.spend(cost)
    this.views.add(b, true)
    this.world.refresh()
    this.cacheMills()
    this.hud.invalidateMap()
    this.input.invalidate()
    this.pendingLanding.set(b.id, .23)
    this.world.invalidateShadows()
    this.emit({ kind: 'bounce', id: b.id })
    if (type === 'cafe' && this.opening) {
      this.opening = false
      this.state.tutorial = 1
      this.state.starterCafe = b.id
      this.input.guide = false
      this.input.choose(null)
      this.agents.begin()
      this.hud.toast('咖啡馆开门了，第一艘客船正在靠岸')
    }
    this.refreshHUD()
    this.save()
    return true
  }

  private select(id: number | null) {
    this.selected = id
    this.input.selected = id
    this.input.invalidate()
    this.hud.select(id === null ? null : this.grid.buildings.get(id) ?? null)
    this.refreshHUD()
  }

  private demolish(id: number) {
    const b = this.grid.buildings.get(id)
    if (!b) return
    const amount = refund(b), pos = center(b)
    this.grid.remove(b)
    this.views.remove(id)
    this.world.invalidateShadows()
    this.world.refresh()
    this.cacheMills()
    this.hud.invalidateMap()
    this.economy.grant(amount, 'refund', pos)
    this.emit({ kind: 'debris', at: pos, count: 6 })
    this.emit({ kind: 'playSfx', sound: 'demolish' })
    delete this.state.production[id]
    delete this.state.staff[id]
    this.syncWorkers()
    this.pendingLanding.delete(id)
    this.select(null)
    this.save()
  }

  private upgrade(id: number) {
    const b = this.grid.buildings.get(id)
    if (!b || b.level === 3) return
    const amount = upgradeCost(b)
    if (!this.economy.spend(amount)) { this.reject('升级需要更多金币'); return }
    b.spentCoins += amount
    b.level++
    this.views.upgrade(id)
    this.world.invalidateShadows()
    const at = center(b)
    this.emit({ kind: 'spark', at, count: 12 })
    this.emit({ kind: 'firework', at, count: 8 })
    this.emit({ kind: 'floatText', at, text: `Lv.${b.level}` })
    this.emit({ kind: 'playSfx', sound: 'upgrade' })
    this.refreshHUD()
    this.save()
  }

  private expand() {
    const goal = MILESTONES.find(m => (this.state.islets & m.bit) !== m.bit)
    if (!goal || this.state.rep < goal.rep) return
    this.state.islets |= goal.bit
    this.grid.unlock(this.state.islets)
    this.world.refresh()
    this.camera.setBounds(this.state.islets)
    this.jump(goal.island)
    this.hud.invalidateMap()
    this.emit({ kind: 'dust', at: { x: this.camera.target.x, z: this.camera.target.z }, count: 18 })
    this.emit({ kind: 'playSfx', sound: 'expand' })
    this.hud.toast(goal.detail)
    this.refreshHUD()
    this.save()
  }

  private settle() {
    const now = Date.now()
    const { away, amount } = offlineAward(this.state, now)
    this.economy.grant(amount, 'offline')
    this.hud.offline(amount, away)
    this.state.lastSettledAt = now
    this.refreshHUD()
  }

  private visibility() {
    this.hidden = document.hidden
    this.accumulator = 0
    this.lastFrame = 0
    if (this.hidden) {
      this.audio.suspend()
      this.save()
    } else {
      this.audio.resume()
      this.settle()
      this.save()
    }
  }

  private replace(state: SaveV2, reset: boolean) {
    if (reset) state.lastSettledAt = Date.now()
    if (!writeSave(state)) {
      this.hud.toast('本机存储不可用，存档未替换')
      return
    }
    this.replacing = true
    location.reload()
  }

  private save() {
    if (this.replacing) return
    this.state.buildings = [...this.grid.buildings.values()]
    this.state.lastSettledAt = Date.now()
    this.saveClock = 0
    writeSave(this.state)
  }

  private jump(index: number) {
    const island = ISLANDS[index]
    if (island && isOpen(island, this.state.islets)) this.camera.moveTo(island.cx, island.cz, .9)
  }

  private updateFocus() {
    let closest = this.island
    const { x, z } = this.camera.focus
    let distance = (x - closest.cx) ** 2 + (z - closest.cz) ** 2
    for (const island of ISLANDS) {
      if (!isOpen(island, this.state.islets)) continue
      const next = (x - island.cx) ** 2 + (z - island.cz) ** 2
      if (next + 4 < distance) {
        closest = island
        distance = next
      }
    }
    if (closest === this.island) return
    this.island = closest
    this.world.setFocus(closest)
    this.views.setFocus(closest)
    this.syncWorkers()
    this.input.invalidate()
    this.refreshHUD()
  }

  private refreshHUD() {
    this.hud.refresh(this.state, this.currentTime(), this.quality, this.island.short)
  }

  private tick() {
    const before = this.state.tutorial
    const dt = STEP * this.state.speed
    this.state.simTime += dt
    const time = this.currentTime()
    this.economy.update(dt, time)
    if (!this.opening) this.agents.update(dt, time)
    if (this.state.tutorial === 3 && before < 3) {
      this.hud.toast('第一单完成！继续铺路，船客会自己找过来')
      this.save()
    }
  }

  private drain() {
    for (const command of this.commands) {
      if (command.kind === 'spawnCoin') {
        this.juice.add(command.at, `+${Math.round(command.amount)}`, true)
        this.particles.spawn('spark', command.at, 3)
        this.refreshHUD()
      } else if (command.kind === 'toast') this.hud.toast(command.text)
      else if (command.kind === 'floatText') this.juice.add(command.at, command.text)
      else if (command.kind === 'playSfx') this.audio.play(command.sound)
      else if (command.kind !== 'bounce') this.particles.spawn(command.kind, command.at, command.count)
    }
    this.commands.length = 0
  }

  private frame = (stamp: number) => {
    requestAnimationFrame(this.frame)
    if (this.hidden || this.replacing) return
    const frameStart = performance.now()
    const elapsed = this.lastFrame ? (stamp - this.lastFrame) / 1000 : 0
    this.lastFrame = stamp
    const realDt = Math.min(.15, elapsed)
    this.realTime += realDt
    this.accumulator += realDt
    while (this.accumulator + 1e-9 >= STEP) {
      this.tick()
      this.accumulator -= STEP
    }
    if (this.quality === 'Auto' && this.realTime > 2 && elapsed > 0) {
      const tier = this.post.tier
      this.slowFrames = elapsed * 1000 > AUTO_QUALITY.slowMs ? this.slowFrames + 1 : 0
      this.fastFrames = elapsed * 1000 < FRAME_BUDGET_MS ? this.fastFrames + 1 : 0
      if (this.slowFrames >= AUTO_QUALITY.slowFrames && tier !== 'Low') {
        this.applyTier(tier === 'High' ? 'Medium' : 'Low')
        this.slowFrames = this.fastFrames = 0
      } else if (this.fastFrames >= AUTO_QUALITY.fastFrames && tier !== 'High') {
        this.applyTier(tier === 'Low' ? 'Medium' : 'High')
        this.slowFrames = this.fastFrames = 0
      }
    }
    this.saveClock += realDt
    if (this.saveClock >= 15) this.save()
    const time = this.currentTime()
    if (this.opening && this.realTime >= 12.0 && !document.querySelector('dialog[open]') && !this.input.mode && this.selected === null && this.grid.canPlace('cafe', GUIDE, 0)) {
      this.place('cafe', GUIDE, 0)
    }
    for (const [id, remaining] of this.pendingLanding) {
      if (remaining > realDt) this.pendingLanding.set(id, remaining - realDt)
      else {
        const b = this.grid.buildings.get(id)
        if (b) {
          this.camera.impact()
          this.particles.spawn('dust', center(b), 10)
          this.audio.play('place')
          this.world.invalidateShadows()
        }
        this.pendingLanding.delete(id)
      }
    }
    this.effectClock += realDt
    if (this.effectClock > .83 && performance.now() - frameStart < FRAME_BUDGET_MS) {
      this.effectClock = 0
      for (const b of this.grid.buildings.values()) if (b.type === 'cafe' || b.type === 'bakery' || b.type === 'kitchen' || b.type === 'roastery') {
        const pos = center(b)
        if ((pos.x - this.camera.focus.x) ** 2 + (pos.z - this.camera.focus.z) ** 2 > 22 ** 2) continue
        const a = b.rot * Math.PI / 180
        this.particles.spawn('smoke', { x: pos.x - .49 * Math.cos(a) - .33 * Math.sin(a), z: pos.z + .49 * Math.sin(a) - .33 * Math.cos(a) }, 1)
      }
    }
    this.camera.update(realDt, this.realTime)
    this.updateFocus()
    const moving = this.camera.moving
    if (this.cameraMoving !== moving) {
      this.cameraMoving = moving
      this.input.invalidate()
    }
    this.post.renderPass.camera = this.camera.camera
    const showGrid = Boolean(this.input.mode) || this.opening
    const { night, rain } = this.world.update(realDt, this.realTime, time, this.camera.direction, this.camera.focus, this.post.tier, showGrid, performance.now() - frameStart < FRAME_BUDGET_MS, this.camera.overview)
    this.input.update()
    const ghost = this.input.synergyAnchor
    if (ghost) {
      const p = project(ghost.x, ghost.y, ghost.z, this.camera.camera, this.canvas)
      this.hud.positionSynergy(p.x, p.y)
    }
    this.views.update(realDt, this.realTime, night, time.festival, this.post.tier, this.camera.focus)
    this.drain()
    this.particles.update(realDt, this.realTime, rain, this.camera.focus, performance.now() - frameStart < FRAME_BUDGET_MS)
    this.agentView.update(this.realTime, rain, this.camera.camera, Math.max(0, this.accumulator / STEP), this.post.tier)
    this.juice.update(realDt, this.camera.camera)
    if (performance.now() - frameStart < FRAME_BUDGET_MS) {
      let distance = Infinity
      for (const mill of this.mills) distance = Math.min(distance, Math.hypot(mill.x - this.camera.focus.x, mill.z - this.camera.focus.z))
      this.audio.update(realDt, this.realTime, rain, night, distance)
    }
    this.hud.refreshMap(realDt, this.island)
    this.hudClock += realDt
    if (this.hudClock >= .25) { this.refreshHUD(); this.hudClock = 0 }
    const guide = this.opening && !this.guideDismissed ? project(GUIDE.x + 1, 1.68, GUIDE.z + 1, this.camera.camera, this.canvas) : null
    this.hud.setGuide(guide, this.state.tutorial, this.realTime)
    if (this.selected) {
      const b = this.grid.buildings.get(this.selected)
      if (b) {
        const p = center(b)
        const at = project(p.x, .9 + this.grid.buildingElevation(b.type, b.x, b.z, b.rot), p.z, this.camera.camera, this.canvas)
        this.hud.positionInspector(at.x, at.y)
      }
    }
    this.canvas.dataset.weather = time.weather
    this.canvas.dataset.night = night.toFixed(2)
    this.post.draw(realDt, time)
  }
}
