// Independent writers for supported SoC v118 packets. No source entity is copied.
function freshPacket(spec, active) {
  const { cls, kind, visual = '', profile = '', shape = 'sphere' } = spec
  check(/^[\w.-]+$/.test(cls), 'Неверное имя секции')
  // Preserve the native version and all opaque class-specific state.
  if (active?.version === 10) {
    const matches = []
    for (const rows of active.groups.values()) for (const r of rows) {
      if (!r.packet || r.template || r.cls !== cls || r.opaque) continue
      if (r.fields.has('shapes') && (r.fields.get('shapes').value !== 'shape0' ||
          r.fields.get('shape0:type').value !== shape)) continue
      matches.push(r)
    }
    const template = matches.find(r => !r.fields.get('custom_data')?.value) || matches[0]
    check(template, 'Нет совместимого пакета этой секции и формы в текущем all.spawn')
    return { ...template, generated: spec }
  }
  const word = (n) => [n & 255, (n >>> 8) & 255],
    int = (n) => [...word(n), ...word(n >>> 16)]
  const float = (n) => {
    const b = new DataView(new ArrayBuffer(4))
    b.setFloat32(0, n, true)
    return [...new Uint8Array(b.buffer)]
  }
  const string = (s) => [
    ...[...s].map((c) => {
      check(cp1251.has(c), 'Нужна строка Windows-1251')
      return cp1251.get(c)
    }),
    0,
  ]
  const vec = (x = 0, y = 0, z = 0) => [...float(x), ...float(y), ...float(z)]
  const block = (id, data) => [...int(id), ...int(data.length), ...data]
  const frame = (data) => [...word(data.length), ...data]
  const human = kind === 'human',
    creature = human || kind === 'monster'
  const flags = {
    physical: 0xffffff3a,
    box: 0xffffff3f,
    lamp: 0xfffffffa,
    camp: 0xffffffbe,
    restrictor: 0xffffffbe,
    transition: 0xffffff3e,
    anomaly: 0xffffff3e,
  }
  const state = [],
    update = []
  if (human)
    state.push(
      ...int(0),
      0, // empty specific_character precedes the four trader flags bytes
      ...int(1),
      ...string(profile),
      ...int(-1),
      ...int(0x80000001),
      ...int(0x80000001),
      0,
    )
  state.push(
    ...word(0),
    ...float(0),
    ...int(1),
    ...int(0),
    ...int(flags[kind] ?? (creature ? 0xffffffbf : 0xffffff07)),
    0,
    ...int(-1),
    ...int(-1),
  )
  const skeleton = (name = '$editor') => [...string(name), 0, 255, 255]
  if (['camp', 'restrictor', 'transition', 'anomaly'].includes(kind)) {
    state.push(1)
    if (shape === 'box') state.push(1, ...vec(4), ...vec(0, 4), ...vec(0, 0, 4), ...vec())
    else state.push(0, ...vec(), ...float(3))
    state.push(kind === 'anomaly' ? 0 : 3)
    if (kind === 'camp') state.push(0, 0, 0)
    if (kind === 'transition') state.push(...word(0), ...int(0), ...vec(), ...vec(), 0, 0, 0)
    if (kind === 'anomaly') {
      state.push(...float(0), ...int(-1), ...vec(), ...float(30), ...word(0), ...int(0))
      if (spec.scripted) state.push(0)
    }
  } else {
    state.push(...string(visual), 0)
    if (kind === 'physical')
      state.push(...skeleton(), ...int(3), ...float(10), ...string(isDoor(visual) ? 'link' : ''))
    else if (kind === 'lamp')
      state.push(
        ...skeleton(''),
        ...int(0xffffff),
        ...float(1),
        0,
        ...float(5),
        ...word(0x3a),
        0,
        0,
        ...float(100),
        ...float(0.1),
        ...float(1),
        ...float(0.2),
        0,
        0,
        ...string('bone_lamp'),
        ...float(2.094),
        0,
        ...float(1),
        ...string('bone_lamp'),
      )
    else if (creature) {
      state.push(
        0,
        0,
        0,
        ...float(1),
        ...int(0),
        ...int(0),
        ...word(-1),
        ...int(0),
        ...int(0),
        0,
        0,
        ...word(-1),
        0,
      )
      if (human) state.push(...int(5), 2, 2, 0, 1, 1, ...int(4), 0, 2, 0, 2)
      state.push(...skeleton(), ...(human ? [2, 0, 0] : [255, 255, 2, 0]))
      update.push(
        ...float(1),
        ...int(0),
        0,
        ...vec(),
        ...float(0),
        ...vec(),
        0,
        0,
        0,
        ...word(-1),
        ...word(-1),
        ...float(0),
        ...float(0),
      )
      if (human) update.push(0)
    } else if (kind !== 'box') {
      check(['item', 'weapon', 'shotgun', 'outfit', 'ammo'].includes(kind), 'Нет схемы пакета')
      state.push(...float(1))
      update.push(0)
      if (kind === 'ammo') {
        const count = word(spec.ammo || 1)
        state.push(...count)
        update.push(...count)
      }
      if (kind === 'outfit') update.push(255)
      if (kind === 'weapon' || kind === 'shotgun') {
        state.push(...word(0), ...word(0), 0, 0, 0)
        update.push(255, 0, ...word(0), 0, 0, 0, 0, 0)
        if (kind === 'shotgun') update.push(0)
      }
    }
  }
  const packet = [
    ...word(1),
    ...string(cls),
    ...string(cls),
    0,
    254,
    ...vec(),
    ...vec(),
    ...word(0),
    ...word(-1),
    ...word(-1),
    ...word(-1),
    ...word(kind === 'lamp' ? 35 : 33),
    ...word(118),
    ...word(6),
    ...word(0),
    ...word(0),
    ...word(state.length + 2),
    ...state,
  ]
  const record = block(0, [
    ...block(0, word(0)),
    ...block(1, [...block(0, frame(packet)), ...block(1, frame([0, 0, ...update]))]),
  ])
  const graph = (entries) => [...block(0, int(entries.length ? 1 : 0)), ...block(1, entries), ...block(2, [])]
  const data = Uint8Array.from([
    ...block(0, [...int(8), ...Array(32).fill(0), ...int(1), ...int(1)]),
    ...block(1, graph(record)),
    ...block(3, graph([])),
  ])
  const row = parse(data).groups.values().next().value[0]
  check(!row.partial, 'Ошибка схемы объекта')
  row.generated = spec
  row.raw = data
  return row
}
const schemas = {
  item: ['Предмет / артефакт', 'medkit'],
  outfit: ['Костюм', 'bandit_outfit'],
  ammo: ['Боеприпасы', 'ammo_9x18_fmj'],
  weapon: ['Оружие', 'wpn_pm'],
  shotgun: ['Двустволка', 'wpn_bm16'],
  physical: ['Физический объект', 'physic_object'],
  box: ['Ящик / тайник', 'inventory_box'],
  camp: ['Лагерь сталкеров', 'smart_terrain'],
  restrictor: ['Рестриктор', 'space_restrictor'],
  transition: ['Переход', 'level_changer'],
  lamp: ['Источник света', 'lights_hanging_lamp'],
  human: ['Сталкер', 'stalker'],
  monster: ['Мутант', 'dog_weak'],
  anomaly: ['Аномалия', 'zone_mine_field'],
}
function inferKind(cls, config = {}) {
  if (/^(?:mp_)?wpn_fake_/i.test(cls)) return
  if (cls === 'smart_terrain') return 'camp'
  // Names of behaviour and damage tables also start with the creature's name.
  if (!config.class && !config.$spawn &&
      /(?:^|_)(?:terrain|immunit(?:ies|es|y)|attack_params|step_params|damage|effector|bone_protection|hud)(?:_|$)/i.test(cls)) return
  if (cls === 'level_changer') return 'transition'
  if (cls === 'space_restrictor' || cls === 'script_zone') return 'restrictor'
  if (cls === 'inventory_box') return 'box'
  if (cls === 'lights_hanging_lamp') return 'lamp'
  if (cls === 'physic_object' || cls === 'physic_destroyable_object') return 'physical'
  if (
    /^(?:AI_STL|AI_STL_S|AI_STALKER)$/i.test(config.class || '') ||
    config.character_profile ||
    (/^stalker(?:$|_)/.test(cls) && !cls.endsWith('_outfit') && !config.inv_name)
  )
    return 'human'
  if (/^SM_/i.test(config.class || '') && config.visual && /^monsters[\\/]/i.test(config.visual) && cls !== 'm_crow' && !/[\\/]old[\\/]/i.test(config.$spawn||'')) return 'monster'
  if (/^ammo_/.test(cls)) return 'ammo'
  if (/^wpn_(bm16|toz34)$/.test(cls)) return 'shotgun'
  if (/^wpn_/.test(cls) && !/^wpn_addon/.test(cls)) return 'weapon'
  if (/(^outfit_|_outfit$)/.test(cls)) return 'outfit'
  if (/^zone_/.test(cls) && !/^zone_burning_fuzz/.test(cls)) return 'anomaly'
  if (
    /^(dog|boar|flesh|bloodsucker|pseudodog|psy_dog|snork|zombie|burer|controller|chimera|tushkano|cat|giant|gigant|poltergeist|fracture|izlom)_/.test(
      cls,
    )
  )
    return 'monster'
  if (/^af_/.test(cls) || config.inv_name || config.inv_grid_x) return 'item'
}
const resources = new WeakMap()
// Keep edits scoped to the active gamedata, including XML exports before all.spawn opens.
const npcChanges = new WeakMap()
function savedNpcs() {
  const source = typeof gamedata === 'undefined' ? npcChanges : gamedata.controller.signal
  if (!npcChanges.has(source)) npcChanges.set(source, { rows: new Map(), applied: new WeakMap() })
  return npcChanges.get(source)
}
function publishNpc(path, record, source) {
  if (source.signal !== gamedata.controller.signal) return
  const { rows } = savedNpcs()
  const key = record.id.toLowerCase()
  const v = record.values
  const entry = {
    source: path, name: v.name, visual: modelKey(v.visual), icon: v.icon.toLowerCase(),
    group: v.class.toLowerCase(), community: v.community.toLowerCase(),
    rank: v.rank, reputation: v.reputation,
  }
  rows.delete(key)
  rows.set(key, {
    entry, id: record.id, label: source.cat.strings.get(v.name),
    sprite: source.cat.sprites.get(entry.icon),
    classes: new Set(record.children.filter(n => n.name === 'class')
      .flatMap(n => source.docs.get(path).text.slice(n.body, n.close).toLowerCase().split(/[,\s]+/)).filter(Boolean)),
  })
  applyNpcChanges(catalog)
}
function unpublishNpc(id,source) {
  if (source.signal !== gamedata.controller.signal) return
  savedNpcs().rows.set(id.toLowerCase(),{id,deleted:true})
  applyNpcChanges(catalog)
}
function applyNpcChanges(cat) {
  const { rows, applied } = savedNpcs()
  if (!rows.size) return
  if (!applied.has(cat)) applied.set(cat, new Map())
  const seen = applied.get(cat)
  for (const [key, row] of rows) {
    if (seen.get(key) === row) continue
    const old = cat.portraits.get(key)
    const p = row.entry
    if (old) {
      for (const [group, members] of cat.byClass) {
        if (!members.includes(old)) continue
        const rest = members.filter(m => m !== old)
        if (rest.length) cat.byClass.set(group, rest)
        else cat.byClass.delete(group)
      }
      if (old.visual && cat.byVisual.get(old.visual) === old.icon) {
        cat.byVisual.delete(old.visual)
        for (const other of cat.portraits.values())
          if (other !== old && other.visual === old.visual && other.icon) cat.byVisual.set(old.visual, other.icon)
      }
    }
    if (row.deleted) {
      cat.portraits.delete(key)
      const cached=resources.get(cat)
      if (cached && !cat.profiles.has(key)) {
        cached.profiles.delete(row.id)
        cached.profiles.delete(key)
      }
      seen.set(key,row)
      continue
    }
    cat.portraits.set(key, p)
    for (const group of row.classes) {
      if (!cat.byClass.has(group)) cat.byClass.set(group, [])
      cat.byClass.get(group).push(p)
    }
    if (p.visual && p.icon) cat.byVisual.set(p.visual, p.icon)
    if (row.label) cat.strings.set(p.name, row.label)
    if (row.sprite) cat.sprites.set(p.icon, row.sprite)
    seen.set(key, row)
    const cached = resources.get(cat)
    if (cached) {
      if (p.visual) cached.models.add(p.visual.replaceAll('/', '\\'))
      if (key !== row.id && !cat.profiles.has(key)) cached.profiles.delete(key)
      cached.profiles.add(cat.profiles.has(key) ? key : row.id)
    }
  }
}
function projectOptions() {
  applyNpcChanges(catalog)
  if (resources.has(catalog)) return resources.get(catalog)
  const models = new Set(),
    sections = new Map(),
    profiles = new Set()
  for (const [key, s] of catalog.sections) {
    if (!/^[\w.-]+$/.test(key)) continue
    const cfg = settingsFor(catalog, key)
    const visual = cfg.visual?.replace(/\.ogf$/i, '')
    if (visual) models.add(visual)
    const kind = inferKind(key, cfg)
    if (kind && !key.endsWith('_base') && (kind !== 'monster' || (visual && (cfg.class || cfg.$spawn))))
      sections.set(key, { cls: key, kind, visual, ammo: +cfg.box_size || 1 })
  }
  for (const [file, rows] of project.groups)
    if (file.startsWith('alife_'))
      for (const r of rows) {
        const visual = r.fields.get('visual_name')?.value
        if (visual) models.add(visual)
        const profile = r.fields.get('character_profile')?.value
        if (profile) profiles.add(profile)
        const kind =
          r.fields.has('character_profile') && r.fields.has('g_team') && r.cls !== 'actor'
            ? 'human'
            : r.fields.has('g_team') && r.cls !== 'actor' && r.cls !== 'm_crow'
              ? 'monster'
              : inferKind(r.cls)
        if (kind && !sections.get(r.cls)?.visual)
          sections.set(r.cls, {
            cls: r.cls,
            kind,
            visual,
            profile,
            ammo: +r.fields.get('ammo_left')?.value || 1,
          })
      }
  if (!sections.has('smart_terrain')) sections.set('smart_terrain', { cls: 'smart_terrain', kind: 'camp' })
  if (project.version === 10) {
    const available = new Set()
    for (const rows of project.groups.values())
      for (const r of rows) if (r.packet && !r.template && !r.opaque) available.add(r.cls)
    for (const cls of sections.keys()) if (!available.has(cls)) sections.delete(cls)
  }
  for (const id of catalog.profiles.keys()) profiles.add(id)
  for (const id of catalog.portraits.keys()) profiles.add(id)
  for (const [key, row] of savedNpcs().rows) {
    if (row.entry.visual) models.add(row.entry.visual.replaceAll('/', '\\'))
    if (key !== row.id && !catalog.profiles.has(key)) {
      profiles.delete(key)
      profiles.add(row.id)
    }
  }
  const result = { models, sections, profiles }
  resources.set(catalog, result)
  return result
}
async function discoverModels() {
  const data = projectOptions()
  if (data.scan) return data.scan
  data.scan = (async () => {
    function add(path) {
      if (/\.ogf$/i.test(path)) data.models.add(path.slice(0, -4).replaceAll('/', '\\'))
    }
    if (!local) return
    if (directory) {
      async function walk(dir, prefix) {
        for await (const [name, f] of dir.entries()) {
          if (f.kind === 'directory') await walk(f, prefix + name + '/')
          else add(prefix + name)
        }
      }
      try {
        await walk(await child(directory, 'meshes', true), '')
      } catch {
        data.scan = null
      }
    } else for (const path of files.keys()) if (path.startsWith('meshes/')) add(path.slice(7))
  })()
  return data.scan
}
function modelSelector(host, input) {
  const group = document.createElement('select'),
    browse = document.createElement('button')
  group.setAttribute('aria-label', 'Папка модели')
  browse.type = 'button'
  browse.setAttribute('aria-label', 'Выбрать модель')
  browse.textContent = 'Выбрать модель…'
  const area = document.createElement('div')
  area.className = 'modelPick'
  area.append(group, browse)
  host.append(area)
  const current = projectOptions()
  const prefix = (s) => modelKey(s).split('/')[0]
  function refresh() {
    const prev = group.value || prefix(input.value)
    group.replaceChildren(
      new Option('Все папки', ''),
      ...[...new Set([...current.models].map(prefix))].sort().map((n) => new Option(n, n)),
    )
    group.value = prev
  }
  function caption() {
    browse.title = input.value
    browse.textContent = input.value ? 'Модель · ' + input.value.split(/[\\/]/).pop() : 'Выбрать модель…'
  }
  caption()
  input.addEventListener('change', () => {
    caption()
    group.value = prefix(input.value)
  })
  refresh()
  const ready = discoverModels().then(() => {
    if (area.isConnected) refresh()
  })
  browse.onclick = async () => {
    await ready
    if (!area.isConnected || current !== projectOptions()) return
    selectionGallery(
      [...current.models].filter((n) => !group.value || prefix(n) === group.value).sort(),
      input,
    )
  }
}
function profileCategories(cat, spawn) {
  const locations = new Map()
  const register = (key, label) => {
    if (!/[а-яё]/i.test(label)) return
    locations.set(key, label)
    locations.set(key.replace(/^l\d+u?_/, ''), label)
  }
  levels.forEach((key, i) => {
    register(key, names[i])
    register(prefixes[i], names[i])
  })
  for (const key of ['deadcity', 'dead_city', ...cat.maps.keys()]) register(key, levelLabel(cat, key))
  const usage = new Map()
  for (const [file, rows] of spawn.groups) {
    if (!file.startsWith('alife_')) continue
    const level = file.slice(6, -4)
    for (const row of rows) {
      const id = row.fields.get('character_profile')?.value?.toLowerCase()
      if (!id) continue
      if (!usage.has(id)) usage.set(id, new Set())
      usage.get(id).add(level)
    }
  }
  const aliases = [...locations.keys()].sort((a, b) => b.length - a.length)
  function location(id) {
    const alias = aliases.find((k) => id === k || id.startsWith(k + '_'))
    return alias && locations.get(alias)
  }
  function faction(code) {
    if (!code) return
    const label = factionLabel({ meta: { community: code } }, cat)
    if (label !== 'Другие группировки') return label
  }
  return (key, p, link) => {
    const source = (p.source || link?.source || '')
      .split('/')
      .pop()
      .toLowerCase()
      .replace(/\.xml$/, '')
      .replace(/^character_desc_/, '')
    const fromFile = location(source) || communityLabels.get(source)
    if (fromFile) return fromFile
    const place = location(link?.ref || '') || location(key)
    if (place) return place
    const group = faction(p.community) || faction(link?.community) || communityLabels.get(link?.group)
    if (group) return group
    const used = usage.get(key)
    if (used?.size === 1 && locations.has([...used][0])) return locations.get([...used][0])
    for (const part of key.split('_')) if (communityLabels.has(part)) return communityLabels.get(part)
    return 'Прочее'
  }
}
function profileSelector(
  ids,
  input = $('newProfile'),
  file = $('profileSource'),
  browse = $('browseProfile'),
) {
  const category = profileCategories(catalog, project)
  const records = new Map()
  for (const id of ids) {
    const key = id.toLowerCase(),
      link = catalog.profiles.get(key)
    const candidates = catalog.byClass.get(link?.group || key)
    const p =
      savedNpcs().rows.get(key)?.entry || catalog.portraits.get(link?.ref || key) || (candidates?.length === 1 ? candidates[0] : link) || {}
    const name = /^generate_name/i.test(p.name)
      ? 'Случайное имя'
      : catalog.strings.get(p.name) || p.name || id
    const group = communityLabels.get(p.community) || p.community || 'Без группировки'
    records.set(id, { ...p, name, group, category: category(key, p, link) })
  }
  const recent = [...savedNpcs().rows.values()].reverse().map(row => records.has(row.id) ? row.id : row.id.toLowerCase())
    .filter(id => records.has(id))
  const recentLabel = 'Недавно сохранённые'
  const categories = [...new Set([...records.values()].map((p) => p.category))]
  categories.sort((a, b) => (a === 'Прочее' ? 1 : b === 'Прочее' ? -1 : a.localeCompare(b, 'ru')))
  if (recent.length) categories.unshift(recentLabel)
  file.replaceChildren(...categories.map((label) => new Option(label, label)))
  const current = levelLabel(catalog, $('location').value)
  if (recent.length) file.value = recentLabel
  else if (categories.includes(current)) file.value = current
  browse.disabled = !categories.length
  if (!categories.length) file.add(new Option('Нет профилей', ''))
  input.onchange = () => {
    browse.textContent = input.value ? 'Профиль · ' + input.value : 'Выбрать профиль…'
    browse.title = input.value
  }
  browse.onclick = () =>
    selectionGallery(
      file.value === recentLabel ? recent : [...records.keys()].filter((id) => records.get(id).category === file.value).sort(),
      input,
      records,
    )
}
function profileCard(tile, id, p) {
  tile.className = 'npcContact'
  tile.innerHTML =
    '<span class="npcPortrait">Нет портрета</span><span><strong></strong><p></p><small></small></span>'
  tile.querySelector('strong').textContent = p.name
  tile.querySelector('p').textContent =
    p.group + ' · Ранг ' + (p.rank || '—') + ' · Репутация ' + (p.reputation || '—')
  tile.querySelector('small').textContent = id
  const icon = p.icon || ''
  const sprite = portraitSprite(catalog, icon)
  if (sprite)
    spriteImage(sprite).then((img) => {
      if (!img || !tile.isConnected) return
      const [x, y, w, h] = sprite.rect
      if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > img.width || y + h > img.height) return
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
      tile.firstChild.replaceChildren(c)
    })
}
function selectionGallery(names, input, records = null, sections = null) {
  const dialog = document.createElement('dialog')
  dialog.id = 'modelGallery'
  dialog.innerHTML = `<h3>Выбор модели</h3>
    <input type="search" placeholder="Поиск по названию или пути" aria-label="Поиск модели">
    <div class="meshGrid"></div>
    <footer><button class="primary" disabled>Выбрать</button><button>Отменить</button></footer>`
  const [search, grid, confirm, cancel] = dialog.querySelectorAll('input,.meshGrid,footer button')
  if (records) {
    dialog.querySelector('h3').textContent = 'Выбор профиля'
    grid.classList.add('profileGrid')
    search.placeholder = 'Имя, ID или группировка'
    search.setAttribute('aria-label', 'Поиск профиля')
  }
  const categories = records
    ? null
    : new Map(names.map((name) => [name, sections ? sections.get(name).family : modelCategory(name)]))
  let filter
  if (sections) {
    dialog.classList.add('sectionGallery')
    dialog.querySelector('h3').textContent = 'Выбор объекта'
    search.placeholder = 'Название или ID секции'
    search.setAttribute('aria-label', 'Поиск объекта')
  }
  if (categories) {
    const tools = document.createElement('div')
    tools.className = 'sectionFilters'
    filter = document.createElement('select')
    filter.setAttribute('aria-label', sections ? 'Категория объекта' : 'Категория модели')
    filter.add(new Option('Все категории', ''))
    for (const family of [...new Set(categories.values())].sort((a, b) => a.localeCompare(b, 'ru')))
      filter.add(new Option(family, family))
    search.before(tools)
    tools.append(filter, search)
    filter.onchange = render
  }
  const cat = catalog,
    queue = new Set()
  let selected = input.value,
    running = 0
  function pump() {
    while (running < 2 && queue.size && dialog.open && cat === catalog) {
      const tile = queue.values().next().value
      queue.delete(tile)
      tile.dataset.started = '1'
      observer.unobserve(tile)
      running++
      const load = sections ? sectionImage(sections.get(tile.value), cat) : meshPreview(tile.value, cat)
      load
        .catch(() => null)
        .then((icon) => {
          if (!tile.isConnected || cat !== catalog) return
          if (icon || !sections) tile.firstChild.replaceChildren(icon || 'Нет превью')
        })
        .finally(() => {
          running--
          pump()
        })
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const tile = e.target
        if (!e.isIntersecting || !tile.isConnected) queue.delete(tile)
        else if (!tile.dataset.started) queue.add(tile)
      }
      pump()
    },
    { root: grid, rootMargin: '100px' },
  )
  function render() {
    observer.disconnect()
    queue.clear()
    grid.replaceChildren()
    const query = search.value.trim().toLowerCase()
    for (const name of names) {
      const person = records?.get(name)
      const item = sections?.get(name)
      const family = categories?.get(name)
      if (filter?.value && family !== filter.value) continue
      if (
        ![name, item?.label, family, person?.name, person?.group, person?.community]
          .join(' ')
          .toLowerCase()
          .includes(query)
      )
        continue
      const tile = document.createElement('button'),
        preview = document.createElement('span'),
        caption = document.createElement('span')
      tile.value = tile.title = name
      preview.textContent = '…'
      caption.textContent = name.split(/[\\/]/).pop()
      if (item) sectionCard(tile, item)
      else if (person) profileCard(tile, name, person)
      else tile.append(preview, caption)
      tile.setAttribute('aria-pressed', name === selected)
      tile.onclick = () => {
        grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', false)
        tile.setAttribute('aria-pressed', true)
        selected = name
        confirm.disabled = false
      }
      grid.append(tile)
      if (!person) observer.observe(tile)
    }
    if (!grid.childElementCount)
      grid.textContent = sections
        ? 'Объекты не найдены'
        : records
          ? 'Профили не найдены'
          : 'Модели не найдены'
    confirm.disabled = !grid.querySelector('[aria-pressed=true]')
    grid.scrollTop = 0
  }
  search.oninput = render
  cancel.onclick = () => dialog.close()
  confirm.onclick = () => {
    input.value = selected
    input.dispatchEvent(new Event('change', { bubbles: true }))
    dialog.close()
  }
  dialog.onclose = () => {
    observer.disconnect()
    queue.clear()
    dialog.remove()
  }
  input.closest('dialog').append(dialog)
  render()
  dialog.showModal()
  grid.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
}
function sectionInfo({ cls, kind, visual, profile }) {
  const cfg = settingsFor(catalog, cls)
  const r = { cls, fields: new Map() }
  const meta = metadata(r, { visual_name: visual, character_profile: profile })
  const index =
    {
      human: 0,
      restrictor: 1,
      box: 2,
      lamp: 3,
      anomaly: 5,
      transition: 8,
      weapon: 10,
      shotgun: 10,
      ammo: 11,
      physical: 12,
      monster: 13,
      outfit: 14,
    }[kind] ?? categoryOf(r, visual)
  const base = { cls, visual, index, sign: meta.sign, sprite: meta.sprite, order: 0 }
  if (kind === 'anomaly') {
    const key = cfg.inv_name || cfg.name
    const info = anomalyLabel(cls, catalog.strings.get(key) || key)
    return { ...base, ...info, sign: info.type }
  }
  const family =
    kind === 'outfit'
      ? 'Броня'
      : subgroup({ r, kind: index, model: visual || '', meta, v: { character_profile: profile } }, catalog) ||
        kinds[index][0]
  const common = {
    script_zone: 'Сценарная зона',
    smart_terrain: 'Лагерь сталкеров',
    space_restrictor: 'Пространственный рестриктор',
    physic_object: 'Физический объект',
    physic_destroyable_object: 'Разрушаемый объект',
    inventory_box: 'Ящик для хранения',
    lights_hanging_lamp: 'Подвесная лампа',
    level_changer: 'Переход между локациями',
    stalker: 'Сталкер',
    guitar_a: 'Гитара',
    harmonica_a: 'Губная гармошка',
    device_artifact_merger: 'Преобразователь артефактов',
  }
  const fallback = fallbackNames[cls.replace(/_(a|absorbation)$/, '')]
  let label = meta.title || common[cls] || fallback || schemas[kind][0]
  if (kind === 'monster') {
    const strength = { weak: 'слабый', normal: 'обычный', strong: 'сильный' }[cls.split('_').at(-1)]
    label = 'Мутант · ' + family + (strength ? ' · ' + strength : '')
  }
  if (cls.endsWith('_absorbation')) label += ' · Поглощение'
  return { ...base, family, label }
}
function sectionBadge(item) {
  const icon = document.createElement('canvas')
  icon.width = icon.height = 56
  icon.getContext('2d').drawImage(item.sign ? anomalyIcon(item.sign) : markerIcon(item.index), 0, 0, 56, 56)
  return icon
}
async function sectionImage(item, cat) {
  if (item.sprite) {
    const img = await spriteImage(item.sprite)
    const [x, y, w, h] = item.sprite.rect
    if (img && x >= 0 && y >= 0 && x + w <= img.width && y + h <= img.height) {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
      return c
    }
  }
  if (item.visual && cat === catalog) return meshPreview(item.visual, cat)
}
function sectionCard(node, item) {
  node.innerHTML =
    '<span class="sectionArt"></span><span class="sectionText"><small></small><strong></strong><code></code></span>'
  node.querySelector('small').textContent = item.family
  node.querySelector('strong').textContent = item.label
  node.querySelector('code').textContent = item.cls
  const art = node.firstChild
  art.append(sectionBadge(item))
  return art
}
function openNew() {
  const { sections, profiles } = projectOptions()
  const packet = $('newKind')
  const icons = {item:4, outfit:14, ammo:11, weapon:10, shotgun:10, physical:12, box:2,
    camp:6, restrictor:1, transition:8, lamp:3, human:0, monster:13, anomaly:5}
  function packetCard(node, id) {
    node.replaceChildren(sectionBadge({index: icons[id]}), schemas[id][0])
  }
  const enabled = Object.keys(schemas).filter(id =>
    (project.version !== 10 || [...sections.values()].some(s => s.kind === id)))
  packet.value = enabled[0] || 'item'
  packet.onclick = () => {
    const dialog = logicPopup('Тип пакета')
    dialog.classList.add('packetPicker')
    const grid = lv(dialog, 'div', '', 'packetGrid')
    if (features.startSquads) {
      const squad = lvButton(grid, 'Стартовый отряд', () => {
        dialog.close()
        $('library').close()
        squadWizard()
      })
      squad.prepend(sectionBadge({index:0}))
    }
    for (const id of Object.keys(schemas)) {
      const card = lvButton(grid, '', () => {
        packet.value = id
        sync()
        dialog.close()
      })
      packetCard(card, id)
      if (!enabled.includes(id)) {
        card.disabled = true
        card.title = 'Нет подходящего пакета в all.spawn этой игры'
      }
      card.setAttribute('aria-pressed', String(packet.value === id))
    }
    grid.querySelector('[aria-pressed=true]').focus()
  }
  profileSelector(profiles)
  $('newModelArea').replaceChildren()
  $('campName').value = ''
  $('newError').textContent = ''
  let cards
  function sync() {
    const kind = packet.value
    packetCard(packet, kind)
    $('campNameField').hidden = kind !== 'camp'
    const fixedSphere = kind === 'camp' && features.startSquads
    $('newShape').querySelector('[value=box]').disabled = fixedSphere
    if (fixedSphere) $('newShape').querySelector('[value=sphere]').checked = true
    $('newForm').querySelector('.storyRequest').hidden =
      !['restrictor', 'physical', 'human', 'transition', 'box'].includes(kind)
    const choices = [...sections.values()].filter((s) => s.kind === kind)
    const fallback = schemas[kind][1]
    const sorted = choices
      .map(sectionInfo)
      .sort(
        (a, b) =>
          a.family.localeCompare(b.family, 'ru') ||
          a.order - b.order ||
          a.label.localeCompare(b.label, 'ru') ||
          a.cls.localeCompare(b.cls),
      )
    cards = new Map(sorted.map((item) => [item.cls, item]))
    $('newClass').value = cards.has(fallback) ? fallback : sorted[0]?.cls || ''
    $('pickSection').disabled = !cards.size
    $('newForm').querySelector('.primary').disabled = !cards.size
    $('pickSection').onclick = () => selectionGallery([...cards.keys()], $('newClass'), null, cards)
    $('newShape').hidden = !['camp', 'anomaly', 'restrictor', 'transition'].includes(kind)
    $('newModelArea').hidden = !$('newShape').hidden
    $('newProfile').parentElement.hidden = kind !== 'human'
    apply()
  }
  function updatePreview() {
    const spec = sections.get($('newClass').value)
    const item =
      spec && sectionInfo({ ...spec, visual: $('newVisual').value, profile: $('newProfile').value })
    const button = $('pickSection')
    if (item) {
      const art = sectionCard(button, item)
      sectionImage(item, catalog)
        .then((icon) => {
          if (icon && art.isConnected) art.replaceChildren(icon)
        })
        .catch(() => {})
    } else button.textContent = 'Нет доступных секций'
  }
  function apply() {
    const spec = sections.get($('newClass').value)
    $('newVisual').value = spec?.visual || ''
    $('newProfile').value = spec?.profile || ''
    profileCaption()
    $('newVisual').dispatchEvent(new Event('change'))
  }
  const profileCaption = $('newProfile').onchange
  $('newProfile').onchange = () => {
    profileCaption()
    const saved = savedNpcs().rows.get($('newProfile').value.toLowerCase())
    if (saved?.entry.visual) {
      $('newVisual').value = saved.entry.visual.replaceAll('/', '\\')
      $('newVisual').dispatchEvent(new Event('change'))
    }
    updatePreview()
  }
  $('newVisual').onchange = updatePreview
  $('newKind').onchange = sync
  $('newClass').onchange = apply
  sync()
  modelSelector($('newModelArea'), $('newVisual'))
  $('newForm').onsubmit = (e) => {
    e.preventDefault()
    try {
      const cls = $('newClass').value.trim(),
        kind = $('newKind').value
      const spec = {
        kind,
        cls,
        visual: $('newVisual')
          .value.trim()
          .replace(/\.ogf$/i, ''),
        profile: $('newProfile').value.trim(),
        shape: $('newForm').elements.zoneShape.value,
        ammo: sections.get(cls)?.ammo,
        scripted: /^zone_(mosquito|gravi|mincer|buzz|witches|zharka)/.test(cls),
      }
      check(
        !['actor', 'm_trader', 'helicopter', 'm_car', 'respawn'].includes(cls),
        'Для этого класса используйте копирование',
      )
      check(!sections.has(cls) || sections.get(cls).kind === kind, 'Проверьте тип секции')
      check(kind !== 'human' || spec.profile, 'Выберите профиль сталкера')
      check($('newModelArea').hidden || spec.visual, 'Укажите модель объекта')
      const comment = kind === 'camp' ? campComment($('campName').value) : ''
      placing = freshPacket(spec, project)
      placing.campComment = comment
      placing.storyRequest = $('newForm').readStory()
      $('library').close()
      $('placement').hidden = false
      $('placementText').textContent = placementHint(
        campLabel(comment) || $('pickSection').querySelector('strong')?.textContent || cls,
      )
      canvas.style.cursor = 'copy'
    } catch (err) {
      $('newError').textContent = err.message
    }
  }
}
function creationMode(fresh) {
  $('newForm').hidden = !fresh
  $('copyForm').hidden = fresh
  $('freshTab').classList.toggle('on', fresh)
  $('copyTab').classList.toggle('on', !fresh)
}
$('freshTab').onclick = () => creationMode(true)
$('copyTab').onclick = () => creationMode(false)
