import type { Building, BuildingType, PriceTier, Quality, Recipe, Rotation, SaveV2, Speed, Stock, TechId } from '../types'
import { BUILD_ORDER, CATALOG, footprint, refund, upgradeCost } from '../game/Catalog'
import { Economy, MILESTONES, PRICE_NAMES, PRICE_TIERS, QUESTS, RECIPES, RECIPE_IDS, priceFactor } from '../game/Economy'
import { STOCK, STOCK_IDS, stocked } from '../game/Industry'
import { CONTRACTS, EVENTS } from '../game/Events'
import { ROLE_NAMES, WAGES, crew, dailyWages, roleFor, staffCost } from '../game/Staff'
import { TECH, TECH_IDS, canResearch, requiredTech } from '../game/Tech'
import type { HarborTime } from '../game/TimeOfDay'
import { icon } from './Icons'
import { Minimap } from './Minimap'
import type { Grid, Island } from '../game/Grid'
import type { CameraRig } from '../game/CameraRig'

type Mode = BuildingType | 'demolish' | null
const drawerGroups = ['全部', '经营', '生产', '港区', '地标'] as const
const managementTabs = { stock: '仓库', menu: '菜单', tech: '科技', staff: '员工' } as const
type ManagementTab = keyof typeof managementTabs
type Category = typeof drawerGroups[number]
export interface HUDActions {
  build: (mode: Mode) => void
  speed: (speed: Speed) => void
  rotate: () => void
  expand: () => void
  weather: () => void
  seek: (phase: number) => void
  zoom: (factor: number) => void
  home: () => void
  sound: () => boolean
  quality: (quality: Quality) => void
  perspective: () => boolean
  tilt: (enabled: boolean) => void
  jump: (index: number) => void
  panTo: (x: number, z: number) => void
  upgrade: (id: number) => void
  demolish: (id: number) => void
  select: (id: number | null) => void
  export: () => SaveV2
  import: (raw: string) => void
  reset: () => void
  skip: () => void
  research: (id: TechId) => void
  staff: (id: number, slot: number) => void
  price: (recipe: Recipe, tier: PriceTier) => void
  ship: () => void
  focusBuilding: (id: number) => void
}
const button = (action: string, label: string, symbol: string, classes = 'icon-button') =>
  `<button type="button" class="${classes}" data-action="${action}" title="${label}" aria-label="${label}">${icon(symbol, 19)}</button>`
const resourceNames = { coins: '金币', beans: '咖啡豆', milk: '牛奶', rep: '声望' } as const
const format = (v: number) => Math.floor(v).toLocaleString('zh-CN')

export class HUD {
  private minimap: Minimap
  private category: Category = '全部'
  private selected: Building | null = null
  private inspectorKey = ''
  private hudKey = ''
  private questKey = ''
  private weatherKey = ''
  private islandName = '主岛'
  private mode: Mode = null
  private quality: Quality = 'Auto'
  private hideHint = false
  private toastTimer = 0
  private offlineAmount = 0
  private confirm: 'reset' | null = null
  private managementTab: ManagementTab = 'stock'
  private managementKey = ''
  private eventKey = ''
  private focusTech: TechId | undefined
  private get<T extends HTMLElement>(selector: string) { return this.root.querySelector<T>(selector)! }

