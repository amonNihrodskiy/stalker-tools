function lv(parent, tag, text = '', cls = '') {
  const n = document.createElement(tag)
  n.textContent = text
  n.className = cls
  parent.append(n)
  return n
}
function lvButton(parent, text, fn) {
  const b = lv(parent, 'button', text)
  b.type = 'button'
  b.onclick = fn
  return b
}
function lvSelect(parent, opts, val, fn) {
  const s = lv(parent, 'select')
  for (const [k, label] of Object.entries(opts)) s.add(new Option(label, k))
  if (!Object.hasOwn(opts, val)) s.add(new Option(val, val))
  s.value = val
  s.onchange = () => fn(s.value)
  return s
}
function logicPopup(title) {
  const d = lv(document.body, 'dialog', '', 'lvPopup'),
    h = lv(d, 'div', '', 'lvBar')
  lv(h, 'strong', title)
  lvButton(h, 'Закрыть ×', () => d.close())
  d.onclose = () => d.remove()
  d.showModal()
  return d
}
async function pickInfo(value, done) {
  const d = logicPopup('Инфопорции игры')
  const search = lv(d, 'input')
  search.type = 'search'
  search.placeholder = 'Название или файл…'
  search.autofocus = true
  search.focus()
  const note = lv(d, 'small', 'Чтение config/gameplay…'),
    list = lv(d, 'div', '', 'lvInfo')
  try {
    const { ids, missing } = await logicInfos()
    if (!d.open) return
    const entries = [...ids].sort(([a], [b]) => a.localeCompare(b))
    function draw() {
      const q = search.value.trim().toLowerCase()
      const matches = entries.filter(([id, file]) => (id + ' ' + file).toLowerCase().includes(q))
      note.textContent =
        'Найдено ' +
        matches.length +
        ' из ' +
        ids.size +
        (missing.length ? ' · Недоступно файлов ' + missing.length : '') +
        (!ids.size ? ' · Проверьте config/gameplay' : '')
      note.title = missing.join('\n')
      list.replaceChildren()
      let count = 0
      function more() {
        for (const [id, file] of matches.slice(count, count + 100)) {
          const b = lvButton(list, id, () => {
            done(id)
            d.close()
          })
          lv(b, 'small', file)
          b.setAttribute('aria-pressed', id === value)
        }
        count += 100
        if (count < matches.length) {
          const b = lvButton(list, 'Показать ещё', () => {
            b.remove()
            more()
          })
        }
      }
      more()
    }
    search.oninput = draw
    draw()
  } catch (e) {
    note.textContent = e.message
  }
}
function infoControl(field) {
  const wrap = document.createElement('div')
  wrap.className = 'lvBar'
  field.replaceWith(wrap)
  wrap.append(field)
  lvButton(wrap, 'Выбрать…', () =>
    pickInfo(field.value, (v) => {
      field.value = v
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }),
  )
}
function levelDoors(it) {
  return entries('alife')
    .filter((r) => r !== it.r && /^physic_/.test(r.cls))
    .map((r) => ({ r, v: values(r) }))
    .filter(
      ({ v }) =>
        !/(codedoor_key|button|panel|keylock)/i.test(v.visual_name + ' ' + v.name) &&
        (isDoor(v.visual_name) || isDoor(v.name) || /\[ph_door/i.test(v.custom_data)),
    )
    .map((o) => {
      const xyz = nums(o.v.position)
      return { ...o, xyz, distance: Math.hypot(...xyz.map((v, i) => v - it.xyz[i])) }
    })
    .sort((a, b) => a.distance - b.distance)
}
async function pickDoor(it, doors, id, done) {
  const d = logicPopup('Двери · ' + $('location').selectedOptions[0].text)
  d.classList.add('lvDoors')
  const grid = lv(d, 'div', '', 'lvDoorGrid'),
    side = lv(grid, 'div'),
    search = lv(side, 'input'),
    list = lv(side, 'div', '', 'lvInfo')
  search.placeholder = 'Имя, модель или ID'
  const stage = lv(grid, 'div'),
    canvas = lv(stage, 'canvas'),
    ctx = canvas.getContext('2d')
  const card = lv(stage, 'div', '', 'lvBar'),
    preview = lv(card, 'div', '', 'lvThumb'),
    desc = lv(card, 'div')
  const bar = lv(d, 'div', '', 'lvBar')
  lv(bar, 'small', 'Панель — жёлтая · Выбранная дверь — зелёная · Колесо меняет масштаб')
  let choice = doors.find((o) => String(o.r.id) === String(id)) || doors[0],
    bg,
    zoom,
    x,
    z,
    drag
  const level = $('location').value,
    config = levelMap(catalog, level)
  const X = (v) => canvas.width / 2 + (v - x) * zoom,
    Y = (v) => canvas.height / 2 - (v - z) * zoom
  function draw() {
    canvas.width = canvas.clientWidth
    canvas.height = canvas.clientHeight
    if (bg?.image) {
      const [a, b, c, e] = bg.rect
      ctx.drawImage(bg.image, X(a), Y(e), (c - a) * zoom, (e - b) * zoom)
    }
    const stride = 10 ** Math.ceil(Math.log10(32 / zoom)),
      step = stride * zoom
    ctx.strokeStyle = bg?.image ? '#ffffff18' : '#a4c8bd25'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let u = X(0) % step; u < canvas.width; u += step) {
      ctx.moveTo(u, 0)
      ctx.lineTo(u, canvas.height)
    }
    for (let v = Y(0) % step; v < canvas.height; v += step) {
      ctx.moveTo(0, v)
      ctx.lineTo(canvas.width, v)
    }
    ctx.stroke()
    ctx.font = '12px sans-serif'
    ctx.fillStyle = '#fff'
    ctx.fillText((bg?.image ? '' : 'Схема · ') + 'Сетка ' + stride + ' м', 12, 20)
    function mark(o, color, label) {
      const u = X(o.xyz[0]),
        v = Y(o.xyz[2])
      ctx.beginPath()
      ctx.arc(u, v, 7, 0, Math.PI * 2)
      ctx.fillStyle = color
      ctx.fill()
      ctx.strokeStyle = '#111'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.font = 'bold 13px sans-serif'
      const top = o === it ? v + 22 : v - 10
      ctx.strokeText(label, u + 9, top)
      ctx.fillText(label, u + 9, top)
    }
    ctx.beginPath()
    ctx.moveTo(X(it.xyz[0]), Y(it.xyz[2]))
    ctx.lineTo(X(choice.xyz[0]), Y(choice.xyz[2]))
    ctx.strokeStyle = '#ffc558'
    ctx.stroke()
    for (const o of doors) if (o !== choice) mark(o, '#9bddff', zoom > 6 ? '#' + o.r.id : '')
    mark(it, '#ffc247', it.name)
    mark(choice, '#92ff79', 'Дверь #' + choice.r.id)
    ctx.beginPath()
    ctx.arc(X(it.xyz[0]), Y(it.xyz[2]), 10, 0, 2 * Math.PI)
    ctx.strokeStyle = '#ffc247'
    ctx.stroke()
  }
  function select(o) {
    choice = o
    x = (o.xyz[0] + it.xyz[0]) / 2
    z = (o.xyz[2] + it.xyz[2]) / 2
    zoom = Math.max(
      0.05,
      Math.min(
        40,
        (canvas.clientWidth - 90) / (Math.abs(o.xyz[0] - it.xyz[0]) + 1),
        (canvas.clientHeight - 60) / (Math.abs(o.xyz[2] - it.xyz[2]) + 1),
      ),
    )
    desc.replaceChildren()
    lv(desc, 'strong', o.v.name + ' · #' + o.r.id)
    lv(desc, 'div', o.distance.toFixed(1) + ' м · Перепад высоты ' + (o.xyz[1] - it.xyz[1]).toFixed(2) + ' м')
    lv(desc, 'small', o.v.visual_name)
    lv(desc, 'small', o.xyz.map((n, i) => 'XYZ'[i] + ' ' + n.toFixed(2)).join('  '))
    preview.textContent = 'Нет модели'
    meshPreview(o.v.visual_name, catalog)
      .then((img) => {
        if (img && choice === o) preview.replaceChildren(img)
      })
      .catch(() => {})
    for (const b of list.children) b.setAttribute('aria-pressed', b.value === String(o.r.id))
    draw()
  }
  function filter() {
    list.replaceChildren()
    for (const o of doors)
      if (
        (o.v.name + ' ' + o.r.id + ' ' + o.v.visual_name).toLowerCase().includes(search.value.toLowerCase())
      ) {
        const b = lvButton(list, o.v.name, () => select(o))
        b.value = o.r.id
        lv(b, 'small', '#' + o.r.id + ' · ' + o.distance.toFixed(1) + ' м · Y ' + o.xyz[1].toFixed(1))
        b.setAttribute('aria-pressed', choice === o)
      }
  }
  search.oninput = filter
  canvas.onwheel = (e) => {
    e.preventDefault()
    const old = zoom
    zoom = Math.min(240, Math.max(0.05, zoom * Math.exp(-e.deltaY * 0.002)))
    x += (e.offsetX - canvas.width / 2) * (1 / old - 1 / zoom)
    z -= (e.offsetY - canvas.height / 2) * (1 / old - 1 / zoom)
    draw()
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    drag = { x, z, u: e.offsetX, v: e.offsetY }
  }
  canvas.onpointermove = (e) => {
    if (drag) {
      x = drag.x - (e.offsetX - drag.u) / zoom
      z = drag.z + (e.offsetY - drag.v) / zoom
      draw()
    }
  }
  canvas.onpointerup = (e) => {
    const start = drag
    drag = null
    if (!start || Math.hypot(start.u - e.offsetX, start.v - e.offsetY) > 4) return
    const dist = (o) => Math.hypot(X(o.xyz[0]) - e.offsetX, Y(o.xyz[2]) - e.offsetY)
    const o = doors.filter((o) => dist(o) < 14).sort((a, b) => dist(a) - dist(b))[0]
    if (o) {
      select(o)
      list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
    }
  }
  lvButton(bar, 'Выбрать дверь', () => {
    done(choice)
    d.close()
  })
  filter()
  select(choice)
  bg =
    graphical && imageMap
      ? { image: imageMap, rect: terrainRect || bounds }
      : await terrainFor(prepareLevel(level), config?.rect, config?.texture, level, bounds).catch(() => null)
  if (d.open) draw()
}
const lvNames = {
  logic: 'Поведение',
  smart_terrain: 'Лагерь',
  smart_terrains: 'Принадлежность к лагерю',
  spawner: 'Условия появления',
  walker: 'Маршрут',
  kamp: 'Костёр',
  camper: 'Пост',
  remark: 'Действие',
  patrol: 'Патруль',
  sleeper: 'Сон',
  ph_code: 'Кодовый замок',
  ph_door: 'Дверь',
  ph_button: 'Кнопка',
  sr_idle: 'Ожидание',
  sr_teleport: 'Телепорт',
  active: 'Начальное состояние',
  code: 'Код доступа',
  locked: 'Заперта',
  closed: 'Закрыта',
  path_walk: 'Путь движения',
  path_look: 'Направление взгляда',
  path_main: 'Основной маршрут',
  center_point: 'Центр костра',
  type: 'Тип',
  capacity: 'Вместимость',
  on_code: 'Верный код',
  on_press: 'Нажатие',
  on_info: 'Условие',
  on_timer: 'Таймер',
  on_actor_inside: 'Вход в зону',
  on_actor_outside: 'Выход из зоны',
  on_death: 'Гибель',
  on_hit: 'Попадание',
  anim: 'Анимация',
  meet: 'Встреча',
  combat_ignore_cond: 'Игнорировать бой',
  cfg: 'Файл сценария',
  cond: 'Условия',
}
function lvTitle(name) {
  const label = lvNames[name.split('@')[0].replace(/\d+$/, '')]
  return label ? label + ' · ' + name : name
}
function logicEditField(parent, field, change, sections, camp) {
  const row = lv(parent, 'div', '', 'lvField')
  lv(row, 'small', lvTitle(field.key))
  const area = lv(row, 'div')
  const set = (v) => {
    field.value = v
    change()
  }
  const val = field.value
  if (/^(true|false)$/i.test(val)) lvSelect(area, { true: 'Да', false: 'Нет' }, val, set)
  else if (/^path_|^(center_point|point\d+|look\d+)$/.test(field.key)) {
    const opts = { '': 'Выберите маршрут' }
    for (const r of entries('way'))
      if (!camp || r.name.startsWith(camp + '_')) opts[camp ? r.name.slice(camp.length + 1) : r.name] = r.name
    lvSelect(area, opts, val, set)
  } else if (/^(active|on_\w+|cond|.*_cond|usable)$/.test(field.key)) {
    const choices = Object.fromEntries(
      sections
        .filter(
          (s) =>
            !['logic', 'spawn', 'spawner', 'smart_terrains', 'smart_terrain', 'collide'].includes(s.name),
        )
        .map((s) => [s.name, lvTitle(s.name)]),
    )
    const parts = logicBranches(val || 'nil').map((raw) => ({ raw }))
    function rebuild() {
      area.replaceChildren()
      for (const part of parts) {
        const group = lv(area, 'div', '', 'lvBranch')
        const tokens = part.raw.split(/(\{[^}]*\}|%[^%]*%)/g)
        const sync = () => {
          part.raw = tokens.join('')
          set(parts.map((p) => p.raw).join(','))
        }
        tokens.forEach((token, i) => {
          if (!token.trim()) return
          if (i % 2) {
            const effect = token[0] === '%',
              items = token.slice(1, -1).match(/[!+=-]?[\w.]+(?:\([^)]*\))?|\S+/g) || []
            const box = lv(group, 'div', '', 'lvTokens')
            lv(box, 'small', effect ? 'Выполнить' : 'Если')
            function update() {
              tokens[i] = items.length ? token[0] + items.join(' ') + token.at(-1) : ''
              sync()
              rebuild()
            }
            items.forEach((item, j) => {
              if (/^[+-][\w.]+$/.test(item)) {
                const b = lvButton(
                  box,
                  (effect ? (item[0] === '+' ? 'Выдать ' : 'Снять ') : item[0] === '+' ? 'Есть ' : 'Нет ') +
                    item.slice(1),
                  () =>
                    pickInfo(item.slice(1), (v) => {
                      items[j] = item[0] + v
                      update()
                    }),
                )
                b.title = 'Выбрать инфопорцию'
              } else {
                const input = lv(box, 'input')
                input.value = item
                input.onchange = () => {
                  items[j] = input.value
                  update()
                }
              }
              lvButton(box, '×', () => {
                items.splice(j, 1)
                update()
              })
            })
            for (const sign of ['+', '-'])
              lvButton(box, sign + ' инфо', () =>
                pickInfo('', (v) => {
                  items.push(sign + v)
                  update()
                }),
              )
            lvButton(box, 'ƒ', () =>
              pickLogicFunction(effect, (v) => {
                items.push(v)
                update()
              }),
            )
          } else {
            const m = token.match(/^(\s*(?:[^|]*\|\s*)?)([\w.@-]*)(\s*)$/)
            if (m && m[1].includes('|')) {
              const num = lv(group, 'input')
              num.value = m[1].split('|')[0].trim()
              num.oninput = () => {
                m[1] = num.value + ' | '
                tokens[i] = m[1] + m[2] + m[3]
                sync()
              }
            }
            if (m && m[2])
              lvSelect(group, { ...choices, nil: 'Завершить' }, m[2], (v) => {
                m[2] = v
                tokens[i] = m[1] + v + m[3]
                sync()
              })
            else if (!m) {
              const input = lv(group, 'input')
              input.value = token
              input.oninput = () => {
                tokens[i] = input.value
                sync()
              }
            }
          }
        })
        const bar = lv(group, 'div', '', 'lvBar')
        if (!part.raw.includes('{'))
          lvButton(bar, '+ Условие', () =>
            pickInfo('', (id) => {
              part.raw = part.raw.replace(/^(\s*(?:[^|]*\|\s*)?)/, '$1{+' + id + '} ')
              set(parts.map((p) => p.raw).join(','))
              rebuild()
            }),
          )
        if (!part.raw.includes('%'))
          lvButton(bar, '+ Действие', () =>
            pickInfo('', (id) => {
              part.raw += ' %+' + id + '%'
              set(parts.map((p) => p.raw).join(','))
              rebuild()
            }),
          )
        lvButton(bar, 'ƒ', () =>
          pickLogicFunction(null, (v, effect) => {
            const start = effect ? '%' : '{',
              end = effect ? '%' : '}'
            if (part.raw.includes(start))
              part.raw = part.raw.replace(
                effect ? /%([^%]*)%/ : /\{([^}]*)\}/,
                (_, old) => start + old + ' ' + v + end,
              )
            else if (effect) part.raw += ' %' + v + '%'
            else part.raw = part.raw.replace(/^(\s*(?:[^|]*\|\s*)?)/, (_, prefix) => prefix + '{' + v + '} ')
            set(parts.map((p) => p.raw).join(','))
            rebuild()
          }),
        ).title = 'Добавить вызов функции игры'
        if (parts.length > 1)
          lvButton(bar, 'Убрать вариант', () => {
            parts.splice(parts.indexOf(part), 1)
            set(parts.map((p) => p.raw).join(','))
            rebuild()
          })
      }
      lvButton(area, '+ Вариант', () => {
        parts.push({ raw: ' nil' })
        set(parts.map((p) => p.raw).join(','))
        rebuild()
      })
    }
    rebuild()
  } else {
    const input = lv(area, 'input')
    input.value = val
    input.oninput = () => set(input.value)
    if (/info(por(t?ion)?)?$/.test(field.key)) infoControl(input)
    if (field.key === 'cfg') input.readOnly = true
  }
  if (field.key !== 'cfg')
    lvButton(row, '×', () => {
      field.remove = true
      row.remove()
      change()
    }).title = 'Удалить параметр'
}
function lvAdd(parent, title, options, done) {
  const line = lv(parent, 'div', '', 'lvBar')
  const input = lv(line, 'input')
  input.placeholder = title
  const list = lv(line, 'datalist')
  list.id = 'lv' + Math.random().toString(36).slice(2)
  input.setAttribute('list', list.id)
  for (const key of options) list.append(new Option(lvTitle(key), key))
  lvButton(line, '+ Добавить', () => {
    const name = input.value.trim()
    if (!/^[\w.@-]+$/.test(name) || !done(name)) {
      $('propError').textContent = 'Проверьте название. Используйте уникальный идентификатор без пробелов.'
      return
    }
    input.value = ''
  })
}
async function mountLogic(host, it) {
  const state = await resolveLogic(it)
  if (!host.isConnected) return
  const { groups, docs, inline, errors } = state
  const form = $('fields')
  const all = [inline, ...docs.values()]
  const dirty = () => all.some((doc) => doc.text !== doc.serialize())
  const change = () => host.dispatchEvent(new Event('change', { bubbles: true }))
  form.logicEditor = {
    dirty,
    prepare() {
      const updates = []
      for (const doc of all) {
        const text = doc.serialize()
        if (doc.text === text) continue
        check(!/^\s*END\s*$/m.test(text), 'Недопустимый параметр END')
        if (!doc.path) continue
        const pending = doc.path.startsWith('@'),
          key = pending ? doc.path.slice(1) : doc.path
        const map = pending ? project.camps : project.logicFiles,
          old = map.get(key)
        if (!pending)
          check(local && directory, 'Подключите локальную папку игры для изменения общих конфигов')
        const next = pending ? { ...old, ltx: text } : { base: old?.base ?? doc.text, text }
        updates.push({ key, pending, old, next })
      }
      const text = inline.serialize()
      return { inline: text === inline.text ? null : text, updates }
    },
  }
  host.replaceChildren()
  const existing =
    !!state.cfg ||
    groups.some((g) =>
      g.sections.some((s) =>
        s.name === 'smart_terrains'
          ? s.fields.some((f) => f.key !== 'none' && f.value !== 'false')
          : s.name !== 'spawner' && s.fields.length > 0,
      ),
    )
  const bar = lv(host, 'div', '', 'lvBar')
  lv(
    bar,
    'strong',
    state.camps.length
      ? 'Лагерь · ' + state.camps.join(', ')
      : existing
        ? 'Текущее поведение'
        : 'Логика не задана',
  )
  const notices = lv(host, 'div')
  for (const msg of errors) lv(notices, 'p', msg, 'lvWarn')
  const pane = lv(host, 'div'),
    wizard = lv(host, 'div')
  const camp = it.r.cls === 'smart_terrain'
  const editable = groups.some((g) => g.doc.path && !g.doc.path.startsWith('@') && g.sections.length)
  if (editable)
    lv(
      notices,
      'p',
      'Общий конфиг. Правки затронут все объекты, которые его используют. Изменения записываются при компиляции.',
      'lvWarn',
    )
  if (state.camps.length && !camp)
    lv(
      notices,
      'p',
      'Работу назначает скрипт лагеря. Показаны доступные роли, персональные назначения отмечены отдельно.',
    )
  const panelSection = groups.flatMap((g) => g.sections).find((s) => /^ph_code(?:@|$)/.test(s.name))
  const panelCode = panelSection?.fields.find((f) => f.key === 'code')
  const seed = panelCode ? { mode: 'ph_code', code: panelCode.value } : null
  const status = lv(pane, 'div')
  if (seed) {
    const connections = lv(status, 'div', '', 'lvBar'),
      note = lv(connections, 'small', 'Проверка связи с дверью…'),
      doors = levelDoors(it)
    const link = panelSection.fields.find((f) => f.key === 'on_code')?.value.match(/\+([\w.]+)/)?.[1]
    const matches = []
    const action = lvButton(connections, 'Выбрать дверь на карте', () => {
      if (dirty()) {
        $('propError').textContent = 'Сначала примените правки'
        return
      }
      pickDoor(it, doors, seed.target, (o) => {
        seed.target = String(o.r.id)
        wizard.replaceChildren()
        templateAction()
      })
    })
    action.disabled = !doors.length
    ;(async () => {
      if (link)
        for (const door of doors) {
          if (!host.isConnected) return
          let text = door.v.custom_data
          const path = logicField(logicDocument(text), 'logic', 'cfg')
          if (path)
            try {
              const p = logicPath('config/root.ltx', path)
              text = docs.get(p)?.text ?? project.logicFiles.get(p)?.text ?? (await logicRead(p))
            } catch {
              continue
            }
          if ([...text.matchAll(/\{[^}]*?\+([\w.]+)/g)].some((m) => m[1] === link)) matches.push(door)
        }
      if (matches.length === 1) seed.target = String(matches[0].r.id)
      note.textContent = matches.length
        ? 'Условие ' + link + ' · ' + matches.map((o) => o.v.name + ' (#' + o.r.id + ')').join(', ')
        : 'Связанная дверь не определена'
    })().catch(() => (note.textContent = 'Не удалось проверить двери'))
  }
  let templateAction
  const entriesList = lv(pane, 'div')
  function render() {
    entriesList.replaceChildren()
    for (const g of groups) {
      const visible = g.sections.filter((s) => !s.remove)
      const header = lv(entriesList, 'div', '', 'lvBar')
      lv(header, 'strong', g.title)
      const filter = visible.length > 5 ? lv(header, 'input') : null
      const cards = lv(entriesList, 'div')
      if (filter) {
        filter.placeholder = 'Найти роль или состояние'
        filter.oninput = () => {
          for (const c of cards.children) c.hidden = !c.dataset.filter.includes(filter.value.toLowerCase())
        }
      }
      for (const [idx, s] of visible.entries()) {
        const card = lv(cards, 'details', '', 'lvCard')
        card.dataset.filter = [s.name, lvTitle(s.name), ...s.fields.map((f) => f.value)]
          .join(' ')
          .toLowerCase()
        card.open = s.new || g.assigned?.includes(s.name) || (!g.camp && (idx < 2 || s === panelSection))
        lv(card, 'summary', lvTitle(s.name) + (g.assigned?.includes(s.name) ? ' · Назначено персонажу' : ''))
        const contents = lv(card, 'div')
        let loaded = false
        function draw() {
          if (!card.open || loaded) return
          loaded = true
          const options = g.camp
            ? groups.filter((o) => o.camp === g.camp).flatMap((o) => o.sections)
            : g.doc.path
              ? groups.filter((o) => !o.camp).flatMap((o) => o.sections)
              : inline.sections
          const addField = (f) =>
            logicEditField(
              contents,
              f,
              change,
              options.filter((o) => !o.remove),
              g.camp,
            )
          for (const f of s.fields) if (!f.remove) addField(f)
          const more = lv(card, 'details', '', 'lvMore')
          lv(more, 'summary', 'Добавить параметр')
          lvAdd(
            more,
            s.name === 'smart_terrains' ? 'Выберите лагерь' : 'Имя параметра',
            s.name === 'smart_terrains'
              ? entries('alife')
                  .filter((r) => r.cls === 'smart_terrain')
                  .map((r) => values(r).name)
              : Object.keys(lvNames),
            (key) => {
              if (s.fields.some((f) => !f.remove && f.key === key)) return false
              const f = {
                key,
                value:
                  s.name === 'smart_terrains'
                    ? 'true'
                    : /^on_(timer|game_timer|actor_dist)/.test(key)
                      ? '1000 | nil'
                      : /^on_signal/.test(key)
                        ? 'signal | nil'
                        : /^on_|^active$/.test(key)
                          ? 'nil'
                          : '',
              }
              s.fields.push(f)
              addField(f)
              change()
              return true
            },
          )
          if (!g.camp)
            lvButton(more, 'Удалить состояние', () => {
              s.remove = true
              render()
              change()
            })
        }
        card.ontoggle = draw
        draw()
      }
      if (!g.camp || g.doc.path) {
        const add = lv(entriesList, 'details', '', 'lvMore')
        lv(add, 'summary', 'Добавить состояние')
        lvAdd(
          add,
          'Схема или схема@имя',
          [
            'logic',
            'smart_terrains',
            'walker',
            'kamp',
            'ph_door',
            'ph_code',
            'sr_idle',
            'sr_sound',
            'spawner',
          ],
          (name) => {
            if (g.doc.sections.some((s) => s.name === name && !s.remove)) return false
            const s = g.doc.add(name)
            if (g.sections !== g.doc.sections) g.sections.push(s)
            render()
            change()
            return true
          },
        )
      }
    }
  }
  render()
  if (!camp || !existing) {
    let template
    const switchMode = () => {
      if (!wizard.hidden) {
        wizard.hidden = true
        pane.hidden = false
        template.textContent = 'Новый сценарий'
        return
      }
      if (!$('propForm').querySelector(':scope > .row button.primary').disabled) {
        $('propError').textContent = 'Сначала примените изменения свойств'
        return
      }
      wizard.hidden = false
      pane.hidden = true
      template.textContent = 'К состояниям'
      if (!wizard.childElementCount) openLogicStudio(it, wizard, seed)
    }
    templateAction = switchMode
    wizard.hidden = true
    template = lvButton(bar, 'Новый сценарий', switchMode)
    if (!groups.length) {
      groups.push({ title: 'В объекте', doc: inline, sections: [] })
      render()
    }
    if (!existing && !errors.size) switchMode()
  }
}

function pickLogicFunction(effect, done) {
  const d = logicPopup('Функция из скриптов игры')
  let sign = effect ? 'effect' : 'condition'
  lvSelect(
    d,
    effect == null
      ? { condition: 'Если', not: 'Если не', effect: 'Выполнить' }
      : effect
        ? { effect: 'Выполнить' }
        : { condition: 'Если', not: 'Если не' },
    sign,
    (v) => (sign = v),
  )
  const name = lv(d, 'input')
  name.placeholder = 'Имя функции без префикса'
  const args = lv(d, 'input')
  args.placeholder = 'Аргументы через двоеточие, если нужны'
  const err = lv(d, 'p', 'Условия определены в xr_conditions.script, действия — в xr_effects.script.')
  lvButton(d, 'Добавить', () => {
    if (!/^[a-z_]\w*$/i.test(name.value) || /[(){}%;\n]/.test(args.value)) {
      err.textContent = 'Проверьте имя и аргументы'
      return
    }
    done(
      (sign === 'not' ? '!' : '=') + name.value + (args.value ? '(' + args.value + ')' : ''),
      sign === 'effect',
    )
    d.close()
  })
}
