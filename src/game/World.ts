import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BRIDGES, FERRY_ROUTES, Grid, ISLANDS, SPRING, ferryOpen, islandAt, isOpen, landingFor, mainRadius, type Island } from './Grid'
import { clay, oceanMaterial, SEA_Y, skyMaterial, windClock } from './Shaders'
import type { HarborTime } from './TimeOfDay'
import { QUALITY, type Tier } from './Quality'
import { overshoot } from './Juice'

const DECOR = 2
const palette = ['#98ac68', '#a5b77a', '#a2b579', '#99af73', '#a8b87a', '#9fb575', '#aaba7e']
const rand = (x: number, z: number) => {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123
  return n - Math.floor(n)
}
const temp = new T.Object3D()
const paint = new T.Color()
const paintVariation = new T.Color()
const dark = new T.Color('#bed2b1')
const meadowGrass = new T.Color('#95a875')
const nightGrass = new T.Color('#3e4c40')
const cloudX = [-12.5, 12.2, -11.5, 13.5, 0]
const cloudZ = [-4.5, -2.5, 11.5, -12.5, -16.5]
const tileGeo = new T.BoxGeometry(.963, .13, .963)
const openTile = clay('#ffffff')
const boardGeo = new T.BoxGeometry(.19, .14, .98)
const postGeo = new T.CylinderGeometry(.045, .063, .99, 6)
const terraceSoil = clay('#aa9068')
const terraceTop = clay('#ffffff')
const terrainCell = new T.BoxGeometry(1, 1, 1)

function cloudGeometry() {
  const pieces = Array.from({ length: 4 }, (_, i) => {
    const s = .72 + rand(i, 8) * .52
    return new T.IcosahedronGeometry(1, 1)
      .scale(s * 1.12, s * .54, s * .72)
      .translate((i - 1.5) * .72, Math.sin(i * 1.7) * .24, Math.cos(i * 1.7) * .46)
  })
  const geometry = mergeGeometries(pieces)!
  pieces.forEach(piece => piece.dispose())
  return geometry
}
const wood = clay('#bc9061')
const stone = clay('#7f8371', { flatShading: true })
const stoneGeo = new T.DodecahedronGeometry(1, 0)

function contour(radius: number, noise: number, squareness: number) {
  const shape = new T.Shape()
  for (let i = 0; i <= 64; i++) {
    const a = i / 64 * Math.PI * 2
    const c = Math.cos(a), s = Math.sin(a)
    const square = T.MathUtils.lerp(1, 1 / (c ** 4 + s ** 4) ** .25, squareness)
    const r = radius * square * (1 + noise * (0.045 * Math.sin(5 * a) + 0.045 * Math.cos(3 * a) + 0.027 * Math.sin(9 * a)))
    const x = c * r, z = -s * r
    if (i === 0) shape.moveTo(x, z)
    else shape.lineTo(x, z)
  }
  return shape
}

function freeze(object: T.Object3D) {
  object.traverse(node => {
    node.updateMatrix()
    node.matrixAutoUpdate = false
  })
}

function strata(radius: number, seed: number, ground: T.Material, square: number) {
  const terrain = new T.Group()
  const tiers = [
    { radius: radius * 0.98, y: -0.424, depth: 0.28, material: ground },
    { radius: radius * 0.985, y: -0.68, depth: 0.29, material: clay('#b89a6d') },
    { radius: radius * 0.91, y: -1.17, depth: 0.43, material: clay('#8b7764') },
    { radius: radius * 0.77, y: -1.67, depth: 0.48, material: clay('#6d645a') },
  ]
  for (const band of tiers) {
    const geometry = new T.ExtrudeGeometry(contour(band.radius, 1 - square * .58, square), {
      depth: band.depth, steps: 1, bevelEnabled: true, bevelThickness: 0.075, bevelSize: 0.11, bevelSegments: 1,
    })
    geometry.rotateX(-Math.PI / 2)
    const mesh = new T.Mesh(geometry, band.material)
    mesh.position.y = band.y
    mesh.receiveShadow = true
    terrain.add(mesh)
  }
  const underside = new T.Mesh(new T.CylinderGeometry(radius * 0.73, radius * 0.145, radius * 0.58, 11, 1), stone)
  underside.position.y = -1.55 - radius * 0.29
  underside.rotation.y = 0.22
  terrain.add(underside)
  const rocks = new T.InstancedMesh(stoneGeo, stone, 36)
  for (let i = 0; i < rocks.count; i++) {
    const a = 2 * Math.PI * i / 36
    const r = radius * (0.88 + rand(i, seed) * 0.13)
    const s = 0.13 + rand(seed, i) * 0.31
    temp.position.set(Math.cos(a) * r, -0.61 + rand(i, seed + 3) * 0.34, Math.sin(a) * r)
    temp.scale.set(s * 1.45, s, s * 1.16)
    temp.rotation.set(i, i * 2.2, i * 0.21)
    temp.updateMatrix()
    rocks.setMatrixAt(i, temp.matrix)
    rocks.setColorAt(i, paint.set(['#dfd0b1', '#b9aba1', '#afaf9c', '#e1b998'][i % 4]))
  }
  rocks.instanceMatrix.needsUpdate = true
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true
  rocks.receiveShadow = true
  terrain.add(rocks)
  return terrain
}