  constructor(private root: HTMLElement, private actions: HUDActions, private grid: Grid, camera: CameraRig, private economy: Economy) {
    root.innerHTML = `
      <header class="harbor-header">
        <div class="brand glass">
          <div class="brand-mark">${icon('brand', 33)}</div>
          <div><h1>雾港浮岛咖啡馆</h1><span class="wordmark">MIST HARBOR CAFÉ</span></div>
        </div>
        <div class="resources glass" aria-label="港口资源">
          ${Object.entries(resourceNames).map(([id, name]) => `<div class="resource ${id}" title="${name}">
            <span class="resource-mark">${icon(id, 22)}</span><div><span class="resource-name">${name}</span><strong id="hud-${id}">0</strong></div></div>`).join('')}
        </div>
        <div class="header-right">
          <button type="button" class="weather glass" data-action="time" aria-label="时钟与天气" title="时钟与天气" aria-expanded="false">
            <span class="weather-icon"></span><span><span class="weather-day"></span><strong class="weather-clock">--:--</strong></span>
          </button>
          ${button('sound', '静音', 'sound', 'glass icon-button sound-button')}
          ${button('settings', '设置与存档', 'gear', 'glass icon-button settings-button')}
          <button type="button" class="management-toggle glass" data-action="management" aria-expanded="false" aria-controls="management">${icon('journal', 17)}<span>经营中心</span></button>
        </div>
      </header>
      <section class="event-banner glass" aria-label="港口事件" hidden></section>
      <section id="management" class="management glass" aria-labelledby="management-title" hidden>
        <header><h2 id="management-title">经营中心</h2>${button('close-management', '关闭经营中心', 'close')}</header>
        <nav aria-label="经营分类">${Object.entries(managementTabs).map(([id, label]) =>
          `<button type="button" data-management-tab="${id}" aria-pressed="${id === 'stock'}">${label}</button>`).join('')}</nav>
        <div class="management-body"></div>
      </section>
      <div class="ghost-synergy" aria-hidden="true" hidden></div>
      <section class="time-peek glass" hidden>
        <div class="peek-head"><strong>港口时钟</strong><span class="peek-period"></span></div>
        <input type="range" min="0" max="179" value="40" aria-label="预览时刻">
        <div class="peek-labels"><span>黎明</span><span>正午</span><span>夜晚</span></div>
        <button type="button" class="sub-button" data-action="weather">切换天气</button>
      </section>
      <aside class="scene-caption"><span class="caption-island">主岛</span><span aria-hidden="true">·</span><span class="caption-weather">晴朗</span></aside>
      <section class="journal glass">
        <header>${icon('journal', 19)}<h2>港口手账</h2></header>
        <div class="quest-list"></div>
        <button type="button" class="expand-button" data-action="expand"></button>
      </section>
      <aside class="scene-tools">
        <section class="minimap glass" aria-label="港口群岛"></section>
        <div class="map-controls glass">
          ${button('zoom-in', '放大', 'plus')}${button('zoom-out', '缩小', 'minus')}${button('home', '回到主岛', 'home')}
        </div>
        <div class="speed glass" aria-label="模拟速度">
          ${([1,2,4] as const).map(n => `<button type="button" data-speed="${n}" aria-label="${n} 倍速" aria-pressed="false">${n}×</button>`).join('')}
        </div>
      </aside>
      <section class="dock glass" aria-label="建造栏">
        <header class="dock-header">
          <h2>建造码头</h2>
          <nav class="categories" aria-label="建筑分类">${drawerGroups.map(group => `<button type="button" data-category="${group}" aria-pressed="${group === '全部'}">${group}</button>`).join('')}</nav>
          <div class="dock-actions">
            <button type="button" class="dock-action" data-action="rotate" title="旋转 (R)">${icon('rotate', 17)}<span>旋转</span><kbd>R</kbd></button>
            <button type="button" class="dock-action" data-action="demolish" aria-pressed="false">${icon('demolish', 17)}<span>拆除</span></button>
          </div>
        </header>
        <div class="building-list" tabindex="0" aria-label="建筑目录"></div>
      </section>
      <button type="button" class="guide-callout" data-action="guide" hidden><span></span></button>
      <section class="inspector glass" hidden></section>
      <div class="toast" role="status" hidden></div>
      <dialog class="modal" aria-labelledby="modal-title"></dialog>
      <input class="save-file" type="file" accept=".json,application/json" hidden>
    `
    this.minimap = new Minimap(this.get('.minimap'), grid, camera, actions.jump, actions.panTo)
    this.renderCards()
    root.addEventListener('click', e => this.clicked(e))
    this.get<HTMLInputElement>('.time-peek input').addEventListener('input', e => {
      actions.seek(Number((e.target as HTMLInputElement).value) / 180)
    })
    this.get<HTMLInputElement>('.save-file').addEventListener('change', async e => {
      const input = e.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      try {
        if (file.size > 400_000) throw new Error('存档超过 400 KB')
        actions.import(await file.text())
      } catch (error) {
        this.toast(error instanceof Error ? error.message : '无法读取存档')
      }
    })
    this.get<HTMLDialogElement>('dialog').addEventListener('close', () => { this.confirm = null })
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !this.get<HTMLDialogElement>('dialog').open) {
        this.setPeek(false)
        this.closeManagement()
      }
    })
  }

  private renderCards() {
    const list = this.get('.building-list')
    list.innerHTML = BUILD_ORDER.filter(key => this.category === '全部' || CATALOG[key].group === this.category).map(key => {
      const item = CATALOG[key]
      return `<button class="building-card" type="button" data-build="${key}" title="${item.description}" aria-pressed="${key === this.mode}">
        <span class="build-icon">${icon(key, 34)}</span><span class="build-name">${item.name}</span><span class="build-cost">${icon('coins', 12)}${item.cost}</span></button>`
    }).join('')
    list.scrollLeft = 0
    this.refreshBuildCards(this.economy.state)
  }

  private clicked(event: MouseEvent) {
    const target = (event.target as Element).closest<HTMLButtonElement>('button')
    if (!target) return
    event.stopPropagation()
    const { speed, category, build, action } = target.dataset
    if (speed) this.actions.speed(Number(speed) as Speed)
    if (category) {
      this.category = category as Category
      this.root.querySelectorAll<HTMLButtonElement>('[data-category]').forEach(b => b.setAttribute('aria-pressed', String(b === target)))
      this.renderCards()
    }
    if (build) {
      const tech = requiredTech(build as BuildingType)
      if (tech && !this.economy.state.tech[tech]) {
        this.focusTech = tech
        this.openManagement('tech')
        this.get(`[data-tech-node="${tech}"]`).scrollIntoView({ block: 'nearest' })
      } else {
        this.closeManagement()
        this.actions.build(this.mode === build ? null : build as BuildingType)
        this.setPeek(false)
      }
    }
    const { managementTab, research, staffSlot, price, staffJump } = target.dataset
    if (managementTab) {
      this.focusTech = undefined
      this.managementTab = managementTab as ManagementTab
      this.get('.management-body').scrollTop = 0
      this.renderManagement(this.economy.state)
    }
    if (research) this.actions.research(research as TechId)
    if (staffSlot !== undefined && this.selected) this.actions.staff(this.selected.id, Number(staffSlot))
    if (price) {
      const [id, tier] = price.split('/')
      this.actions.price(id as Recipe, tier as PriceTier)
    }
    if (staffJump) {
      this.closeManagement()
      this.actions.focusBuilding(Number(staffJump))
    }
    switch (action) {
      case 'time': this.setPeek(Boolean(this.get('.time-peek').hidden)); break
      case 'weather': this.actions.weather(); break
      case 'sound': {
        const muted = this.actions.sound()
        target.innerHTML = icon(muted ? 'muted' : 'sound', 19)
        target.setAttribute('aria-label', muted ? '开启声音' : '静音')
        target.title = muted ? '开启声音' : '静音'
        break
      }
      case 'rotate': this.actions.rotate(); break
      case 'demolish': this.actions.build(this.mode === 'demolish' ? null : 'demolish'); break
      case 'expand': this.actions.expand(); break
      case 'zoom-in': this.actions.zoom(1.18); break
      case 'zoom-out': this.actions.zoom(1 / 1.18); break
      case 'home': this.actions.home(); break
      case 'guide': this.actions.skip(); break
      case 'management':
        if (this.get('.management').hidden) this.openManagement(this.managementTab)
        else this.closeManagement()
        break
      case 'close-management': this.closeManagement(); this.get('[data-action=management]').focus(); break
      case 'ship': this.actions.ship(); break
      case 'settings': this.closeManagement(); this.setPeek(false); this.settings(); break
      case 'close': this.get<HTMLDialogElement>('dialog').close(); break
      case 'close-inspector': this.actions.select(null); break
      case 'upgrade': if (this.selected) this.actions.upgrade(this.selected.id); break
      case 'remove': if (this.selected) this.actions.demolish(this.selected.id); break
      case 'perspective': {
        const enabled = this.actions.perspective()
        target.textContent = enabled ? '透视镜头' : '等距镜头'
        target.setAttribute('aria-pressed', String(enabled))
        break
      }
      case 'export': this.download(); break
      case 'import': this.get<HTMLInputElement>('.save-file').click(); break
      case 'reset-request': this.confirm = 'reset'; this.settings(); break
      case 'reset-confirm': if (this.confirm === 'reset') this.actions.reset(); break
      case 'reset-cancel': this.confirm = null; this.settings(); break
    }
  }

  private setPeek(open: boolean) {
    this.get('.time-peek').hidden = !open
    this.get('[data-action=time]').setAttribute('aria-expanded', String(open))
  }

  setMode(mode: Mode, rot: Rotation) {
    this.mode = mode
    this.root.querySelectorAll<HTMLButtonElement>('[data-build]').forEach(button => {
      const key = button.dataset.build as BuildingType
      button.setAttribute('aria-pressed', String(key === mode))
      if (key === mode) {
        const [w, h] = footprint(key, rot)
        button.dataset.footprint = `${w}×${h}`
      } else delete button.dataset.footprint
    })
    const rotate = this.get<HTMLButtonElement>('[data-action=rotate]')
    rotate.disabled = !mode || mode === 'demolish'
    rotate.dataset.rotation = String(rot)
    this.get('[data-action=demolish]').setAttribute('aria-pressed', String(mode === 'demolish'))
  }

  select(b: Building | null) {
    this.selected = b
    this.inspectorKey = ''
    if (!b) this.get('.inspector').hidden = true
  }

  positionInspector(x: number, y: number) {
    const node = this.get('.inspector')
    if (node.hidden) return
    if (innerWidth > 620) {
      node.style.left = `${Math.max(14, Math.min(innerWidth - node.offsetWidth - 14, x + 24))}px`
      node.style.top = `${Math.max(86, Math.min(innerHeight - node.offsetHeight - 155, y - 74))}px`
    }
  }

  private renderInspector(state: SaveV2) {
    const b = this.selected
    if (!b) return
    const item = CATALOG[b.type]
    const afford = state.coins >= upgradeCost(b)
    const synergy = this.economy.synergy.for(b)
    const role = roleFor(b.type), staff = crew(state, b.id)
    const costs = [staffCost(staff, 0), staffCost(staff, 1)]
    const tags = [...new Set(synergy.links.map(link => link.label))]
    const key = JSON.stringify([b.id, b.level, afford, staff, costs.map(cost => cost !== null && state.coins >= cost), tags, state.tutorial < 3])
    
    if (key === this.inspectorKey) return
    this.inspectorKey = key
    const node = this.get('.inspector')
    node.hidden = false
    node.innerHTML = `
      <header><span class="inspect-icon">${icon(b.type, 34)}</span><div><h2>${item.name}</h2><span class="level">等级 ${b.level} / 3</span></div>${button('close-inspector', '关闭建筑详情', 'close')}</header>
      <p>${item.description}</p>
      ${tags.length ? `<div class="inspect-synergy">${tags.map(label => `<span>${label}</span>`).join('')}</div>` : ''}
      ${role ? `<div class="inspect-staff"><div><strong>${ROLE_NAMES[role]}</strong><span>${staff.length}/2 · 效率 ${Math.round(this.economy.work(b, state.tutorial < 3).speed * 100)}%</span></div>
        ${costs.map((cost, i) => `<button type="button" class="sub-button" data-staff-slot="${i}" ${cost === null || state.coins < cost ? 'disabled' : ''}>
          <span>${staff[i] ? 'Lv.' + staff[i] + ' ' + (staff[i] === 3 ? '已满级' : '升级技能') : `雇用员工 ${i + 1}`}</span>
          ${cost === null ? '' : `<span>${icon('coins', 13)} ${cost}</span>`}</button>`).join('')}</div>` : ''}
      <button type="button" class="primary" data-action="upgrade" ${b.level === 3 || !afford ? 'disabled' : ''}>${b.level === 3 ? '已达最高等级' : `升级 <span>${icon('coins', 15)} ${Math.ceil(upgradeCost(b))}</span>`}</button>
      <button type="button" class="sub-button danger" data-action="remove">拆除 <span>退还 ${refund(b)} 金币</span></button>
    `
  }

  setGuide(point: { x: number; y: number } | null, stage: number, seconds: number) {
    const hint = this.get<HTMLButtonElement>('.guide-callout')
    const display = Boolean(point && stage === 0 && seconds > .75 && !this.mode && !this.hideHint)
    hint.hidden = !display
    if (!display || !point) return
    hint.style.left = `${Math.max(100, Math.min(innerWidth - 100, point.x))}px`
    hint.style.top = `${Math.max(120, point.y)}px`
    const label = hint.querySelector('span')!
    if (!label.textContent) label.textContent = '点击建造第一间咖啡馆'
  }

  refreshMap(dt: number, island: Island) { this.minimap.update(dt, island) }

  invalidateMap() { this.minimap.invalidate() }

  refresh(state: SaveV2, time: HarborTime, quality: Quality, islandName: string) {
    this.quality = quality
    if (islandName !== this.islandName) {
      this.islandName = islandName
      this.get('.caption-island').textContent = islandName
    }
    const values = [format(state.coins), format(state.beans), format(state.milk), state.rep.toFixed(state.rep % 1 ? 1 : 0), state.speed]
    const key = values.join('/')
    if (key !== this.hudKey) {
      this.hudKey = key
      Object.keys(resourceNames).forEach((id, i) => { this.get(`#hud-${id}`).textContent = String(values[i]) })
      this.root.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === state.speed)))
    }
    const weather = time.festival ? '灯火节' : time.weather === 'rain' ? '细雨' : time.night > .45 ? '星夜' : '晴朗'
    const weatherIcon = time.festival ? 'festival' : time.weather === 'rain' ? 'rain' : time.night > .45 ? 'moon' : 'sun'
    const weatherKey = `${weather}/${time.day}/${time.clock}`
    if (weatherKey !== this.weatherKey) {
      this.weatherKey = weatherKey
      this.get('.weather-icon').innerHTML = icon(weatherIcon, 24)
      this.get('.weather-day').textContent = `第 ${time.day} 天 · ${weather}`
      this.get('.weather-clock').textContent = time.clock
      this.get('.caption-weather').textContent = weather
      this.get('.peek-period').textContent = time.period
      const slider = this.get<HTMLInputElement>('.time-peek input')
      if (document.activeElement !== slider) slider.value = String(Math.floor(time.phase * 180))
      this.get('[data-action=weather]').textContent = time.weather === 'rain' ? '切换晴天' : '切换雨天'
    }
    const milestone = MILESTONES.find(m => (state.islets & m.bit) !== m.bit)
    const questKey = JSON.stringify([state.quests.map(q => [q.id, q.done ? 'done' : Math.floor(q.progress)]), milestone?.bit, milestone && state.rep >= milestone.rep])
    if (questKey !== this.questKey) {
      this.questKey = questKey
      this.get('.quest-list').innerHTML = state.quests.map(q => {
        const goal = QUESTS[q.id]
        const progress = q.done ? goal.target : Math.min(goal.target, Math.floor(q.progress))
        return `<div class="quest"><span class="quest-dot">${q.done ? icon('check', 12) : ''}</span><span>${goal.name}</span>
          <b>${progress}<i>/</i>${goal.target}</b><span class="quest-track"><i style="width:${100 * progress / goal.target}%"></i></span></div>`
      }).join('')
      const expand = this.get<HTMLButtonElement>('.expand-button')
      expand.innerHTML = milestone ? `${icon('map', 17)}<span>${milestone.name}</span><b>${state.rep >= milestone.rep ? '可解锁' : `声望 ${milestone.rep}`}</b>` : `${icon('check', 17)} 全部岛屿已连通`
      expand.title = milestone?.detail ?? ''
      expand.disabled = !milestone || state.rep < milestone.rep
    }
    this.refreshBuildCards(state)
    this.refreshEvent(state)
    this.renderManagement(state)
    this.renderInspector(state)
  }

  private refreshBuildCards(state: SaveV2) {
    this.root.querySelectorAll<HTMLButtonElement>('[data-build]').forEach(b => {
      const key = b.dataset.build as BuildingType
      const tech = requiredTech(key)
      const locked = Boolean(tech && !state.tech[tech])
      b.classList.toggle('unaffordable', state.coins < CATALOG[key].cost)
      b.classList.toggle('tech-locked', locked)
      if (locked) b.title = `${CATALOG[key].description} 需研发${TECH[tech!].name}。`
      else b.title = CATALOG[key].description
      const badge = b.querySelector('.tech-lock')
      if (locked && !badge) b.insertAdjacentHTML('beforeend', `<span class="tech-lock">${icon('lock', 10)}需科技</span>`)
      if (!locked) badge?.remove()
    })
  }
  private openManagement(tab: ManagementTab) {
    this.managementTab = tab
    this.managementKey = ''
    this.setPeek(false)
    this.actions.build(null)
    this.get('.management').hidden = false
    this.get('.management-body').scrollTop = 0
    this.get('[data-action=management]').setAttribute('aria-expanded', 'true')
    this.renderManagement(this.economy.state)
  }

  private closeManagement() {
    this.get('.management').hidden = true
    this.get('[data-action=management]').setAttribute('aria-expanded', 'false')
  }

  private renderManagement(state: SaveV2) {
    if (this.get('.management').hidden) return
    const tab = this.managementTab
    this.root.querySelectorAll<HTMLButtonElement>('[data-management-tab]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.managementTab === tab)))
    let key: string
    switch (tab) {
      case 'stock': key = STOCK_IDS.map(id => `${state[id]}/${this.economy.industry.capacity(id)}`).join(';'); break
      case 'menu': key = JSON.stringify([state.prices, state.tech, RECIPE_IDS.map(id => this.economy.recipeUnlocked(id))]); break
      case 'tech': key = JSON.stringify([state.tech, TECH_IDS.map(id => canResearch(state, id))]); break
      case 'staff': key = JSON.stringify([state.staff, Math.ceil(state.wageDue)]); break
    }
    key = tab + key
    if (this.managementKey === key) return
    this.managementKey = key
    const node = this.get('.management-body')
    const active = document.activeElement instanceof HTMLButtonElement && node.contains(document.activeElement)
      ? document.activeElement.dataset.focusKey : undefined
    node.innerHTML = this.managementContent(state)
    if (active) node.querySelector<HTMLButtonElement>(`[data-focus-key="${active}"]`)?.focus({ preventScroll: true })
  }

  private managementContent(state: SaveV2) {
    switch (this.managementTab) {
      case 'stock': return `
        <div class="inventory-grid">${STOCK_IDS.map(id => {
          const cap = this.economy.industry.capacity(id)
          return `<div class="inventory-cell">${icon(id, 22)}<span>${STOCK[id].name}</span><strong id="stock-${id}">${format(state[id])}<small> / ${cap}</small></strong>
            <div class="stock-track"><i style="width:${Math.min(100, 100 * state[id] / cap)}%"></i></div></div>`
        }).join('')}</div>
        <div class="production-map">
          <div><b>豆田</b><span>原豆 → 焙烧坊 → 烘焙豆</span></div>
          <div><b>麦田</b><span>小麦 → 风车 → 面粉</span></div>
          <div><b>牧场</b><span>牛奶 → 厨房 → 芝士</span></div>
          <div><b>冰窖</b><span>冰块 + 牛奶 → 海港冰淇淋</span></div>
        </div>
        <p class="manage-note">店铺优先取用本岛库存。岛仓或总仓达到上限时暂停生产。</p>`
      case 'menu': return `
        <p class="manage-note">亲民价可吸引更多订单。精品价提高单价，部分客人会改点低价商品或离开。</p>
        <div class="management-list">${RECIPE_IDS.map(id => {
          const item = RECIPES[id], price = state.prices[id] ?? 'standard'
          const open = this.economy.recipeUnlocked(id)
          return `<article class="manage-card" data-recipe="${id}"><div class="manage-card-head"><strong>${item.name}</strong>
            <span>${open ? (item.fair * priceFactor(state, price)).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' 金币' : '未解锁'}</span></div>
            <p>${item.need}</p>
            <div class="price-tiers">${PRICE_TIERS.map(tier => `<button type="button" data-price="${id}/${tier}"
              data-focus-key="${id}-${tier}" aria-pressed="${tier === price}" ${open ? '' : 'disabled'}>${PRICE_NAMES[tier]}<small>${priceFactor(state, tier)}×</small></button>`).join('')}</div></article>`
        }).join('')}</div>`
      case 'tech': return ([1, 2, 3] as const).map(tier => `
        <section class="tech-tier"><h3>${['入门经营', '进阶生产', '群岛贸易'][tier - 1]}</h3><div class="tech-grid">${TECH_IDS.filter(id => TECH[id].tier === tier).map(id => {
          const tech = TECH[id], done = state.tech[id], prereq = tech.requires && !state.tech[tech.requires]
          return `<article class="manage-card tech-card ${this.focusTech === id ? 'tech-focus' : ''}" data-tech-node="${id}">
            <strong>${tech.name}</strong><p>${tech.detail}</p>
            <button type="button" class="sub-button" data-research="${id}" data-focus-key="tech-${id}"
              ${canResearch(state, id) ? '' : 'disabled'}>${done ? '已研发' : prereq ? '需' + TECH[tech.requires!].name : `${tech.coins} 金币 · ${tech.rep} 声望`}</button>
          </article>`
        }).join('')}</div></section>`).join('')
      case 'staff': {
        const assigned = [...this.grid.buildings.values()].filter(b => crew(state, b.id).length)
        return `<p class="manage-note">每日薪资 <b>${dailyWages(state)} 金币</b>${state.wageDue > 0 ? ` · 待补 ${Math.ceil(state.wageDue)} 金币` : ''}</p>
          ${assigned.length ? `<div class="management-list">${assigned.map(b => {
            const levels = crew(state, b.id)
            return `<button type="button" class="manage-card staff-jump" data-staff-jump="${b.id}">
              ${icon(b.type, 31)}<span><strong>${CATALOG[b.type].name}</strong><small>${levels.map(l => `${ROLE_NAMES[roleFor(b.type)!]} Lv.${l}`).join(' · ')}</small></span>
              <span>${levels.reduce((sum, l) => sum + WAGES[l], 0)} 金币/日 ${icon('arrow', 15)}</span></button>`
          }).join('')}</div>` : '<div class="management-empty">点击场景中的建筑，即可在详情卡雇用员工。</div>'}`
      }
    }
  }

  private refreshEvent(state: SaveV2) {
    const event = state.event
    const node = this.get('.event-banner')
    node.hidden = !event
    const contract = event?.id === 'export' ? CONTRACTS[event.contract ?? -1] : undefined
    const ready = Boolean(contract && stocked(state, contract.need))
    this.get('[data-action=management]').classList.toggle('has-updates', ready || TECH_IDS.some(id => canResearch(state, id)))
    if (!event) {
      this.eventKey = ''
      return
    }
    const key = `${event.id}/${event.contract}`
    if (key !== this.eventKey) {
      this.eventKey = key
      const detail = contract ? `${Object.entries(contract.need).map(([id, amount]) =>
        `${amount} ${STOCK[id as Stock].name}`).join(' + ')} · ${contract.pay} 金币 + 6 声望` : EVENTS[event.id].detail
      node.innerHTML = `${icon(event.id === 'export' ? 'harbor' : 'festival', 24)}
        <div class="event-copy"><strong>${EVENTS[event.id].name}</strong><small>${detail}</small></div>
        <time></time>${contract ? '<button type="button" data-action="ship">装船发货</button>' : ''}
        <div class="event-track"><i></i></div>`
    }
    node.querySelector('time')!.textContent = `${Math.ceil(event.remaining)}s`
    node.querySelector<HTMLElement>('.event-track i')!.style.transform = `scaleX(${event.remaining / event.duration})`
    const ship = node.querySelector<HTMLButtonElement>('[data-action=ship]')
    if (ship) ship.disabled = !ready
  }

  setSynergy(labels: string[]) {
    const node = this.get('.ghost-synergy')
    node.hidden = !labels.length
    node.replaceChildren(...labels.slice(0, 6).map(label => {
      const pill = document.createElement('span')
      pill.textContent = label
      return pill
    }))
  }

  positionSynergy(x: number, y: number) {
    this.get('.ghost-synergy').style.transform = `translate(${Math.max(100, Math.min(innerWidth - 100, x))}px,${Math.max(126, y)}px) translate(-50%, -100%)`
  }


  toast(text: string) {
    const toast = this.get('.toast')
    toast.textContent = text
    toast.hidden = false
    window.clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => { toast.hidden = true }, 2900)
  }

  settings() {
    const modal = this.get<HTMLDialogElement>('dialog')
    const perspective = modal.querySelector('[data-action=perspective]')?.getAttribute('aria-pressed') === 'true' || this.root.dataset.perspective === 'true'
    modal.innerHTML = `
    <header><span class="modal-emblem">${icon('gear', 27)}</span><div><h2 id="modal-title">港口设置</h2><p>镜头、画质与存档</p></div>${button('close', '关闭设置', 'close')}</header>
      <div class="modal-row"><label for="quality">画质</label><select id="quality" aria-label="画质">
        ${(['Auto', 'High', 'Medium', 'Low'] as const).map((q, i) => `<option value="${q}" ${this.quality === q ? 'selected' : ''}>${['自动', '高', '中', '低'][i]}</option>`).join('')}
      </select></div>
      <div class="modal-row"><span>镜头</span><button class="sub-button" type="button" data-action="perspective" aria-pressed="${perspective}">${perspective ? '透视镜头' : '等距镜头'}</button></div>
      <div class="modal-row"><label for="tilt-shift">微缩移轴景深</label><input id="tilt-shift" type="checkbox" ${this.root.dataset.tilt === 'true' ? 'checked' : ''}></div>
      <div class="save-actions"><button class="sub-button" type="button" data-action="export">导出 JSON</button><button class="sub-button" type="button" data-action="import">导入存档</button></div>
      ${this.confirm ? '<p class="reset-note">重置会清空本机经营进度。确定开始新港口？</p><div class="save-actions"><button class="sub-button" data-action="reset-cancel">取消</button><button class="primary danger" data-action="reset-confirm">确认重置</button></div>'
        : '<button class="sub-button danger" type="button" data-action="reset-request">重置游戏</button>'}
    `
    modal.querySelector('select')!.addEventListener('change', e => this.actions.quality((e.target as HTMLSelectElement).value as Quality))
    modal.querySelector<HTMLInputElement>('#tilt-shift')!.addEventListener('change', e => this.actions.tilt((e.target as HTMLInputElement).checked))
    if (!modal.open) modal.showModal()
  }

  offline(amount: number, away: number) {
    if (amount < 1 || away < 8) return
    const modal = this.get<HTMLDialogElement>('dialog')
    if (modal.open) return
    this.offlineAmount = amount
    modal.innerHTML = `
      <header><span class="modal-emblem">${icon('coins', 29)}</span><div><h2 id="modal-title">欢迎回到雾港</h2><p>离开时，港口仍在迎接船客。</p></div></header>
      <div class="offline-reward">${icon('coins', 22)} +${format(this.offlineAmount)} 金币</div>
      <button type="button" class="primary" data-action="close">回到港口</button>
    `
    modal.showModal()
  }

  private download() {
    const blob = new Blob([JSON.stringify(this.actions.export(), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'mist-harbor-cafe-v2.json'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
