// Static PDA locations are registered by level_tasks on game load.
function readSpotTypes(cat, doc) {
  cat.spotTypes ??= new Map()
  for (const n of doc.querySelectorAll('level_map[spot]')) {
    const key = n.parentElement.tagName
    const tex = doc.getElementsByTagName(n.getAttribute('spot'))[0]?.querySelector('texture')
    const name = tex?.textContent.trim()
    const rect = ['x', 'y', 'width', 'height'].map((k) => +tex?.getAttribute(k))
    cat.spotTypes.set(key, name && rect[2] > 0 && rect[3] > 0 ? { name, rect } : name?.toLowerCase())
  }
}
function parseSpots(text) {
  const marks = new Map(),
    reserved = new Set()
  // Mask Lua comments without shifting the offsets of calls in the original.
  const code = text.replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|--\[(=*)\[[\s\S]*?\]\1\]|--[^\r\n]*/g,
    (s) => (s.startsWith('--') ? s.replace(/[^\r\n]/g, ' ') : s),
  )
  const hook = /^[ \t]*function\s+add_lchanger_location\s*\(\s*\)[ \t]*\r?\n/m.exec(code)
  const start = hook ? hook.index + hook[0].length : -1
  for (const m of code.matchAll(/(?:story_object|add_location)\s*\(\s*(\d+)/g)) reserved.add(+m[1])
  if (start >= 0) {
    const body = code.slice(start).split(/^[ \t]*function\s+/m)[0]
    const re =
      /(?:\b(obj)\s*=\s*(?:sim|alife\(\)):story_object\(\s*(\d+)\s*\)\s*if\s+obj\s+then\s+(level\.map_add_object_spot\(\s*obj\.id\s*,)|\b(add_location\(\s*(\d+)\s*,))\s*["']([\w.-]+)["']\s*,\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\)/g
    for (const m of body.matchAll(re)) {
      const sid = +(m[2] || m[5]),
        prefix = m[3] || m[4],
        end = start + m.index + m[0].length
      const mark = {
        type: m[6],
        hint: m[7].slice(1, -1).replace(/\\(["'\\])/g, '$1'),
        prefix,
        start: start + m.index + m[0].indexOf(prefix),
        end,
      }
      if (marks.has(sid)) mark.multiple = true
      marks.set(sid, mark)
    }
  }
  return { text, start, marks, reserved }
}
async function loadSpots(cat) {
  if (!local)
    await Promise.all(
      ['ui/map_spots.xml', 'game_story_ids.ltx'].map(async (p) => {
        try {
          const text = decodeConfig(await asset('config/' + p))
          if (p.endsWith('.xml')) readXml(cat, 'config/' + p, text)
          else readLtx(cat, text)
        } catch {}
      }),
    )
  let text = '',
    utf = false
  try {
    const bytes = new Uint8Array(await asset('scripts/level_tasks.script'))
    if (bytes.some((b) => b >= 128))
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
        utf = true
      } catch {}
    if (!utf) text = encoding.decode(bytes)
  } catch {}
  cat.spots = { ...parseSpots(text), utf }
}
const spotLabels = {
  find_item_location: ['⌕', 'Поиск предмета'],
  user: ['⚑', 'Своя метка'],
  treasure: ['▣', 'Тайник'],
  general_wounded_location: ['✚', 'Раненый'],
  actor_location: ['▲', 'Игрок'],
  actor_location_p: ['△', 'Направление'],
  grenade_location: ['✹', 'Граната'],
  alife_combat_fight: ['⚔', 'Бой'],
  alife_combat_help: ['✚', 'Помощь'],
  alife_combat_attack: ['➤', 'Атака'],
  level_changer: ['⇄', 'Переход'],
  green_location: ['🟢', 'Зелёная'],
  blue_location: ['🔵', 'Синяя'],
  red_location: ['🔴', 'Красная'],
  crlc_big: ['◯', 'Большой круг'],
  crlc_mdl: ['○', 'Средний круг'],
  crlc_small: ['∘', 'Малый круг'],
  artefact_location: ['◇', 'Артефакт'],
  defend_lager_location: ['⚑', 'Защита лагеря'],
  eliminate_lager_location: ['⊗', 'Зачистка лагеря'],
  kill_stalker_location: ['☠', 'Цель'],
  monster_part_location: ['◆', 'Часть мутанта'],
}
function spotPanel(it, panel, restored, controls, destination) {
  panel.id = 'spotPanel'
  const { r, v } = it,
    sid = +v.story_id
  const old = catalog.spots?.marks.get(sid),
    current = project.spotEdits.get(r.id) || old
  if (old || current) controls.get('story_id')?.input.setAttribute('readonly', '')
  panel.innerHTML =
    '<p></p><input type="hidden" name="_spotType"><label>Подпись в игре<input name="_spotHint" maxlength="160" placeholder="Например, Ферма"></label><div class="spotGrid"></div>'
  const [type, hint] = panel.querySelectorAll('input'),
    grid = panel.lastElementChild
  panel.firstChild.textContent =
    (sid === 4294967295 ? 'Свободный story_id будет назначен автоматически.' : 'story_id · ' + sid) +
    ' ' +
    (catalog.spots?.start >= 0
      ? 'Сборка в ZIP с all.spawn и level_tasks.script.'
      : 'Нет стандартной функции в scripts/level_tasks.script. В ZIP будет фрагмент для ручной вставки.')
  if (old?.multiple) {
    panel.textContent = 'У объекта несколько меток. Измените их в level_tasks.script.'
    return
  }
  const label = catalog.strings.get(current?.hint) || current?.hint || ''
  hint.value = restored._spotHint ?? label
  type.value = restored._spotType ?? current?.type ?? ''
  if (r.cls === 'level_changer') {
    const button = document.createElement('button')
    button.type = 'button'
    button.onclick = () => document.querySelector('#propTabs [value=spot]').click()
    destination.append(button)
    panel.refreshLabel = () =>
      (button.textContent =
        'Метка КПК · ' + (type.value ? spotLabels[type.value]?.[1] || type.value : 'Без метки') + ' …')
  }
  const keys = new Set([
    '',
    ...(catalog.spotTypes?.size ? catalog.spotTypes.keys() : Object.keys(spotLabels)),
    type.value,
  ])
  function choose(key) {
    type.value = key
    hint.disabled = !key
    panel.refreshLabel?.()
    for (const b of grid.children) b.setAttribute('aria-pressed', String(b.value === key))
  }
  for (const key of keys) {
    const b = document.createElement('button')
    b.type = 'button'
    b.value = key
    b.title = key
    const [symbol, title] = key ? spotLabels[key] || ['◎', key.replaceAll('_', ' ')] : ['×', 'Без метки']
    const icon = document.createElement('span')
    icon.textContent = symbol
    b.append(icon, title)
    const asset = catalog.spotTypes?.get(key),
      sprite = typeof asset === 'string' ? catalog.sprites.get(asset) : asset
    if (sprite) placeIcon(sprite, b)
    b.onclick = () => choose(key)
    grid.append(b)
  }
  choose(type.value)
  panel.readSpot = () => {
    let value = hint.value.trim()
    if (type.value === 'level_changer' && !current && !value) {
      const dest = controls.get('dest_level_name')?.input.value
      value = dest ? 'Переход — ' + levelLabel(catalog, dest) : 'Переход'
    }
    if ((current?.type || '') === type.value && (!type.value || value === label)) return
    return { type: type.value, hint: value === label ? current?.hint || '' : value }
  }
}
function storyIndex(proj, cat) {
  const used = new Set(cat.spots?.reserved),
    owners = new Map()
  for (const key of ['story_ids', 'game_story_ids'])
    for (const [k, v] of Object.entries(cat.sections.get(key)?.props || {})) {
      if (/^\d+$/.test(k)) used.add(+k)
      if (/^\d+$/.test(v)) used.add(+v)
    }
  for (const [file, rows] of proj.groups)
    if (file.startsWith('alife_'))
      for (const r of rows) {
        const field = r.fields.get('story_id')
        if (!field) continue
        const original = +field.value,
          id = drafts.has(r) || r.template ? +values(r).story_id : original
        used.add(original)
        used.add(id)
        if (id === 4294967295 || proj.deleted.has(r.id)) continue
        const other = owners.get(id)
        check(
          !other ||
            (!proj.spotEdits.has(r.id) &&
              !proj.spotEdits.has(other.id) &&
              original === id &&
              +other.fields.get('story_id').value === id &&
              !r.template &&
              !other.template),
          'Повторяется story_id ' + id,
        )
        check(
          r.template || original === id || !cat.spots?.marks.has(original),
          'Нельзя сменить story_id привязанной метки',
        )
        owners.set(id, r)
      }
  return { used, owners }
}
function prepareSpot(r, changes) {
  const edit = $('spotPanel')?.readSpot?.()
  if (!edit) return
  const { used, owners } = storyIndex(project, catalog)
  let sid = +values(r).story_id
  if (sid === 4294967295) {
    sid = 10000
    while (used.has(sid)) sid++
    check(sid < 65535, 'Нет свободного story_id')
  } else check(owners.get(sid) === r, 'Проверьте story_id')
  changes.story_id = String(sid)
  return { ...edit, sid }
}
function buildSpots(proj, cat) {
  const { owners } = storyIndex(proj, cat)
  const src = cat.spots || parseSpots('')
  let text = src.text
  const additions = [],
    patches = []
  for (const [id, { sid, type, hint }] of proj.spotEdits) {
    if (proj.deleted.has(id)) continue
    check(owners.get(sid)?.id === id, 'Проверьте story_id объекта #' + id)
    const old = src.marks.get(sid)
    check(!old?.multiple && /^[\w.-]*$/.test(type) && !/[\x00-\x1f]/.test(hint), 'Недопустимая метка КПК')
    const args = ' "' + type + '", "' + hint.replace(/["\\]/g, '\\$&') + '")'
    if (old) patches.push({ ...old, replacement: type ? old.prefix + args : 'do end' })
    else if (type)
      additions.push(
        '\tdo local obj = alife():story_object(' +
          sid +
          ') if obj then level.map_add_object_spot(obj.id,' +
          args +
          ' end end',
      )
  }
  if (!patches.length && !additions.length) return
  for (const p of patches.sort((a, b) => b.start - a.start))
    text = text.slice(0, p.start) + p.replacement + text.slice(p.end)
  const nl = text.includes('\r\n') ? '\r\n' : '\n',
    insert = additions.join(nl) + nl,
    manual = src.start < 0
  text = manual
    ? '-- Вставьте в начало функции add_lchanger_location() в scripts/level_tasks.script (Windows-1251).\r\n' +
      insert
    : text.slice(0, src.start) + insert + text.slice(src.start)
  return {
    manual,
    bytes:
      src.utf && !manual
        ? new TextEncoder().encode(text)
        : Uint8Array.from([...text], (c) => {
            check(cp1251.has(c), 'Символ «' + c + '» не входит в Windows-1251')
            return cp1251.get(c)
          }),
  }
}
// Two uncompressed ZIP entries with ASCII paths. Keep the source directory untouched.
function spotZip(spawn, patch) {
  const parts = [],
    directory = []
  let offset = 0,
    size = 0
  function header(...fields) {
    const bytes = []
    for (const [v, n = 2] of fields) for (let i = 0; i < n; i++) bytes.push((v >>> (8 * i)) & 255)
    return Uint8Array.from(bytes)
  }
  for (const [path, data] of [
    ['spawns/all.spawn', spawn],
    [patch.manual ? 'compass_spots.txt' : 'scripts/level_tasks.script', patch.bytes],
  ]) {
    const name = new TextEncoder().encode(path)
    let crc = -1
    for (const b of data) {
      crc ^= b
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    const common = [
      [20],
      [0],
      [0],
      [0],
      [33],
      [~crc, 4],
      [data.length, 4],
      [data.length, 4],
      [name.length],
      [0],
    ]
    const entry = header([0x04034b50, 4], ...common),
      central = header([0x02014b50, 4], [20], ...common, [0], [0], [0], [0, 4], [offset, 4])
    parts.push(entry, name, data)
    directory.push(central, name)
    offset += entry.length + name.length + data.length
    size += central.length + name.length
  }
  return new Blob(
    [...parts, ...directory, header([0x06054b50, 4], [0], [0], [2], [2], [size, 4], [offset, 4], [0])],
    { type: 'application/zip' },
  )
}