type Decor = { x: number; z: number; size: number; leaf: string }
const mainTrees: Decor[] = [
  { x: -3.69, z: -2.8, size: 1.05, leaf: '#427147' }, { x: -3.34, z: -3.78, size: 1.3, leaf: '#5c854d' },
  { x: -4.35, z: -1.5, size: 0.84, leaf: '#709452' }, { x: -3.8, z: 0.3, size: 1.12, leaf: '#cda16f' },
  { x: -1.75, z: -4.18, size: 0.96, leaf: '#749356' }, { x: 1.9, z: -4.09, size: 1.16, leaf: '#52794c' },
  { x: 3.72, z: -2.7, size: 0.98, leaf: '#638949' }, { x: 4.3, z: -1.54, size: 0.67, leaf: '#cca664' },
  { x: 4.53, z: 1.57, size: 0.94, leaf: '#70975b' }, { x: 3.72, z: 3.42, size: 0.83, leaf: '#779752' },
  { x: -2.95, z: 3.47, size: 0.9, leaf: '#7f9c59' }, { x: -1.9, z: 4.42, size: 0.69, leaf: '#a8ad61' },
]

export class World {
  scene = new T.Scene()
  private ocean = new T.Mesh(new T.PlaneGeometry(200, 200, QUALITY.High.oceanSegments, QUALITY.High.oceanSegments).rotateX(-Math.PI / 2), oceanMaterial())
  private sky = new T.Mesh(new T.SphereGeometry(100, 24, 12), skyMaterial())
  private sunDisk = new T.Mesh(new T.SphereGeometry(1.5, 18, 12), new T.MeshBasicMaterial({ color: '#ffe2a6', transparent: true, depthWrite: false }))
  private moonDisk = new T.Mesh(new T.SphereGeometry(1.12, 18, 12), new T.MeshBasicMaterial({ color: '#d8e6f2', transparent: true, depthWrite: false }))
  private sun = new T.DirectionalLight('#fff1c9', 2.4)
  private moon = new T.DirectionalLight('#c5d4ff', 0.22)
  private hemi = new T.HemisphereLight('#9ec9ff', '#c48a5a', 0.7)
  private fill = new T.DirectionalLight('#bce7e2', 0.34)
  private cloud = new T.InstancedMesh(cloudGeometry(), clay('#f3e9d9', { transparent: true, opacity: 0.66, depthWrite: false, emissive: '#b4a48a', emissiveIntensity: .10 }), 5)
  private fog = new T.FogExp2('#aac9c0', 0.013)
  private gull = new T.Group()
  private wings: T.Mesh[] = []
  private islands: T.Group[] = []
  private bridges: T.Group[] = []
  private mainTerrain: T.Group[] = []
  private terraces: T.Group[] = []
  private jetty: T.Group[] = []
  private mainPier = new T.Group()
  private springs = new T.Group()
  private steam: T.Mesh<T.SphereGeometry, T.MeshBasicMaterial>[] = []
  private focusIsland: Island = ISLANDS[0]
  private open: T.InstancedMesh
  private locked: T.InstancedMesh
  private groundMaterial = clay(meadowGrass)
  private lockedMaterial = clay('#bac8ac', { transparent: true, opacity: 0.47, depthWrite: false })
  private gridBlend = 1
  private tileNight = 0
  private tilesDirty = true
  private flips = new Map<number, number>()
  private lastOpen = new Set<number>()
  private mask = -1
  private trees: T.InstancedMesh[]
  private trunks: T.InstancedMesh[]
  private grasses: T.InstancedMesh
  private petals: T.InstancedMesh
  private decorationsDirty = true
  private shadowDirty = true
  private shadowCenter = new T.Vector3(.5, 0, .5)
  private shadowMin = new T.Vector3()
  private shadowMax = new T.Vector3()
  private corner = new T.Vector3()
  private sunVector = new T.Vector3()
  private lastSun = new T.Vector3()
  private cloudClock = .25
  private tier: Tier = 'High'
  private rippleVariant = false

