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
  af_dummy_battery: 'Батарейка',
  af_dummy_dummy: 'Пустышка',
  af_dummy_pellicle: 'Плёнка',
  af_dummy_spring: 'Пружина',
  af_fuzz_kolobok: 'Колобок',
  af_ameba_slime: 'Слизь',
  af_ameba_slug: 'Слизняк',
  af_ameba_mica: 'Слюда',
  device_pda: 'КПК',
  bandit_outfit: 'Бандитская куртка',
  stalker_outfit: 'Комбинезон сталкера',
  military_outfit: 'Армейский бронекостюм',
  exo_outfit: 'Экзоскелет',
  scientific_outfit: 'СЕВА',
  wpn_knife: 'Нож',
  wpn_toz34: 'ТОЗ-34',
  wpn_spas12: 'СПСА-14',
  wpn_gauss: 'Гаусс-пушка',
  wpn_svu: 'СВУмк-2',
  wpn_rpg7: 'РПГ-7у',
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
    profiles: new Map(),
    byClass: new Map(),
    byVisual: new Map(),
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
// Restrict local profiles to the game's manifest when it is present.
// Includes can introduce additional files, including mod-specific names.
function profilePaths(system, descriptionsOnly = false) {
  const cat = { sections: new Map() }
  readLtx(cat, system)
  const list = cat.sections.get('profiles')?.props
  if (list?.specific_characters_files === undefined) return null
  const entries = [list.specific_characters_files]
  if (!descriptionsOnly && list.files) entries.push(list.files)
  return entries
    .flatMap((line) => line.split(','))
    .map((id) =>
      id
        .trim()
        .toLowerCase()
        .replaceAll('\\', '/')
        .replace(/^gameplay\//, '')
        .replace(/\.xml$/, ''),
    )
    .filter(Boolean)
    .map((id) => 'config/gameplay/' + id + '.xml')
}
function includedProfiles(text, path) {
  const clean = text.replace(/<!--[\s\S]*?-->/g, '')
  return Array.from(clean.matchAll(/^\s*#include\s*["<]([^">]+\.xml)[">]/gim), (m) => {
    const name = m[1].toLowerCase().replaceAll('\\', '/')
    return name.startsWith('gameplay/') ? 'config/' + name : path.slice(0, path.lastIndexOf('/') + 1) + name
  }).filter((p) => p.startsWith('config/gameplay/') && !p.split('/').includes('..'))
}
function indexProfiles(cat, system, xmlFiles) {
  const roots = profilePaths(system)
  const paths = new Set(roots ?? [...xmlFiles.keys()].sort())
  for (const path of paths) {
    const text = xmlFiles.get(path)
    if (!text) continue
    for (const ref of includedProfiles(text, path)) paths.add(ref)
    if (/<(?:specific_character|character)\s/.test(text)) readXml(cat, path, text)
  }
}
function readXml(cat, path, text) {
  // X-Ray accepts fragments, include directives and long dashed comments.
  const xml = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?xml[^>]*>/gi, '')
    .replace(/^\s*#include.*$/gm, '')
  const doc = new DOMParser().parseFromString(
    '<root>' + xml.replace(/&(?!#\d+;|#x[\da-f]+;|amp;|lt;|gt;|quot;|apos;)/gi, '&amp;') + '</root>',
    'application/xml',
  )
  if (/\/map_spots.*\.xml$/.test(path)) readSpotTypes(cat, doc)
  if (path.includes('/text/')) {
    if (doc.querySelector('parsererror') && typeof LevelImport !== 'undefined') {
      for (const [id, { value }] of LevelImport.mapStrings(xml))
        cat.strings.set(id.toLowerCase(), value.trim())
    }
    for (const node of doc.querySelectorAll('string[id]')) {
      const val = node.querySelector('text')?.textContent.trim()
      if (val && /string_table_general/i.test(path))
        cat.strings.set(node.getAttribute('id').toLowerCase(), val)
      if (val) cat.strings.set(node.getAttribute('id'), val.replaceAll('\\n', '\n'))
    }
  } else if (path.includes('/gameplay/')) {
    for (const node of doc.querySelectorAll('specific_character[id],character[id]')) {
      const get = (k) => node.querySelector(k)?.textContent.trim()
      const id = node.getAttribute('id').trim().toLowerCase()
      const person = {
        source: path,
        rank: get('rank'),
        reputation: get('reputation'),
        icon: get('icon')?.toLowerCase(),
        name: get('name'),
        ref: get('specific_character')?.toLowerCase(),
        visual: modelKey(get('visual')),
        group: get('class')?.toLowerCase(),
        community: get('community')?.toLowerCase(),
      }
      if (node.tagName === 'character') {
        cat.profiles.set(id, person)
        continue
      }
      cat.portraits.set(id, person)
      const classes = new Set(
        [...node.querySelectorAll('class')]
          .flatMap((c) => c.textContent.toLowerCase().split(/[,\s]+/))
          .filter(Boolean),
      )
      for (const group of classes) {
        if (!cat.byClass.has(group)) cat.byClass.set(group, [])
        cat.byClass.get(group).push(person)
      }
      if (person.visual && person.icon) cat.byVisual.set(person.visual, person.icon)
    }
  } else {
    for (const t of doc.querySelectorAll('texture[id][x][y][width][height]')) {
      const name = t.parentElement.querySelector('file_name')?.textContent.trim() || t.parentElement.getAttribute?.('name')
      if (name)
        cat.sprites.set(t.getAttribute('id').toLowerCase(), {
          name,
          id: t.getAttribute('id'),
          rect: ['x', 'y', 'width', 'height'].map((k) => +t.getAttribute(k)),
        })
    }
  }
}
function finishMaps(cat) {
  const active = cat.sections.get('level_maps_single')?.props
  const levelCaptions = new Map()
  const registered = cat.sections.get('levels')?.props || {}
  for (const [section, { props }] of cat.sections) {
    if (props.name && props.caption && (Object.hasOwn(registered, section) || /^level_?\d+$/i.test(section)))
      levelCaptions.set(props.name.toLowerCase(), props.caption)
  }
  const keys = new Set([...Object.keys(active || {}), ...(cat.vertices || [])])
  for (const [k, s] of cat.sections)
    if (k !== 'global_map' && s.props.bound_rect && s.props.texture) keys.add(k)
  for (const k of keys) {
    const s = settingsFor(cat, k)
    const canonical = k.toLowerCase()
    const labels = [s.caption, levelCaptions.get(canonical), s.level_name, canonical].filter(Boolean)
    const translated = labels.map((v) => cat.strings.get(v) || cat.strings.get(v.toLowerCase()) || v)
    const title =
      (s.compass_label?.toLowerCase() !== canonical && s.compass_label) ||
      translated.find((v) => /[а-яё]/i.test(v)) ||
      names[levels.indexOf(canonical)] ||
      translated.find((v) => v.toLowerCase() !== canonical && !/^(st_|level_|location_)/i.test(v))
    cat.maps.set(k, {
      texture: s.texture,
      rect: s.bound_rect
        ?.trim()
        .split(/[,\s]+/)
        .map(Number),
      label: title || names[levels.indexOf(k)] || k,
    })
  }
  for (const k of levels)
    if (!cat.maps.has(k) && cat.sections.has(k)) {
      const s = settingsFor(cat, k)
      cat.maps.set(k, {
        texture: s.texture,
        rect: s.bound_rect
          ?.trim()
          .split(/[,\s]+/)
          .map(Number),
        label: names[levels.indexOf(k)],
      })
    }
}
async function loadCatalog(bytes, token) {
  const cat = makeCatalog()
  if (local) {
    try {
      if (typeof gameId !== 'undefined' && gameId !== 'soc') cat.vertices = inspectSpawn(bytes, gameProfiles[gameId]).vertices
      else {
        const graphFile = directory ? await localFile(directory, 'game.graph') : files.get('game.graph')
        if (graphFile) cat.vertices = graphLevels(await graphFile.arrayBuffer(), bytes)
      }
    } catch (e) {
      if (e.name !== 'NotFoundError') cat.warning = e.message
    }
    const xmlFiles = new Map()
    let system = ''
    const load = async (path, file) => {
      if (token !== request) return
      if (!path.endsWith('.ltx') && !/^config\/(text\/rus\/|gameplay\/|ui\/).*\.xml$/.test(path)) return
      try {
        const text = decodeConfig(await (file.getFile ? await file.getFile() : file).arrayBuffer())
        if (path === 'config/system.ltx') system = text
        if (features.startSquads && /^config\/misc\/(?:simulation|squad_descr[\w.-]*|faction_[\w.-]+)\.ltx$/.test(path)) {
          cat.squadFiles ??= new Map()
          cat.squadFiles.set(path, text)
        }
        if (path.includes('/gameplay/') && path.endsWith('.xml')) {
          indexLogicXml(cat, path, text)
          if (/<(?:specific_character|character)\s|#include/.test(text)) xmlFiles.set(path, text)
          return
        }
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
    indexProfiles(cat, system, xmlFiles)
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
        'game_levels',
        'creatures/game_relations',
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
  if (local) {
    try {
      const path = 'textures/ui/ui_icons_npc.dds'
      const file = directory ? await localFile(directory, path) : files.get(path)
      if (file) {
        const header = new DataView(await file.slice(0, 20).arrayBuffer())
        cat.hasNpcAtlas = header.getUint32(12, true) === 1024 && header.getUint32(16, true) === 2048
      }
    } catch {}
  } else if (token === request) await onlineCharacters(cat, token)
  fillOutfitIcons(cat)
  if (typeof gameId !== 'undefined' && gameId !== 'soc' && cat.vertices) {
    for(const key of new Set(cat.vertices)){
      try {
        const text=decodeConfig(await (await localFile(directory,'levels/'+key+'/level.ltx')).arrayBuffer())
        const map=text.match(/^\[level_map\]([^[]+)/im)
        if(map)readLtx(cat,'['+key+']\n'+map[1])
      }catch{}
    }
  }
  finishMaps(cat)
  await loadSpots(cat)
  return cat
}
// Some stock LTX files use English names while the atlas uses transliteration.
function monsterSprite(sprites, icon) {
  const id = icon?.toLowerCase()
  if (!id) return
  const exact = sprites.get(id)
  if (exact) return exact
  if (id === 'ui_npc_monster_burer') return sprites.get('ui_ingame2_burer')
  if (/^ui_npc_monster_controller(?:_\d+)?$/.test(id))
    return sprites.get(id.replace('controller', 'kontroler')) || sprites.get('ui_npc_monster_kontroler')
}
function mutantPortrait(cat, family) {
  const key = {
    Бюрер: 'burer', Контролёр: 'controller', Снорк: 'snork', Полтергейст: 'poltergeist',
    Тушкан: 'tushkano', Кровосос: 'krovosos', Химера: 'himera', Псевдогигант: 'psevdogigant',
    Псевдособака: 'pseudodog', 'Пси-собака': 'pseudodog', 'Слепая собака': 'dog',
    Кабан: 'mutant_boar', Плоть: 'flesh',
  }[family]
  if (key) return monsterSprite(cat.sprites, 'ui_npc_monster_' + key) || cat.sprites.get('ui_ingame2_' + key)
}
function metadata(r, fields, cat = catalog) {
  if (r.cls === 'smart_terrain') {
    const title = campLabel(fields?.custom_data ?? r.fields.get('custom_data')?.value)
    if (title) return { title, sprite: null }
  }
  const config = settingsFor(cat, r.cls)
  const sign =
    typeof objectSign === 'function' &&
    objectSign(
      r.cls,
      fields?.visual_name || r.fields.get('visual_name')?.value || config.visual,
      fields?.name || r.name,
    )
  if (sign) return { title: objectSigns[sign][0], sprite: null, sign }
  if (/^zone_flame(?:_small)?$/.test(r.cls)) return { title: 'Костёр', sprite: null }
  const k = r.cls
  const npc = characterInfo(cat, r, fields, config)
  const translate = (key) => cat.strings.get(key) || (/[а-яё]/i.test(key || '') ? key : '')
  const title =
    npc?.name ||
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
    npc?.sprite ||
    (config.icon?.toLowerCase().startsWith('ui_npc_monster_') && monsterSprite(cat.sprites, config.icon)) ||
    (config.visual && /^monsters[\\/]/i.test(config.visual) && mutantPortrait(cat, mutantFamily(cat, k))) ||
    (x >= 0 && y >= 0 && w > 0 && h > 0
      ? { name: config.icons_texture || 'ui/ui_icon_equipment', rect: [x, y, w, h] }
      : null)
  return {
    title,
    description,
    sprite,
    community: npc?.community,
    factionSource: npc?.factionSource,
    approximate: npc?.approximate,
  }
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
    cat.images.set(sprite.name, img)
    return img
  })
}
async function displayInfo(r, fields = values(r)) {
  const box = $('metadata')
  box.replaceChildren()
  const { title, description, sprite, approximate, sign } = metadata(r, fields)
  if (sign) {
    const icon = document.createElement('canvas')
    icon.width = icon.height = 48
    icon.getContext('2d').drawImage(anomalyIcon(sign), 0, 0, 48, 48)
    box.append(icon)
  }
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
  if (approximate) {
    const hint = document.createElement('small')
    hint.textContent = 'Типовой портрет по экипировке или группировке'
    box.append(hint)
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
  categories()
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

function modelKey(value = '') {
  return value
    .toLowerCase()
    .replaceAll('\\', '/')
    .replace(/\.ogf$/, '')
}

// The partial maxfu tree has the two DDS files but omits their XML rectangles.
const totalPortraits =
  'soldier_bandana_6 stalker_neytral_rukzak_4 soldier_beret stalker_neytral_balon_6 stalker_bar_security barman stalker_do_balon_1 stalker_do_balon_5 stalker_do_balon_3 stalker_do_komandir ucheniy_2 stalker_ki_head_5 stalker_bandit_borov stalker_do_balon_7 stalker_do_balon_6 stalker_neytral_balon_4 soldier_beret_1 green_stalker_8 green_stalker_1 trader stalker_neytral_balon_1 stalker_neytral_balon_5 stalker_do_balon_4 green_stalker_11 stalker_neytral_hood_4 stalker_sv_balon_10 stalker_sv_leader stalker_sv_max stalker_sv_cook stalker_sv_balon_1 stalker_ki_informator soldier_beret_2 soldier_beret_3 soldier_beret_5 stalker_neytral_rukzak_1 stalker_neytral_rukzak_3 stalker_prizrak green_stalker_7 stalker_sv_rukzak_1'.split(
    ' ',
  )
function characterInfo(cat, r, fields, config = settingsFor(cat, r.cls)) {
  const read = (k) => String(fields?.[k] ?? r.fields.get(k)?.value ?? '').trim()
  const profile = (read('character_profile') || config.character_profile || '').toLowerCase()
  const specific = (read('specific_character') || config.specific_character || '').toLowerCase()
  if (
    !profile &&
    !specific &&
    !read('character_name') &&
    !r.fields.has('character_profile') &&
    !/^(actor|stalker(?:_|$)|m_trader|m_barman)/.test(r.cls)
  )
    return
  const visual = modelKey(read('visual_name') || config.visual)
  const link = cat.profiles.get(profile)
  const group = link?.group || profile
  const candidates = cat.byClass.get(group) || []
  const matches = visual ? candidates.filter((p) => p.visual === visual) : []
  const pool = matches.length ? matches : candidates
  const communities = new Set(pool.map((p) => p.community).filter(Boolean))
  const objectName = (read('name') || r.name || '').trim().toLowerCase()
  const exact = cat.portraits.get(specific) || cat.portraits.get(link?.ref) || cat.portraits.get(profile)
  const named = cat.portraits.get(objectName)
  const person = exact || named || (pool.length === 1 ? pool[0] : link)
  // X-Ray stores an ordinal in community_index. The numbers after each
  // community in game_relations.ltx are team IDs, not those ordinals.
  const index = read('community_index')
  const relations = cat.sections.get('game_relations')?.props.communities
  const indexed =
    relations && /^\d+$/.test(index) && +index < 65535
      ? relations.toLowerCase().split(/\s*,\s*/)[2 * Number(index)]
      : undefined
  const [community, factionSource] = [
    [exact?.community, 'Персонаж · ' + (cat.portraits.has(specific) ? specific : link?.ref || profile)],
    [link?.community, 'Профиль · ' + profile],
    [named?.community, 'Имя объекта · ' + objectName],
    [
      communities.size === 1 ? [...communities][0] : null,
      'Класс · ' + group + (matches.length ? ' · модель' : ''),
    ],
    [config.community?.toLowerCase(), 'Секция · ' + r.cls],
    [indexed, 'community_index ' + index + ' · game_relations.ltx'],
  ].find(([code]) => code) || [
    undefined,
    communities.size > 1 ? 'Несколько группировок у класса ' + group : '',
  ]
  const key = person?.name || ''
  const explicit = read('character_name')
  function nameOf(id) {
    if (!id || /^generate_name/i.test(id)) return ''
    return cat.strings.get(id) || (!/_/.test(id) || /[а-яё]/i.test(id) ? id : '')
  }
  const name =
    (explicit && !/^generate_name/i.test(explicit) && (cat.strings.get(explicit) || explicit)) ||
    nameOf(key) ||
    ''
  // Random NPCs can inherit the actor's placeholder mesh. Prefer their class portraits.
  const actor = profile === 'actor' || r.cls === 'actor'
  const usable = id => id && (actor || !['ui_ingame2_hero', 'ui_npc_u_actor'].includes(id))
  const options = pool.map(p => p.icon).filter(id => usable(id) && cat.sprites.has(id))
  const preferred = {
    sim_default_stalker_1: 'ui_ingame2_neutral_2',
    sim_default_stalker_2: 'ui_ingame2_neutral_2_mask',
    sim_default_stalker_3: 'ui_ingame2_neutral_3',
    sim_default_stalker_4: 'ui_ingame2_neutral_4',
  }[profile]
  const representative = options.includes(preferred) ? preferred : options[0]
  const modelIcon = cat.byVisual.get(visual)
  const icon = person?.icon || representative || (usable(modelIcon) && modelIcon) || link?.icon || ''
  const base = icon.replace(/^ui_npc_u_|^ui_iconsnpc_/, '') || visual.split('/').at(-1)
  const sprite =
    cat.sprites.get(icon) || cat.sprites.get('ui_iconsnpc_' + base) || cat.sprites.get('ui_npc_u_' + base)
  if (sprite) return { name, factionSource, community, sprite }
  if (!cat.standardPortraits) {
    for (const candidate of candidates) {
      const similar = cat.sprites.get(candidate.icon)
      if (similar && usable(candidate.icon)) return { name, factionSource, community, sprite: similar, approximate: true }
    }
    if (!cat.hasNpcAtlas) return { name, factionSource, community }
  }
  const i = totalPortraits.indexOf(base)
  if (cat.standardPortraits && (i >= 0 || base === 'actor' || profile === 'actor')) {
    const [x, y] = i < 0 ? [694, 216] : [(4 + Math.floor(i / 21)) * 83, (i % 21) * 47]
    return {
      name,
      factionSource,
      community,
      sprite: { name: 'ui/ui_iconstotal', rect: i < 0 ? [x, y, 165, 108] : [x + 18, y, 47, 47] },
    }
  }
  const kind = [visual, profile, person?.community].join(' ').toLowerCase()
  const [x, y] = [
    [/bandit/, 9, 1],
    [/soldier|military|specnaz|army/, 6, 1],
    [/dolg|stalker_do_/, 4, 1],
    [/svoboda|freedom|stalker_sv_/, 5, 1],
    [/killer|stalker_ki_/, 2, 1],
    [/ecolog|uchen|scient/, 4, 2],
    [/monolit/, 1, 1],
    [/novice|green_stalker/, 0, 1],
    [/./, 3, 1],
  ]
    .find(([re]) => re.test(kind))
    .slice(1)
  return {
    name,
    factionSource,
    community,
    approximate: true,
    sprite: { name: 'ui/ui_icons_npc', rect: [128 * x, 128 * y, 128, 128] },
  }
}
async function onlineCharacters(cat, token) {
  cat.standardPortraits = /^https:\/\/raw\.githubusercontent\.com\/maxfu\/gamedata\/(HEAD|master)\/$/i.test(
    parseSource(sourceUrl),
  )
  const paths =
    'general escape garbage agroprom bar darkvalley yantar military radar pripyat aes aes2 dar deadcity sarcofag simulation bandit dolg ecolog killer monolit soldier stalker svoboda zombied kishka'
      .split(' ')
      .map((id) => 'gameplay/character_desc_' + id)
  if (cat.standardPortraits) paths.unshift('text/eng/stable_bio_name')
  else
    paths.unshift(
      'gameplay/npc_profile',
      'ui/ui_npc_unique',
      'ui/ui_iconstotal',
      'ui/ui_icons_npc',
      'text/rus/stable_bio_name',
    )
  let system = ''
  try {
    system = decodeConfig(await asset('config/system.ltx'))
  } catch {}
  const configured = profilePaths(system)
  if (configured) {
    for (let i = paths.length - 1; i >= 0; i--) if (paths[i].startsWith('gameplay/')) paths.splice(i, 1)
    paths.push(...configured.map((p) => p.slice(7, -4)))
  }
  const seen = new Set(paths),
    xmlFiles = new Map()
  async function worker() {
    while (token === request && paths.length) {
      const path = 'config/' + paths.shift() + '.xml'
      try {
        const xml = decodeConfig(await asset(path))
        if (path.includes('/gameplay/')) {
          xmlFiles.set(path, xml)
          for (const ref of includedProfiles(xml, path)) {
            const id = ref.slice(7, -4)
            if (!seen.has(id) && seen.size < 512) {
              seen.add(id)
              paths.push(id)
            }
          }
        } else readXml(cat, path, xml)
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  indexProfiles(cat, system, xmlFiles)
  cat.npcLoaded = true
}

// Some SoC configs reuse the outdoor PDA image for an underground level.
// Never apply its coordinates to a different space.
const undergroundParents = new Map([
  ['l10u_bunker', ['l10_radar']],
  ['l12u_sarcofag', ['l12_stancia', 'l12_stancia_2']],
  ['l12u_control_monolith', ['l12_stancia', 'l12_stancia_2']],
])
function levelMap(cat, key) {
  const compact = (k) => k.toLowerCase().replace(/[_-]/g, '')
  const info = cat.maps.get(key)
  if (!info?.rect && !undergroundParents.has(key)) {
    const aliases = [...cat.maps].filter(([k, m]) => m.rect && compact(k) === compact(key))
    if (aliases.length === 1) return { ...aliases[0][1], texture: info?.texture || aliases[0][1].texture }
  }
  const surface = undergroundParents.get(key)
  if (!surface) return info
  const normalize = (s) =>
    s
      ?.replaceAll('\\', '/')
      .toLowerCase()
      .replace(/\.dds$/, '')
  const texture = normalize(info?.texture)
  if (!texture || surface.some((id) => normalize(cat.maps.get(id)?.texture) === texture)) return
  const wrong =
    key === 'l10u_bunker' ? /(^|\/)(map_)?(l10_)?radar$/ : /(^|\/)(map_)?(l12_)?(aes|stancia)(_?[12])?$/
  if (!wrong.test(texture)) return info
}
function mapTextures(key, configured) {
  const names = new Set()
  if (configured)
    names.add(
      configured
        .replaceAll('\\', '/')
        .replace(/^(?:c?textures\/)/i, '')
        .replace(/\.dds$/i, ''),
    )
  if (key && key !== 'unknown') {
    for (const id of new Set([key, key.replace(/[_-]/g, '')])) {
      names.add('map/map_' + id)
      names.add('map/' + id)
    }
  }
  return [...names].map((n) => 'textures/' + n + '.dds')
}
function levelLabel(cat, key) {
  if (/^(?:l09_)?dead_?city$/i.test(key) && (!cat.maps.get(key)?.label || cat.maps.get(key).label === key))
    return 'Мёртвый город'
  if (key === 'l10u_bunker') return 'Лаборатория X-10'
  if (key === 'l12u_sarcofag') return 'Саркофаг'
  if (key === 'l12u_control_monolith') return 'Управление Монолитом'
  if (key === 'l12_stancia') return 'ЧАЭС-1'
  if (key === 'l12_stancia_2') return 'ЧАЭС-2'
  const label = cat.maps.get(key)?.label
  return (
    (label && label.toLowerCase() !== key.toLowerCase() ? label : null) ||
    cat.strings?.get(key.toLowerCase()) ||
    ({marsh:'Болота',escape:'Кордон',garbage:'Свалка',darkvalley:'Тёмная долина',
      agroprom:'Агропром',agroprom_underground:'Подземелья Агропрома',yantar:'Янтарь',
      red_forest:'Рыжий лес',military:'Армейские склады',limansk:'Лиманск',hospital:'Госпиталь',
      stancia_2:'ЧАЭС',zaton:'Затон',jupiter:'Юпитер',pripyat:'Припять',
      jupiter_underground:'Путепровод «Припять-1»',labx8:'Лаборатория X-8'})[key] ||
    names[levels.indexOf(key.toLowerCase())] ||
    (key === 'unknown' ? 'Без привязки' : key)
  )
}
function serviceLevel(key) {
  return ['stohe_selo', 'ai_test', 'plecha_selo', 'andy_test', 'unknown'].includes(key)
}

function portraitSprite(cat, id) {
  const i = totalPortraits.indexOf(id.replace(/^ui_npc_u_/, ''))
  return (
    cat.sprites.get(id) ||
    (i >= 0
      ? { name: 'ui/ui_iconstotal', rect: [(4 + Math.floor(i / 21)) * 83, (i % 21) * 47, 83, 47] }
      : null)
  )
}
