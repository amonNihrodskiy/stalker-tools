// SoC schemes depend on the object's binder. Keep arbitrary LTX available separately.
function localOptions(it) {
  const options = boundOptions(it)
  if (it.kind !== 1) options.proximity = 'Зона взаимодействия рядом с объектом'
  return options
}
function boundOptions(it) {
  const cls = it.r.cls
  if (it.kind === 1)
    return {
      on_actor_inside: 'Вход в зону',
      on_actor_outside: 'Выход из зоны',
      stash: 'Тайник в центре зоны · действие по F',
      on_timer: 'Таймер',
      teleport: 'Телепортация',
      sr_no_weapon: 'Убрать оружие',
      sr_tip: 'Показать новость',
      sr_sound: 'Проиграть звук',
      sr_light: 'Фонари сталкеров',
      sr_mapspot: 'Метка на карте',
    }
  if (cls === 'inventory_box') return { stash: 'Содержимое тайника' }
  if (cls === 'm_car') return { ph_car: 'Доступ к управлению' }
  if (cls === 'helicopter') return { heli_move: 'Полёт по маршруту' }
  if (/^physic_/.test(cls) || it.kind === 3) {
    const control = { ph_code: 'Кодовая панель', button: 'Кнопка' }
    const door = { door: 'Дверь по инфопорции', manualDoor: 'Дверь с ручным открытием' }
    return {
      ...(/codedoor_key|panel|button/i.test(it.v.visual_name || it.name)
        ? { ...control, ...door }
        : { ...door, ...control }),
      ph_sound: 'Звук объекта',
      ph_oscillate: 'Раскачивание за кость',
      ...(cls === 'physic_destroyable_object' ? { ph_on_death: 'При разрушении' } : {}),
    }
  }
  return {}
}
function localScenario(it, mode, a) {
  const options = localOptions(it)
  check(Object.hasOwn(options, mode), 'Эта схема недоступна для типа ' + it.r.cls)
  const ident = (v) => {
    check(/^[a-zA-Z_][\w]*$/.test(v || ''), 'Укажите идентификатор латиницей без пробелов')
    return v
  }
  const number = (v) => {
    check(Number.isFinite(+v) && +v > 0, 'Укажите положительное число')
    return +v
  }
  const section = (name, body) =>
    '[logic]\nactive = ' + name + '\n\n[' + name + ']' + (body ? '\n' + body : '')
  const plan = { paths: [], logic: '', ltx: '' }
  if (mode === 'proximity') {
    check(
      Number.isFinite(+a.radius) && a.radius >= 0.1 && a.radius <= 500,
      'Допустимый радиус от 0,1 до 500 м',
    )
    check(['on_actor_inside', 'on_actor_outside'].includes(a.event), 'Укажите событие зоны')
    const zone = localScenario({ kind: 1, r: { cls: 'space_restrictor' } }, a.event, a)
    zone.extra = { kind: 'restrictor', cls: 'space_restrictor', shape: 'sphere' }
    zone.radius = +a.radius
    return zone
  }
  if (mode === 'stash') {
    const rows = a.loot
      .trim()
      .split(/\r?\n/)
      .filter((s) => s.trim())
    const used = new Set()
    for (const line of rows) {
      const m = line.trim().match(/^([\w.-]+)(?:\s*=\s*([1-9]\d{0,2}))?$/)
      check(m && !used.has(m[1]), 'Укажите уникальные секции, например medkit = 2')
      used.add(m[1])
    }
    plan.stash = rows.length ? '[spawn]\n' + rows.join('\n') : ''
    if (it.r.cls !== 'inventory_box') {
      check(/^[\w\\/-]+$/.test(a.visual), 'Проверьте модель тайника')
      plan.extra = { cls: 'inventory_box', kind: 'box', visual: a.visual }
    }
    return plan
  }
  if (mode === 'manualDoor') plan.logic = section('ph_door', 'locked = false\nclosed = true')
  else if (mode === 'sr_no_weapon') plan.logic = section(mode, '')
  else if (mode === 'sr_light') plan.logic = section(mode, 'light_on = ' + a.enabled)
  else if (mode === 'sr_tip')
    plan.logic = section(mode, 'name = ' + ident(a.resource) + '\ntype = tips\nsingle = true')
  else if (mode === 'sr_mapspot')
    plan.logic = section(mode, 'location = ' + ident(a.icon) + '\nhint = ' + ident(a.resource))
  else if (mode === 'sr_sound') {
    check(/^[\w\\/-]+$/.test(a.resource), 'Укажите путь к звуку без расширения')
    plan.logic = section(mode, 'snd = ' + a.resource + '\nplay_at_actor = true\nrnd = 100')
  } else if (mode === 'ph_sound')
    plan.logic = section(mode, 'snd = ' + ident(a.resource) + '\nlooped = ' + a.enabled)
  else if (mode === 'ph_car')
    plan.logic = section(mode, 'usable = ' + (a.flag ? '{+' + ident(a.flag) + '} true, false' : a.enabled))
  else if (mode === 'ph_oscillate')
    plan.logic = section(
      mode,
      'joint = ' + ident(a.resource) + '\nforce = ' + number(a.force) + '\nperiod = ' + number(a.period),
    )
  else if (mode === 'heli_move') plan.logic = section(mode, 'path_move = ' + ident(a.resource))
  else if (mode === 'door')
    plan.logic = logicPlan({ roles: [], name: 'object', mode, flag: ident(a.flag) }).logic
  else {
    const linked = ['open', 'unlock'].includes(a.action)
    const flag = linked ? ident(a.link) : ident(a.flag)
    const effect = '%' + (a.action === 'remove' ? '-' : '+') + flag + '%'
    if (linked) {
      plan.target = a.target
      plan.door = section(
        'ph_door',
        'locked = true\nclosed = true\non_info = {+' +
          flag +
          '} ph_door@access\n\n[ph_door@access]\nlocked = false\nclosed = ' +
          (a.action === 'unlock'),
      )
    }
    if (mode === 'ph_code') {
      check(/^\d{1,8}$/.test(a.code), 'Код должен содержать от 1 до 8 цифр')
      plan.logic = section(mode, 'code = ' + a.code + '\non_code = ' + effect)
    } else if (mode === 'button')
      plan.logic = section(
        'ph_button',
        'anim = ' +
          ident(a.anim) +
          (a.tip ? '\ntooltip = ' + ident(a.tip) : '') +
          '\non_press = nil ' +
          effect,
      )
    else if (mode === 'ph_on_death') plan.logic = section(mode, 'on_info = ' + effect)
    else if (mode === 'on_actor_outside')
      plan.logic = section(
        'sr_idle',
        'on_actor_inside = sr_idle@inside\n\n[sr_idle@inside]\non_actor_outside = nil ' + effect,
      )
    else {
      if (mode === 'on_timer')
        check(Number.isInteger(+a.delay) && a.delay > 0, 'Укажите задержку в миллисекундах')
      check(['on_actor_inside', 'on_timer'].includes(mode), 'Неизвестное событие')
      plan.logic = section(
        'sr_idle',
        mode + ' = ' + (mode === 'on_timer' ? a.delay + ' | ' : '') + 'nil ' + effect,
      )
    }
  }
  return plan
}