  constructor(private grid: Grid) {
    this.ocean.position.y = SEA_Y
    this.ocean.receiveShadow = false
    this.sky.renderOrder = -100
    this.scene.fog = this.fog
    this.scene.add(this.sky, this.sunDisk, this.moonDisk, this.ocean, this.hemi, this.sun, this.moon, this.fill, new T.AmbientLight('#f4e6d2', 0.06))
    this.scene.add(this.sun.target, this.moon.target)
    this.sun.castShadow = true
    this.sun.shadow.normalBias = 0.03
    this.sun.shadow.bias = -0.00015
    this.sun.shadow.radius = 2
    this.sun.shadow.autoUpdate = false
    this.moon.shadow.autoUpdate = false
    this.moon.shadow.normalBias = 0.03
    this.moon.position.set(-6, 11, -9)
    this.fill.position.set(-9, 9, -6)
    this.sun.position.set(9, 16, 8)
    const main = new T.Group()
    for (const radius of [mainRadius(0), mainRadius(1), mainRadius(3)]) {
      const terrain = strata(radius, 11, this.groundMaterial, radius === mainRadius(0) ? 0 : 1)
      main.add(terrain)
      this.mainTerrain.push(terrain)
    }
    main.position.set(ISLANDS[0].cx, 0, ISLANDS[0].cz)
    this.islands.push(main)
    this.scene.add(main)
    freeze(main)
    for (const data of ISLANDS.slice(1)) {
      const terrain = strata(data.radius, 11 + data.bit, this.groundMaterial, data.square)
      terrain.position.set(data.cx, 0, data.cz)
      freeze(terrain)
      this.islands.push(terrain)
      this.scene.add(terrain)
    }
    for (const bridge of BRIDGES) {
      const left = bridge.cells[0], right = bridge.cells[bridge.cells.length - 1]
      const group = this.boardwalk(left.x, left.z + .5, right.x + 1, right.z + .5, 0, bridge.cells.length)
      this.bridges.push(group)
      this.scene.add(group)
    }
    for (const route of FERRY_ROUTES) for (const destination of [false, true]) {
      const land = landingFor(route, destination)
      const water = destination ? route.stop : route.start
      const dx = water.x - land.x - .5, dz = water.z - land.z - .5
      const length = Math.hypot(dx, dz)
      const dock = this.boardwalk(land.x + .5, land.z + .5, water.x - dx / length * .9, water.z - dz / length * .9,
        grid.elevation(land.x, land.z), Math.ceil(length))
      this.jetty.push(dock)
      this.scene.add(dock)
    }
    this.scene.add(this.mainPier)
    this.makeTerraces()
    this.makeSpring()
    this.open = this.batch(tileGeo, openTile, grid.tiles.length, false, true)
    this.locked = this.batch(tileGeo, this.lockedMaterial, grid.tiles.length, false, false)
    this.locked.renderOrder = 1
    const treeGeometry = new T.IcosahedronGeometry(1, 1)
    const treeMaterial = clay('#ffffff', { flatShading: true }, .04)
    const trunkGeometry = new T.CylinderGeometry(.066, .13, .78, 7)
    const trunkMaterial = clay('#8e644a')
    this.trees = [this.batch(treeGeometry, treeMaterial, 60, true), this.batch(treeGeometry, treeMaterial, 150)]
    this.trunks = [this.batch(trunkGeometry, trunkMaterial, 20, true), this.batch(trunkGeometry, trunkMaterial, 50)]
    this.grasses = this.batch(new T.ConeGeometry(0.12, 0.35, 4), clay('#ffffff', { flatShading: true }, 0.032), 256)
    this.petals = this.batch(new T.IcosahedronGeometry(0.075, 0), clay('#ffffff', {}, 0.025), 160)
    this.cloud.layers.enable(DECOR)
    this.cloud.boundingSphere = new T.Sphere(new T.Vector3(0, 5, 0), 32)
    this.scene.add(this.cloud)
    const body = new T.Mesh(new T.SphereGeometry(0.12, 8, 6), clay('#f9eddb'))
    body.scale.set(0.55, 0.48, 1.8)
    this.gull.add(body)
    for (const side of [-1, 1]) {
      const wing = new T.Mesh(new T.SphereGeometry(0.13, 8, 6), clay('#fff3df'))
      wing.scale.set(2.4, 0.2, 0.7)
      wing.position.x = side * 0.25
      const tip = new T.Mesh(new T.SphereGeometry(0.08, 7, 5), clay('#53656b'))
      tip.scale.set(0.7, 0.8, 0.69)
      tip.position.x = side * 0.085
      wing.add(tip)
      this.gull.add(wing)
      this.wings.push(wing)
    }
    this.scene.add(this.gull)
    this.refresh()
  }

