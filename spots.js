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
const spotPaths = {
  tasks: 'scripts/level_tasks.script',
  registry: 'config/game_story_ids.ltx',
  locations: 'scripts/new_location.script',
}
function spotSource(bytes) {
  let text = '',
    utf = false
  if (bytes) {
    if (bytes.some((b) => b >= 128))
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
        utf = true
      } catch {}
    if (!utf) text = encoding.decode(bytes)
  }
  return { bytes, text, utf, nl: text.includes('\r\n') || !text ? '\r\n' : '\n' }
}
function spotBytes(src, text) {
  if (src.utf) return new TextEncoder().encode(text)
  return Uint8Array.from([...text], (c) => {
    check(cp1251.has(c), 'Символ «' + c + '» не входит в Windows-1251')
    return cp1251.get(c)
  })
}
function storyLabels(text) {
  const labels = new Map()
  for (const m of text.matchAll(/^[ \t]*(\d+)[ \t]*=[^\r\n]*?; COMPASS title: ([^\r\n]+)/gm))
    labels.set(+m[1], m[2].trim())
  return labels
}
function indexSpots(sources) {
  const result = parseSpots(sources.tasks.text)
  result.sources = sources
  const registry = sources.registry.text
  const section = /^[ \t]*\[(?:game_)?story_ids\][^\r\n]*/im.exec(registry.replace(/^\ufeff/, ' '))
  result.labels = storyLabels(registry)
  const ids = (result.ids = new Set())
  if (section) {
    const from = section.index + section[0].length
    const body = registry.slice(from).split(/^[ \t]*\[/m)[0]
    result.registryEnd = from + body.length
    for (const m of body.matchAll(/^[ \t]*(\d+)[ \t]*=/gm)) {
      ids.add(+m[1])
      result.reserved.add(+m[1])
    }
  }
  const text = sources.locations.text
  for (const m of text.matchAll(/story_object\s*\(\s*(\d+)/g)) result.reserved.add(+m[1])
  const block = /^-- COMPASS spots begin\r?\n([\s\S]*?)^-- COMPASS spots end[ \t]*\r?$/m.exec(text)
  result.block = block?.[0]
  result.custom = new Map()
  for (const m of (block?.[1] || '').matchAll(
    /^[ \t]*compass_(?:spot|entry)\((\d+), "([\w.-]+)", "((?:\\.|[^"\\])*)"\)[ \t]*\r?$/gm,
  )) {
    const sid = +m[1],
      mark = {
        custom: true,
        entry: m[0].trimStart().startsWith('compass_entry('),
        type: m[2],
        hint: m[3].replace(/\\(["\\])/g, '$1'),
        multiple: result.marks.has(sid),
      }
    result.marks.set(sid, mark)
    result.custom.set(sid, mark)
    result.reserved.add(sid)
  }
  return result
}
async function loadSpots(cat) {
  if (!local)
    try {
      readXml(cat, 'config/ui/map_spots.xml', decodeConfig(await asset('config/ui/map_spots.xml')))
    } catch {}
  const sources = {}
  await Promise.all(
    Object.entries(spotPaths).map(async ([key, path]) => {
      let bytes
      try {
        bytes = new Uint8Array(await asset(path))
      } catch (e) {
        if (local && directory && e.name !== 'NotFoundError' && !e.message.startsWith('Нет файла ')) throw e
      }
      sources[key] = spotSource(bytes)
    }),
  )
  cat.spots = indexSpots(sources)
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
    (sid === 4294967295 || sid === 65535
      ? 'Свободный story_id будет назначен автоматически.'
      : 'story_id · ' + sid) +
    ' ' +
    (!directory
      ? 'Для записи подключите локальную папку gamedata с правом записи.'
      : catalog.spots?.start >= 0
        ? 'Сохранение в gamedata с резервными копиями .bak.'
        : 'Не найдена функция add_lchanger_location в scripts/level_tasks.script.')
  if (isEntryZone(r)) panel.firstChild.textContent += ' Метка появится при первом входе в зону.'
  if (old?.multiple) {
    panel.textContent = 'У объекта несколько меток. Проверьте скрипты меток.'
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
    b.onclick = () => {
      choose(key)
      type.dispatchEvent(new Event('change', { bubbles: true }))
    }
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
        if (proj.deleted.has(r.id)) continue
        check(
          r.template || original === id || !cat.spots?.marks.has(original),
          'Нельзя сменить story_id привязанной метки',
        )
        if (id === 4294967295 || id === 65535) continue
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
        owners.set(id, r)
      }
  return { used, owners }
}
function isEntryZone(r) {
  return /^(space_restrictor|script_zone)/.test(r.cls)
}
// New zones switch to an empty terminal section. In existing schemes, never runs
// the effect without switching state, and the original conditions follow it.
function zoneSpotLogic(data, sid, enabled) {
  const effect = '%=new_location.metka' + sid + '%'
  const trigger = 'on_actor_inside = sr_idle@end ' + effect
  const fresh = '[logic]\nactive = sr_idle\n\n[sr_idle]\n' + trigger + '\n\n[sr_idle@end]'
  if (data === fresh || data.endsWith('\n\n' + fresh)) {
    if (enabled) return data
    return data === fresh ? '' : data.slice(0, -fresh.length - 2)
  }
  const lines = data.split('\n')
  const header = (i) => lines[i]?.match(/^\s*\[([^\]]+)\]/)?.[1].toLowerCase()
  const end = (i) => {
    let j = i + 1
    while (j < lines.length && !header(j)) j++
    return j
  }
  const index = lines.findIndex(
    (s) => s.trim() === 'on_actor_inside = never ' + effect || s.trim() === trigger,
  )
  function renumber(start, stop, delta) {
    for (let i = start; i < stop; i++)
      lines[i] = lines[i].replace(/^([ \t]*on_actor_inside)(\d*)(?=\s*=)/i, (_, key, n) => {
        const num = Number(n || 1) + delta
        return key + (num > 1 ? num : '')
      })
  }
  if (index !== -1) {
    if (enabled) return data
    if (lines[index].trim().startsWith('on_actor_inside = never')) renumber(index + 1, end(index), -1)
    lines.splice(index, 1)
    return lines.join('\n')
  }
  if (!enabled) return data
  check(
    !data.includes('new_location.metka'),
    'В логике уже есть другой вызов метки. Проверьте on_actor_inside.',
  )
  const logic = lines.findIndex((_, i) => header(i) === 'logic')
  if (logic < 0) {
    check(
      !lines.some((_, i) => ['sr_idle', 'sr_idle@end'].includes(header(i))),
      'Обнаружены секции sr_idle без [logic]. Укажите активную секцию.',
    )
    return data ? data + '\n\n' + fresh : fresh
  }
  const body = lines.slice(logic + 1, end(logic)).join('\n')
  const active = body.match(/^[ \t]*active\s*=\s*(sr_[\w@.-]+)[ \t]*(?:;.*)?$/im)?.[1].toLowerCase()
  const start = active ? lines.findIndex((_, i) => header(i) === active) : -1
  check(
    start >= 0 && !/^[ \t]*cfg\s*=/im.test(body),
    'Внешняя или условная логика рестриктора. Для выдачи метки нужна локальная активная секция sr_idle или sr_*.',
  )
  renumber(start + 1, end(start), 1)
  lines.splice(start + 1, 0, 'on_actor_inside = never ' + effect)
  return lines.join('\n')
}

function canSetSpot(r) {
  return r.fields.has('story_id') && (r.cls === 'level_changer' || isEntryZone(r))
}
function freeStoryId(used) {
  let sid = 10000
  while (used.has(sid)) sid++
  check(sid < 65535, 'Нет свободного Story ID')
  return sid
}
function storyTargetKind(kind) {
  return [0, 1, 2, 8, 9, 12].includes(kind)
}
function storyRequest(host) {
  const label = document.createElement('section')
  label.className = 'storyRequest'
  label.innerHTML =
    '<label><input type="checkbox"> Добавить в Story ID</label><input hidden maxlength="80" placeholder="Название для выбора в квестах" aria-label="Название для выбора в квестах">'
  const [toggle, title] = label.querySelectorAll('input')
  toggle.onchange = () => {
    title.hidden = !toggle.checked
  }
  host.append(label)
  return () => (!label.hidden && toggle.checked ? { register: true, title: title.value.trim() } : null)
}
function prepareSpot(r, changes) {
  const edit = canSetSpot(r) && $('spotPanel')?.readSpot?.()
  const request = $('propSummary')?.readStory?.()
  if (!edit && !request) return
  const { used, owners } = storyIndex(project, catalog)
  let sid = +values(r).story_id
  if (sid === 4294967295 || sid === 65535) sid = freeStoryId(used)
  else check(owners.get(sid) === r, 'Проверьте story_id')
  if (edit && isEntryZone(r)) {
    changes.custom_data = zoneSpotLogic(changes.custom_data ?? values(r).custom_data, sid, !!edit.type)
  }
  changes.story_id = String(sid)
  return { ...project.spotEdits.get(r.id), ...request, ...edit, sid }
}
function spotArgs(type, hint) {
  check(/^[\w.-]+$/.test(type) && !/[\x00-\x1f]/.test(hint), 'Недопустимая метка КПК')
  return ' "' + type + '", "' + hint.replace(/["\\]/g, '\\$&') + '")'
}
function locationBlock(marks, nl, legacy = false) {
  return [
    '-- COMPASS spots begin',
    'function compass_apply_spots()',
    '    local sim = alife()',
    '    if not sim then return end',
    ...(legacy
      ? []
      : [
          '    local function territory_news()',
          '        if db and db.actor and db.actor.give_game_news and Frect then',
          '            db.actor:give_game_news("Отмечена новая территория", "ui\\\\ui_iconsTotal", Frect():set(0,0,100,100), 0, 5000)',
          '        end',
          '    end',
        ]),
    legacy
      ? '    local function compass_spot(sid, kind, hint)'
      : '    local function compass_spot(sid, kind, hint, notify)',
    '        local obj = sim:story_object(sid)',
    '        if not obj then return end',
    '        local count = level.map_has_object_spot(obj.id, kind)',
    '        if count and count ~= 0 then return true end',
    '        local add = level.map_add_object_spot_ser or level.map_add_object_spot',
    '        add(obj.id, kind, hint)',
    ...(legacy ? [] : ['        if notify then pcall(territory_news) end']),
    '        return true',
    '    end',
    '    local function compass_entry(sid, kind, hint)',
    '        local given = false',
    '        local name = "metka" .. sid',
    '        local key = "compass_" .. name',
    '        local fallback = not level.map_add_object_spot_ser and db and db.actor and xr_logic and xr_logic.pstor_store and xr_logic.pstor_retrieve',
    '        if fallback and xr_logic.pstor_retrieve(db.actor, key, false) then',
    '            given = compass_spot(sid, kind, hint)',
    '        end',
    '        new_location[name] = function()',
    '            if given then return end',
    legacy
      ? '            given = compass_spot(sid, kind, hint)'
      : '            given = compass_spot(sid, kind, hint, true)',
    '            if given and fallback then xr_logic.pstor_store(db.actor, key, true) end',
    '        end',
    '        xr_effects["new_location." .. name] = new_location[name]',
    '    end',
    ...[...marks].map(
      ([sid, m]) =>
        '    ' + (m.entry ? 'compass_entry' : 'compass_spot') + '(' + sid + ',' + spotArgs(m.type, m.hint),
    ),
    'end',
    '-- COMPASS spots end',
  ].join(nl)
}
function buildSpots(proj, cat) {
  const { owners } = storyIndex(proj, cat)
  const edits = [...proj.spotEdits].filter(
    ([id, m]) => !proj.deleted.has(id) && (m.register || m.type || cat.spots?.marks.has(m.sid)),
  )
  const purge = new Map()
  if (proj.purgedLevels?.size && cat.spots?.marks) {
    const ids = new Set([...proj.purgedLevels.values()].flat())
    for (const rows of proj.groups.values())
      for (const r of rows) {
        if (!ids.has(r.id) || !canSetSpot(r) || r.template) continue
        const sid = Number(r.fields.get('story_id').value)
        if (!owners.has(sid) && cat.spots.marks.has(sid) && !purge.has(sid)) {
          purge.set(sid, r)
          edits.push([r.id, { sid, type: '' }])
        }
      }
  }
  if (!edits.length) return
  const src = cat.spots
  check(
    src?.sources && (src.start >= 0 || edits.every(([, m]) => m.type === undefined)),
    'Нужна функция add_lchanger_location в scripts/level_tasks.script. Откройте распакованную gamedata.',
  )
  const { tasks, registry, locations } = src.sources
  const additions = [],
    patches = [],
    registrations = [],
    custom = new Map(src.custom)
  const previousBlock = src.block?.trimEnd()
  const legacyBlock = previousBlock && previousBlock === locationBlock(src.custom, locations.nl, true)
  let updateLocations = !!legacyBlock && edits.some(([, m]) => m.type !== undefined)
  for (const [id, { sid, type, hint, register, title }] of edits) {
    const owner = owners.get(sid) || purge.get(sid)
    check(owner?.id === id, 'Проверьте story_id объекта #' + id)
    if ((type || register) && !src.ids.has(sid)) {
      check(src.registryEnd !== undefined, 'Нет секции [story_ids] в config/game_story_ids.ltx')
      const base = (register ? 'compass_object_' : 'compass_spot_') + sid
      let name = base,
        i = 1
      while (registry.text.toLowerCase().includes('"' + name + '"')) name = base + '_' + i++
      const comment = title ? ' ; COMPASS title: ' + title.replace(/[\r\n]/g, ' ') : ''
      registrations.push('  ' + sid + ' = "' + name + '"' + comment)
    }
    if (type === undefined) continue
    check(canSetSpot(owner), 'Метки доступны только для переходов и рестрикторов')
    const old = src.marks.get(sid)
    check(!old?.multiple, 'Несколько меток для story_id ' + sid)
    const transition = owner.cls === 'level_changer'
    if (old && !old.custom)
      patches.push({ ...old, replacement: transition && type ? old.prefix + spotArgs(type, hint) : 'do end' })
    if (old?.custom) {
      custom.delete(sid)
      updateLocations = true
    }
    if (!type) continue
    if (transition) {
      if (!old || old.custom)
        additions.push(
          '\tdo local obj = alife():story_object(' +
            sid +
            ') if obj then level.map_add_object_spot(obj.id,' +
            spotArgs(type, hint) +
            ' end end',
        )
    } else {
      if (isEntryZone(owner)) {
        const outside = locations.text.replace(src.block || '', '')
        check(
          !new RegExp('\\bmetka' + sid + '\\b').test(outside),
          'Имя metka' + sid + ' уже занято в new_location.script',
        )
      }
      custom.set(sid, { type, hint, entry: isEntryZone(owner) })
      updateLocations = true
    }
  }
  const changes = []
  function change(key, text) {
    const source = src.sources[key]
    if (text !== source.text) changes.push({ path: spotPaths[key], bytes: spotBytes(source, text) })
  }
  if (registrations.length || purge.size) {
    const at = src.registryEnd,
      nl = registry.nl
    change(
      'registry',
      (registrations.length
        ? registry.text.slice(0, at) + nl + registrations.join(nl) + nl + registry.text.slice(at)
        : registry.text
      ).replace(/^[ \t]*(\d+)[ \t]*=[ \t]*"compass_spot_\d+(?:_\d+)?"[ \t]*\r?$/gm, (line, id) =>
        purge.has(+id) ? '' : line,
      ),
    )
  }
  let text = tasks.text
  for (const p of patches.sort((a, b) => b.start - a.start))
    text = text.slice(0, p.start) + p.replacement + text.slice(p.end)
  if (updateLocations) {
    const block = locationBlock(custom, locations.nl)
    if (src.block) {
      check(
        legacyBlock || previousBlock === locationBlock(src.custom, locations.nl),
        'Блок COMPASS в new_location.script изменён вручную. Проверьте его перед записью.',
      )
      change(
        'locations',
        locations.text.replace(src.block, () => block + (src.block.endsWith('\r') ? '\r' : '')),
      )
    } else {
      check(
        !/compass_apply_spots|-- COMPASS spots/.test(locations.text),
        'В new_location.script уже есть другая функция compass_apply_spots.',
      )
      change(
        'locations',
        locations.text + (locations.text ? locations.nl + locations.nl : '') + block + locations.nl,
      )
    }
    if (
      !/^[ \t]*new_location\.compass_apply_spots\(\)/m.test(
        text.slice(src.start).split(/^[ \t]*function\s+/m)[0],
      )
    )
      additions.push('\tnew_location.compass_apply_spots()')
  }
  if (additions.length)
    text = text.slice(0, src.start) + additions.join(tasks.nl) + tasks.nl + text.slice(src.start)
  change('tasks', text)
  return changes
}
