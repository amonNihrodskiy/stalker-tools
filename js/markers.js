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
  gravitational: ['Гравитационная аномалия', '#c59cff', 'M3 9C5 2 20 2 21 9S5 20 5 12S16 6 16 11S9 16 10 11'],
  steam: ['Паровая аномалия', '#9adeee', 'M3 20H21M6 16Q2 13 6 10T6 4M12 17Q8 14 12 11T12 2M18 16Q14 13 18 10T18 4'],
  psychic: ['Пси-поле', '#eb96ee', 'M3 5V10Q3 16 12 16T21 10V5M12 3V21M8 21H16'],
  chemical: ['Химическая аномалия', '#adf380', 'M9 3H15M10 4V10L3 21H21L14 10V4M7 15H17'],
  acidField: ['Кислотное поле', '#b1e845', 'M2 17Q7 13 12 17T22 17M2 21H22M12 2Q4 13 12 13T12 2'],
  heatField: ['Термическое поле', '#ff9254', 'M2 20H22M5 15Q2 11 6 6M12 16Q8 10 13 3M19 15Q16 11 20 6'],
  firetube: ['Огненный столб', '#ff6940', 'M4 21H20M9 18L6 5L12 9L17 2L15 18'],
  staticMine: ['Статическая мина', '#ffbe54', 'M12 3V21M3 12H21M5 5L19 19M19 5L5 19M7 12A5 5 0 1 0 17 12A5 5 0 1 0 7 12'],
  electricBall: ['Шаровая молния', '#59caff', 'M9 3A10 10 0 1 0 18 4M14 2L7 13H13L10 21L18 10H12Z'],
  acidBall: ['Кислотный шар', '#bafa67', 'M2 8L9 3M3 14L14 5M6 15A7 7 0 1 0 20 15A7 7 0 1 0 6 15'],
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
    mine_gravitational: 'gravitational',
    mine_electric: 'electric',
    mine_thermal: 'heat',
    mine_thermal_firetube: 'firetube',
    mine_acidic: 'acid',
    mine_chemical: 'chemical',
    mine_steam: 'steam',
    mine_static: 'staticMine',
    mine_field_no_damage: 'mine',
    field_acidic: 'acidField',
    field_thermal: 'heatField',
    field_radioactive: 'radiation',
    field_psychic: 'psychic',
    fireball_electric_zone: 'electricBall',
    fireball_acidic_zone: 'acidBall',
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
    teleport_out: 'teleport',
    teleport_monolith: 'teleport',
    no_gravity: 'zero',
    emi: 'emi',
    monolith: 'monolith',
  }[id]
  return typeof type === 'string' ? type : 'unknown'
}
function anomalyLabel(cls, localized) {
  const key = cls.toLowerCase()
  const type = anomalyType(key)
  const family = type === 'unknown' ? 'Прочие аномалии' : anomalySigns[type][0]
  const variant = {
    zone_mine_field_no_damage: 'Минное поле без урона',
    zone_teleport_out: 'Выход из телепорта',
    zone_teleport_monolith: 'Телепорт Монолита',
    zone_sarcofag: 'Зона Саркофага',
    zone_flame_small: 'Малый костёр',
    zone_campfire_grill: 'Костёр с решёткой',
    zone_campfire_mp_nolight: 'Костёр без освещения',
  }[key]
  const name =
    variant || (type === 'unknown' && /[а-яё]/i.test(localized) ? localized : anomalySigns[type][0])
  const strength = key.match(/_(weak|average|strong|killing)(?:_noart)?$/)?.[1]
  const power = { weak: 'Слабая', average: 'Средняя', strong: 'Сильная', killing: 'Смертельная' }[strength]
  const details = [power && 'Сила — ' + power.toLowerCase(), /_noart$/.test(key) && 'Без артефактов'].filter(
    Boolean,
  )
  const label = [name, ...details].join(' · ')
  return { type, family, label, order: ['', 'weak', 'average', 'strong', 'killing'].indexOf(strength || '') }
}
const objectSigns = {
  anomalyArea: ['Аномальная зона', '#d891ff', 'M12 2L22 20H2ZM12 8V13M12 16V17'],
  campArea: ['Зона лагеря', '#ffc36b', 'M2 20L12 4L22 20ZM8 20L12 13L16 20M9 2L12 4L15 2'],
  cylinder: [
    'Взрывоопасный баллон',
    '#ff6251',
    'M10 2H15M12 2V5M7 10Q7 5 12 5T17 10V22H7ZM7 10H17M7 19H17M10 12V16',
  ],
  canister: ['Канистра', '#bbc982', 'M4 7L8 3H15L20 8V21H4ZM8 6H14M8 10L16 18M16 10L8 18M17 3L21 6'],
  ladder: ['Поверхность для подъёма', '#a0e3fc', 'M6 2V22M18 2V22M6 5H18M6 10H18M6 15H18M6 20H18'],
  breakable: ['Разрушаемый объект', '#ffd594', 'M3 3H21V21H3ZM14 3L9 11L15 13L10 21M3 14L9 11M15 13L21 9'],
  barrel: [
    'Взрывоопасная бочка',
    '#ff7060',
    'M5 5C5 1 19 1 19 5V19C19 23 5 23 5 19ZM5 5Q12 8 19 5M4 9H20M4 17H20M12 11L10 14H14Z',
  ],
}
function objectSign(cls, visual = '', name = '') {
  if (cls === 'anomal_zone') return 'anomalyArea'
  if (cls === 'camp_zone') return 'campArea'
  const id = cls + ' ' + visual + ' ' + name
  if (
    /fuel_?can|gas_?cylinder|explosive_(?:gas_?)?bal{1,2}on/i.test(id) ||
    (/explosive/i.test(cls) && /bal{1,2}on/i.test(visual))
  )
    return 'cylinder'
  if (/mobiltank|mobil_tank|kanistr|canister/i.test(id)) return 'canister'
  if (cls === 'climable_object' || cls === 'climbable_object') return 'ladder'
  if (cls === 'breakable_object' || /brkbl#\d+/i.test(visual)) return 'breakable'
  if (/explosive_barrel/i.test(id) || /bochka_fuel/i.test(visual)) return 'barrel'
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
function copyPortrait(portrait, icon) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  canvas.getContext('2d').drawImage(icon, 0, 0)
  portrait.replaceChildren(canvas)
}
function mapModel(it, portrait) {
  if (![2, 9, 12, 13].includes(it.kind)) return
  const name = it.model
  if (!name) return
  let state = thumbnails.get(catalog)
  if (!state) {
    state = { icons: new Map(), queue: new Map(), portraits: new Map(), running: 0 }
    thumbnails.set(catalog, state)
  }
  const icon = state.icons.get(name)
  if (portrait && icon) copyPortrait(portrait, icon)
  if (portrait && (!state.icons.has(name) || icon === null)) {
    if (!state.portraits.has(name)) state.portraits.set(name, new Set())
    state.portraits.get(name).add(portrait)
  }
  if (state.icons.has(name)) return icon
  state.queue.set(name, loadId)
  pumpModels(state, catalog)
}
async function meshPreview(name, cat) {
  const { parts, proxy } = await displayMesh(name)
  if (proxy) return
  for (const p of parts) {
    if (cat !== catalog) return
    if (!p.texture) continue
    try {
      p.image = await cachedResource('textures/' + p.texture.replace(/\.dds$/i, '') + '.dds', dds)
    } catch {}
  }
  if (cat === catalog) return modelThumbnail(parts)
}
function pumpModels(state, cat) {
  while (state.running < 2 && state.queue.size && cat === catalog) {
    const [name, token] = state.queue.entries().next().value
    state.queue.delete(name)
    if (!state.portraits.has(name) && (token !== loadId || !graphical || routeMode())) continue
    state.icons.set(name, null)
    state.running++
    meshPreview(name, cat)
      .then((icon) => {
        if (cat !== catalog || !icon) return
        state.icons.set(name, icon)
        for (const portrait of state.portraits.get(name) || []) copyPortrait(portrait, icon)
      })
      .catch(() => {})
      .finally(() => {
        state.portraits.delete(name)
        if (state.icons.get(name) === null) state.icons.set(name, undefined)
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
  wood: [
    ['#875b39', 'M2 4H22V21H2Z'],
    ['#d2ab74', 'M3 5H21V8H3ZM3 17H21V20H3ZM3 8H6V17H3ZM18 8H21V17H18ZM6 15L15 8H18V10L9 17H6Z'],
  ],
  case: [
    ['#ab9677', 'M7 8V3H17V8H15V5H9V8Z'],
    ['#665340', 'M1 7H23V21H1Z'],
    ['#b09975', 'M1 7H23V13H1Z'],
    ['#e7d2a0', 'M5 11H8V16H5ZM16 11H19V16H16Z'],
  ],
  cross: [
    ['#998674', 'M10 1H14V6L22 7V11L14 10V23H10V19L6 17L7 15L10 16V10L2 9V5L10 6Z'],
    ['#cdc1a4', 'M11 2H12V6H11ZM3 6L9 7V8L3 7Z'],
    ['#41463b', 'M7 7Q12 3 17 7L16 12L13 15H10L7 11Z'],
    ['#c9dfd7', 'M8 8H11V11H8ZM13 8H16V11H13Z'],
    ['#898671', 'M10 12H14V16H10ZM14 13L17 11L19 14L16 16Z'],
  ],
  safe: [
    ['#777876', 'M3 1H21V23H3Z'],
    ['#383940', 'M5 3H19V21H5Z'],
    ['#979089', 'M18 5H21V9H18ZM18 16H21V20H18ZM6 4H16V5H6Z'],
    ['#b7bab5', 'M8 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M6 14H8V18H6Z'],
    ['#343035', 'M10 9H12V11H10Z'],
  ],
  hatch: [
    ['#9a4935', 'M1 15L12 10L23 15V17L12 22L1 17Z'],
    ['#dcd4bd', 'M1 15L12 10L23 15L12 20Z'],
    ['#ce9c31', 'M4 11V15Q12 20 20 15V11Z'],
    ['#f7d778', 'M4 11Q5 5 12 6Q19 5 20 11Q12 16 4 11Z'],
    ['#ede6d3', 'M6 9Q12 4 18 9Q12 13 6 9Z'],
    ['#985838', 'M9 9V4H15V9H13V6H11V9Z'],
  ],
  stump: [
    ['#674930', 'M4 5L8 3L11 5L15 2L20 5L19 14L23 21L15 20L10 23L2 21L5 14Z'],
    ['#bd9366', 'M4 5L8 3L11 5L15 2L20 5L18 9L10 11L5 9Z'],
    ['#291e16', 'M7 6L16 5L18 7L11 9L7 8Z'],
    ['#987557', 'M7 11L6 19L9 17ZM12 12L10 21L13 18ZM16 10L16 17L20 20Z'],
  ],
  car: [
    ['#7a886f', 'M1 11L5 5H18L23 12V19H1Z'],
    ['#263334', 'M6 7H17L20 11H4Z'],
    ['#ffe39c', 'M3 13H7V16H3ZM17 13H21V16H17Z'],
  ],
  panel: [
    ['#949e96', 'M4 2H20V22H4Z'],
    ['#ffca47', 'M12 4L19 18H5Z'],
    ['#382d18', 'M13 8L9 13H12L11 16L15 11H12Z'],
  ],

  pipe: [
    ['#a57455', 'M11 5C17 -3 28 10 21 15L17 17Z'],
    ['#70422f', 'M4 9L13 4C18 2 25 12 19 15L11 21Z'],
    ['#bc8968', 'M4 10L13 4L16 5L7 12Z'],
    ['#c49979', 'M4 8C12 5 18 19 10 22C3 25 -3 11 4 8Z'],
    [
      '#291f1c',
      'M5 11C10 9 14 18 9 19C4 21 1 13 5 11ZM5 9h1v1H5ZM9 20h1v1H9ZM1 14h1v1H1ZM12 14h1v1H12ZM18 3h1v1H18ZM21 9h1v1H21Z',
    ],
  ],
  metal: [
    ['#526578', 'M1 10L15 13L23 10V18L15 22L1 19Z'],
    ['#938879', 'M1 10L2 6L10 3L22 5L23 10L15 14Z'],
    ['#d8d3bf', 'M2 6L10 3L22 5L15 9Z'],
    ['#b7af9c', 'M2 6L15 9V13L1 10Z'],
    ['#634a39', 'M1 10L15 13L23 9V11L15 15L1 12ZM16 9L17 8V11L16 12ZM19 8L20 7V10L19 11Z'],
    ['#bda88c', 'M4 14L12 16V20H10V17L6 16V18H4Z'],
  ],
  chest: [
    ['#437fa4', 'M1 7H23V21H1Z'],
    ['#83b6cd', 'M1 7L4 3H20L23 7Z'],
    ['#76513c', 'M1 10H23V12H1ZM1 20H23V21H1Z'],
    ['#c7c7b8', 'M4 9H8L7 16H5ZM16 9H20L19 16H17Z'],
    ['#503d32', 'M5 11H7V13H5ZM17 11H19V13H17Z'],
  ],
  pack: [
    ['#897b52', 'M8 5V1H16V5H14V3H10V5Z'],
    ['#525739', 'M4 8Q4 3 12 3T20 8L22 19Q12 25 2 19Z'],
    ['#82865a', 'M2 10L6 11L5 19H1ZM18 10L22 9L23 19H19ZM6 12H18V21H6Z'],
    ['#b1ab73', 'M4 6Q12 1 20 6L17 11L12 13L6 11Z'],
    ['#b99e6e', 'M8 5H10L9 19H7ZM14 5H16L17 20H15Z'],
    ['#4a412d', 'M7 10H10V13H7ZM14 10H17V13H14Z'],
  ],
}
const stashImages = new Map()
function stashIcon(group) {
  const id = {
    Рюкзаки: 'pack',
    Трубы: 'pipe',
    'Деревянные ящики': 'wood',
    Кресты: 'cross',
    Дипломаты: 'case',
    Кейсы: 'metal',
    Сейфы: 'safe',
    Люки: 'hatch',
    'Пни и брёвна': 'stump',
    'Тайники в машинах': 'car',
    Электрощиты: 'panel',
    Ящики: 'chest',

    'Лабораторные ящики': 'safe',
  }[group]
  if (!id) return markerIcon(2)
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
    c.globalCompositeOperation = 'source-atop'
    for (let i = 1; i < 110; i++) {
      c.fillStyle = i % 3 ? '#42230d55' : '#fff4d251'
      c.fillRect(((i * 71) % 97) / 4, ((i * i * 13) % 101) / 4, 0.7, 0.45)
    }
    stashImages.set(id, canvas)
  }
  return stashImages.get(id)
}
