// SoC game.graph: packed header, variable level descriptors, 42-byte vertices.
function graphLevels(buffer, spawn) {
  const data = new Uint8Array(buffer),
    v = new DataView(buffer)
  const count = v.getUint16(1, true),
    n = data[27]
  check(
    count && n && data.slice(11, 27).every((b, i) => b === spawn[28 + i]),
    'game.graph не соответствует all.spawn',
  )
  let offset = 28
  function string() {
    const end = data.indexOf(0, offset)
    check(end >= offset && end - offset < 1024, 'Ошибка имени в game.graph')
    const s = decodeConfig(data.subarray(offset, end)).toLowerCase()
    offset = end + 1
    return s
  }
  const byId = new Map()
  for (let i = 0; i < n; i++) {
    const level = string()
    offset += 12
    const id = data[offset++]
    string()
    offset += 16
    check(level && !byId.has(id), 'Ошибка уровней game.graph')
    byId.set(id, level)
  }
  check(offset + 42 * count <= data.length, 'Неполный game.graph')
  return Array.from({ length: count }, (_, i) => {
    const level = byId.get(data[offset + i * 42 + 24])
    check(level, 'Неизвестная локация в game.graph')
    return level
  })
}
function decodeConfig(data) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1251').decode(data)
  }
}
const fallbackNames = {
  af_cristall_flower: 'Каменный цветок',
  af_medusa: 'Медуза',
  af_blood: 'Кровь камня',
  af_electra_sparkler: 'Бенгальский огонь',
  af_electra_flash: 'Вспышка',
  af_electra_moonlight: 'Лунный свет',
  af_dummy_glassbeads: 'Мамины бусы',
  af_night_star: 'Ночная звезда',
  af_gold_fish: 'Золотая рыбка',
  af_gravi: 'Грави',
  af_vyvert: 'Выверт',
  af_cristall: 'Кристалл',
  af_fireball: 'Огненный шар',
  af_drops: 'Капли',
  af_mincer_meat: 'Ломоть мяса',
  af_soul: 'Душа',
  af_rusty_thorn: 'Колючка',
  af_rusty_kristall: 'Кристальная колючка',
  af_rusty_sea_urchin: 'Морской ёж',
  ammo_12x70_buck: 'Дробь 12×70',
  wpn_binoc: 'Бинокль',
  device_torch: 'Фонарик',
  detector_simple: 'Простой детектор',
  killer_outfit: 'Комбинезон наёмника',
  grenade_f1: 'Граната Ф-1',
  grenade_rgd5: 'Граната РГД-5',
  novice_outfit: 'Кожаная куртка',
  bandage: 'Бинт',
  medkit: 'Аптечка',
  medkit_army: 'Армейская аптечка',
  medkit_scientic: 'Научная аптечка',
  antirad: 'Антирад',
  bread: 'Хлеб',
  kolbasa: 'Колбаса',
  conserva: 'Консервы',
  energy_drink: 'Энергетик',
  vodka: 'Водка',
  wpn_pm: 'ПМм',
  wpn_ak74: 'Акм-74/2',
  wpn_ak74u: 'Акм-74/2У',
  wpn_bm16: 'Обрез',
  wpn_walther: 'Волкер П9м',
  wpn_abakan: 'Обокан',
  wpn_svd: 'СВДм-2',
  wpn_vintorez: 'Винтарь ВС',
  wpn_lr300: 'ТРс-301',
  wpn_mp5: 'Гадюка-5',
}
function makeCatalog() {
  return {
    sections: new Map(),
    strings: new Map(),
    portraits: new Map(),
    sprites: new Map(),
    maps: new Map(),
    vertices: null,
    warning: '',
    images: new Map(),
    atlases: new Map(),
    local,
  }
}
let catalog = makeCatalog()
const unquote = (v) => v.trim().replace(/^"(.*)"$/, '$1')
function readLtx(cat, text) {
  let section
  for (let line of text.split(/\r?\n/)) {
    line = line.split(';')[0].trim()
    if (!line || line.startsWith('#')) continue
    const header = line.match(/^\[([^\]]+)\]\s*(?::(.*))?/)
    if (header) {
      const key = header[1].trim().toLowerCase()
      section = cat.sections.get(key) || { parents: [], props: Object.create(null) }
      if (header[2])
        section.parents = header[2]
          .toLowerCase()
          .split(',')
          .map((s) => s.trim())
      cat.sections.set(key, section)
      continue
    }
    if (!section) continue
    const at = line.indexOf('=')
    const key = (at < 0 ? line : line.slice(0, at)).trim().toLowerCase()
    if (key) section.props[key] = at < 0 ? '' : unquote(line.slice(at + 1))
  }
}
function settingsFor(cat, key, seen = new Set()) {
  const s = cat.sections.get(key)
  if (!s || seen.has(key)) return {}
  seen.add(key)
  return Object.assign(Object.create(null), ...s.parents.map((p) => settingsFor(cat, p, seen)), s.props)
}
function readXml(cat, path, text) {
  const doc = new DOMParser().parseFromString(
    text.replace(/&(?!#\d+;|#x[\da-f]+;|amp;|lt;|gt;|quot;|apos;)/gi, '&amp;'),
    'application/xml',
  )
  if (path.includes('/text/rus/')) {
    for (const node of doc.querySelectorAll('string[id]')) {
      const val = node.querySelector('text')?.textContent.trim()
      if (val) cat.strings.set(node.getAttribute('id'), val.replaceAll('\\n', '\n'))
    }
  } else if (path.includes('/gameplay/')) {
    for (const node of doc.querySelectorAll('specific_character[id],character[id]')) {
      const get = (k) => node.querySelector(k)?.textContent.trim()
      cat.portraits.set(node.getAttribute('id'), {
        icon: get('icon'),
        name: get('name'),
        ref: get('specific_character'),
      })
    }
  } else {
    for (const t of doc.querySelectorAll('texture[id][x][y][width][height]')) {
      const name = t.parentElement.querySelector('file_name')?.textContent.trim()
      if (name)
        cat.sprites.set(t.getAttribute('id'), {
          name,
          rect: ['x', 'y', 'width', 'height'].map((k) => +t.getAttribute(k)),
        })
    }
  }
}
function finishMaps(cat) {
  const active = cat.sections.get('level_maps_single')?.props
  const keys = new Set([...Object.keys(active || {}), ...(cat.vertices || [])])
  if (!active)
    for (const [k, s] of cat.sections)
      if (k !== 'global_map' && s.props.texture && s.props.bound_rect) keys.add(k)
  for (const k of keys) {
    const s = settingsFor(cat, k)
    cat.maps.set(k, {
      texture: s.texture,
      rect: s.bound_rect?.split(',').map(Number),
      label: cat.strings.get(s.caption || k) || names[levels.indexOf(k)] || k,
    })
  }
  for (const k of levels)
    if (!cat.maps.has(k) && cat.sections.has(k)) {
      const s = settingsFor(cat, k)
      cat.maps.set(k, {
        texture: s.texture,
        rect: s.bound_rect?.split(',').map(Number),
        label: names[levels.indexOf(k)],
      })
    }
}
async function loadCatalog(bytes, token) {
  const cat = makeCatalog()
  if (local) {
    try {
      const graphFile = directory ? await localFile(directory, 'game.graph') : files.get('game.graph')
      if (graphFile) cat.vertices = graphLevels(await graphFile.arrayBuffer(), bytes)
    } catch (e) {
      if (e.name !== 'NotFoundError') cat.warning = e.message
    }
    const load = async (path, file) => {
      if (token !== request) return
      if (!path.endsWith('.ltx') && !/^config\/(text\/rus\/|gameplay\/.*character|ui\/).*\.xml$/.test(path))
        return
      try {
        const text = decodeConfig(await (file.getFile ? await file.getFile() : file).arrayBuffer())
        if (path.endsWith('.ltx')) readLtx(cat, text)
        else readXml(cat, path, text)
      } catch {}
    }
    if (directory) {
      async function walk(dir, base) {
        const tasks = []
        for await (const [name, f] of dir.entries()) {
          if (token !== request) return
          const path = base + '/' + name.toLowerCase()
          if (f.kind === 'directory') {
            if (base !== 'config/text' || path === 'config/text/rus') await walk(f, path)
          } else tasks.push(load(path, f))
          if (tasks.length >= 12) await Promise.all(tasks.splice(0))
        }
        await Promise.all(tasks)
      }
      try {
        await walk(await child(directory, 'config', true), 'config')
      } catch (e) {
        if (e.name !== 'NotFoundError') cat.warning = e.message
      }
    } else for (const [path, f] of files) if (path.startsWith('config/')) await load(path, f)
  } else {
    if (sourceUrl !== defaultSource)
      try {
        const file = await onlineFile('game.graph')
        cat.vertices = graphLevels(await file.arrayBuffer(), bytes)
      } catch (e) {
        if (!e.message.includes('HTTP 404')) cat.warning = e.message
      }
    await Promise.all(
      [
        'game_maps_single',
        'misc/artefacts',
        'misc/items',
        ...(sourceUrl === defaultSource ? [] : ['misc/outfit']),
        'misc/quest_items',
        'misc/unique_items',
        'mods/maxfu_outfits',
        'weapons/weapons',
        'weapons/w_f1',
        'weapons/w_rgd5',
      ].map(async (p) => {
        try {
          readLtx(cat, decodeConfig(await asset('config/' + p + '.ltx')))
        } catch {}
      }),
    )
  }
  fillOutfitIcons(cat)
  finishMaps(cat)
  return cat
}
function metadata(r) {
  const k = r.cls,
    config = settingsFor(catalog, k)
  let person = catalog.portraits.get(r.fields.get('character_profile')?.value)
  if (person?.ref) person = catalog.portraits.get(person.ref)
  const translate = (key) => catalog.strings.get(key) || (/[а-яё]/i.test(key || '') ? key : '')
  const title =
    translate(person?.name) ||
    translate(config.inv_name) ||
    translate(config.inv_name_short) ||
    translate(config.name) ||
    fallbackNames[k] ||
    (k.startsWith('ammo_') ? 'Патроны ' + k.slice(5).replaceAll('_', ' ') : '')
  const description = translate(config.description)
  const size = /(^outfit_|_outfit$)/.test(k) ? 2 : 1
  const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(
    (a) => Number(config['inv_grid_' + a] ?? (a === 'x' || a === 'y' ? NaN : size)) * 50,
  )
  const sprite =
    catalog.sprites.get(person?.icon) ||
    (x >= 0 && y >= 0 && w > 0 && h > 0
      ? { name: config.icons_texture || 'ui/ui_icon_equipment', rect: [x, y, w, h] }
      : null)
  return { title, description, sprite }
}
function spriteImage(sprite) {
  const cat = catalog
  const name = sprite.name.replaceAll('\\', '/').replace(/\.dds$/i, '')
  if (!cat.atlases.has(name))
    cat.atlases.set(
      name,
      asset('textures/' + name + '.dds')
        .then((b) => dds(b))
        .catch(() => null),
    )
  return cat.atlases.get(name).then((img) => {
    if (img) cat.images.set(sprite.name, img)
    return img
  })
}
async function displayInfo(r) {
  const box = $('metadata')
  box.replaceChildren()
  const { title, description, sprite } = metadata(r)
  if (title || description) {
    const label = document.createElement('div'),
      strong = document.createElement('strong')
    strong.textContent = title
    label.append(strong)
    if (description) {
      const p = document.createElement('p')
      p.textContent = description
      label.append(p)
    }
    box.append(label)
  }
  if (sprite) placeIcon(sprite, box)
}
async function placeIcon(sprite, box) {
  const cat = catalog
  const img = await spriteImage(sprite)
  if (!img || cat !== catalog || !box.isConnected || box.querySelector('canvas')) return
  const [x, y, w, h] = sprite.rect
  if (x + w > img.width || y + h > img.height) return
  const icon = document.createElement('canvas')
  icon.width = w
  icon.height = h
  icon.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
  box.prepend(icon)
}
async function loadWeapons(token) {
  const cat = catalog
  const keys = [...new Set(items.map((i) => i.r.cls).filter((k) => /^wpn_[\w.-]+$/.test(k)))]
  await Promise.all(
    keys.map(async (key) => {
      if (cat.sections.has(key)) return
      try {
        const data = await cachedResource('config/weapons/w_' + key.slice(4) + '.ltx')
        readLtx(cat, decodeConfig(data))
      } catch {}
    }),
  )
  if (token !== loadId || cat !== catalog) return
  for (const it of items)
    if (keys.includes(it.r.cls)) {
      refreshItem(it)
      if (it.meta.sprite)
        spriteImage(it.meta.sprite).then(() => {
          if (token === loadId) scheduleDraw()
        })
      if (it === selected && $('properties').open) displayInfo(it.r)
    }
  filterItems()
}

function fillOutfitIcons(cat) {
  if (
    !cat.local &&
    /^https:\/\/raw\.githubusercontent\.com\/maxfu\/gamedata\/(HEAD|master)\/$/i.test(parseSource(sourceUrl))
  ) {
    // This repository ships the atlas but omits the base misc/outfit.ltx.
    for (const [id, x, y, h] of [
      ['killer_outfit', 4, 15, 3],
      ['novice_outfit', 0, 18, 2],
      ['bandit_outfit', 12, 0, 2],
    ]) {
      if (!cat.sections.has(id))
        readLtx(
          cat,
          '[' +
            id +
            ']\ninv_grid_x = ' +
            x +
            '\ninv_grid_y = ' +
            y +
            '\ninv_grid_width = 2\ninv_grid_height = ' +
            h,
        )
    }
  }
}