  private boardwalk(x: number, z: number, endX: number, endZ: number, y: number, cells: number) {
    const group = new T.Group()
    const length = Math.hypot(endX - x, endZ - z)
    group.position.set(x, y, z)
    group.rotation.y = -Math.atan2(endZ - z, endX - x)
    const count = cells * 5
    const boards = new T.InstancedMesh(boardGeo, wood, count)
    const posts = new T.InstancedMesh(postGeo, wood, (cells + 1) * 2)
    temp.rotation.set(0, 0, 0)
    temp.scale.set(length / count / .2, 1, 1)
    for (let i = 0; i < count; i++) {
      temp.position.set((i + .5) * length / count, -.035, 0)
      temp.updateMatrix()
      boards.setMatrixAt(i, temp.matrix)
    }
    temp.scale.set(1, 1 + y, 1)
    for (let i = 0; i <= cells; i++) for (const side of [0, 1]) {
      temp.position.set(i * length / cells, -.23 - y * .4, (side - .5) * .87)
      temp.updateMatrix()
      posts.setMatrixAt(i * 2 + side, temp.matrix)
    }
    for (const mesh of [boards, posts]) {
      mesh.receiveShadow = true
      mesh.castShadow = true
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
    freeze(group)
    return group
  }

  private makeTerraces() {
    for (const island of ISLANDS) {
      const group = new T.Group()
      const tiles = this.grid.tiles.filter(tile => islandAt(tile.x, tile.z) === island
        && (this.grid.elevation(tile.x, tile.z) > 0 || Math.hypot(tile.x + .5 - island.cx, tile.z + .5 - island.cz) > island.radius * .89))
      const sides = new T.InstancedMesh(terrainCell, terraceSoil, tiles.length)
      const tops = new T.InstancedMesh(terrainCell, terraceTop, tiles.length)
      temp.rotation.set(0, 0, 0)
      tiles.forEach(({ x, z }, i) => {
        const y = this.grid.elevation(x, z)
        temp.position.set(x + .5, (y - .43) * .5 - .06, z + .5)
        temp.scale.set(1, y + .43, 1)
        temp.updateMatrix()
        sides.setMatrixAt(i, temp.matrix)
        temp.position.y = y - .068
        temp.scale.set(1, .04, 1)
        temp.updateMatrix()
        tops.setMatrixAt(i, temp.matrix)
        tops.setColorAt(i, paint.set(y > .5 ? '#93a977' : y > 0 ? '#a1ae79' : meadowGrass)
          .lerp(paintVariation.set(palette[Math.floor(rand(x, z) * palette.length)]), .12))
      })
      sides.receiveShadow = tops.receiveShadow = true
      group.add(sides, tops)
      freeze(group)
      this.terraces.push(group)
      this.scene.add(group)
    }
  }

  private makeSpring() {
    const x = SPRING.x + .5, z = SPRING.z + .5
    const basin = new T.Mesh(new T.CylinderGeometry(1.22, 1.38, .20, 24), stone)
    basin.position.set(x, .02, z)
    const water = new T.Mesh(new T.CircleGeometry(1.13, 32), clay('#59ccbd', { emissive: '#3eaf9e', emissiveIntensity: .37, roughness: .3 }))
    water.rotation.x = -Math.PI / 2
    water.position.set(x, .138, z)
    this.springs.add(basin, water)
    for (let i = 0; i < 13; i++) {
      const angle = i * Math.PI * 2 / 13
      const rock = new T.Mesh(stoneGeo, stone)
      rock.scale.set(.31, .15 + rand(i, 24) * .12, .23)
      rock.rotation.y = -angle + Math.PI / 2
      rock.position.set(x + Math.cos(angle) * 1.16, .17, z + Math.sin(angle) * 1.16)
      this.springs.add(rock)
    }
    const vapor = new T.SphereGeometry(.25, 9, 6)
    for (let i = 0; i < 5; i++) {
      const puff = new T.Mesh(vapor, new T.MeshBasicMaterial({ color: '#fff9e8', transparent: true, depthWrite: false, opacity: 0 }))
      this.steam.push(puff)
      this.springs.add(puff)
    }
    this.scene.add(this.springs)
  }

  setFocus(island: Island) {
    if (this.focusIsland === island) return
    this.focusIsland = island
    this.shadowCenter.set(island.cx, 0, island.cz)
    this.decorationsDirty = this.shadowDirty = this.tilesDirty = true
  }

  private batch(geometry: T.BufferGeometry, material: T.Material, count: number, cast = false, receive = true) {
    const mesh = new T.InstancedMesh(geometry, material, count)
    mesh.castShadow = cast
    mesh.receiveShadow = receive
    mesh.layers.enable(DECOR)
    this.scene.add(mesh)
    return mesh
  }

  refresh() {
    this.decorationsDirty = true
    this.shadowDirty = true
    this.tilesDirty = true
    this.mainPier.visible = this.grid.buildings.get(4)?.type === 'pier'
    if (this.mask === this.grid.islets) return
    const first = this.mask < 0
    this.mask = this.grid.islets
    this.islands.forEach((island, i) => { island.visible = isOpen(ISLANDS[i], this.mask) })
    this.terraces.forEach((terrain, i) => { terrain.visible = i ? this.islands[i].visible : Boolean(this.mask & 2) })
    this.mainTerrain.forEach((terrain, i) => { terrain.visible = i === (this.mask & 2 ? 2 : this.mask & 1 ? 1 : 0) })
    this.jetty.forEach((dock, i) => { dock.visible = ferryOpen(FERRY_ROUTES[Math.floor(i / 2)], this.mask) })
    this.springs.visible = Boolean(this.mask & 16)
    for (const child of [...this.mainPier.children]) {
      child.traverse(node => { if (node instanceof T.InstancedMesh) node.dispose() })
      child.removeFromParent()
    }
    if (this.mask & 3) this.mainPier.add(this.boardwalk(.5, 6.9, .5, mainRadius(this.mask) + 1.55, 0, 4))
    const water = this.ocean.material.uniforms
    water.uIslands.value[0].set(.5, .5, mainRadius(this.mask), this.mask & 3 ? 1 : 0)
    ISLANDS.forEach((island, i) => { water.uOpen.value[i] = Number(isOpen(island, this.mask)) })
    for (const [i, bridge] of this.bridges.entries()) bridge.visible = Boolean(this.mask & BRIDGES[i].bit)
    this.grid.tiles.forEach((tile, i) => {
      if (this.grid.at(tile.x, tile.z) === -2 || this.grid.isBridge(tile.x, tile.z)) return
      const island = islandAt(tile.x, tile.z)
      if (!first && island && !this.lastOpen.has(i)) this.flips.set(i, -Math.hypot(tile.x - island.cx, tile.z - island.cz) * .018)
      this.lastOpen.add(i)
    })
  }

  private updateTiles(dt: number) {
    let open = 0, locked = 0
    const meadowBlend = 1 - this.gridBlend
    const nightTint = this.tileNight * meadowBlend * .42
    temp.rotation.set(0, 0, 0)
    for (const [i, tile] of this.grid.tiles.entries()) {
      const { x, z } = tile
      if (this.grid.isBridge(x, z) || this.grid.isLandmark(x, z) || this.grid.isLanding(x, z)) continue
      const island = islandAt(x, z)
      if (!island) continue
      const main = island.id === 'main'
      if (main && Math.max(Math.abs(x), Math.abs(z)) > (this.mask & 2 ? 8 : this.mask & 1 ? 6 : 5)) continue
      const unlocked = this.lastOpen.has(i)
      if (!unlocked && (!main || this.focusIsland !== island)) continue
      const clock = this.flips.get(i)
      const spring = clock === undefined ? 1 : overshoot(Math.max(0, clock) * 1.7)
      if (clock !== undefined) {
        if (clock >= 0.78) this.flips.delete(i)
        else this.flips.set(i, clock + dt)
      }
      const empty = unlocked && this.grid.at(x, z) === -1
      if (empty && clock === undefined && (island !== this.focusIsland || this.gridBlend === 0)) continue
      const meadow = empty ? meadowBlend : 0
      const y = unlocked ? T.MathUtils.lerp(-0.068, -0.095, meadow) + (spring - 1) * 0.42 : -0.069
      const width = T.MathUtils.lerp(1, 1.015, meadow)
      temp.position.set(x + 0.5, y + this.grid.height[i] * .35, z + 0.5)
      temp.rotation.x = clock === undefined ? 0 : (spring - 1) * 1.04
      temp.scale.set(width, T.MathUtils.lerp(1, 0.45, meadow), width)
      temp.updateMatrix()
      const mesh = unlocked ? this.open : this.locked
      const index = unlocked ? open++ : locked++
      mesh.setMatrixAt(index, temp.matrix)
      if (unlocked) {
        paint.set(palette[Math.floor(rand(x, z) * palette.length)])
          .lerp(meadowGrass, meadow)
          .lerp(nightGrass, empty ? nightTint : 0)
        mesh.setColorAt(index, paint)
      }
    }
    this.open.count = open
    this.locked.count = locked
    this.locked.visible = this.gridBlend > 0
    this.lockedMaterial.opacity = .47 * this.gridBlend
    this.open.instanceMatrix.needsUpdate = this.locked.instanceMatrix.needsUpdate = true
    this.open.computeBoundingSphere()
    this.locked.computeBoundingSphere()
    if (this.open.instanceColor) this.open.instanceColor.needsUpdate = true
  }

  private decorate() {
    const place = (mesh: T.InstancedMesh, idx: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, color?: string) => {
      temp.position.set(x, y, z)
      temp.scale.set(sx, sy, sz)
      temp.rotation.set(0, yaw, 0)
      temp.updateMatrix()
      mesh.setMatrixAt(idx, temp.matrix)
      if (color) mesh.setColorAt(idx, paint.set(color))
    }
    const trees = [...mainTrees]
    if (this.mask & 2) for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + .12
      trees.push({ x: .5 + Math.cos(a) * 7.3, z: .5 + Math.sin(a) * 7.3,
        size: .8 + rand(i, 38) * .4, leaf: i % 3 ? '#729354' : '#c39e69' })
    }
    for (const island of ISLANDS.slice(1)) if (this.mask & island.bit) {
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4
        trees.push({ x: island.cx + Math.cos(a) * island.radius * .66, z: island.cz + Math.sin(a) * island.radius * .66, size: 0.7 + rand(i, island.bit) * .5, leaf: i % 3 ? '#527f52' : '#cba16f' })
      }
    }
    const tc = [0, 0], lc = [0, 0]
    let gc = 0, pc = 0
    for (const tree of trees) {
      const { x, z, size: s, leaf } = tree
      if (this.grid.at(Math.floor(x), Math.floor(z)) >= 0 || this.grid.isBridge(Math.floor(x), Math.floor(z))) continue
      const tileX = Math.floor(x), tileZ = Math.floor(z)
      if (this.grid.isReservedLanding(tileX, tileZ) || this.grid.isLandmark(tileX, tileZ)) continue
      const batch = islandAt(tileX, tileZ) === this.focusIsland ? 0 : 1
      const y = this.grid.elevation(tileX, tileZ)
      place(this.trunks[batch], tc[batch]++, x, y + s * 0.35, z, s, s, s, x)
      for (let i = 0; i < 3; i++) {
        const a = i * 2.4 + z
        const f = s * (i === 0 ? .57 : .43)
        place(this.trees[batch], lc[batch]++, x + Math.sin(a) * s * .25, y + s * (.9 + .18 * i), z + Math.cos(a) * s * .23,
          f * .91, f * 1.08, f * .97, a, leaf)
      }
    }
    for (const tile of this.grid.tiles) {
      const { x, z } = tile
      if (islandAt(x, z) !== this.focusIsland || this.grid.at(x, z) >= 0 || this.grid.isBridge(x, z)
        || this.grid.isLandmark(x, z) || this.grid.isLanding(x, z)) continue
      if (this.grid.at(x, z) === -2 && Math.hypot(x, z) > mainRadius(this.mask) - .8) continue
      const y = this.grid.elevation(x, z)
      const unlocked = this.grid.at(x, z) === -1
      const density = this.focusIsland.width * this.focusIsland.depth >= 169 ? 1 : 2
      for (let i = 0; i < density && gc < 256; i++) {
        if (density === 1 && rand(x + 32, z) < .17) continue
        const a = rand(x + i * 15, z), b = rand(x, z - i * 11)
        const sx = x + 0.14 + a * .72, sz = z + .14 + b * .72
        const s = .29 + rand(x + i, z + i) * .37
        place(this.grasses, gc++, sx, y + s * .09, sz, s, s, s * .74, a * 6, unlocked ? '#7c984d' : '#9bae77')
        if (pc < 160 && b > .72) place(this.petals, pc++, sx, y + s * .32, sz, 0.66, .67, .66, b * 6, ['#f6cf78', '#f6e2c3', '#d8827b'][i])
      }
    }
    for (const [mesh, count] of [[this.trees[0], lc[0]], [this.trees[1], lc[1]], [this.trunks[0], tc[0]], [this.trunks[1], tc[1]], [this.grasses, gc], [this.petals, pc]] as const) {
      mesh.count = count
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    this.decorationsDirty = false
  }

