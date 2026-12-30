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
  if (item.sprite?.id === 'ui_npc_u_actor') item.sprite = null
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
    for (const { id, smart } of startingRows(squadText(source.path), source.key)) {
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
  head.title = 'Игра создаёт эти отряды при начале новой игры. Нажмите на имя, чтобы найти место появления.'
  const controls = []
  function sync() {
    const q = $('find').value.trim().toLowerCase()
    for (const pin of squadPins) {
      pin.box.checked = !squadHidden && !squadOff.has(pin.key)
      pin.line.hidden = !pin.search.includes(q)
    }
    const n = controls.filter((b) => b.checked).length
    box.checked = !!n && n === controls.length
    box.indeterminate = n > 0 && !box.checked
    squadPin = null
    scheduleDraw()
  }
  box.onchange = () => {
    squadHidden = !box.checked
    squadOff.clear()
    sync()
  }
  lvButton(list, '+ Создать отряд', () => squadWizard()).disabled = !squadCamps().length
  const repeated = new Map()
  for (const row of rows) {
    const prev = repeated.get(row.key)
    if (prev) {
      prev.total++
      prev.count.textContent = '×' + prev.total
      continue
    }
    repeated.set(row.key, row)
    const line = (row.line = lv(list, 'div', '', 'squadLine'))
    line.title = row.hint
    const b = (row.box = lv(line, 'input'))
    b.type = 'checkbox'
    controls.push(b)
    b.onchange = () => {
      if (squadHidden) {
        for (const p of squadPins) squadOff.add(p.key)
        squadHidden = false
      }
      if (b.checked) squadOff.delete(row.key)
      else squadOff.add(row.key)
      sync()
    }
    const focus = lvButton(line, '', () => {
      squadHidden = false
      squadOff.delete(row.key)
      sync()
      squadPin = row
      cx = row.xyz[0]
      cz = row.xyz[2]
      scale = Math.max(4, scale)
      draw()
      $('flight').dispatchEvent(new CustomEvent('squadFocus', { detail: row.xyz }))
    })
    focus.disabled = !row.xyz?.every(Number.isFinite) || row.xyz.length !== 3
    row.icon = squadIcon(row.members[0])
    focus.append(row.icon)
    const name = lv(focus, 'span', row.title)
    if (row.members.length === 1 && row.title !== row.group) lv(name, 'small', row.group)
    if (row.members.length > 1)
      lv(
        name,
        'small',
        (row.random ? 'Случайно · ' : '') + [...new Set(row.members.map((m) => m.title))].join(', '),
      )
    row.count = lv(focus, 'small')
    row.total = 1
    squadPins.push(row)
  }
  sync()
}
function drawSquadPin() {
  const spots = new Map()
  for (const pin of squadPins) {
    if (pin.line.hidden || !pin.box.checked || !pin.xyz) continue
    const k = pin.xyz.join(',')
    const spot = spots.get(k) || { pin, n: 0 }
    spot.n += pin.total
    if (pin === squadPin) spot.pin = pin
    spots.set(k, spot)
  }
  ctx.save()
  for (const { pin, n } of spots.values()) {
    const x = px(pin.xyz[0]),
      y = py(pin.xyz[2])
    ctx.fillStyle = '#171d19'
    ctx.fillRect(x - 12, y - 27, 24, 24)
    ctx.strokeStyle = pin === squadPin ? '#ffd264' : '#7fcbdb'
    ctx.strokeRect(x - 12, y - 27, 24, 24)
    ctx.drawImage(pin.icon, x - 10, y - 25, 20, 20)
    ctx.font = 'bold 12px Arial'
    ctx.textAlign = 'center'
    const title = pin === squadPin ? pin.title : n > 1 ? '×' + n : ''
    if (title) {
      const w = ctx.measureText(title).width + 8
      ctx.fillRect(x - w / 2, y - 46, w, 18)
      ctx.fillStyle = '#ffd264'
      ctx.fillText(title, x, y - 33)
    }
  }
  ctx.restore()
}
function squadWizard(camp) {
  const level = $('location').value,
    camps = squadCamps()
  const d = logicPopup('Создать стартовый отряд')
  d.classList.add('startSquads')
  lv(
    d,
    'p',
    'Отряд появится в выбранном лагере при начале новой игры. Добавьте участников и соберите проект для записи в папку игры.',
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
  const search = lv(lv(grid, 'label', 'Поиск участников'), 'input')
  search.placeholder = 'Имя или секция NPC'
  const chosen = lv(d, 'div', '', 'squadChosen')
  const list = lv(d, 'div', '', 'squadList')
  const note = lv(d, 'p')
  const members = []
  const add = lvButton(d, 'Добавить отряд', () => {
    try {
      const key = id.value.trim().toLowerCase()
      check(
        /^[a-z][a-z0-9_]{0,79}$/.test(key),
        'ID должен начинаться с латинской буквы. Допустимы латиница, цифры и подчёркивания.',
      )
      check(!defs.sections.has(key) && !catalog.sections.has(key), 'Такой ID уже занят')
      const source = sources.find((s) => !s.faction || s.faction === faction.value)
      check(
        /^[\w.-]+$/.test(smart.value) && /^[\w.-]+$/.test(faction.value),
        'Проверьте имя лагеря и группировку',
      )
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
      const previous = []
      for (const [path, text] of [
        [squadRoot, desc],
        [source.path, start],
      ]) {
        const old = project.logicFiles.get(path)
        previous.push([path, old])
        project.logicFiles.set(path, {
          base: catalog.squadFiles.get(path),
          text,
          squads: [...(old?.squads || []), { smart: smart.value, level, id: key }],
        })
      }
      pushChange({ squadFiles: previous, label: 'Создание отряда' })
      d.close()
      squadOpen = true
      squadHidden = false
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
      ? 'Участников · ' + members.length + '   —   Нажмите на имя, чтобы убрать.'
      : 'Выберите участников. Повторное нажатие добавит ещё одного NPC этой секции.'
    add.disabled = !members.length
    members.forEach((item, i) => {
      const b = lvButton(chosen, item.title + ' ×', () => {
        members.splice(i, 1)
        selection()
      })
      b.title = item.cls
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

function showSquadsAt(x, y) {
  const hit = squadPins.find(
    (p) =>
      p.box.checked &&
      !p.line.hidden &&
      p.xyz &&
      Math.abs(px(p.xyz[0]) - x) <= 12 &&
      Math.abs(py(p.xyz[2]) - y - 15) <= 12,
  )
  if (!hit) return false
  const matches = squadPins.filter(
    (p) => p.xyz?.join(',') === hit.xyz.join(',') && p.box.checked && !p.line.hidden,
  )
  const d = logicPopup('Отряды в точке появления')
  d.classList.add('startSquads')
  lv(d, 'p', 'Состав на начало игры. Позже отряды могут перемещаться.')
  const list = lv(d, 'div', '', 'squadRoster')
  for (const row of matches) {
    const card = lv(list, 'section')
    lv(card, 'strong', row.title + (row.total > 1 ? ' ×' + row.total : ''))
    if (row.random) lv(card, 'small', 'Игра случайно выберет участников из списка')
    for (const member of row.members) {
      const line = lv(card, 'div')
      line.append(squadIcon(member))
      lv(line, 'span', member.title)
      lv(line, 'small', member.cls)
    }
  }
  return true
}
