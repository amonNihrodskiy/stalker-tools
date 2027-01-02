function logicReplace(text, key, body) {
  const block = blocks(text)[key]
  if (block) {
    const start = text.lastIndexOf('[', block.start - 1)
    text = text.slice(0, start).trimEnd() + '\n\n' + text.slice(block.end)
  }
  return [text.trim(), body].filter(Boolean).join('\n\n')
}

function openLogicStudio(it, dlg, seed) {
  const camp = it.r.cls === 'smart_terrain',
    human = it.kind === 0,
    monster = it.kind === 13
  const level = $('location').value
  const fail = (msg) => ($('propError').textContent = msg)
  if (!$('propForm').querySelector('button.primary').disabled)
    return fail('Сначала примените изменения свойств')
  if (camp && logicField(logicDocument(values(it.r).custom_data), 'smart_terrain', 'type'))
    return fail(
      'Лагерь уже настроен. Для новой настройки отмените создание ролей или создайте другой смарт-террейн.',
    )
  if (!level || level === 'unknown') return fail('Не определена локация объекта')
  const nav = prepareLevel(level)
  const config = levelMap(catalog, level)
  const background =
    graphical && imageMap
      ? Promise.resolve({ image: imageMap, rect: terrainRect || bounds })
      : terrainFor(nav, config?.rect, config?.texture, level, nav.bounds)
  dlg.className = camp ? 'logicStudio campSetup' : 'logicStudio'
  dlg.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault()
  }
  function el(parent, tag, text = '', cls = '') {
    const node = document.createElement(tag)
    node.className = cls
    node.textContent = text
    parent.append(node)
    return node
  }
  const header = el(dlg, 'header'),
    body = el(dlg, 'section'),
    error = el(dlg, 'div', '', 'lsError'),
    foot = el(dlg, 'footer')
  el(header, 'strong', (camp ? 'Лагерь' : 'Логика') + '  /  ' + it.name)
  function run(fn) {
    return async () => {
      error.textContent = ''
      try {
        await fn()
      } catch (e) {
        error.textContent = e.message
      }
    }
  }
  function btn(parent, title, fn, primary = false) {
    const b = el(parent, 'button', title, primary ? 'primary' : '')
    b.type = 'button'
    b.onclick = run(fn)
    return b
  }
  header.hidden = true
  function select(parent, options, value, change) {
    const input = el(parent, 'select')
    for (const [key, label] of Object.entries(options)) input.add(new Option(label, key))
    input.value = value
    input.onchange = () => change(input.value)
    return input
  }
  function page(title, help, map = false, stage = 1) {
    if (camp) {
      header.replaceChildren()
      header.hidden = false
      for (const [i, name] of ['Участники', 'Роли', 'Границы', 'Точки', 'Проверка'].entries()) {
        const part = el(header, 'span')
        el(part, 'b', i < stage ? '✓' : String(i + 1))
        el(part, 'span', name)
        if (i === stage) part.setAttribute('aria-current', 'step')
        if (i < stage) part.className = 'complete'
      }
    }
    body.replaceChildren()
    foot.replaceChildren()
    error.textContent = ''
    body.className = map ? 'lsMap' : ''
    const side = el(body, 'article')
    if (title) el(side, 'h2', title)
    if (help) el(side, 'p', help)
    return side
  }
  const candidates = camp
    ? entries('alife')
        .filter((r) => r.cls !== 'actor' && (r.fields.has('character_profile') || r.fields.has('g_team')))
        .map((r) => refreshItem({ r }))
        .filter((o) => (o.kind === 0 || o.kind === 13) && Number(o.v.health ?? 1) > 0)
        .sort((a, b) => dist(a) - dist(b))
    : []
  function dist(o) {
    return Math.hypot(...o.xyz.map((v, i) => v - it.xyz[i]))
  }
  const people = candidates.filter((o) => o.kind === 0),
    beasts = candidates.filter((o) => o.kind === 13)
  let den = camp && !people.length && !!beasts.length
  let available = den ? beasts : people
  const selections = [new Map(), new Map()]
  let selectedNpc = selections[Number(den)]
  const stock = values(it.r).custom_data
  let byInfo = false,
    condition = '',
    hit = '',
    death = ''
  function role(o) {
    if (den)
      return {
        o,
        name: o.name,
        day: 'home',
        night: 'same',
        dayHome: { min: 10, max: 30, aggressive: false },
        nightHome: { min: 10, max: 30, aggressive: false },
      }
    return { o, name: o.name, day: monster ? 'monster' : 'guard', night: 'same' }
  }
  if (human || monster) selectedNpc.set(it.r, role(it))
  let plan,
    index = 0,
    cx = it.xyz[0],
    cz = it.xyz[2],
    zoom = 9
  let highlighted
  const view3D = {}
  function map(side, pick) {
    const canvas = el(body, 'canvas'),
      g = canvas.getContext('2d')
    let drag, terrain, cursor
    background
      .then((bg) => {
        terrain = bg
        if (canvas.isConnected) drawMap()
      })
      .catch(() => (error.textContent = 'Не удалось загрузить карту'))
    const X = (x) => canvas.width / 2 + (x - cx) * zoom,
      Y = (z) => canvas.height / 2 - (z - cz) * zoom
    function drawMap() {
      canvas.width = canvas.clientWidth
      canvas.height = canvas.clientHeight
      const rect = terrain?.rect
      if (terrain?.image && rect) {
        const [a, b, c, d] = rect
        g.drawImage(terrain.image, X(a), Y(d), (c - a) * zoom, (d - b) * zoom)
      }
      function dot(o, color, label) {
        const [x, , z] = o.xyz
        g.beginPath()
        g.arc(X(x), Y(z), 7, 0, 2 * Math.PI)
        g.fillStyle = color
        g.fill()
        g.strokeStyle = '#141610'
        g.stroke()
        if (label) {
          g.font = 'bold 13px sans-serif'
          g.strokeStyle = '#111'
          g.lineWidth = 3
          g.strokeText(label, X(x) + 10, Y(z) + 4)
          g.fillText(label, X(x) + 10, Y(z) + 4)
          g.lineWidth = 1
        }
      }
      dot(it, '#ffbd43', den ? 'Логово' : camp ? 'Лагерь' : it.name)
      if (pick?.zones) pick.zones(g, X, Y, dot)
      else if (!pick) {
        for (const o of available)
          if (!o.card?.hidden) dot(o, selectedNpc.has(o.r) ? '#87ff83' : '#addefa', '')
        if (highlighted && !highlighted.card.hidden) dot(highlighted, '#fff', highlighted.caption)
      } else
        for (const [i, p] of plan.paths.entries()) {
          if (i === index && p.field === 'path_home' && p.points.length) {
            const [x, , z] = p.points[0].xyz
            for (const radius of [p.max, p.min]) {
              g.beginPath()
              g.arc(X(x), Y(z), radius * zoom, 0, Math.PI * 2)
              g.fillStyle = '#ffaa3320'
              g.fill()
              g.strokeStyle = '#ffcf69'
              g.stroke()
            }
          }
          g.beginPath()
          for (const pt of p.points) g.lineTo(X(pt.xyz[0]), Y(pt.xyz[2]))
          if (p.multi && !p.reverse && p.points.length > 2) g.closePath()
          g.strokeStyle = '#ffd87a'
          g.stroke()
          p.points.forEach((pt, j) => dot(pt, i === index ? '#9dff71' : '#b2d6fc', String(j + 1)))
        }
      if (cursor) {
        // Keep the validity hint visible near the edges of a zoomed map.
        dot(cursor, cursor.color, '')
        g.font = 'bold 13px sans-serif'
        const label = cursor.title
        const w = Math.min(canvas.width - 8, g.measureText(label).width + 14)
        const x = Math.max(4, Math.min(canvas.width - w - 4, X(cursor.xyz[0]) + 12))
        const y = Math.max(4, Math.min(canvas.height - 29, Y(cursor.xyz[2]) - 32))
        g.fillStyle = '#101710ed'
        g.fillRect(x, y, w, 24)
        g.fillStyle = cursor.color
        g.fillText(label, x + 7, y + 16, w - 14)
      }
    }
    function candidate(e) {
      const x = cx + (e.offsetX - canvas.width / 2) / zoom,
        z = cz - (e.offsetY - canvas.height / 2) / zoom
      return pick.probe(x, z, undefined, Math.min(1, 9 / zoom))
    }
    function hintCursor(e) {
      if (!pick) return
      cursor = candidate(e)
    }
    canvas.onwheel = (e) => {
      e.preventDefault()
      const old = zoom
      zoom = Math.min(150, Math.max(0.2, zoom * Math.exp(-e.deltaY * 0.002)))
      cx += (e.offsetX - canvas.width / 2) * (1 / old - 1 / zoom)
      cz -= (e.offsetY - canvas.height / 2) * (1 / old - 1 / zoom)
      hintCursor(e)
      drawMap()
    }
    canvas.onpointerdown = (e) => {
      cursor = null
      canvas.setPointerCapture(e.pointerId)
      drag = { x: e.offsetX, y: e.offsetY, cx, cz }
    }
    canvas.onpointermove = (e) => {
      if (!drag) {
        if (pick) {
          hintCursor(e)
          if (cursor || pick.zones) drawMap()
        } else {
          const o = nearest(e)
          if (o !== highlighted) {
            highlighted = o
            drawMap()
          }
        }
        return
      }
      cx = drag.cx - (e.offsetX - drag.x) / zoom
      cz = drag.cz + (e.offsetY - drag.y) / zoom
      drawMap()
    }
    function nearest(e) {
      const distance = (o) => Math.hypot(X(o.xyz[0]) - e.offsetX, Y(o.xyz[2]) - e.offsetY)
      return available
        .filter((o) => !o.card.hidden && distance(o) <= 12)
        .sort((a, b) => distance(a) - distance(b))[0]
    }
    canvas.onpointerleave = () => {
      highlighted = null
      cursor = null
      drawMap()
    }
    canvas.onpointerup = (e) => {
      const d = drag
      drag = null
      if (!d || Math.hypot(e.offsetX - d.x, e.offsetY - d.y) > 4) return
      run(() => {
        if (pick) pick(candidate(e))
        else {
          const o = nearest(e)
          if (o) {
            o.input.click()
            if (!o.card.hidden) o.card.scrollIntoView({ block: 'nearest' })
          }
        }
        drawMap()
      })()
    }
    canvas.onpointercancel = () => (drag = null)
    const resize = new ResizeObserver(() => {
      if (!canvas.isConnected) resize.disconnect()
      else drawMap()
    })
    resize.observe(canvas)
    if (camp) {
      const controls = el(body, 'div', '', 'campZoom')
      btn(controls, '+', () => {
        zoom = Math.min(150, zoom * 1.5)
        drawMap()
      }).title = 'Приблизить'
      btn(controls, '−', () => {
        zoom = Math.max(0.2, zoom / 1.5)
        drawMap()
      }).title = 'Отдалить'
      btn(controls, '⌖', () => {
        cx = it.xyz[0]
        cz = it.xyz[2]
        zoom = 9
        drawMap()
      }).title = 'Вернуться к лагерю'
    } else el(side, 'small', 'Колесо — масштаб · Потяните карту для перемещения')
    return drawMap
  }
  function person(parent, o) {
    const portrait = el(parent, 'span', '', 'campPortrait')
    portrait.dataset.fallback = '♙'
    if (o.kind === 13) {
      portrait.dataset.fallback =
        {
          Ворона: '🐦',
          Кабан: '🐗',
          Плоть: '🐖',
          Кот: '🐈',
          Крыса: '🐀',
          Тушкан: '🐁',
          'Пси-собака': '🐺',
          Псевдособака: '🐺',
          'Слепая собака': '🐕',
          Зомби: '🧟',
        }[o.subgroup] || '🐾'
      mapModel(o, portrait)
    } else if (o.meta.sprite) placeIcon(o.meta.sprite, portrait)
    const text = el(parent, 'span', '', 'campName')
    el(text, 'strong', o.kind === 13 ? o.subgroup : o.caption)
    el(text, 'small', o.kind !== 13 && o.caption === o.name ? o.v.character_profile || o.r.cls : o.name)
    parent.title = o.name + ' · ' + (o.v.character_profile || o.r.cls) + ' · #' + o.r.id
  }
  function members() {
    highlighted = null
    const side = page('', den ? '' : 'Выберите сталкеров на карте или в списке.', true, 0)
    side.className = 'campPeople'
    const types = el(side, 'div', '', 'campTabs campTypes')
    side.prepend(types)
    for (const [i, title] of ['Сталкеры', 'Логово мутантов'].entries()) {
      const button = btn(types, title, () => {
        if (den === !!i) return
        den = !!i
        available = den ? beasts : people
        selectedNpc = selections[i]
        plan = null
        members()
      })
      button.setAttribute('aria-pressed', String(den === !!i))
    }
    let species
    if (den) {
      const counts = new Map()
      for (const o of beasts) counts.set(o.subgroup, (counts.get(o.subgroup) || 0) + 1)
      const options = { '': 'Все виды · ' + beasts.length }
      for (const name of [...counts.keys()].sort((a, b) => a.localeCompare(b, 'ru')))
        options[name] = name + ' · ' + counts.get(name)
      species = select(side, options, '', sync)
      species.setAttribute('aria-label', 'Вид мутанта')
      species.style.marginBottom = '6px'
    }
    const search = el(side, 'input')
    search.type = 'search'
    search.placeholder = den ? 'Имя, вид или ID' : 'Имя, профиль или ID'
    const tabs = el(side, 'div', '', 'campTabs')
    let only = false
    const all = btn(tabs, 'Все', () => {
      only = false
      sync()
    })
    const chosen = btn(tabs, 'Выбраны', () => {
      only = true
      sync()
    })
    const redraw = map(side)
    const list = el(side, 'div', '', 'lsMembers')
    const empty = el(list, 'p')
    const count = el(foot, 'span', '', 'campCount')
    const next = btn(foot, 'Назначить роли →', roles, true)
    function sync() {
      count.textContent = 'Выбрано · ' + selectedNpc.size
      next.disabled = !selectedNpc.size
      chosen.textContent = 'Выбраны · ' + selectedNpc.size
      all.textContent = 'Все · ' + available.length
      all.setAttribute('aria-pressed', String(!only))
      chosen.setAttribute('aria-pressed', String(only))
      const q = search.value.trim().toLowerCase()
      let matches = 0
      for (const o of available) {
        o.card.hidden =
          (only && !o.input.checked) ||
          !o.search.includes(q) ||
          !!(species?.value && species.value !== o.subgroup)
        if (!o.card.hidden) matches++
      }
      empty.hidden = !!matches
      empty.textContent = !available.length
        ? den
          ? 'На локации нет живых мутантов. Сначала добавьте их в спавн.'
          : 'На локации нет живых сталкеров. Сначала добавьте их в спавн.'
        : only && !selectedNpc.size
          ? 'Вернитесь в «Все» и выберите участников.'
          : 'Совпадений нет'
      redraw()
    }
    for (const o of available) {
      const label = (o.card = el(list, 'label'))
      const input = (o.input = el(label, 'input'))
      input.type = 'checkbox'
      input.checked = selectedNpc.has(o.r)
      person(label, o)
      label.onmouseenter = () => {
        highlighted = o
        redraw()
      }
      label.onmouseleave = () => {
        highlighted = null
        redraw()
      }
      o.search = (label.title + ' ' + o.caption + ' ' + (o.subgroup || '')).toLowerCase()
      el(label, 'span', Math.round(dist(o)) + ' м', 'campDist')
      input.onchange = () => {
        if (input.checked) selectedNpc.set(o.r, role(o))
        else selectedNpc.delete(o.r)
        sync()
      }
    }
    search.oninput = sync
    sync()
  }
  const opts = camp || human || monster ? {} : localOptions(it)
  let mode = Object.keys(opts)[0]
  const doors = Object.keys(opts).length ? levelDoors(it) : []
  const data = {
    radius: 2,
    event: 'on_actor_inside',
    action: mode === 'ph_code' ? 'open' : 'give',
    flag: '',
    delay: 5000,
    code: '',
    target: '',
    anim: 'button_false',
    tip: '',
    resource: '',
    enabled: 'true',
    icon: 'crcl_big',
    force: 5,
    period: 1000,
    visual: 'physics\\equipment_cache\\equipment_rucksack_01_case',
    loot: it.r.cls === 'inventory_box' ? blocks(stock).spawn?.value || '' : '',
  }
  if (seed) {
    mode = seed.mode
    data.code = seed.code
    data.target = seed.target || ''
    data.action = 'open'
  }
  function localForm(side) {
    if (seed)
      el(
        side,
        'p',
        'Новый сценарий заменит текущую логику панели в спавне. Предыдущий внешний конфиг сохранится на диске.',
      )
    if (!mode) {
      el(
        side,
        'p',
        'Для ' +
          it.r.cls +
          ' нет подтверждённых шаблонов. Можно задать собственную схему, если её поддерживает скрипт объекта.',
      )
      return
    }
    const card = el(side, 'div', '', 'lsLocal')
    function field(title) {
      const label = el(card, 'label')
      el(label, 'small', title)
      return label
    }
    function input(title, key, placeholder = '', type = 'text') {
      const control = el(field(title), 'input')
      control.type = type
      control.value = data[key]
      control.placeholder = placeholder
      control.oninput = () => (data[key] = control.value.trim())
      if (key === 'flag') infoControl(control)
      return control
    }
    function choice(title, key, options, refresh = false) {
      return select(field(title), options, data[key], (v) => {
        data[key] = v
        if (refresh) roles()
      })
    }
    select(field('Сценарий'), opts, mode, (v) => {
      mode = v
      data.action = v === 'ph_code' ? 'open' : 'give'
      data.resource = ''
      roles()
    })
    if (mode === 'stash') {
      if (it.r.cls !== 'inventory_box') {
        el(
          side,
          'p',
          'В позиции рестриктора появится отдельный видимый тайник. Наведите прицел на него и нажмите клавишу действия (обычно F). Текст подсказки задаёт игра. Логика зоны сохранится.',
        )
        const models = new Set([data.visual])
        for (const [file, rows] of project.groups)
          if (file.startsWith('alife_'))
            for (const r of rows)
              if (r.cls === 'inventory_box' && r.fields.get('visual_name')?.value)
                models.add(r.fields.get('visual_name').value)
        choice(
          'Модель тайника',
          'visual',
          Object.fromEntries([...models].map((v) => [v, v.split('\\').pop()])),
        )
      }
      const loot = el(field('Содержимое · секция = количество'), 'textarea')
      loot.value = data.loot
      loot.placeholder = 'medkit = 2\nconserva = 1'
      loot.oninput = () => (data.loot = loot.value)
      const picker = el(side, 'input')
      picker.type = 'hidden'
      picker.onchange = () => {
        const lines = data.loot.split(/\r?\n/).filter((line) => line.trim())
        const i = lines.findIndex((line) => line.split('=')[0].trim() === picker.value)
        if (i < 0) lines.push(picker.value + ' = 1')
        else {
          const n = Number(lines[i].split('=')[1] || 1)
          if (!(n >= 1 && n < 999)) return
          lines[i] = picker.value + ' = ' + (n + 1)
        }
        loot.value = data.loot = lines.join('\n')
      }
      btn(side, 'Добавить предмет из каталога', () => {
        const cards = new Map()
        for (const spec of projectOptions().sections.values()) {
          if (['item', 'weapon', 'shotgun', 'ammo', 'outfit'].includes(spec.kind))
            cards.set(spec.cls, sectionInfo(spec))
        }
        check(cards.size, 'В папке игры не найдено секций предметов')
        selectionGallery([...cards.keys()], picker, null, cards)
      })
      return
    }
    if (mode === 'ph_code') input('Код панели', 'code', 'Например, 1243').inputMode = 'numeric'
    if (mode === 'button') {
      input('Анимация модели', 'anim')
      input('ID подсказки · необязательно', 'tip', 'tips_labx16switcher_press')
    }
    if (mode === 'on_timer') input('Задержка, мс', 'delay', '', 'number')
    if (mode === 'proximity') {
      input('Радиус, м', 'radius', '', 'number').step = '0.1'
      choice('Условие', 'event', { on_actor_inside: 'Игрок вошёл', on_actor_outside: 'Игрок вышел' })
      el(
        side,
        'p',
        'В текущей позиции появится отдельная сферическая зона. Она останется на месте, даже если предмет подберут или передвинут. Исходная логика сохранится.',
      )
    }
    if (
      [
        'proximity',
        'on_timer',
        'on_actor_inside',
        'on_actor_outside',
        'ph_code',
        'button',
        'ph_on_death',
      ].includes(mode)
    ) {
      choice(
        'Действие',
        'action',
        {
          give: 'Выдать инфопорцию',
          remove: 'Снять инфопорцию',
          open: 'Открыть дверь',
          unlock: 'Отпереть дверь',
        },
        true,
      )
      if (['open', 'unlock'].includes(data.action)) {
        const found = doors.find((o) => String(o.r.id) === data.target)
        const choose = btn(
          field('Дверь на этой локации'),
          found ? found.v.name + ' · ' + found.distance.toFixed(1) + ' м' : 'Выбрать на карте',
          () =>
            pickDoor(it, doors, data.target, (o) => {
              data.target = String(o.r.id)
              roles()
            }),
        )
        choose.disabled = !doors.length
        el(
          side,
          'p',
          doors.length
            ? 'Редактор заменит логику выбранной двери и зарегистрирует связь в config/gameplay. Нужна локальная папка игры.'
            : 'На локации нет подходящих дверей. Добавьте физический объект с моделью двери.',
        )
      } else input('Существующая инфопорция', 'flag')
    }
    if (mode === 'door') input('Открыть при получении инфопорции', 'flag')
    if (mode === 'ph_car') input('Инфопорция ключа · необязательно', 'flag')
    if (['ph_car', 'ph_sound', 'sr_light'].includes(mode) && !(mode === 'ph_car' && data.flag))
      choice(
        { ph_car: 'Разрешить управление без ключа', ph_sound: 'Повторять', sr_light: 'Включить фонари' }[
          mode
        ],
        'enabled',
        { true: 'Да', false: 'Нет' },
      )
    if (mode === 'sr_mapspot') input('Тип метки', 'icon')
    const resource = {
      sr_tip: 'ID новости',
      sr_sound: 'Звуковой файл',
      sr_mapspot: 'ID подписи',
      ph_sound: 'Звуковая тема объекта',
      ph_oscillate: 'Имя кости',
      heli_move: 'Маршрут полёта',
    }
    if (mode === 'heli_move') {
      routePickerButton(
        field(resource[mode]),
        '',
        'path_move',
        data.resource || '',
        it.xyz,
        (v) => (data.resource = v),
      )
    } else if (resource[mode]) {
      const field = input(resource[mode], 'resource')
      if (mode === 'sr_sound' || mode === 'ph_sound') soundInput(field, mode === 'ph_sound')
    }
    if (mode === 'ph_oscillate') {
      input('Сила, Н', 'force', '', 'number')
      input('Период, мс', 'period', '', 'number')
    }
    if (mode === 'ph_code' || mode === 'button')
      el(
        side,
        'small',
        'Нужна интерактивная модель соответствующего типа. Для кодового замка подходит physics\\door\\codedoor_key.',
      )
  }
  function sleepChoice(parent, role, shift) {
    const box = el(parent, 'div')
    box.style.flexBasis = '100%'
    el(box, 'small', 'Поза сна')
    const pair = el(box, 'div', '', 'campTabs')
    const key = shift + 'Seated'
    function paint() {
      box.hidden = role[shift] !== 'sleep'
      for (const [i, button] of [...pair.children].entries())
        button.setAttribute('aria-pressed', String(i === Number(!!role[key])))
    }
    sleepPoses.forEach((label, i) => btn(pair, label, () => {
      role[key] = i === 1
      paint()
    }))
    paint()
    return paint
  }
  function roleChoice(parent, opts, value, change, help = {}) {
    const glyph = {
      same: '↻',
      guard: '♜',
      ward: '♛',
      sit: '◨',
      fire: '♨',
      patrol: '⇄',
      sleep: '☾',
      binocular: '◉',
      wait: '♙',
      home: '⌂',
      monster: '↝',
    }
    const control = btn(parent, '', () => {
      const dialog = logicPopup(control.getAttribute('aria-label') || 'Выберите роль')
      dialog.classList.add('lsRoleDialog')
      const grid = el(dialog, 'div', '', 'lsRoleGrid')
      for (const [k, title] of Object.entries(opts)) {
        const card = btn(grid, '', () => {
          value = k
          paint()
          change(k)
          dialog.close()
        })
        card.setAttribute('aria-pressed', String(k === value))
        el(card, 'b', glyph[k])
        const caption = el(card, 'span')
        el(caption, 'strong', title)
        if (help[k]) el(caption, 'small', help[k])
      }
    })
    control.className = 'lsRoleChoice'
    function paint() {
      control.replaceChildren()
      el(control, 'b', glyph[value])
      el(control, 'span', opts[value])
      el(control, 'span', '▾')
    }
    paint()
    return control
  }
  const simulationModes = [
    [true, 'Онлайн', 'Остаётся активным на текущей локации даже вдали от игрока.'],
    [false, 'Офлайн', 'Уходит в офлайн при удалении игрока и возвращается при приближении.'],
  ]
  function roles() {
    const side = page(
      den ? 'Поведение стаи' : camp ? 'Чем займутся сталкеры?' : 'Поведение объекта',
      byInfo
        ? 'Укажите существующую инфопорцию и поведение до и после её получения.'
        : selectedNpc.size
          ? 'День с 06 до 21 часа. Для круглосуточной роли оставьте «Как днём».'
          : it.name + ' · ' + it.r.cls,
    )
    if (selectedNpc.size) {
      const opts = den ? { home: logicKinds.home, monster: logicKinds.monster } : { ...logicKinds }
      if (!den) {
        delete opts.monster
        delete opts.home
      }
      function info(parent, title, value, set) {
        const field = el(parent, 'input')
        field.placeholder = title
        field.value = value
        field.oninput = () => set(field.value.trim())
        infoControl(field)
      }
      if (human) {
        select(
          side,
          { clock: 'Смена по времени', info: 'Смена по инфопорции' },
          byInfo ? 'info' : 'clock',
          (v) => {
            byInfo = v === 'info'
            roles()
          },
        )
        if (byInfo) info(side, 'ID инфопорции', condition, (v) => (condition = v))
      }
      for (const r of selectedNpc.values()) {
        const line = el(side, 'div', '', 'lsRole')
        if (camp) {
          const who = el(line, 'div', '', 'campWho')
          person(who, r.o)
          const help = {
            home: 'Выберите центр логова на следующем шаге. Радиусы задаются в метрах.',
            monster: 'Задайте на карте минимум две точки и выберите способ обхода.',
            guard: 'Охраняет пост и смотрит в указанную сторону.',
            ward: 'Стоит на посту лидера.',
            sit: 'Сидит на выбранном месте.',
            fire: 'Отдыхает у существующего костра.',
            patrol: 'Обходит маршрут. На остановках можно задать действие.',
            sleep: 'Спит в выбранном месте.',
            binocular: 'Осматривает местность в бинокль.',
            wait: 'Ждёт на месте.',
            same: 'Продолжает дневное занятие.',
          }
          for (const shift of ['day', 'night']) {
            const block = el(line, 'div', '', 'campShift')
            const day = shift === 'day'
            el(block, 'strong', day ? '☀  День · 06–21' : '☾  Ночь · 21–06')
            const control = roleChoice(
              block,
              day ? opts : { same: 'Как днём', ...opts },
              r[shift],
              (v) => {
                r[shift] = v
                note.textContent = help[v]
                simulation.hidden = v === 'same'
                if (den) settings.hidden = v !== 'home'
                else updateSleep()
              },
              help,
            )
            control.setAttribute('aria-label', r.name + (day ? ' · День' : ' · Ночь'))
            const note = el(block, 'small', help[r[shift]])
            const updateSleep = !den && sleepChoice(block, r, shift)
            const simulation = el(block, 'div', '', 'campSimulation')
            simulation.hidden = r[shift] === 'same'
            const buttons = el(simulation, 'div', '', 'campTabs')
            buttons.setAttribute('role', 'group')
            buttons.setAttribute('aria-label', 'Режим активности · ' + r.name + (day ? ' · День' : ' · Ночь'))
            const hint = el(simulation, 'small')
            const field = shift + 'Online'
            function setMode(mode) {
              r[field] = mode
              simulationModes.forEach(([value, , text], i) => {
                buttons.children[i].setAttribute('aria-pressed', value === mode)
                if (value === mode) hint.textContent = text
              })
            }
            for (const [value, label, text] of simulationModes)
              btn(buttons, label, () => setMode(value)).title = text
            setMode(r[field] ?? false)
            let settings
            if (den) {
              settings = el(block, 'div', '', 'denSettings')
              settings.hidden = r[shift] !== 'home'
              const home = r[shift + 'Home']
              for (const [k, title] of [
                ['min', 'Внутренний'],
                ['max', 'Внешний'],
              ]) {
                const label = el(settings, 'label', title + ' · м')
                const input = el(label, 'input')
                input.type = 'number'
                input.step = 'any'
                input.min = 0
                input.value = home[k]
                input.oninput = () => (home[k] = input.valueAsNumber)
              }
              const aggro = el(settings, 'label')
              const toggle = el(aggro, 'input')
              toggle.type = 'checkbox'
              toggle.checked = home.aggressive
              toggle.onchange = () => (home.aggressive = toggle.checked)
              el(aggro, 'span', 'Агрессивная защита логова')
            }
          }
          continue
        }
        el(line, 'strong', r.name)
        if (monster) {
          el(line, 'span', 'Маршрут мутанта')
          continue
        }
        for (const shift of ['day', 'night']) {
          const day = shift === 'day'
          el(line, 'span', byInfo ? (day ? 'До' : 'После') : (day ? 'День' : 'Ночь'))
          const choices = day ? opts : { same: byInfo ? 'Без смены' : 'Как днём', ...opts }
          roleChoice(line, choices, r[shift], (value) => {
            r[shift] = value
            updateSleep()
          })
          const updateSleep = sleepChoice(line, r, shift)
        }
      }
      if (human) {
        const more = el(side, 'details')
        el(more, 'summary', 'Выдать инфопорцию при попадании или гибели')
        info(more, 'При попадании', hit, (v) => (hit = v))
        info(more, 'При гибели', death, (v) => (death = v))
      }
    } else localForm(side)
    if (camp) btn(foot, 'К участникам', members)
    if (!selectedNpc.size && !mode) return
    btn(
      foot,
      camp ? 'Границы →' : selectedNpc.size || mode === 'teleport' ? 'Расставить точки' : 'Проверить',
      async () => {
        check(
          $('propForm').querySelector(':scope > .row button.primary').disabled,
          'Примените изменения свойств перед созданием сценария',
        )
        const roles = [...selectedNpc.values()]
        if (camp) check(local && directory, 'Для записи лагеря нужна локальная папка игры')
        if (byInfo)
          check(
            condition && roles[0].night !== 'same',
            'Выберите действие после события и укажите инфопорцию',
          )
        if (!roles.length && mode !== 'teleport') {
          data.link =
            'cp_link_' +
            Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) =>
              x.toString(16).padStart(2, '0'),
            ).join('')
          const next = localScenario(it, mode, data)
          if (next.door) {
            check(
              doors.some((o) => String(o.r.id) === data.target),
              'Выберите дверь',
            )
            check(local && directory, 'Для автоматической связи нужна локальная папка игры')
          }
          plan = next
          index = 0
          preview()
          return
        }
        const next = logicPlan({
          name: it.name,
          camp,
          roles,
          mode,
          condition: byInfo ? condition : '',
          hit,
          death,
        })
        if (camp) {
          foot.inert = true
          try {
            const source = await campFiles(directory, level)
            if (!dlg.isConnected) return
            next.module = source.module
            campScript(source.texts[0], next)
            check(!source.texts[1].includes('[logic@' + next.type + '_'), 'Конфликт секций ' + next.type)
          } finally {
            foot.inert = false
          }
        }
        const names = new Set()
        for (const [file, rows] of project.groups)
          if (file.startsWith('way_')) for (const row of rows) names.add(row.name.toLowerCase())
        for (const p of next.paths) {
          if (names.has(p.name.toLowerCase()) && !camp) {
            const original = p.name
            let i = 2
            while (names.has(p.name.toLowerCase())) p.name = original + '_' + i++
            next.logic = next.logic.replaceAll(' = ' + original, ' = ' + p.name)
          }
          check(!names.has(p.name.toLowerCase()), 'Путь уже существует · ' + p.name)
          const old = plan?.paths.find((old) => old.name === p.name && old.title === p.title)
          p.points = old?.points || []
          p.reverse = old?.reverse || false
        }
        if (camp)
          for (const job of next.jobs) {
            const old = plan?.jobs.find((j) => j.npc === job.npc && j.states === job.states)
            for (const key of ['out_rest', 'in_rest']) job[key] = old?.[key] || []
          }
        plan = next
        index = 0
        if (camp) return boundaries()
        step()
      },
      true,
    )
  }
  const boundaryLabels = { out_rest: 'Не выходить', in_rest: 'Не входить' }
  function boundaries() {
    const side = page('Границы', 'Выберите рестриктор из списка или нажмите на его центр на карте.', true, 2)
    const zones = entries('alife')
      .filter((r) => ['space_restrictor', 'script_zone'].includes(r.cls))
      .map((r) => refreshItem({ r }))
      .filter((o) => o.v.shapes && o.v.name)
      .sort((a, b) => dist(a) - dist(b))
    let jobs = plan.jobs,
      key = 'out_rest'
    el(side, 'strong', 'Для кого действуют границы')
    const scope = select(side, ['Весь лагерь', ...plan.jobs.map((j) => j.title)], 0, (v) => {
      jobs = +v ? [plan.jobs[v - 1]] : plan.jobs
      render()
    })
    scope.setAttribute('aria-label', 'Кому назначить границы')
    scope.hidden = plan.jobs.length === 1
    if (scope.hidden) el(side, 'span', 'Весь лагерь')
    el(side, 'strong', 'Рестрикторы локации')
    const tabs = el(side, 'div', '', 'campTabs'),
      info = el(side, 'small'),
      search = el(side, 'input'),
      list = el(side, 'div', '', 'campZones')
    search.placeholder = 'Найти рестриктор'
    search.type = 'search'
    search.oninput = render
    for (const [k, label] of Object.entries(boundaryLabels))
      btn(tabs, label, () => {
        key = k
        render()
      }).dataset.key = k
    const count = (o, k = key) => jobs.filter((j) => j[k].includes(o.name)).length
    const color = (o) =>
      count(o, 'out_rest') && count(o, 'in_rest')
        ? '#ffca66'
        : count(o, 'out_rest')
          ? '#96f48c'
          : count(o, 'in_rest')
            ? '#ff8077'
            : '#aad9fc'
    let visible = []
    function toggle(o) {
      if (!o) return
      const add = count(o) !== jobs.length
      for (const j of jobs) {
        for (const k of Object.keys(boundaryLabels)) j[k] = j[k].filter((n) => n !== o.name)
        if (add) j[key].push(o.name)
      }
      render()
    }
    toggle.probe = (x, z) => {
      const d = (o) => Math.hypot(o.xyz[0] - x, o.xyz[2] - z) * zoom
      const o = visible.filter((o) => d(o) < 11).sort((a, b) => d(a) - d(b))[0]
      return o ? { ...o, title: o.name, color: color(o) } : null
    }
    toggle.zones = (g, X, Y, dot) => {
      for (const o of visible) drawZoneShape(o, g, X, Y, zoom, color(o))
      for (const o of visible) dot(o, color(o), '')
    }
    const draw = map(side, toggle)
    function render() {
      for (const b of tabs.children) b.setAttribute('aria-pressed', b.dataset.key === key)
      info.textContent =
        key === 'out_rest' ? 'NPC остаются внутри выбранных зон.' : 'NPC обходят выбранные зоны.'
      visible = zones.filter((o) => o.name.toLowerCase().includes(search.value.trim().toLowerCase()))
      list.replaceChildren()
      if (!visible.length)
        el(
          list,
          'p',
          zones.length
            ? 'Ничего не найдено'
            : 'На локации нет рестрикторов. Добавьте рестриктор через «Добавить объект» или продолжите без границ.',
        )
      for (const o of visible) {
        const row = el(list, 'div'),
          b = btn(row, o.name, () => toggle(o))
        b.setAttribute('aria-pressed', count(o) === jobs.length ? 'true' : count(o) ? 'mixed' : 'false')
        const labels = []
        for (const [k, label] of Object.entries(boundaryLabels))
          if (count(o, k)) labels.push(label + (jobs.length > 1 ? ' ' + count(o, k) + '/' + jobs.length : ''))
        el(b, 'small', [Math.round(dist(o)) + ' м', ...labels].join(' · '))
        btn(row, '⌖', () => {
          cx = o.xyz[0]
          cz = o.xyz[2]
          draw()
        }).title = 'Показать на карте'
      }
      draw()
    }
    render()
    btn(foot, 'Назад', roles)
    btn(
      foot,
      'Расставить точки',
      () => {
        plan.jobs.forEach(campRestrictions)
        index = 0
        step()
      },
      true,
    )
  }
  function back() {
    if (!index) return camp ? boundaries() : roles()
    index--
    if (
      plan.paths[index].look &&
      plan.paths[index - 1]?.paired &&
      !plan.paths[index - 1].points.some((a) => a.flags)
    )
      index--
    step()
  }
  function step() {
    if (index === plan.paths.length) return preview()
    const p = plan.paths[index],
      prev = plan.paths[index - 1]
    const targets = p.look && prev?.paired ? prev.points.filter((a) => a.flags) : null
    if (targets && !targets.length) {
      p.points = []
      index++
      return step()
    }
    const side = page((camp ? 'Шаг ' : 'Точка ') + (index + 1) + ' / ' + plan.paths.length, p.title, true, 3)
    const title = p.look
      ? 'Куда смотреть'
      : p.multi
        ? 'Путь патруля'
        : {
            center_point: 'Центр костра',
            path_main: 'Место для сна',
            path_home: 'Центр логова',
            point1: 'Выход',
            path_walk: 'Место сталкера',
          }[p.field] || p.field
    el(side, 'strong', title).title = p.field
    const tools = el(side, 'div', '', 'campTabs lsPlacement')
    el(
      side,
      'p',
      p.look
        ? 'Укажите направление взгляда. Чтобы перенести точку, нажмите в другом месте.'
        : p.multi
          ? 'В 3D нажимайте «Добавить и продолжить» для промежуточных точек.'
          : p.field === 'center_point'
            ? 'Укажите центр существующего костра.'
            : p.field === 'path_home'
              ? 'Нажмите на доступную точку. Круги покажут радиусы ' + p.min + ' и ' + p.max + ' м.'
              : 'Укажите позицию на AI-сетке.',
    )
    let editing = null,
      redraw
    if (p.multi) {
      const modes = el(side, 'div', '', 'campTabs')
      for (const [v, title] of [
        [false, '↻ По кругу'],
        [true, '⇄ Туда и обратно'],
      ]) {
        const b = btn(modes, title, () => {
          p.reverse = v
          for (const c of modes.children) c.setAttribute('aria-pressed', String(c === b))
          redraw()
        })
        b.setAttribute('aria-pressed', String(!!p.reverse === v))
        b.title = v ? '1 → 2 → 3 → 2 → 1' : '1 → 2 → 3 → 1'
      }
    }
    const info = el(side, 'div')
    const list = el(side, 'div', '', 'lsMembers')
    const shareType = (path) => (path.look ? 'look' : path.field)
    const candidatesForReuse =
      camp && (p.look || ['path_main', 'center_point'].includes(p.field))
        ? plan.paths
            .filter((other) => other !== p && shareType(other) === shareType(p))
            .flatMap((other) => other.points.map((pt) => ({ xyz: pt.xyz, title: other.title })))
        : []
    const shared = [...new Map(candidatesForReuse.map((a) => [a.xyz.join(), a])).values()]
    const slot = () =>
      editing ?? (p.multi ? p.points.length : targets ? Math.min(p.points.length, targets.length - 1) : 0)
    function sync() {
      const scroll = list.scrollTop
      list.replaceChildren()
      info.textContent = targets
        ? 'Взглядов ' +
          p.points.length +
          ' из ' +
          targets.length +
          (targets[slot()] ? ' · Для точки №' + (prev.points.indexOf(targets[slot()]) + 1) : '')
        : editing !== null
          ? 'Перенос точки №' + (editing + 1)
          : 'Точек · ' + p.points.length
      p.points.forEach((pt, i) => {
        const line = el(list, 'div', '', 'lsPoint')
        const label = btn(
          line,
          i + 1 + ' · ' + pt.xyz.map((v, j) => 'XYZ'[j] + ' ' + v.toFixed(2)).join('  '),
          () => {
            editing = editing === i ? null : i
            cx = pt.xyz[0]
            cz = pt.xyz[2]
            sync()
          },
        )
        label.className = 'lsMove'
        label.title = 'Выбрать точку для переноса'
        label.setAttribute('aria-pressed', String(i === slot()))
        const floors = nav.lookup?.layers(pt.xyz) || []
        if (floors.length > 1) {
          const levels = el(line, 'div', '', 'campTabs')
          for (const h of floors)
            btn(levels, 'Y ' + h.toFixed(2), () => {
              const next = probe(pt.xyz[0], pt.xyz[2], h, 0, i)
              place(next)
            }).setAttribute('aria-pressed', String(h === pt.xyz[1]))
        }
        if (p.multi && p.paired) {
          select(
            line,
            { '': 'Без остановки', binocular: 'Бинокль', guard: 'Охрана', wait: 'Ждать', sit: 'Сидеть' },
            pt.action || '',
            (v) => {
              pt.action = v
              pt.flags = v ? 2 ** i : 0
              plan.paths[index + 1].points = []
              sync()
            },
          )
          if (pt.flags) {
            const sec = el(line, 'input')
            sec.type = 'number'
            sec.min = 1
            sec.max = 300
            sec.value = pt.sec || 5
            sec.onchange = () => {
              pt.sec = Math.min(300, Math.max(1, Math.round(+sec.value) || 5))
              sec.value = pt.sec
            }
            el(line, 'span', ' сек.')
          }
        }
      })
      list.scrollTop = scroll
      redraw?.()
    }
    function probe(x, z, y, snap = 0, i = slot()) {
      const reuse =
        snap &&
        shared
          .map((a) => ({ ...a, d: Math.hypot(a.xyz[0] - x, a.xyz[2] - z) }))
          .filter((a) => a.d <= snap && (y === undefined || Math.abs(a.xyz[1] - y) < 0.6))
          .sort((a, b) => a.d - b.d)[0]
      const xyz = reuse ? [...reuse.xyz] : [x, y ?? p.points[i]?.xyz[1] ?? it.xyz[1], z]
      try {
        check(!nav.loading, 'Загрузка навигации…')
        const offGrid = p.look || p.field === 'center_point'
        const node = nav.lookup ? logicVertex(nav.lookup, xyz, offGrid) : null
        if (nav.lookup) {
          check(node, 'Нет AI-сетки')
          const h = nav.lookup.height(node.level_vertex_id)
          if (y !== undefined && !offGrid) check(Math.abs(y - h) < 1.3, 'Нет AI-сетки на этом этаже')
          const surface = (y !== undefined || reuse) && (offGrid || p.field === 'path_main')
          if (!surface) xyz[1] = h
        }
        const anchor = targets?.[i] || prev?.points[0]
        if (p.look)
          check(
            anchor && Math.hypot(anchor.xyz[0] - xyz[0], anchor.xyz[2] - xyz[2]) > 0.1,
            'Слишком близко к позиции',
          )
        if (p.multi)
          check(
            !p.points.some((a, j) => j !== i && Math.hypot(...xyz.map((v, k) => a.xyz[k] - v)) < 0.1),
            'Точка уже есть',
          )
        check(i < 32, 'Максимум 32 точки')
        const conflict = sleepConflict(plan.paths, p, xyz)
        check(!conflict, 'Занято · ' + (conflict?.title || ''))
        return {
          xyz,
          node,
          i,
          color: '#9dff71',
          title:
            (reuse ? 'Использовать точку' : nav.lookup ? 'Можно поставить' : 'Приблизительно') +
            ' · Y ' +
            xyz[1].toFixed(2),
        }
      } catch (e) {
        return { xyz, error: e.message, title: e.message, color: '#ff8466' }
      }
    }
    function place({ xyz, node, i, error: reason }) {
      check(!reason, reason)
      node ??= movedVertices(xyz, '', !!p.look || p.field === 'center_point')
      check(Number.isInteger(node.level_vertex_id), 'Нет навигации рядом с точкой')
      p.points[i] = {
        flags: p.paired && !p.multi ? 1 : 0,
        label: 'wp' + String(i).padStart(2, '0'),
        ...p.points[i],
        xyz,
        ...node,
      }
      editing = null
      sync()
    }
    place.probe = probe
    redraw = map(side, place)
    btn(
      tools,
      '◈ Выбрать в 3D',
      () =>
        logicPointScene(
          level,
          p.points[slot()]?.xyz || [cx, it.xyz[1], cz],
          plan.paths,
          probe,
          (point) => {
            place(point)
            cx = point.xyz[0]
            cz = point.xyz[2]
            redraw()
          },
          view3D,
          p,
          title,
        ),
      true,
    )
    if (shared.length)
      btn(tools, 'Точки лагеря · ' + shared.length, () => {
        const d = logicPopup('Точки этого лагеря')
        for (const a of shared) {
          const result = probe(a.xyz[0], a.xyz[2], a.xyz[1])
          const button = btn(
            d,
            a.title +
              ' · ' +
              a.xyz.map((v) => v.toFixed(1)).join(' / ') +
              (result.error ? ' — ' + result.error : ''),
            () => {
              place(result)
              cx = a.xyz[0]
              cz = a.xyz[2]
              redraw()
              d.close()
            },
          )
          button.disabled = !!result.error
          button.className = 'lsSharedPoint'
        }
      })
    sync()
    btn(side, 'Убрать последнюю', () => {
      editing = null
      p.points.pop()
      if (p.paired) plan.paths[index + 1].points = []
      sync()
    })
    btn(foot, 'Назад', back)
    btn(
      foot,
      'Сохранить и дальше',
      () => {
        check(
          targets ? p.points.length === targets.length : p.points.length >= (p.multi ? 2 : 1),
          'Укажите все точки',
        )
        if (targets)
          p.points.forEach((pt, i) => {
            const target = targets[i]
            check(
              Math.hypot(target.xyz[0] - pt.xyz[0], target.xyz[2] - pt.xyz[2]) > 0.1,
              'Перенесите точку взгляда №' + (i + 1) + ' в сторону от позиции',
            )
            pt.flags = target.flags
            pt.label =
              'wp' +
              String(i).padStart(2, '0') +
              '|a=' +
              (p.action || target.action) +
              (p.action ? '|t=*' : '|t=' + 1000 * (target.sec || 5))
          })
        index++
        step()
      },
      true,
    )
  }
  function preview() {
    const side = page(
      camp ? 'Всё готово?' : 'Проверка',
      !selectedNpc.size
        ? 'Проверьте изменения перед применением. Для записи в игру скомпилируйте all.spawn.'
        : 'Изменения попадут в игру после компиляции all.spawn. Существующая логика и привязка выбранных участников будут заменены. Инвентарь сохранится.',
      false,
      4,
    )
    const empty = plan.paths.filter((p) => !p.points.length)
    const omit = (text) =>
      text
        .split('\n')
        .filter(
          (line) =>
            !empty.some((p) => line === 'path_look = ' + (camp ? p.name.slice(it.name.length + 1) : p.name)),
        )
        .join('\n')
    const logic = omit(plan.logic)
    const activePaths = plan.paths.filter((p) => p.points.length)
    const { ltx, paths } = camp
      ? mergeCampCenters(plan, omit(plan.ltx), activePaths)
      : { ltx: omit(plan.ltx), paths: activePaths }
    const updates = new Map()
    function set(o, key, value) {
      updates.set(o.r, logicReplace(updates.get(o.r) ?? values(o.r).custom_data, key, value))
    }
    if (plan.extra) {
      el(
        side,
        'strong',
        plan.radius ? 'Новая зона · радиус ' + plan.radius + ' м' : 'Новый тайник · ' + plan.extra.visual,
      )
      el(
        side,
        'p',
        plan.radius
          ? 'Условие зоны · ' + lvTitle(data.event)
          : 'Позиций в тайнике · ' + data.loot.split('\n').filter(Boolean).length,
      )
    } else if (plan.stash !== undefined) set(it, 'spawn', plan.stash)
    else if (camp) {
      updates.set(it.r, [values(it.r).custom_data.trim(), logic].filter(Boolean).join('\n\n'))
      for (const { o } of selectedNpc.values()) {
        set(o, 'logic', '')
        set(o, 'smart_terrains', '[smart_terrains]\n' + it.name + ' = true')
      }
    } else {
      set(it, 'logic', logic)
    }
    if (plan.door) {
      const door = doors.find((o) => String(o.r.id) === plan.target)
      check(!door.v.custom_data.includes('new_location.metka'), 'Выберите дверь без сценарной метки')
      set(door, 'logic', plan.door)
      el(side, 'p', 'Будет заменена логика двери · ' + door.v.name + ' (#' + door.r.id + ')')
    }
    if (human || monster) set(it, 'smart_terrains', '[smart_terrains]\nnone = true')
    if (!camp)
      for (const [r, value] of updates) {
        const summary = el(side, 'div', '', 'lsRole')
        el(summary, 'strong', values(r).name)
        el(
          summary,
          'span',
          logicDocument(value)
            .sections.map((s) => lvNames[s.name.split('@')[0]] || s.name)
            .join(' · '),
        )
      }
    if (camp) {
      for (const r of selectedNpc.values()) {
        const row = el(side, 'div', '', 'campReview')
        person(row, r.o)
        el(
          row,
          'span',
          r.night === 'same'
            ? 'Круглосуточно · ' + logicKinds[r.day]
            : '☀ ' + logicKinds[r.day] + '  ·  ☾ ' + logicKinds[r.night],
        )
      }
      for (const j of plan.jobs)
        el(side, 'p', j.title + (j.online ? ' · Онлайн' : ' · Офлайн'))
      for (const j of plan.jobs)
        for (const [key, label] of Object.entries(boundaryLabels))
          if (j[key].length) el(side, 'p', j.title + ' · ' + label + ' · ' + j[key].join(', '))
      const files = el(side, 'details')
      el(files, 'summary', 'Какие файлы изменятся?')
      el(files, 'p', 'all.spawn · ' + plan.module + '.script · ' + plan.module + '.ltx')
    }
    el(side, 'p', 'Новых маршрутов · ' + paths.length)
    btn(foot, 'Назад', back)
    btn(
      foot,
      'Применить',
      () => {
        check(level === $('location').value, 'Изменилась локация')
        check(
          plan.extra || plan.stash !== undefined || !stock.includes('new_location.metka'),
          'В объекте есть логика метки КПК. Измените её в режиме LTX.',
        )
        const action = {
          logic: true,
          label: 'Логика · ' + it.name,
          changed: [],
          paths: 0,
          camp: camp ? it.name : null,
        }
        let created
        try {
          if (plan.extra) {
            const r = cloneRow(freshPacket(plan.extra, project), fileName('alife'))
            action.added = true
            const v = values(it.r)
            updateRow(r, {
              name: (plan.radius ? 'compass_zone_' : 'compass_stash_') + r.id,
              position: v.position,
              direction: v.direction,
              game_vertex_id: v.game_vertex_id,
              level_vertex_id: v.level_vertex_id,
              distance: v.distance,
              custom_data: plan.logic || plan.stash,
              ...(plan.radius ? { 'shape0:radius': plan.radius } : {}),
            })
            r.initial = content(r)
            created = refreshItem({ r })
          }
          for (const [r, custom_data] of updates) {
            check(entries('alife').includes(r), 'Объект недоступен')
            action.changed.push({ file: r.file, id: r.id, text: drafts.get(r) })
            updateRow(r, { custom_data })
          }
          for (const p of paths) {
            copyRoute(project, {
              file: fileName('way'),
              name: p.name,
              point: { points: p.points, loop: !!p.multi, reverse: p.reverse },
            })
            action.paths++
          }
          if (camp)
            project.camps.set(it.name, {
              ...plan,
              ltx,
              paths: paths.map(({ name }) => ({ name })),
              file: it.r.file,
              way: fileName('way'),
            })
        } catch (e) {
          undoTeleport(action)
          throw e
        }
        if (created) items.push(created)
        pushChange(action)

        $('properties').close()
        for (const o of items) if (updates.has(o.r)) refreshItem(o)
        $('way').disabled = !entries('way').length
        $('way').textContent = 'Маршруты · ' + entries('way').length
        if (created) revealItem(created)
        refreshAfterEdit(created?.r || it.r)
        updateBuildState()
        $('resume').textContent = 'Логика применена · ' + it.name
      },
      true,
    )
  }

  if (camp) members()
  else roles()
}