  private fit(light: T.DirectionalLight, focus: T.Vector3, radius: number) {
    const cam = light.shadow.camera
    light.target.position.copy(focus)
    light.target.updateMatrixWorld()
    light.updateMatrixWorld()
    cam.position.copy(light.position)
    cam.lookAt(focus)
    cam.updateMatrixWorld()
    const min = this.shadowMin.set(Infinity, Infinity, Infinity)
    const max = this.shadowMax.set(-Infinity, -Infinity, -Infinity)
    for (let i = 0; i < 8; i++) {
      const p = this.corner.set(focus.x + (i & 1 ? radius : -radius), i & 2 ? 4 : -2, focus.z + (i & 4 ? radius : -radius))
        .applyMatrix4(cam.matrixWorldInverse)
      min.min(p)
      max.max(p)
    }
    cam.left = min.x
    cam.right = max.x
    cam.bottom = min.y
    cam.top = max.y
    cam.near = Math.max(.1, -max.z)
    cam.far = -min.z + 0.5
    cam.updateProjectionMatrix()
    light.shadow.needsUpdate = true
  }

  invalidateShadows() { this.shadowDirty = true }

  setTier(tier: Tier) {
    if (tier !== this.tier) {
      this.tier = tier
      const { oceanSegments } = QUALITY[tier]
      this.ocean.geometry.dispose()
      this.ocean.geometry = new T.PlaneGeometry(200, 200, oceanSegments, oceanSegments).rotateX(-Math.PI / 2)
      this.ocean.material.defines = tier === 'Low' ? { FLAT_OCEAN: 1 } : {}
      this.rippleVariant = false
      this.ocean.material.needsUpdate = true
    }
    this.shadowDirty = true
  }

