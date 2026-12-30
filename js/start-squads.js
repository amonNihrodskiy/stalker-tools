// Keep repeated squad IDs: each line creates a separate group in sim_board.
function startPositions(text) {
  const levels = new Map()
  let level
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split(';')[0].trim().toLowerCase()
    if (line.startsWith('['))
      level =
        line.match(/^\[start_position(?:_([\w.-]+))?\]/)?.[1] ??
        (line.startsWith('[start_position]') ? 'cs' : null)
    if (!level) continue
    const match = line.match(/^([\w.-]+)\s*=\s*(.+)$/)
    if (!match) continue
    if (!levels.has(level)) levels.set(level, [])
    for (const smart of match[2].split(/[,\s]+/).filter(Boolean))
      levels.get(level).push({ id: match[1], smart })
  }
  return levels
}

const squadRoot = 'config/misc/squad_descr.ltx'
const simFile = 'config/misc/simulation.ltx'
function squadText(path) {
  return project.logicFiles.get(path)?.text ?? catalog.squadFiles?.get(path) ?? ''
}
function squadSources(level) {
  if (gameId === 'cop') return [{ path: simFile, key: 'start_position_' + level }]
  const sources = []
  for (const rows of project.groups.values())
    for (const r of rows) {
      if (r.cls !== 'sim_faction' || project.deleted.has(r.id)) continue
      const data = values(r).custom_data
      const faction = data.match(/^\s*name\s*=\s*([\w.-]+)/im)?.[1]
      const file = data.match(/^\s*settings\s*=\s*([\w.\\/-]+)/im)?.[1]
      if (file && faction)
        sources.push({
          faction,
          path: 'config/' + file.toLowerCase().replaceAll('\\', '/'),
          key: 'start_position',
        })
    }
  return sources
}
function squadDefinitions() {
  const cat = { sections: new Map() }
  for (const path of catalog.squadFiles?.keys() || [])
    if (path.includes('/squad_descr')) readLtx(cat, squadText(path))
  return cat
}
function startingRows(text, key) {
  return startPositions(text).get(key === 'start_position' ? 'cs' : key.slice('start_position_'.length)) || []
}
function squadInsert(text, key, id, smart) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const header = [...text.matchAll(/^\s*\[([\w.-]+)\][^\r\n]*/gm)].find((m) => m[1].toLowerCase() === key)
  check(header, 'Нет раздела [' + key + ']')
  const at = header.index + header[0].length
  return text.slice(0, at) + nl + id + ' = ' + smart + text.slice(at)
}
function squadFaction(id) {
  return (
    {
      monster: 'Мутанты',
      monster_predatory_day: 'Дневные хищники',
      monster_predatory_night: 'Ночные хищники',
      monster_vegetarian: 'Травоядные',
      monster_zombied_day: 'Дневные зомби',
      monster_zombied_night: 'Ночные зомби',
      monster_special: 'Особые мутанты',
      csky: 'Чистое небо',
      renegade: 'Ренегаты',
    }[id] ||
    communityLabels.get(id) ||
    id ||
    'Отряд'
  )
}
function squadIds(cfg) {
  return (cfg.npc || cfg.npc_random || '')
    .toLowerCase()
    .split(/[,\s]+/)
    .filter(Boolean)
}
function squadMember(id, faction) {
  const monster = faction?.startsWith('monster')
  const cfg = settingsFor(catalog, id)
  const item = sectionInfo({
    cls: id,
    kind: monster ? 'monster' : 'human',
    visual: cfg.visual,
    profile: cfg.character_profile,
  })
  const npc = monster ? null : characterInfo(catalog, { cls: id, fields: new Map() }, {}, cfg)
  const grade = {
    novice: 'Новичок',
    regular: 'Рядовой',
    experienced: 'Опытный',
    veteran: 'Ветеран',
    master: 'Мастер',
  }[cfg.spec_rank]
  item.title = npc?.name || (monster ? item.label.replace(/^Мутант · /, '') : grade) || squadFaction(faction)
  if (monster) item.sprite = monsterSprite(catalog.sprites, cfg.icon) || item.sprite
  else if (!item.sprite || ['ui_ingame2_hero', 'ui_npc_u_actor'].includes(item.sprite.id?.toLowerCase())) {
    const pool = catalog.byClass.get(catalog.profiles.get(cfg.character_profile)?.group) || []
    const candidate = [...pool, ...catalog.portraits.values()].find(
      (p) => p.community === faction && !['ui_ingame2_hero', 'ui_npc_u_actor'].includes(p.icon) && catalog.sprites.has(p.icon),
    )
    item.sprite = catalog.sprites.get(candidate?.icon)
  }
  const profile = cfg.character_profile?.toLowerCase() || id
  const link = catalog.profiles.get(profile)
  const pool = catalog.byClass.get(link?.group || profile) || []
  const portrait = catalog.portraits.get(cfg.specific_character || link?.ref || profile)
  item.previewModel = monster ? cfg.visual :
    portrait?.visual || pool.find(p => p.icon === item.sprite?.id?.toLowerCase())?.visual ||
    pool.find(p => p.visual)?.visual || cfg.visual
  if (/stalker_hero/i.test(item.previewModel)) item.previewModel = null
  item.unique = !!(cfg.story_id && cfg.story_id !== '-1')
  return item
}
function squadIcon(item) {
  const icon = document.createElement('canvas')
  icon.width = icon.height = 48
  icon.getContext('2d').drawImage(markerIcon(item?.index ?? 0), 0, 0, 48, 48)
  if (item?.sprite)
    sectionImage(item, catalog)
      .then((img) => {
        if (img) {
          const c = icon.getContext('2d')
          c.clearRect(0, 0, 48, 48)
          c.drawImage(img, 0, 0, 48, 48)
          scheduleDraw()
        }
      })
      .catch(() => {})
  return icon
}
let squadPins = [],
  squadPin,
  squadOpen = false,
  squadHidden = false
