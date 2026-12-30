// Keep repeated squad IDs: each line creates a separate group in sim_board.
function startPositions(text) {
  const levels = new Map()
  let level
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split(';')[0].trim().toLowerCase()
    if (line.startsWith('[')) level = line.match(/^\[start_position_([\w.-]+)\]/)?.[1]
    if (!level) continue
    const match = line.match(/^([\w.-]+)\s*=\s*(.+)$/)
    if (!match) continue
    if (!levels.has(level)) levels.set(level, [])
    for (const smart of match[2].split(/[,\s]+/).filter(Boolean))
      levels.get(level).push({ id: match[1], smart })
  }
  return levels
}

function squadMemberName(cat, id) {
  const profile = settingsFor(cat, id).character_profile?.toLowerCase() || id
  const person = cat.portraits.get(cat.profiles.get(profile)?.ref || profile) || cat.portraits.get(id)
  const name = cat.strings.get(person?.name?.toLowerCase()) || person?.name
  return name && !name.includes('GENERATE_NAME') ? name : id
}

let squadPin
function squadMenu(container) {
  const level = $('location').value
  const rows = catalog.startPositions?.get(level) || []
  const b = lvButton(container, 'Стартовые отряды' + (rows.length ? ' · ' + rows.length : ''), () => {
    const dialog = logicPopup('Стартовые отряды · ' + levelLabel(catalog, level))
    dialog.classList.add('startSquads')
    lv(
      dialog,
      'p',
      'Игра создаёт эти отряды при старте. Указана точка появления по маршруту или центр лагеря. Состав и положение в сохранении могут отличаться.',
    )
    const search = lv(dialog, 'input')
    search.placeholder = 'Имя, отряд или лагерь'
    const list = lv(dialog, 'div', '', 'squadList')
    const camps = new Map(items.filter((it) => it.kind === 6).map((it) => [it.name.toLowerCase(), it]))
    const paths = new Map(entries('way').map((r) => [r.name.toLowerCase(), r]))
    const cards = []
    for (const { id, smart } of rows) {
      const cfg = settingsFor(catalog, id)
      const ids = (cfg.npc || cfg.npc_random || '')
        .toLowerCase()
        .split(/[,\s]+/)
        .filter(Boolean)
      const names = [...new Set(ids.map((key) => squadMemberName(catalog, key)))]
      const route = paths.get(cfg.spawn_point?.toLowerCase())
      const point = route && values(route)['p0:position']
      const xyz = point ? nums(point) : camps.get(smart)?.xyz
      const title = cfg.npc_random
        ? 'Случайный состав · ' + (cfg.npc_in_squad || '').replace(/,\s*/, '–')
        : names.join(', ') || id
      const card = lvButton(list, '', () => {
        dialog.close()
        squadPin = { level, project, xyz, title: names.length === 1 && !cfg.npc_random ? names[0] : id }
        cx = xyz[0]
        cz = xyz[2]
        scale = Math.max(4, scale)
        draw()
        $('flight').dispatchEvent(new CustomEvent('squadFocus', { detail: xyz }))
      })
      card.disabled = !xyz || xyz.length !== 3 || !xyz.every(Number.isFinite)
      lv(card, 'strong', title)
      if (cfg.npc_random) lv(card, 'span', names.join(', '))
      lv(card, 'small', id + ' · ' + (point ? 'Маршрут · ' + cfg.spawn_point : 'Лагерь · ' + smart))
      cards.push([card, [card.textContent, smart, ...ids].join(' ').toLowerCase()])
    }
    search.oninput = () => {
      for (const [card, text] of cards) card.hidden = !text.includes(search.value.trim().toLowerCase())
    }
    search.focus()
  })
  b.className = 'squadButton'
  b.disabled = !features.startSquads || !rows.length
  b.title = !features.startSquads
    ? 'Списки start_position из simulation.ltx используются в ЗП'
    : rows.length
      ? 'Персонажи и мутанты, которых создаёт игра'
      : 'В simulation.ltx нет стартовых отрядов для этой локации'
}

function drawSquadPin() {
  if (!squadPin || squadPin.project !== project || squadPin.level !== $('location').value) return
  const { xyz, title } = squadPin
  const x = px(xyz[0]),
    y = py(xyz[2])
  ctx.save()
  ctx.strokeStyle = '#ffd264'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(x, y, 14, 0, Math.PI * 2)
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 13px Arial'
  const w = ctx.measureText(title).width + 16
  ctx.fillStyle = '#131917ef'
  ctx.fillRect(x - w / 2, y - 42, w, 22)
  ctx.fillStyle = '#ffd264'
  ctx.fillText(title, x, y - 26)
  ctx.restore()
}