  private lightClock = 1
  private night = 0
  private rain = 0
  update(dt: number, t: number, time: HarborTime, direction: T.Vector3, focus: T.Vector3, quality: Tier, showGrid: boolean, extras: boolean, overview: number) {
    windClock.value = t
    if (this.decorationsDirty) this.decorate()
    this.night += (time.night - this.night) * (1 - Math.exp(-dt * 2.7))
    this.rain += (Number(time.weather === 'rain') - this.rain) * (1 - Math.exp(-dt * 3))
    const night = this.night, rain = this.rain, dusk = time.dusk
    const target = Number(showGrid)
    this.groundMaterial.color.copy(meadowGrass).lerp(nightGrass, night * .42)
    if (this.gridBlend !== target || this.tilesDirty || this.flips.size) {
      this.gridBlend = T.MathUtils.damp(this.gridBlend, target, 12, dt)
      if (Math.abs(this.gridBlend - target) < .005) this.gridBlend = target
      this.tileNight = night
      this.updateTiles(dt)
      this.tilesDirty = false
    }
    const water = this.ocean.material.uniforms
    const budget = QUALITY[quality]
    const ripples = budget.ripples && (this.rippleVariant ? rain > .10 : time.weather === 'rain' || rain > .15)
    if (ripples !== this.rippleVariant) {
      this.rippleVariant = ripples
      this.ocean.material.defines = ripples ? { RIPPLES: 1 } : {}
      this.ocean.material.needsUpdate = true
    }
    water.focusXZ.value.set(focus.x, focus.z)
    water.t.value = t
    water.rain.value = rain
    water.night.value = night
    water.dusk.value = dusk
    water.viewDir.value.copy(direction)
    this.sky.material.uniforms.night.value = night
    this.sky.material.uniforms.dusk.value = dusk
    this.sky.material.uniforms.rain.value = rain
    this.fog.color.set('#a9c9bf').lerp(paint.set('#415575'), night).lerp(paint.set('#849da9'), rain * .5)
    this.fog.density = (0.008 + rain * .017) * (1 - overview * .53)
    this.hemi.color.set('#9ec9ff').lerp(paint.set('#596eae'), night)
    this.hemi.groundColor.set('#c48a5a').lerp(paint.set('#382d48'), night)
    this.hemi.intensity = T.MathUtils.lerp(.7, .18, night)
    this.hemi.intensity *= 1 - rain * .13
    this.sun.color.set('#fff1c9').lerp(paint.set('#ffab80'), dusk * .8)
    this.sun.intensity = 2.45 * time.sun * (1 - rain * .53)
    this.moon.intensity = .22 * night
    this.fill.intensity = .53 + night * .15
    const a = time.phase * 4.2 - .3
    const sunVector = this.sunVector.set(Math.sin(a) * 11 + 3, 5 + Math.sin(Math.PI * time.phase) * 15, 5 + Math.cos(a) * 8)
    water.sunDir.value.copy(sunVector).normalize()
    this.sunDisk.position.copy(water.sunDir.value).multiplyScalar(87)
    this.sunDisk.material.opacity = (1 - night) * (1 - rain * .68)
    this.moonDisk.position.set(-8, 13, -8).normalize().multiplyScalar(86)
    this.moonDisk.material.opacity = night * (1 - rain * .7)
    this.lightClock += dt
    const moonShadows = night > .58
    const angleChanged = this.lastSun.dot(water.sunDir.value) < Math.cos(8 * Math.PI / 180)
    if (!budget.shadowMapSize) {
      this.sun.castShadow = this.moon.castShadow = false
      this.sun.position.copy(this.sun.target.position).add(sunVector)
    } else if (this.lightClock >= 1 / budget.shadowMaxHz
      && (this.shadowDirty || this.moon.castShadow !== moonShadows || (!moonShadows && angleChanged))) {
      this.sun.castShadow = !moonShadows
      this.moon.castShadow = moonShadows
      this.sun.position.copy(this.shadowCenter).add(sunVector)
      this.moon.position.set(this.shadowCenter.x - 8, 13, this.shadowCenter.z - 8)
      const light = moonShadows ? this.moon : this.sun
      const mapSize = budget.shadowMapSize
      if (light.shadow.mapSize.x !== mapSize) {
        light.shadow.map?.dispose()
        light.shadow.map = null
        light.shadow.mapSize.set(mapSize, mapSize)
      }
      const radius = T.MathUtils.clamp(this.focusIsland.radius + 1.2, 8, 11)
      this.fit(light, this.shadowCenter, radius)
      this.lastSun.copy(water.sunDir.value)
      this.shadowDirty = false
      this.lightClock = 0
    }
    this.cloudClock += dt
    if (extras && this.cloudClock >= .25) {
      this.cloudClock = 0
      for (let i = 0; i < this.cloud.count; i++) {
        const x = cloudX[i] + Math.sin(t * .09 + i) * .9
        const z = cloudZ[i] + Math.cos(t * .07 + i) * .75
        temp.position.set(x, 4.6 + i * .34, z)
        temp.rotation.set(0, .2, 0)
        temp.scale.setScalar(1.28)
        temp.updateMatrix()
        this.cloud.setMatrixAt(i, temp.matrix)
      }
      this.cloud.instanceMatrix.needsUpdate = true
      if (this.springs.visible) this.steam.forEach((puff, i) => {
        const age = (t * .34 + i / this.steam.length) % 1
        puff.position.set(SPRING.x + .25 + i * .13 + age * .65, .20 + age * 1.45, SPRING.z + .5 + Math.sin(age * 3 + i) * .24)
        puff.scale.set(1 + age, .5 + age * .6, 1 + age)
        puff.material.opacity = Math.sin(age * Math.PI) * .27
      })
    }
    this.cloud.material.opacity = T.MathUtils.lerp(.66, .24, night)
    this.cloud.material.color.set('#f2ebd9').lerp(dark, rain * .54).lerp(paint.set('#7b92b8'), night)
    const fly = t * .28
    this.gull.position.set(Math.sin(fly) * 7, 3.4 + .36 * Math.sin(fly * 2), Math.cos(fly) * 6)
    this.gull.rotation.set(.04, Math.atan2(-Math.cos(fly) * 7, Math.sin(fly) * 6), Math.sin(fly) * .25)
    this.wings.forEach((wing, i) => (wing.rotation.z = (i === 0 ? 1 : -1) * (.12 + .26 * Math.sin(t * 5.6))))
    return { night, rain }
  }
}