const squadOff = new Set()
function squadCamps() {
  return items.filter((it) => it.r.cls === 'smart_terrain')
}
function squadRows() {
  const level = $('location').value
  const camps = new Map(squadCamps().map((it) => [it.name.toLowerCase(), it]))
  const paths = new Map(entries('way').map((r) => [r.name.toLowerCase(), r]))
  const defs = squadDefinitions(),
    rows = []
  for (const source of squadSources(level)) {
    const indices = new Map()
    for (const { id, smart } of startingRows(squadText(source.path), source.key)) {
      const ordinal = indices.get(id) || 0
      indices.set(id, ordinal + 1)
      const camp = camps.get(smart)
      if (!camp && gameId === 'cs') continue
      const cfg = settingsFor(defs, id),
        faction = source.faction || cfg.faction
      const members = squadIds(cfg).map((k) => squadMember(k, faction))
      const spawnPath =
        cfg.spawn_point || camp?.v.custom_data?.match(/^[ \t]*spawn_point\s*=\s*([\w.-]+)/im)?.[1]
      const route = paths.get(spawnPath?.toLowerCase())
      const point = route && values(route)['p0:position']
      const xyz = point ? nums(point) : camp?.xyz
      const group = squadFaction(faction),
        random = !!cfg.npc_random
      const amount = random ? (cfg.npc_in_squad || '1,2').replace(/,\s*/, '–') : members.length
      const names = [...new Set(members.map((m) => m.title))].join(', ')
      const title = !members.length ? id : !random && members.length === 1 ? names : group + ' · ' + amount
      const key = [level, id, smart].join('/')
      const hint = [
        title,
        random ? 'Случайный состав из списка' : group,
        names,
        campLabel(camp?.v.custom_data) || smart,
        point ? spawnPath : '',
        id,
      ]
        .filter(Boolean)
        .join('\n')
      rows.push({
        id,
        source,
        ordinal,
        faction,
        cfg,
        title,
        xyz,
        smart,
        group,
        random,
        members,
        hint,
        key,
        search: [hint, smart, ...members.map((m) => m.cls)].join(' ').toLowerCase(),
      })
    }
  }
  return rows
}
function squadSpecies(item) {
  if (item.index !== 13) return 'Сталкеры'
  let species
  const sections = new Set([item.cls])
  for (const id of sections) {
    species = mutantTypes.find(([re]) => re.test(id.replace(/^m_/, '')))?.[1]
    if (species) break
    for (const parent of catalog.sections.get(id)?.parents || []) sections.add(parent)
  }
  species ||= item.family
  return (
    {
      Кабан: 'Кабаны',
      Плоть: 'Плоти',
      'Слепая собака': 'Слепые собаки',
      Псевдособака: 'Псевдособаки',
      'Пси-собака': 'Пси-собаки',
      Ворона: 'Вороны',
      Кровосос: 'Кровососы',
      Контролёр: 'Контролёры',
      Псевдогигант: 'Псевдогиганты',
      Полтергейст: 'Полтергейсты',
      Снорк: 'Снорки',
      Тушкан: 'Тушканы',
      Бюрер: 'Бюреры',
      Химера: 'Химеры',
      Зомби: 'Зомби',
      Кот: 'Коты',
      Крыса: 'Крысы',
      Излом: 'Изломы',
    }[species] || 'Другие мутанты'
  )
}
function filterSquadPins(q) {
  const lines = new Set()
  for (const p of squadPins) {
    p.matches = p.search.includes(q)
    for (const g of p.groups) lines.add(g)
  }
  if (squadPin && !activeSquad(squadPin)) squadPin = null
  for (const g of lines) g.line.hidden = !g.rows.some((p) => p.matches)
}
function activeSquad(p) {
  return p.matches && p.xyz && p.groups.some((g) => g.box.checked)
}
function squadMenu(container) {
  squadPins = []
  squadPin = null
  if (!features.startSquads || !catalog.squadFiles) return
  const rows = squadRows()
  if (!rows.length && !squadCamps().length) return
  const head = lv(container, 'div', '', 'filterHead')
  const list = lv(container, 'div', '', 'filterTypes squadTree')
  const toggle = lvButton(head, '', () => {
    squadOpen = !squadOpen
    expand()
  })
  function expand() {
    list.hidden = !squadOpen
    toggle.textContent = squadOpen ? '▾' : '▸'
    toggle.setAttribute('aria-expanded', String(squadOpen))
  }
  expand()
  toggle.title = 'Показать состав отрядов'
  const label = lv(head, 'label'),
    box = lv(label, 'input')
  box.type = 'checkbox'
  label.append(categoryIcon(0))
  lv(label, 'span', 'Стартовые отряды')
  lv(label, 'small', rows.length)
  head.title = 'Игра создаёт эти отряды при начале новой игры. Выберите отряд на карте и нажмите «Свойства».'
  const groups = new Map()
  for (const row of rows) {
    row.groups = []
    for (const member of row.members.length
      ? row.members
      : [{ index: row.faction?.startsWith('monster') ? 13 : 0, cls: '' }]) {
      const name = squadSpecies(member)
      if (!groups.has(name)) groups.set(name, { name, member, rows: [] })
      const g = groups.get(name)
      if (row.groups.includes(g)) continue
      row.groups.push(g)
      g.rows.push(row)
      row.search += ' ' + name.toLowerCase()
    }
    row.icons = row.groups.map((group) => squadIcon(row.members.find(m => squadSpecies(m) === group.name)))
    squadPins.push(row)
  }
  function sync() {
    let n = 0
    for (const g of groups.values()) {
      g.box.checked = !squadHidden && !squadOff.has(g.name)
      if (g.box.checked) n++
    }
    box.checked = !!n && n === groups.size
    box.indeterminate = n > 0 && !box.checked
    filterSquadPins($('find').value.trim().toLowerCase())
    markSelected()
    $('flight').dispatchEvent(new Event('squadFilter'))
    scheduleDraw()
  }
  box.onchange = () => {
    squadHidden = !box.checked
    squadOff.clear()
    sync()
  }
  lvButton(list, '+ Создать отряд', () => squadWizard()).disabled = !squadCamps().length
  for (const g of [...groups.values()].sort(
    (a, b) =>
      Number(b.name === 'Сталкеры') - Number(a.name === 'Сталкеры') || a.name.localeCompare(b.name, 'ru'),
  )) {
    const line = (g.line = lv(list, 'div', '', 'squadLine'))
    const b = (g.box = lv(line, 'input'))
    b.type = 'checkbox'
    b.setAttribute('aria-label', g.name)
    b.onchange = () => {
      if (squadHidden) {
        for (const k of groups.keys()) squadOff.add(k)
        squadHidden = false
      }
      if (b.checked) squadOff.delete(g.name)
      else squadOff.add(g.name)
      sync()
    }
    line.onclick = e => { if (e.target === line) b.click() }
    const open = lvButton(line, '', () => b.click())
    open.title = 'Показать или скрыть отряды'
    open.append(squadIcon(g.member))
    lv(open, 'span', g.name)
    lv(open, 'small', g.rows.length)
  }
  sync()
}
function activeSquadSpots() {
  const spots = new Map()
  for (const pin of squadPins) {
    if (!activeSquad(pin)) continue
    const k = pin.xyz.join(',')
    const spot = spots.get(k) || { pin, rows: [] }
    spot.rows.push(pin)
    if (pin === squadPin) spot.pin = pin
    spots.set(k, spot)
  }
  return [...spots.values()]
}
function drawSquadPin() {
  for (const { pin, rows } of activeSquadSpots())
    paintSquadPin(ctx, pin, rows.length, px(pin.xyz[0]), py(pin.xyz[2]))
}
function paintSquadPin(ctx, pin, n, x, y) {
  ctx.save()
  ctx.fillStyle = '#171d19'
  ctx.fillRect(x - 12, y - 27, 24, 24)
  ctx.strokeStyle = pin === squadPin ? '#ffd264' : '#7fcbdb'
  ctx.strokeRect(x - 12, y - 27, 24, 24)
  ctx.drawImage(pin.icons[pin.groups.findIndex(g => g.box.checked)], x - 10, y - 25, 20, 20)
  ctx.font = 'bold 12px Arial'
  ctx.textAlign = 'center'
  const title = pin === squadPin ? pin.title : n > 1 ? '×' + n : ''
  if (title) {
    const w = ctx.measureText(title).width + 8
    ctx.fillRect(x - w / 2, y - 46, w, 18)
    ctx.fillStyle = '#ffd264'
    ctx.fillText(title, x, y - 33)
  }
  ctx.restore()
}
// Keep duplicates distinct even when several camps share one assignment line.
function replaceSquadStart(text, key, id, ordinal, newId, smart) {
  let active = false,
    seen = 0,
    done = false
  const result = text.replace(/^[^\r\n]+/gm, (line) => {
    const header = line.match(/^\s*\[([\w.-]+)\]/)
    if (header) active = header[1].toLowerCase() === key
    const match = active && line.match(/^(\s*)([\w.-]+)\s*=\s*([^;]*?)(\s*(?:;.*)?)$/)
    if (!match || match[2].toLowerCase() !== id) return line
    const camps = match[3].split(/[,\s]+/).filter(Boolean)
    const index = ordinal - seen
    seen += camps.length
    if (index < 0 || index >= camps.length) return line
    done = true
    const nl = text.includes('\r\n') ? '\r\n' : '\n'
    camps.splice(index, 1)
    const rest = camps.length ? match[1] + match[2] + ' = ' + camps.join(', ') + match[4] + nl : ''
    return rest + match[1] + newId + ' = ' + smart + (rest ? '' : match[4])
  })
  check(done, 'Не найдена стартовая запись отряда')
  return result
}
function squadSection(text, id) {
  const headers = [...text.matchAll(/^[ \t]*\[([\w.-]+)\][^\r\n]*/gm)]
  const i = headers.findIndex((h) => h[1].toLowerCase() === id)
  if (i < 0) return
  const start = headers[i].index,
    end = headers[i + 1]?.index ?? text.length
  return { start, end, block: text.slice(start, end) }
}
function patchSquadBlock(block, props) {
  const nl = block.includes('\r\n') ? '\r\n' : '\n'
  for (const [k, v] of Object.entries(props)) {
    const re = new RegExp('^([ \\t]*' + k + '[ \\t]*=[ \\t]*)[^;\\r\\n]*?([ \\t]*(?:;[^\\r\\n]*)?)$', 'im')
    if (re.test(block)) block = block.replace(re, (_, prefix, suffix) => prefix + v + suffix)
    else block = block.replace(/^[^\r\n]+/, (h) => h + nl + k + ' = ' + v)
  }
  return block
}
function squadEditFiles(row, newId, smart, props) {
  const changes = new Map(),
    src = row.source
  const original = squadText(src.path)
  if (newId !== row.id || smart !== row.smart)
    changes.set(src.path, replaceSquadStart(original, src.key, row.id, row.ordinal, newId, smart))
  for (const path of catalog.squadFiles.keys()) {
    if (!path.includes('/squad_descr')) continue
    const text = squadText(path),
      part = squadSection(text, row.id)
    if (!part) continue
    const block = patchSquadBlock(part.block, props)
    if (row.id === newId) changes.set(path, text.slice(0, part.start) + block + text.slice(part.end))
    else {
      const nl = text.includes('\r\n') ? '\r\n' : '\n'
      const copy = block
        .replace(/\[[\w.-]+\]/, '[' + newId + ']')
        .replace(/^[ \t]*#include[^\r\n]*/gim, '')
        .trim()
      changes.set(path, text + nl + copy + nl)
    }
    return changes
  }
  throw Error('Не найдено описание отряда ' + row.id)
}
function sharedSquad(row) {
  const paths = gameId === 'cs' ? squadSources($('location').value).map((s) => s.path) : [simFile]
  let count = 0
  for (const path of new Set(paths))
    for (const rows of startPositions(squadText(path)).values())
      count += rows.filter((r) => r.id === row.id).length
  return (
    count > 1 ||
    (row.cfg.auto_id === 'true' && !row.id.startsWith('compass_')) ||
    /^(simulation_|\w+_sim_squad_)/.test(row.id)
  )
}
function squadWizard(camp, edit = null) {
  const detach = edit && sharedSquad(edit)
  const level = $('location').value,
    camps = squadCamps()
  const d = logicPopup(edit ? 'Изменить отряд · ' + edit.title : 'Создать стартовый отряд')
  d.classList.add('startSquads')
  lv(
    d,
    'p',
    edit
      ? detach
        ? 'Изменится только выбранный отряд. Для него будет создан отдельный ID.'
        : 'Изменится состав выбранного отряда. Его ID и параметры логики сохранятся.'
      : 'Отряд появится в выбранном лагере при начале новой игры. Добавьте участников и соберите проект для записи в папку игры.',
  )
  if (!camps.length || !catalog.squadFiles?.has(squadRoot)) {
    lv(
      d,
      'strong',
      !camps.length ? 'Сначала разместите смарт-террейн на карте.' : 'Не найден configs/misc/squad_descr.ltx',
    )
    return
  }
  const sources = squadSources(level),
    defs = squadDefinitions()
  const pools = new Map()
  for (const id of defs.sections.keys()) {
    const cfg = settingsFor(defs, id),
      f = cfg.faction
    if (!f || !squadIds(cfg).length || !sources.some((s) => !s.faction || s.faction === f)) continue
    if (!pools.has(f)) pools.set(f, new Set())
    for (const cls of squadIds(cfg)) {
      if (!/^[\w.-]+$/.test(cls)) continue
      const npc = settingsFor(catalog, cls)
      if (gameId === 'cs' && npc.custom_data && npc.custom_data !== 'stalker_custom_data.ltx') continue
      pools.get(f).add(cls)
    }
  }
  for (const [f, pool] of pools) if (!pool.size) pools.delete(f)
  if (!pools.size) {
    lv(d, 'strong', 'Нет доступных группировок с составами отрядов.')
    return
  }
  const grid = lv(d, 'div', '', 'squadFields')
  const smart = lvSelect(
    lv(grid, 'label', 'Лагерь'),
    Object.fromEntries(camps.map((it) => [it.name, campLabel(it.v.custom_data) || it.name])),
    camp?.name || camps[0].name,
  )
  const faction = lvSelect(
    lv(grid, 'label', 'Группировка'),
    Object.fromEntries([...pools.keys()].sort().map((f) => [f, squadFaction(f)])),
    pools.has('stalker') ? 'stalker' : pools.keys().next().value,
  )
  const id = lv(lv(grid, 'label', 'ID отряда'), 'input')
  let seq = 1
  do {
    id.value = 'compass_' + level + '_squad_' + seq++
  } while (defs.sections.has(id.value) || catalog.sections.has(id.value))
  if (edit) {
    if (!pools.has(edit.faction)) pools.set(edit.faction, new Set())
    if (![...faction.options].some((o) => o.value === edit.faction))
      faction.add(new Option(edit.group, edit.faction))
    faction.value = edit.faction
    faction.disabled = true
    smart.value = edit.smart
    smart.disabled = !!edit.cfg.spawn_point
    if (!detach) id.value = edit.id
    id.readOnly = true
  }
  const search = lv(lv(grid, 'label', 'Поиск участников'), 'input')
  search.placeholder = 'Имя или секция NPC'
  const chosen = lv(d, 'div', '', 'squadChosen')
  const list = lv(d, 'div', '', 'squadList')
  const note = lv(d, 'p')
  const members = edit ? [...edit.members] : []
  let limits
  if (edit?.random) {
    limits = lv(lv(grid, 'label', 'Число участников от, до'), 'input')
    limits.value = edit.cfg.npc_in_squad || '1, 2'
  }
  const add = lvButton(d, edit ? 'Сохранить изменения' : 'Добавить отряд', () => {
    try {
      const key = id.value.trim().toLowerCase()
      if (!edit || detach) {
        check(
          /^[a-z][a-z0-9_]{0,79}$/.test(key),
          'ID должен начинаться с латинской буквы. Допустимы латиница, цифры и подчёркивания.',
        )
        check(!defs.sections.has(key) && !catalog.sections.has(key), 'Такой ID уже занят')
      }
      const source = sources.find((s) => !s.faction || s.faction === faction.value)
      check(
        /^[\w.-]+$/.test(smart.value) && /^[\w.-]+$/.test(faction.value),
        'Проверьте имя лагеря и группировку',
      )
      let changes
      if (edit) {
        const props = { [edit.random ? 'npc_random' : 'npc']: members.map((m) => m.cls).join(', ') }
        if (limits) {
          const m = limits.value.match(/^\s*(\d+)\s*[,–-]\s*(\d+)\s*$/)
          check(m && +m[1] > 0 && +m[2] >= +m[1], 'Укажите диапазон, например 2, 3')
          props.npc_in_squad = m[1] + ', ' + m[2]
        }
        changes = squadEditFiles(edit, key, smart.value, props)
      } else {
        const root = squadText(squadRoot)
        const nl = root.includes('\r\n') ? '\r\n' : '\n'
        const desc = [
          root,
          '',
          '[' + key + ']' + (gameId === 'cop' ? ':online_offline_group' : ''),
          'faction = ' + faction.value,
          'npc = ' + members.map((m) => m.cls).join(', '),
          '',
        ].join(nl)
        const start = squadInsert(squadText(source.path), source.key, key, smart.value)
        changes = new Map([
          [squadRoot, desc],
          [source.path, start],
        ])
      }
      const previous = []
      for (const [path, text] of changes) {
        const old = project.logicFiles.get(path)
        previous.push([path, old])
        project.logicFiles.set(path, {
          base: catalog.squadFiles.get(path),
          text,
          squads: [
            ...(old?.squads || []).filter((g) => g.id !== key),
            { smart: smart.value, level, id: key },
          ],
        })
      }
      pushChange({ squadFiles: previous, label: edit ? 'Изменение отряда' : 'Создание отряда' })
      d.close()
      squadOpen = true
      squadHidden = false
      for (const m of members) squadOff.delete(squadSpecies(m))
      $('find').value = ''
      categories()
      count()
    } catch (err) {
      note.textContent = err.message
    }
  })
  add.className = 'primary'
  function selection() {
    chosen.replaceChildren()
    note.textContent = members.length
      ? (edit?.random ? 'Вариантов для случайного выбора · ' : 'Участников · ') +
        members.length +
        '   —   Нажмите на имя, чтобы убрать.'
      : 'Выберите участников. Повторное нажатие добавит ещё одного NPC этой секции.'
    add.disabled = !members.length
    members.forEach((item, i) => {
      const b = lvButton(chosen, item.title + ' ×', () => {
        members.splice(i, 1)
        selection()
      })
      b.title = item.cls
      b.prepend(squadIcon(item))
    })
  }
  function show() {
    list.replaceChildren()
    for (const cls of [...pools.get(faction.value)].sort(
      (a, b) =>
        Number(b.startsWith('sim_default_')) - Number(a.startsWith('sim_default_')) || a.localeCompare(b),
    )) {
      const item = squadMember(cls, faction.value)
      if (!(item.title + ' ' + cls).toLowerCase().includes(search.value.toLowerCase())) continue
      const b = lvButton(list, '', () => {
        if (item.unique && members.some((m) => m.cls === cls)) {
          note.textContent = 'Этот сюжетный NPC уже выбран.'
          return
        }
        members.push(item)
        selection()
        if (item.unique)
          note.textContent = 'У NPC есть сюжетный ID. Убедитесь, что игра не создаёт его в другом отряде.'
      })
      b.append(squadIcon(item))
      lv(b, 'strong', item.title)
      lv(b, 'small', cls)
    }
  }
  faction.onchange = () => {
    members.length = 0
    search.value = ''
    selection()
    show()
  }
  search.oninput = show
  selection()
  show()
}
function checkSquadCamps() {
  const known = new Map(),
    removed = new Map()
  for (const [file, rows] of project.groups) {
    const level = file.slice(6, -4)
    for (const r of rows) {
      if (r.cls !== 'smart_terrain') continue
      const name = values(r).name
      if (!project.deleted.has(r.id) && !project.removedLevels.has(level)) known.set(name, level)
      if (!r.template && (project.deleted.has(r.id) || name !== r.name)) removed.set(r.name, level)
    }
  }
  for (const [name, level] of removed) {
    if (known.get(name) === level) continue
    for (const source of squadSources(level)) {
      const linked = startingRows(squadText(source.path), source.key).find(
        (row) => row.smart === name.toLowerCase(),
      )
      check(
        !linked,
        'Лагерь ' + name + ' нужен отряду ' + linked?.id + '. Верните лагерь или его исходное имя.',
      )
    }
  }
  for (const group of project.logicFiles.get(squadRoot)?.squads || [])
    check(
      known.get(group.smart) === group.level,
      'У отряда ' + group.id + ' отсутствует лагерь ' + group.smart,
    )
}

function selectSquadAt(x, y) {
  const hit = activeSquadSpots().findLast(({ pin }) =>
    Math.abs(px(pin.xyz[0]) - x) <= 12 && Math.abs(py(pin.xyz[2]) - y - 15) <= 12,
  )?.pin
  if (!hit) return false
  selectSquad(hit)
  return true
}
function selectSquad(pin) {
  selected = bulkSelection = null
  squadPin = pin
  markSelected()
  draw()
}
function inspectSquad() {
  const matches = activeSquadSpots().find(spot => spot.pin === squadPin)?.rows
  if (!matches) return
  const title = 'Отряды в точке появления'
  const d = logicPopup(title)
  d.classList.add('startSquads')
  lv(d, 'p', 'Состав на начало игры. Позже отряды могут перемещаться.')
  const list = lv(d, 'div', '', 'squadRoster')
  for (const row of matches) {
    const card = lv(list, 'section')
    const head = lv(card, 'div', '', 'squadCardHead')
    const names = [...new Set(row.members.map(squadSpecies))]
    const caption =
      row.members.length > 1 && row.faction?.startsWith('monster')
        ? names.join(' и ') + ' · ' + row.title.split(' · ').at(-1)
        : row.title
    lv(head, 'strong', caption)
    lvButton(head, 'Изменить', () => {
      d.close()
      squadWizard(null, row)
    }).disabled = !row.members.length
    lv(card, 'small', row.smart + ' · ' + row.id + ' · №' + (row.ordinal + 1))
    if (row.random) lv(card, 'small', 'Игра случайно выберет участников из списка')
    const counts = new Map()
    for (const m of row.members) counts.set(m.cls, (counts.get(m.cls) || 0) + 1)
    for (const member of row.members) {
      const n = counts.get(member.cls)
      if (!n) continue
      counts.delete(member.cls)
      const line = lv(card, 'div')
      line.append(squadIcon(member))
      lv(line, 'span', member.title + (n > 1 ? ' ×' + n : ''))
      lv(line, 'small', member.cls)
    }
  }
  return true
}
