// Independent writers for supported SoC v118 packets. No source entity is copied.
function freshPacket(spec) {
  const { cls, kind, visual = '', profile = '', shape = 'sphere' } = spec
  check(/^[\w.-]+$/.test(cls), 'Неверное имя секции')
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
    restrictor: 0xffffffbe,
    transition: 0xffffff3e,
    anomaly: 0xffffff3e,
  }
  const state = [],
    update = []
  if (human)
    state.push(
      ...int(0),
      ...int(1),
      0,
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
  if (['restrictor', 'transition', 'anomaly'].includes(kind)) {
    state.push(1)
    if (shape === 'box') state.push(1, ...vec(4), ...vec(0, 4), ...vec(0, 0, 4), ...vec())
    else state.push(0, ...vec(), ...float(3))
    state.push(kind === 'anomaly' ? 0 : 3)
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
  restrictor: ['Рестриктор', 'space_restrictor'],
  transition: ['Переход', 'level_changer'],
  lamp: ['Источник света', 'lights_hanging_lamp'],
  human: ['Сталкер', 'stalker'],
  monster: ['Мутант', 'dog_weak'],
  anomaly: ['Аномалия', 'zone_mine_field'],
}
function inferKind(cls, config = {}) {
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
  if (/^ammo_/.test(cls)) return 'ammo'
  if (/^wpn_(bm16|toz34)$/.test(cls)) return 'shotgun'
  if (/^wpn_/.test(cls) && !/^wpn_addon/.test(cls)) return 'weapon'
  if (/(^outfit_|_outfit$)/.test(cls)) return 'outfit'
  if (/^zone_/.test(cls) && !/^zone_burning_fuzz/.test(cls)) return 'anomaly'
  if (
    /^(dog|boar|flesh|bloodsucker|pseudodog|snork|zombie|burer|controller|chimera|tushkano|cat|giant)_/.test(
      cls,
    )
  )
    return 'monster'
  if (/^af_/.test(cls) || config.inv_name || config.inv_grid_x) return 'item'
}
const resources = new WeakMap()
function projectOptions() {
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
    if (kind && !key.endsWith('_base'))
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
  for (const id of catalog.profiles.keys()) profiles.add(id)
  for (const id of catalog.portraits.keys()) profiles.add(id)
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
    model = document.createElement('select')
  group.setAttribute('aria-label', 'Папка модели')
  model.setAttribute('aria-label', 'Модель')
  const area = document.createElement('div')
  area.className = 'modelPick'
  area.append(group, model)
  host.append(area)
  const current = projectOptions()
  function refresh() {
    const names = [...current.models].sort()
    const prefix = (s) => s.split(/[\\/]/)[0]
    const prev = group.value || prefix(input.value)
    group.replaceChildren(
      new Option('Все папки', ''),
      ...[...new Set(names.map(prefix))].map((n) => new Option(n, n)),
    )
    group.value = prev
    function list() {
      model.replaceChildren(new Option('Выберите модель', ''))
      for (const name of names)
        if (!group.value || prefix(name) === group.value) model.add(new Option(name, name))
      model.value = input.value
    }
    group.onchange = list
    list()
  }
  model.onchange = () => {
    if (model.value) {
      input.value = model.value
      input.dispatchEvent(new Event('change'))
    }
  }
  refresh()
  discoverModels().then(() => {
    if (area.isConnected) refresh()
  })
}
function openNew() {
  const { sections, profiles } = projectOptions()
  $('newKind').replaceChildren(...Object.entries(schemas).map(([id, [name]]) => new Option(name, id)))
  $('profiles').replaceChildren(...[...profiles].sort().map((s) => new Option(s, s)))
  $('newModelArea').replaceChildren()
  $('newName').value = ''
  $('newError').textContent = ''
  function sync() {
    const kind = $('newKind').value
    const choices = [...sections.values()].filter((s) => s.kind === kind)
    $('newSections').replaceChildren(
      ...choices.map((s) => new Option(metadata({ cls: s.cls, fields: new Map() }).title || s.cls, s.cls)),
    )
    $('newClass').value = schemas[kind][1]
    $('newShape').parentElement.hidden = !['anomaly', 'restrictor', 'transition'].includes(kind)
    $('newVisual').parentElement.hidden = $('newModelArea').hidden = !$('newShape').parentElement.hidden
    $('newProfile').parentElement.hidden = kind !== 'human'
    apply()
  }
  function apply() {
    const spec = sections.get($('newClass').value)
    $('newVisual').value = spec?.visual || ''
    $('newProfile').value = spec?.profile || ''
    $('newName').placeholder = $('newClass').value + '_added_' + (project.objects + project.added.length)
  }
  $('newKind').onchange = sync
  $('newClass').oninput = apply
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
        shape: $('newShape').value,
        ammo: sections.get(cls)?.ammo,
        scripted: /^zone_(mosquito|gravi|mincer|buzz|witches|zharka)/.test(cls),
      }
      check(
        !['actor', 'm_trader', 'helicopter', 'm_car', 'smart_terrain', 'respawn'].includes(cls),
        'Для этого класса используйте копирование',
      )
      check(!sections.has(cls) || sections.get(cls).kind === kind, 'Проверьте тип секции')
      check(kind !== 'human' || spec.profile, 'Выберите профиль сталкера')
      check($('newModelArea').hidden || spec.visual, 'Укажите модель объекта')
      const name = $('newName').value.trim() || $('newName').placeholder
      check(
        ![...project.groups.values()].some((rs) =>
          rs.some((r) => r.packet && (drafts.has(r) ? values(r).name : r.name) === name),
        ),
        'Имя уже занято',
      )
      placing = freshPacket(spec)
      placing.newName = name
      $('library').close()
      $('placement').hidden = false
      $('placementText').textContent = placementHint(name)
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