// Discover links from the actual drafts so undo and session recovery need no separate registry.
function localLinks(proj, edits) {
  const ids = new Set()
  for (const [r, text] of edits) {
    if (!r.packet || proj.deleted.has(r.id) || proj.removedLevels.has(r.file.slice(6, -4))) continue
    for (const m of text.matchAll(/\+(cp_link_[a-f0-9]{24})\b/g)) ids.add(m[1])
  }
  if (!ids.size) return ids
  const counts = new Map()
  for (const [file, rows] of proj.groups) {
    if (!file.startsWith('alife_') || proj.removedLevels.has(file.slice(6, -4))) continue
    for (const r of rows) {
      if (proj.deleted.has(r.id)) continue
      const data = edits.get(r) ?? r.fields.get('custom_data')?.value ?? ''
      for (const [, side, id] of data.matchAll(/([%{])\+(cp_link_[a-f0-9]{24})\b/g)) {
        if (!ids.has(id)) continue
        const c = counts.get(id) || { file, '%': 0, '{': 0 }
        check(c.file === file, 'Панель и дверь должны быть на одной локации')
        c[side]++
        counts.set(id, c)
      }
    }
  }
  for (const c of counts.values())
    check(
      c['%'] === 1 && c['{'] === 1,
      'Проверьте связь события с дверью. Один из объектов удалён или его логика изменена.',
    )
  return ids
}
function addLinkInfo(xml, ids) {
  const end = xml.lastIndexOf('</game_information_portions>')
  check(end >= 0, 'Отсутствует закрывающий тег game_information_portions')
  const known = new Set(
    [...xml.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<info_portion\s+id\s*=\s*["']([^"']+)["']/g)].map(
      (m) => m[1],
    ),
  )
  const lines = [...ids]
    .filter((id) => !known.has(id))
    .map((id) => '\t<info_portion id="' + id + '"></info_portion>\n')
    .join('')
  return xml.slice(0, end) + lines + xml.slice(end)
}
async function stageLocalLinks(dir, ids, before, writes) {
  if (!ids.size) return
  const sys = await LevelImport.existing(dir, 'config/system.ltx')
  const list = sys
    ? decodeConfig(await LevelImport.bytes(sys))
        .match(/^\s*\[info_portions\][^[]*?^\s*files\s*=\s*([^;\r\n]+)/im)?.[1]
        ?.split(',')
        .map((s) =>
          s
            .trim()
            .toLowerCase()
            .replace(/\.xml$/, ''),
        )
    : ['info_portions', 'info_l01escape']
  for (const key of ['info_portions', 'info_l01escape', ...(list || [])]) {
    if (!list?.includes(key) || !/^\w+$/.test(key)) continue
    const path = 'config/gameplay/' + key + '.xml'
    const f = await LevelImport.existing(dir, path)
    if (!f) continue
    const raw = await LevelImport.bytes(f),
      xml = decodeConfig(raw)
    if (!xml.includes('</game_information_portions>')) continue
    const next = addLinkInfo(xml, ids)
    if (next !== xml) {
      before.set(path, raw)
      writes.set(path, LevelImport.encodeLike(raw, next))
    }
    return
  }
  throw new Error('Для связи с дверью требуется распакованный XML из [info_portions] в config/gameplay')
}
