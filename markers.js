// Each entry is a name, an accent and a 24-unit line drawing.
const anomalySigns = {
  heat: ['Жарка', '#ff854b', 'M4 21Q1 17 5 11T6 4M11 21Q7 16 12 10T12 2M18 21Q14 16 19 10T19 4'],
  electric: ['Электра', '#75deff', 'M14 2L4 14H11L9 22L20 9H13Z'],
  camp: ['Костёр', '#ffbf58', 'M4 17L20 22M20 17L4 22M12 15C5 15 5 10 8 7L10 10Q13 6 11 2C20 8 18 15 12 15Z'],
  fireball: [
    'Огненный шар',
    '#ff9b32',
    'M4 7L16 2M3 13L10 6M3 20L9 14M21 14A6 6 0 1 1 9 14A6 6 0 1 1 21 14ZM15 12L17 14',
  ],
  gravity: ['Воронка', '#d2a6ff', 'M2 6C2 1 22 1 22 6S2 11 2 6M5 12Q12 17 19 12M8 17Q12 20 16 17L12 22'],
  mincer: [
    'Карусель',
    '#ff7794',
    'M12 9Q20 1 22 12L16 11M15 13Q18 24 7 21L11 16M10 14Q-1 14 5 5L8 10M12 12h.1',
  ],
  spring: ['Трамплин', '#b09bff', 'M4 21H20M4 16Q12 21 20 16M12 13V3M6 9L12 3L18 9'],
  acid: [
    'Кисель',
    '#bdff62',
    'M4 18Q12 23 20 18M10 4C9 7 2 13 9 15C16 15 11 7 10 4ZM16 11a2 2 0 1 0 4 0a2 2 0 1 0-4 0M17 4h.1',
  ],
  fuzz: ['Жгучий пух', '#82efb1', 'M3 4Q10 8 21 3M6 6V15L4 17M12 6V21M18 5V14L20 16M9 11L12 14L15 11'],
  mine: ['Минное поле', '#ff7860', 'M3 19H21M6 16A6 6 0 0 1 18 16ZM12 7V3M5 9L2 6M19 9L22 6'],
  radiation: [
    'Радиация',
    '#ffdc57',
    'M12 12h.1M9 10L4 7Q2 10 3 13L9 12ZM15 10L20 7Q22 10 21 13L15 12ZM11 15L8 21Q12 23 16 21L13 15Z',
  ],
  teleport: ['Телепорт', '#79fff4', 'M8 3C1 3 1 21 8 21M16 3C23 3 23 21 16 21M6 12H17M12 7L17 12L12 17'],
  zero: ['Невесомость', '#84caff', 'M6 12A6 3 0 1 0 18 12A6 3 0 1 0 6 12M8 6L12 2L16 6M8 18L12 22L16 18'],
  emi: ['Электромагнитный импульс', '#80e3fa', 'M2 12H6L9 5L14 19L17 12H22M6 20Q12 24 18 20M6 4Q12 0 18 4'],
  monolith: ['Монолит', '#e4ddff', 'M8 18L6 6L13 2L17 6L16 18L12 21ZM12 21L13 8L6 6M13 8L17 6'],
  unknown: [
    'Неизвестная аномалия',
    '#e4bcff',
    'M12 1L23 12L12 23L1 12ZM9 9C9 5 16 5 15 9C15 11 12 11 12 13M12 16h.1',
  ],
}
function anomalyType(cls) {
  const id = cls
    .toLowerCase()
    .replace(/^(zone_|anomaly_)/, '')
    .replace(/_(?:weak|average|strong|killing)(?:_noart)?$/, '')
  const type = {
    zharka_static: 'heat',
    zharka: 'heat',
    zhar: 'heat',
    witches_galantine: 'electric',
    electra: 'electric',
    electric: 'electric',
    campfire: 'camp',
    kampfire: 'camp',
    campfire_grill: 'camp',
    campfire_mp_nolight: 'camp',
    flame: 'camp',
    flame_small: 'camp',
    fireball_zone: 'fireball',
    gravi_zone: 'gravity',
    mincer: 'mincer',
    mosquito_bald: 'spring',
    buzz: 'acid',
    burning_fuzz: 'fuzz',
    burning_fuzz1: 'fuzz',
    mine_field: 'mine',
    radioactive: 'radiation',
    teleport: 'teleport',
    no_gravity: 'zero',
    emi: 'emi',
    monolith: 'monolith',
  }[id]
  return typeof type === 'string' ? type : 'unknown'
}
const objectSigns = {
  ladder: ['Поверхность для подъёма', '#a0e3fc', 'M6 2V22M18 2V22M6 5H18M6 10H18M6 15H18M6 20H18'],
  breakable: ['Разрушаемый объект', '#ffd594', 'M3 3H21V21H3ZM14 3L9 11L15 13L10 21M3 14L9 11M15 13L21 9'],
  barrel: [
    'Взрывоопасная бочка',
    '#ff7060',
    'M5 5C5 1 19 1 19 5V19C19 23 5 23 5 19ZM5 5Q12 8 19 5M4 9H20M4 17H20M12 11L10 14H14Z',
  ],
}
function objectSign(cls, visual = '') {
  if (cls === 'climable_object' || cls === 'climbable_object') return 'ladder'
  if (cls === 'breakable_object' || /brkbl#\d+/i.test(visual)) return 'breakable'
  if (/^explosive_barrel/.test(cls) || /bochka_fuel/i.test(visual)) return 'barrel'
}
const anomalyCache = new Map()
function anomalyIcon(type) {
  if (!anomalyCache.has(type)) {
    const [, color, path] = anomalySigns[type] || objectSigns[type]
    const icon = document.createElement('canvas')
    icon.width = icon.height = 84
    const g = icon.getContext('2d')
    g.scale(3, 3)
    g.translate(2, 2)
    g.beginPath()
    g.roundRect(-1, -1, 26, 26, 6)
    g.fillStyle = '#14131d'
    g.fill()
    g.strokeStyle = color
    g.stroke()
    g.lineCap = g.lineJoin = 'round'
    g.lineWidth = 2.1
    g.shadowBlur = 5
    g.shadowColor = color
    g.stroke(new Path2D(path))
    anomalyCache.set(type, icon)
  }
  return anomalyCache.get(type)
}

// One offscreen WebGL context, with a small transparent bitmap per distinct model.
const thumbnails = new WeakMap()
let renderSurface
function modelThumbnail(parts) {
  if (!renderSurface) {
    renderSurface = document.createElement('canvas')
    renderSurface.width = renderSurface.height = 144
  }
  const release = renderMesh(renderSurface, parts, true)
  try {
    const crop = document.createElement('canvas')
    crop.width = crop.height = 144
    const g = crop.getContext('2d', { willReadFrequently: true })
    g.drawImage(renderSurface, 0, 0)
    const pixels = g.getImageData(0, 0, 144, 144).data
    let left = 144,
      top = 144,
      right = -1,
      bottom = -1
    for (let y = 0; y < 144; y++)
      for (let x = 0; x < 144; x++) {
        if (!pixels[(y * 144 + x) * 4 + 3]) continue
        left = Math.min(left, x)
        top = Math.min(top, y)
        right = Math.max(right, x)
        bottom = Math.max(bottom, y)
      }
    if (right < left) return null
    const w = right - left + 1,
      h = bottom - top + 1,
      scale = 92 / Math.max(w, h)
    const icon = document.createElement('canvas')
    icon.width = icon.height = 96
    const ctx = icon.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.filter = 'brightness(1.25)'
    ctx.drawImage(crop, left, top, w, h, (96 - w * scale) / 2, (96 - h * scale) / 2, w * scale, h * scale)
    return icon
  } finally {
    release()
  }
}
function mapModel(it) {
  if (![2, 9, 12, 13].includes(it.kind)) return
  const name = it.model
  if (!name) return
  let state = thumbnails.get(catalog)
  if (!state) {
    state = { icons: new Map(), queue: new Map(), running: 0 }
    thumbnails.set(catalog, state)
  }
  if (state.icons.has(name)) return state.icons.get(name)
  state.queue.set(name, loadId)
  pumpModels(state, catalog)
}
function pumpModels(state, cat) {
  while (state.running < 2 && state.queue.size && cat === catalog) {
    const [name, token] = state.queue.entries().next().value
    state.queue.delete(name)
    if (token !== loadId || !graphical || routeMode()) continue
    state.icons.set(name, null)
    state.running++
    async function load() {
      const { parts, proxy } = await displayMesh(name)
      if (proxy) return
      for (const p of parts) {
        if (cat !== catalog) return
        if (!p.texture) continue
        try {
          p.image = await cachedResource('textures/' + p.texture.replace(/\.dds$/i, '') + '.dds', dds)
        } catch {}
      }
      if (cat === catalog) state.icons.set(name, modelThumbnail(parts))
    }
    load()
      .catch(() => {})
      .finally(() => {
        state.running--
        if (cat === catalog) {
          scheduleDraw()
          requestAnimationFrame(() => pumpModels(state, cat))
        }
      })
  }
}

// Small original illustrations for caches without a loaded mesh.
const stashArt = {
  pipe: [
    ['#865138', 'M3 10L15 3C21 1 26 13 20 16L9 22Z'],
    ['#d99863', 'M4 11L16 4L19 5L8 12Z'],
    ['#533d32', 'M8 19L22 11L20 16L9 22Z'],
    ['#ae7350', 'M12 5C17 3 24 14 18 18L16 19C21 14 15 5 10 6Z'],
    ['#e7aa76', 'M4 9C11 7 17 20 10 22C3 24 -2 12 4 9Z'],
    ['#241e1a', 'M5 11C10 10 14 19 9 20C4 21 1 12 5 11Z'],
  ],
  chest: [
    ['#386da1', 'M1 7L17 9L23 6V17L17 21L1 18Z'],
    ['#7db7e1', 'M1 7L7 3L23 5L17 10Z'],
    ['#1b3859', 'M17 10L23 5V17L17 21Z'],
    ['#172936', 'M1 10L17 13L23 9V11L17 15L1 12Z'],
    ['#b1c4cb', 'M2 8L4 8V18L2 18ZM14 10L16 10V20L14 20Z'],
    ['#eacb85', 'M7 10L11 11V15L7 14Z'],
    ['#253647', 'M8 12H10V14H8Z'],
  ],
  pack: [
    ['#382e24', 'M8 6V1H16V6H14V3H10V6Z'],
    ['#716049', 'M4 8Q4 3 12 3T20 8L23 19Q22 23 12 23T1 19Z'],
    ['#a09065', 'M2 12H6V20H2ZM18 12H22V20H18ZM6 13H18V21H6Z'],
    ['#c3b186', 'M4 6Q12 2 20 6L18 11Q12 14 6 11Z'],
    ['#3e372b', 'M7 5H9L10 17H8ZM15 5H17L16 17H14Z'],
    ['#e6d4ad', 'M7 11H10V14H7ZM14 11H17V14H14Z'],
  ],
}
const stashImages = new Map()
function stashIcon(model = '') {
  const id = /rucksack|backpack|ryukzak/.test(model)
    ? 'pack'
    : /pipe|truba/.test(model)
      ? 'pipe'
      : /equipment_box|box_metal|metal_box/.test(model)
        ? 'chest'
        : null
  if (!id) return
  if (!stashImages.has(id)) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 96
    const c = canvas.getContext('2d')
    c.scale(4, 4)
    c.lineJoin = 'round'
    for (const [color, d] of stashArt[id]) {
      const path = new Path2D(d)
      c.strokeStyle = '#151919'
      c.lineWidth = 0.85
      c.stroke(path)
      c.fillStyle = color
      c.fill(path)
    }
    stashImages.set(id, canvas)
  }
  return stashImages.get(id)
}
