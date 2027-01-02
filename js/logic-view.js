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
  if (fn) s.onchange = () => fn(s.value)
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
async function pickInfo(value, done, allowCreate = true, context = null) {
  const d = logicPopup('Инфопорции игры')
  d.classList.add('infoBrowser')
  const layout = lv(d, 'div', '', 'infoLayout')
  const left = lv(layout, 'section'),
    right = lv(layout, 'section')
  lv(left, 'strong', context ? 'Разделы' : 'Файлы игры')
  const all = context ? 'Раздел не выбран' : 'Все файлы'
  const heading = lv(right, 'strong', all)
  function query(box, label) {
    const field = lv(box, 'input')
    field.type = 'search'
    field.placeholder = label
    field.setAttribute('aria-label', label)
    return field
  }
  const filter = query(left, context ? 'Найти раздел…' : 'Найти XML-файл…'),
    search = query(right, 'Найти инфопорцию…')
  const sources = lv(left, 'div', '', 'infoSources')
  const list = lv(right, 'div', '', 'lvInfo')
  const note = lv(d, 'div', 'Чтение config/gameplay…', 'infoFooter')
  note.setAttribute('aria-live', 'polite')
  search.focus()
  try {
    const { ids, byFile, missing } = context ? context.index() : await logicInfos()
    if (!d.open) return
    const files = [...byFile.keys()].sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }))
    const short = context?.label || ((path) => path.replace(/^config\/gameplay\//, ''))
    let selected = ids.get(value) || (context ? files.find((p) => byFile.get(p).size) || files[0] : '')
    const create = allowCreate
      ? lvButton(d.querySelector('.lvBar'), '＋ Создать инфопорцию', () => {
          if (context) return context.create(selected, (id) => { done(id); d.close() })
          if (!selected) {
            note.textContent = 'Выберите файл слева, в котором сохранить инфопорцию.'
            filter.focus()
            return
          }
          createPortion(selected, (id) => {
            done(id)
            d.close()
          })
        })
      : null
    if (create) create.className = 'primary'
    const buttons = new Map()
    function source(path, label, count) {
      const b = lvButton(sources, '', () => {
        selected = path
        draw()
      })
      b.title = context ? label : path || 'Искать во всех доступных файлах'
      lv(b, 'span', label)
      lv(b, 'small', String(count))
      buttons.set(path, b)
    }
    if (!context) source('', all, ids.size)
    for (const file of files) source(file, short(file), byFile.get(file).size)
    const none = lv(sources, 'small', context ? 'Раздел не найден' : 'Файл не найден')
    none.hidden = true
    filter.oninput = () => {
      const q = filter.value.toLowerCase().trim()
      for (const [file, b] of buttons) b.hidden = !!file && !short(file).toLowerCase().includes(q)
      none.hidden = !q || files.some((file) => !buttons.get(file).hidden)
    }
    function draw() {
      for (const [file, b] of buttons) b.setAttribute('aria-pressed', file === selected)
      heading.textContent = selected ? short(selected) : all
      const q = search.value.trim().toLowerCase()
      const pool = selected ? byFile.get(selected) : ids
      const matches = [...pool.keys()].filter((id) => id.toLowerCase().includes(q)).sort()
      if (create)
        create.title = selected ? 'Добавить в ' + short(selected) : context ? 'Выбрать раздел' : 'Сначала выберите XML-файл слева'
      list.replaceChildren()
      list.scrollTop = 0
      note.replaceChildren()
      lv(note, 'span', 'Найдено ' + matches.length + ' из ' + pool.size)
      if (missing.length)
        lv(note, 'small', 'Недоступно файлов · ' + missing.length).title = missing.join('\n')
      if (!matches.length)
        lv(
          list,
          'p',
          !ids.size
            ? 'Проверьте файлы в config/gameplay.'
            : q
              ? 'Совпадений нет. Измените запрос или выберите другой файл.'
              : 'В этом файле нет своих инфопорций.',
        )
      let count = 0
      const selectedIndex = matches.indexOf(value)
      function more() {
        for (const id of matches.slice(
          count,
          count + (count === 0 ? Math.max(100, selectedIndex + 1) : 100),
        )) {
          const b = lvButton(list, '', () => {
            done(id)
            d.close()
          })
          lv(b, 'span', id)
          if (!selected && !context) lv(b, 'small', short(ids.get(id)))
          b.setAttribute('aria-pressed', id === value)
        }
        count = list.children.length
        if (count < matches.length) {
          const next = lvButton(list, 'Показать ещё', () => {
            next.remove()
            more()
          })
          next.className = 'infoMore'
        }
      }
      more()
      if (!q) list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'center' })
    }
    buttons.get(selected)?.scrollIntoView({ block: 'nearest' })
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
  death: 'При гибели',
  hit: 'При попадании',
  mob_home: 'Территория логова',
  mob_walker: 'Обход мутанта',
  mob_jump: 'Прыжок мутанта',
  path_home: 'Центр логова',
  home_min_radius: 'Внутренний радиус, м',
  home_max_radius: 'Внешний радиус, м',
  aggressive_home: 'Агрессивная защита',
  walker: 'Маршрут',
  kamp: 'Костёр',
  camper: 'Пост',
  remark: 'Сценка',
  target: 'Куда смотреть',
  on_actor_dist_le_nvis: 'Игрок подошёл',
  on_actor_dist_ge_nvis: 'Игрок отошёл',
  patrol: 'Патруль',
  sleeper: 'Сон',
  ph_code: 'Кодовый замок',
  ph_door: 'Дверь',
  ph_button: 'Кнопка',
  sr_idle: 'Ожидание',
  sr_teleport: 'Телепорт',
  active: 'Начальное состояние',
  code: 'Код доступа',
  locked: 'Замок',
  closed: 'Положение двери',
  path_walk: 'Путь движения',
  path_look: 'Направление взгляда',
  path_main: 'Основной маршрут',
  center_point: 'Центр костра',
  type: 'Тип',
  capacity: 'Вместимость',
  on_code: 'Верный код',
  on_press: 'Нажатие',
  on_info: 'Проверка событий',
  on_timer: 'Таймер',
  on_actor_inside: 'Вход в зону',
  on_actor_outside: 'Выход из зоны',
  on_death: 'Гибель',
  on_hit: 'Попадание',
  anim: 'Анимация',
  meet: 'Встреча',
  meet_state: 'Реакция, если оружие убрано',
  meet_state_wpn: 'Реакция на оружие',
  victim: 'Взгляд, если оружие убрано',
  victim_wpn: 'Взгляд при виде оружия',
  use: 'Диалог без оружия',
  use_wpn: 'Диалог с оружием',
  meet_dialog: 'Начало диалога',
  synpairs: 'Анимация и голос',
  abuse: 'Раздражение',
  zone: 'Реакция в зоне',
  combat_ignore_cond: 'Игнорировать бой',
  cfg: 'Файл сценария',
  cond: 'Когда действует',
  groups: 'Группы персонажей',
  squad: 'Отряд',
  stay: 'Время в лагере',
  idle: 'Пауза',
  respawn: 'Пополнение',
  on_use: 'При использовании',
  on_signal: 'По сигналу',
  on_game_timer: 'Игровой таймер',
  on_actor_dist_le: 'Игрок подошёл',
  on_actor_dist_ge: 'Игрок отошёл',
  snd_open_start: 'Начало открытия',
  snd_open_stop: 'Конец открытия',
  snd_close_start: 'Начало закрытия',
  snd_close_stop: 'Конец закрытия',
  snd_init: 'Звук при попытке открыть',
  tip_open: 'Подсказка открытия',
  tip_close: 'Подсказка закрытия',
  tooltip: 'Подсказка',
  snd: 'Звук',
  light_on: 'Фонари',
  usable: 'Доступность',
  wakeable: 'Поза сна',
  radius: 'Радиус',
  timeout: 'Задержка',
  point: 'Точка выхода',
  look: 'Направление взгляда',
  path_move: 'Путь полёта',
}
function lvTitle(name) {
  const label = lvNames[name.split('@')[0].replace(/\d+$/, '')]
  const state = name.split('@')[1]
  const short = { closed: 'Закрыта', open: 'Открыта', locked: 'Заперта', unlocked: 'Отперта' }[state]
  return label ? label + (state ? ' · ' + (short || state) : '') : name
}
const lvHelp = {
  active: 'С этого состояния объект начинает работу.',
  cond: 'Правило действует, когда выполнены все условия варианта.',
  capacity: 'Сколько персонажей могут одновременно жить в лагере.',
  groups: 'Номера групп для участников лагеря. Несколько номеров разделяйте запятыми.',
  squad: 'Номер отряда, который получат участники лагеря.',
  stay: 'Минимальное и максимальное время пребывания в часах.',
  respawn: 'Имя точки пополнения, из которой приходят новые участники.',
  closed: 'В каком положении будет дверь при переходе в это состояние.',
  locked: 'Запертую дверь игрок не сможет открыть вручную.',
  on_use: 'Сработает, когда игрок нажмёт клавишу действия (обычно F).',
  on_info: 'Игра проверяет условия и выбирает первый подходящий вариант.',
  on_code: 'Что произойдёт после ввода правильного кода.',
  on_press: 'Что произойдёт при нажатии на кнопку.',
  on_timer: 'Задержка в миллисекундах с момента входа в состояние. 1000 мс = 1 секунда.',
  on_game_timer: 'Задержка в секундах игрового времени.',
  on_actor_inside: 'Срабатывает, когда игрок находится внутри зоны.',
  on_actor_outside: 'Срабатывает, когда игрок находится за пределами зоны.',
  on_actor_dist_le: 'Срабатывает, если игрок не дальше указанного числа метров.',
  on_actor_dist_ge: 'Срабатывает, если игрок дальше указанного числа метров.',
  target: 'actor означает, что персонаж смотрит на игрока.',
  snd: 'Тема, которую игра воспроизведёт на этом этапе.',
  on_signal: 'Переход сработает, когда текущий этап отправит этот сигнал.',
  on_death: 'Как игра отреагирует на гибель персонажа.',
  on_hit: 'Как игра отреагирует на попадание в объект.',
  snd_open_start: 'Звук, с которого начинается движение двери при открытии.',
  snd_open_stop: 'Звук в момент полного открытия двери.',
  snd_close_start: 'Звук, когда дверь начинает закрываться.',
  snd_close_stop: 'Звук в момент полного закрытия двери.',
  tip_open: 'Текст, который увидит игрок, наведя прицел на закрытую дверь.',
  tip_close: 'Текст, который увидит игрок, наведя прицел на открытую дверь.',
  path_home: 'Первая точка маршрута задаёт центр территории мутанта.',
  home_min_radius: 'Радиус внутренней зоны вокруг центра логова.',
  home_max_radius: 'Внешняя граница территории вокруг центра логова.',
  aggressive_home: 'Включает агрессивную защиту территории мутантом.',
  path_walk: 'По этим точкам персонаж передвигается.',
  path_look: 'На эти точки персонаж смотрит во время остановок.',
  path_main: 'Основной путь, который использует эта схема.',
  path_move: 'Вертолёт пролетит точки в порядке их номеров.',
  center_point: 'Центр костра, вокруг которого разместятся персонажи.',
  point: 'Куда попадёт игрок после телепортации.',
  look: 'Куда будет направлен взгляд после телепортации.',
  radius: 'Расстояние от центра в метрах.',
  anim: 'Имя анимации, которую должна поддерживать модель.',
  meet: 'Правила общения персонажа с игроком.',
  meet_state:
    'Как персонаж реагирует, когда игрок убрал оружие. Слева от | указано расстояние в метрах, справа — анимация и звуковая тема через @.',
  meet_state_wpn:
    'Как персонаж реагирует, если игрок держит оружие в руках. Можно задать другую анимацию и реплику для каждой дистанции.',
  victim:
    'Куда смотрит персонаж, когда игрок убрал оружие. После расстояния укажите actor для игрока, nil для отсутствия цели или сюжетный ID другого персонажа.',
  victim_wpn:
    'Куда смотрит персонаж, если игрок держит оружие. Например, 3|actor направляет взгляд на игрока в пределах 3 м.',
  use: 'Может ли игрок заговорить с персонажем, убрав оружие.',
  use_wpn: 'Можно ли начать разговор с оружием в руках. Если запретить, игроку придётся убрать оружие.',
  meet_dialog: 'Идентификатор диалога, с которого начинается разговор.',
  synpairs: 'Какие движения и реплики нужно синхронизировать. Укажите пары анимация@звуковая_тема через |.',
  abuse: 'Может ли персонаж раздражаться, если игрок пытается заговорить в неподходящий момент.',
  zone: 'Как отреагирует персонаж, заметив игрока в указанной зоне. Сначала задайте имя зоны, затем через | анимацию и звук.',

  combat_ignore_cond: 'Пока условия выполнены, персонаж игнорирует бой.',
  code: 'Цифры, которые нужно ввести на панели.',
}
function routePickerButton(parent, camp, key, value, origin, done) {
  const title = (v) => (v ? (camp ? camp + '_' : '') + v : 'Выбрать на карте')
  const button = lvButton(parent, title(value), () =>
    pickLogicRoute(camp, key, value, origin, (v) => {
      value = v
      button.textContent = title(v)
      done(v)
    }),
  )
  button.className = 'routeChoice'
  return button
}
async function pickLogicRoute(camp, key, current, origin, done) {
  const level = $('location').value
  const prefix = camp ? camp + '_' : ''
  const suffix = '_' + key.replace(/^path_/, '')
  const rows = entries('way')
    .filter((r) => r.name.startsWith(prefix))
    .map(readRoute)
    .filter((t) => t.points.length)
  const d = logicPopup(
    (key === 'path_look' ? 'Куда смотреть' : 'Выбор маршрута') +
      ' · ' +
      $('location').selectedOptions[0].text,
  )
  d.classList.add('lvDoors', 'routeBrowser')
  if (!rows.length) {
    lv(
      d,
      'p',
      camp ? 'Нет точек с префиксом ' + prefix + ' на этой локации.' : 'На этой локации нет маршрутов.',
    )
    return
  }
  for (const t of rows) {
    t.id = t.r.name.slice(prefix.length)
    t.distance = origin
      ? Math.min(...t.points.map(({ xyz }) => Math.hypot(xyz[0] - origin[0], xyz[2] - origin[2])))
      : 0
    t.type = t.id.endsWith('_look')
      ? 'Взгляд'
      : t.id.endsWith('_walk')
        ? 'Движение'
        : t.id.includes('center')
          ? 'Центр'
          : 'Другие'
  }
  rows.sort(
    (a, b) =>
      Number(b.r.name.endsWith(suffix)) - Number(a.r.name.endsWith(suffix)) ||
      a.distance - b.distance ||
      a.id.localeCompare(b.id, 'ru', { numeric: true }),
  )
  const grid = lv(d, 'div', '', 'lvDoorGrid'),
    side = lv(grid, 'div'),
    search = lv(side, 'input')
  search.type = 'search'
  search.placeholder = 'Маршрут или точка…'
  const category = lvSelect(
    side,
    { '': 'Все точки', Движение: 'Движение', Взгляд: 'Взгляд', Центр: 'Центр', Другие: 'Другие' },
    '',
    filter,
  )
  const list = lv(side, 'div', '', 'lvInfo')
  const stage = lv(grid, 'div'),
    tools = lv(stage, 'div', '', 'lvBar')
  const canvas = lv(stage, 'canvas'),
    ctx = canvas.getContext('2d')
  const caption = lv(stage, 'div', '', 'lvBar'),
    desc = lv(caption, 'strong')
  const confirm = lvButton(caption, 'Выбрать маршрут', () => {
    done(chosen.id)
    d.close()
  })
  confirm.className = 'primary'
  const hint = lv(
    stage,
    'small',
    'Нажмите на точку. Колесо меняет масштаб, перетаскивание двигает карту.' +
      (origin ? ' Оранжевый ромб — объект.' : ''),
  )
  let visible = rows,
    chosen = rows.find((t) => t.id === current),
    bg,
    x = 0,
    z = 0,
    zoom = 1,
    drag
  const X = (v) => canvas.width / 2 + (v - x) * zoom,
    Y = (v) => canvas.height / 2 - (v - z) * zoom
  function fit(routes) {
    if (!routes.length) return
    let a = Infinity,
      b = Infinity,
      c = -Infinity,
      e = -Infinity
    for (const t of routes)
      for (const {
        xyz: [u, , v],
      } of t.points) {
        a = Math.min(a, u)
        b = Math.min(b, v)
        c = Math.max(c, u)
        e = Math.max(e, v)
      }
    x = (a + c) / 2
    z = (b + e) / 2
    zoom = Math.max(
      0.01,
      Math.min((canvas.clientWidth - 60) / (c - a + 12), (canvas.clientHeight - 60) / (e - b + 12), 18),
    )
    draw()
  }
  function draw() {
    canvas.width = canvas.clientWidth
    canvas.height = canvas.clientHeight
    if (bg?.image) {
      const [a, b, c, e] = bg.rect
      ctx.drawImage(bg.image, X(a), Y(e), (c - a) * zoom, (e - b) * zoom)
      ctx.fillStyle = '#0004'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    } else {
      ctx.fillStyle = '#bdc8bb'
      ctx.fillText('Схема без текстуры карты', 12, 18)
    }
    function paint(t, active) {
      const color = active ? '#ffda66' : t.type === 'Взгляд' ? '#c2a3ff' : '#78dbff'
      ctx.globalAlpha = active ? 1 : chosen ? 0.55 : 0.85
      ctx.strokeStyle = color
      ctx.lineWidth = active ? 3 : 1
      for (const p of t.points)
        for (const l of p.targets) {
          const q = t.byKey.get(l.key)
          if (!q) continue
          const a = X(p.xyz[0]),
            b = Y(p.xyz[2]),
            u = X(q.xyz[0]),
            v = Y(q.xyz[2])
          ctx.beginPath()
          ctx.moveTo(a, b)
          ctx.lineTo(u, v)
          ctx.stroke()
          if (active) {
            ctx.save()
            ctx.translate(a + (u - a) * 0.63, b + (v - b) * 0.63)
            ctx.rotate(Math.atan2(v - b, u - a))
            ctx.beginPath()
            ctx.moveTo(-7, -5)
            ctx.lineTo(0, 0)
            ctx.lineTo(-7, 5)
            ctx.stroke()
            ctx.restore()
          }
        }
      ctx.strokeStyle = '#132024'
      ctx.lineWidth = 1.5
      for (const [i, p] of t.points.entries()) {
        const u = X(p.xyz[0]),
          v = Y(p.xyz[2])
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(u, v, active ? 9 : 4, 0, 2 * Math.PI)
        ctx.fill()
        ctx.stroke()
        if (active) {
          ctx.fillStyle = '#151613'
          ctx.font = 'bold 11px sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText(i + 1, u, v + 4)
        }
      }
    }
    for (const t of visible) if (t !== chosen) paint(t, false)
    if (chosen) paint(chosen, true)
    ctx.globalAlpha = 1
    if (origin) {
      ctx.save()
      ctx.translate(X(origin[0]), Y(origin[2]))
      ctx.rotate(Math.PI / 4)
      ctx.strokeStyle = '#ff9024'
      ctx.lineWidth = 3
      ctx.strokeRect(-10, -10, 20, 20)
      ctx.restore()
    }
  }
  function select(t, focus = false) {
    chosen = t
    confirm.disabled = !t
    desc.textContent = t
      ? t.r.name + ' · Точек ' + t.points.length
      : 'Выберите точку на карте или маршрут в списке'
    for (const b of list.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.value === t?.id))
    list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
    if (focus && t) fit([t])
    else draw()
  }
  function filter() {
    const q = search.value.toLowerCase().trim()
    visible = rows.filter(
      (t) =>
        (!category.value || category.value === t.type) &&
        (!q || t.r.name.toLowerCase().includes(q) || t.points.some((p) => p.name?.toLowerCase().includes(q))),
    )
    list.replaceChildren()
    for (const t of visible) {
      const b = lvButton(list, '', () => select(t, true))
      b.value = t.id
      lv(b, 'strong', t.id)
      lv(
        b,
        'small',
        t.type + ' · Точек ' + t.points.length + (origin ? ' · ' + Math.round(t.distance) + ' м' : ''),
      )
    }
    if (!visible.length) lv(list, 'p', 'Нет подходящих точек')
    select(visible.includes(chosen) ? chosen : null)
    fit(visible)
  }
  search.oninput = filter
  lvButton(tools, 'Все на карте', () => {
    search.value = category.value = ''
    filter()
  })
  lvButton(tools, 'К маршруту', () => fit(chosen ? [chosen] : visible))
  if (origin)
    lvButton(tools, 'К объекту', () => {
      x = origin[0]
      z = origin[2]
      zoom = 6
      draw()
    })
  canvas.onwheel = (e) => {
    e.preventDefault()
    const old = zoom
    zoom = Math.max(0.01, Math.min(240, zoom * Math.exp(-e.deltaY * 0.002)))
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
  canvas.onpointercancel = () => (drag = null)
  canvas.onpointerup = (e) => {
    const start = drag
    drag = null
    if (!start || Math.hypot(start.u - e.offsetX, start.v - e.offsetY) > 4) return
    const hits = []
    for (const t of visible) {
      let dist = 14
      for (const p of t.points)
        dist = Math.min(dist, Math.hypot(X(p.xyz[0]) - e.offsetX, Y(p.xyz[2]) - e.offsetY))
      if (dist < 14) hits.push({ t, dist })
    }
    if (!hits.length) return
    hits.sort((a, b) => a.dist - b.dist)
    const near = hits.filter((h) => h.dist < hits[0].dist + 2)
    select(near[(near.findIndex((h) => h.t === chosen) + 1) % near.length].t)
    hint.textContent =
      near.length > 1
        ? 'Совпадают несколько маршрутов. Нажмите ещё раз, чтобы переключить.'
        : 'Жёлтые точки и стрелки показывают выбранный маршрут.'
  }
  filter()
  if (chosen) fit([chosen])
  const observer = new ResizeObserver(draw)
  observer.observe(canvas)
  d.addEventListener('close', () => observer.disconnect())
  const config = levelMap(catalog, level)
  bg =
    graphical && imageMap
      ? { image: imageMap, rect: terrainRect || bounds }
      : await terrainFor(prepareLevel(level), config?.rect, config?.texture, level, bounds).catch(() => null)
  if (d.open) draw()
}

function logicEditField(parent, field, change, sections, camp, section, origin) {
  const row = lv(parent, 'div', '', 'lvField')
  const key = field.key.replace(/\d+$/, '')
  const label = lv(row, 'div', '', 'lvLabel')
  const isCamp = section === 'smart_terrain'
  const name =
    isCamp && key === 'type'
      ? 'Тип лагеря'
      : isCamp && key === 'cond'
        ? 'Когда включить лагерь'
        : lvNames[key] || field.key
  lv(label, 'strong', name)
  label.title = field.key
  if (name !== field.key) lv(label, 'small', field.key, 'lvTechnical')
  const hint =
    isCamp && key === 'type'
      ? 'Определяет набор работ. Имя должно совпадать с типом в скрипте лагеря.'
      : isCamp && key === 'cond'
        ? 'Инфопорция — отметка о событии в игре. «Если нет» означает, что у игрока ещё нет этой отметки.'
        : section === 'smart_terrains'
          ? 'Разрешает персонажу работать в этом лагере.'
          : lvHelp[key]
  const area = lv(row, 'div')
  const set = (v) => {
    field.value = v
    if (camp) row.dispatchEvent(new Event('logicedit', { bubbles: true }))
    change()
  }
  const val = field.value
  if ((key === 'use' || key === 'use_wpn') && /^(true|false|self)$/.test(val)) {
    lvSelect(
      area,
      { true: 'Игрок может заговорить', false: 'Разговор запрещён', self: 'Персонаж заговорит первым' },
      val,
      set,
    )
  } else if (key === 'wakeable' && /^(true|false|0|1|yes|no)$/i.test(val)) {
    const pair = lv(area, 'div', '', 'lvPair')
    pair.setAttribute('role', 'group')
    pair.setAttribute('aria-label', name)
    const initial = /^(true|1|yes)$/i.test(val)
    sleepPoses.forEach((label, i) => {
      const seated = i === 1
      const button = lvButton(pair, label, () => {
        for (const b of pair.children) b.setAttribute('aria-pressed', String(b === button))
        set(seated === initial ? val : String(seated))
      })
      button.setAttribute('aria-pressed', String(seated === initial))
    })
  } else if (/^(true|false)$/i.test(val)) {
    const pair = lv(area, 'div', '', 'lvPair')
    pair.setAttribute('role', 'group')
    pair.setAttribute('aria-label', name)
    const labels =
      key === 'closed' ? ['Закрыта', 'Открыта'] : key === 'locked' ? ['Заперта', 'Отперта'] : ['Да', 'Нет']
    const choose = (v) => {
      for (const b of pair.children) b.setAttribute('aria-pressed', String(v === b.value))
    }
    labels.forEach((text, i) => {
      const b = lvButton(pair, text, () => {
        choose(b.value)
        set(b.value === val.toLowerCase() ? val : b.value)
      })
      b.value = i ? 'false' : 'true'
    })
    choose(val.toLowerCase())
  } else if (/^path_|^(center_point|point\d+|look\d+)$/.test(field.key)) {
    routePickerButton(area, camp, key, val, origin, set)
  } else if (key === 'meet' && !val.includes('{')) {
    const opts = {
      '': 'Выберите правила встречи',
      no_meet: 'Не вступать в разговор',
      default_meet: 'Обычная встреча',
    }
    for (const s of sections) if (/^meet@/.test(s.name)) opts[s.name] = 'Встреча · ' + s.name.slice(5)
    lvSelect(area, opts, val, set)
  } else if (/^(active|on_\w+|cond|.*_cond|usable)$/.test(field.key)) {
    const choices = Object.fromEntries(
      sections
        .filter(
          (s) =>
            !['logic', 'spawn', 'spawner', 'smart_terrains', 'smart_terrain', 'collide'].includes(s.name),
        )
        .filter((s) => !s.name.startsWith('logic@'))
        .map((s) => [s.name, camp ? lvTitle(s.name).replace(camp + '_', '') : lvTitle(s.name)]),
    )
    row.classList.add('flowField')
    const transition = key === 'active' || key.startsWith('on_')
    const parts = logicBranches(val || 'nil').map((raw) => ({ raw }))
    function rebuild() {
      area.replaceChildren()
      for (const part of parts) {
        const group = lv(area, 'div', '', 'lvBranch')
        const number = parts.indexOf(part)
        const bar = lv(group, 'div', '', 'flowHead')
        if (parts.length > 1) lv(bar, 'strong', (number ? 'Иначе · ' : '') + 'Вариант ' + (number + 1))
        function step(cls, title) {
          const block = lv(group, 'div', '', 'flowStep ' + cls)
          lv(block, 'strong', title, 'flowTitle')
          return block
        }
        const trigger = step('trigger', 'Когда')
        const when = step('when', 'Если')
        const next = step(
          'next',
          key === 'active' ? 'Начать с этапа' : transition ? 'Перейти к этапу' : 'Результат',
        )
        const action = step('action', 'Выполнить')
        const tokens = part.raw.split(/(\{[^}]*\}|%[^%]*%)/g)
        const effectIndex = tokens.findIndex((t, i) => i % 2 && t.startsWith('%'))
        const targetIndex = effectIndex < 0 ? tokens.length - 1 : effectIndex - 1
        const sync = () => {
          part.raw = tokens.join('')
          set(parts.map((p) => p.raw).join(','))
        }
        tokens.forEach((token, i) => {
          if (!token.trim() && !(transition && i === targetIndex)) return
          if (i % 2) {
            const effect = token[0] === '%',
              items = token.slice(1, -1).match(/[!+=-]?[\w.]+(?:\([^)]*\))?|\S+/g) || []
            const box = lv(effect ? action : when, 'div', '', 'lvTokens')

            function update() {
              tokens[i] = items.length ? token[0] + items.join(' ') + token.at(-1) : ''
              sync()
              rebuild()
            }
            items.forEach((item, j) => {
              const line = lv(box, 'div', '', 'lvRule')
              if (/^[+-][\w.]+$/.test(item)) {
                const op = lvSelect(
                  line,
                  effect
                    ? { '+': 'Выдать', '-': 'Снять' }
                    : j
                      ? { '+': 'И есть', '-': 'И нет' }
                      : { '+': 'Если есть', '-': 'Если нет' },
                  item[0],
                  (sign) => {
                    items[j] = sign + item.slice(1)
                    update()
                  },
                )
                op.setAttribute(
                  'aria-label',
                  effect ? 'Действие с инфопорцией' : 'Условие наличия инфопорции',
                )
                const b = lvButton(line, item.slice(1), () =>
                  pickInfo(item.slice(1), (v) => {
                    items[j] = item[0] + v
                    update()
                  }),
                )
                b.title = 'Выбрать другую инфопорцию'
                b.className = 'lvInfoId'
              } else {
                const call = xrCall(item)
                if (call) {
                  line.classList.add('xrLine')
                  const label = xrLabels[call.name]?.[0] || call.name
                  const edit = () =>
                    pickLogicFunction(
                      effect,
                      (v) => {
                        items[j] = v
                        update()
                      },
                      item,
                    )
                  const pick = lvButton(
                    line,
                    (effect ? '' : call.sign === '!' ? 'Если не · ' : 'Если · ') + label,
                    edit,
                  )
                  pick.title = call.name
                  const arg = xrLabels[call.name]?.indexOf('sound') - 1
                  if (arg >= 0) {
                    lvButton(line, '♫ ' + (call.args[arg] || 'Выбрать звук'), () =>
                      pickSound(call.args[arg] || '', (path) => {
                        const args = call.args.slice()
                        args[arg] = path
                        items[j] = xrValue(call.sign, call.name, args)
                        update()
                      }),
                    )
                  } else if (xrLabels[call.name]?.[1] === 'item') {
                    const many = ['give_items', 'drop_npc_items'].includes(call.name)
                    const button = lvButton(
                      line,
                      '',
                      many
                        ? edit
                        : () =>
                            xrChoose('item', call.args[0], (id) => {
                              items[j] = xrValue(call.sign, call.name, [id, ...call.args.slice(1)])
                              update()
                            }),
                    )
                    const first = call.args[0]
                    const record = first ? xrItemRecord(first) : { title: 'Выбрать предмет' }
                    if (call.args.length > 1) record.subtitle = 'Ещё ' + (call.args.length - 1)
                    xrTile(button, record)
                  } else if (call.args.length) lvButton(line, call.args.join(' · '), edit)
                  else pick.classList.add('xrWide')
                } else {
                  const input = lv(line, 'input')
                  input.value = item
                  input.onchange = () => {
                    items[j] = input.value
                    update()
                  }
                }
              }
              lvButton(line, '×', () => {
                items.splice(j, 1)
                update()
              })
            })
            if (effect && items.some((item) => /^[+-]/.test(item)))
              lv(box, 'small', '«Выдать» добавляет отметку игроку, «Снять» убирает её.', 'lvEffectNote')
            lvButton(box, effect ? '+ Добавить действие' : '+ Добавить условие', () =>
              logicOperation(effect, (v) => {
                items.push(v)
                update()
              }),
            ).className = 'lvLink'
          } else {
            const m = token.match(/^(\s*(?:[^|]*\|\s*)?)([\w.@-]*)(\s*)$/)
            if (m && m[1].includes('|')) {
              const signal = key === 'on_signal'
              const original = m[1].split('|')[0].trim()
              const signals = {
                sound_end: 'Реплика закончилась',
                action_end: 'Действие завершено',
                path_end: 'Маршрут пройден',
              }
              const num =
                signal && Object.hasOwn(signals, original)
                  ? lvSelect(trigger, signals, original, null)
                  : lv(trigger, 'input')
              const description = lv(trigger, 'small')
              function explain() {
                description.textContent = signal
                  ? signals[num.value]
                    ? ''
                    : 'Название сигнала от текущего этапа'
                  : key === 'on_timer'
                    ? 'Через ' + Number(num.value) / 1000 + ' с'
                    : key.includes('dist')
                      ? 'Расстояние до игрока в метрах'
                      : key === 'on_game_timer'
                        ? 'Игровые секунды'
                        : 'Значение события'
              }
              num.value = original
              if (num.tagName === 'SELECT') description.remove()
              explain()
              num.oninput = () => {
                explain()
                m[1] = num.value + ' | '
                tokens[i] = m[1] + m[2] + m[3]
                sync()
              }
            }
            if (m && (m[2] || (transition && i === targetIndex))) {
              const destination = lvSelect(
                next,
                transition
                  ? {
                      ...(key === 'active' ? {} : { '': 'Остаться на этом этапе' }),
                      ...choices,
                      nil: 'Завершить поведение',
                    }
                  : { true: 'Да', false: 'Нет', nil: 'Нет результата' },
                m[2],
                (v) => {
                  m[2] = v
                  tokens[i] =
                    m[1] +
                    (i && v && !m[1] ? ' ' : '') +
                    v +
                    (v && i < tokens.length - 1 && !m[3] ? ' ' : m[3])
                  sync()
                  rebuild()
                },
              )
              if (
                transition &&
                choices[m[2]] &&
                camp &&
                area.closest('.lvCard')?.parentElement?.querySelector('[data-section="' + m[2] + '"]')
              )
                lvButton(next, 'Открыть этап →', () =>
                  area.dispatchEvent(
                    new CustomEvent('logicjump', { bubbles: true, detail: destination.value }),
                  ),
                ).className = 'lvLink'
            } else if (!m) {
              const input = lv(next, 'input')
              input.value = token
              input.oninput = () => {
                tokens[i] = input.value
                sync()
              }
            }
          }
        })
        for (const slot of [trigger, next]) if (slot.childElementCount === 1) slot.remove()
        if (!transition && action.childElementCount === 1) action.remove()
        if (!transition && next.childElementCount === 1 && action.childElementCount === 1)
          when.firstChild.textContent = 'Требования'

        for (const effect of [false, true]) {
          if (part.raw.includes(effect ? '%' : '{')) continue
          if (effect && !transition) continue
          const slot = effect ? action : when
          lv(slot, 'small', effect ? 'Без дополнительных действий' : 'Без условий')
          lvButton(slot, effect ? '+ Добавить действие' : '+ Добавить условие', () =>
            logicOperation(effect, (v) => {
              if (effect) part.raw += ' %' + v + '%'
              else
                part.raw = part.raw.replace(/^(\s*(?:[^|]*\|\s*)?)/, (_, prefix) => prefix + '{' + v + '} ')
              set(parts.map((p) => p.raw).join(','))
              rebuild()
            }),
          ).className = 'lvLink'
        }
        if (parts.length > 1)
          lvButton(bar, 'Убрать вариант', () => {
            parts.splice(parts.indexOf(part), 1)
            set(parts.map((p) => p.raw).join(','))
            rebuild()
          })
      }
      const variant = lvButton(area, '+ Добавить запасной вариант', () => {
        parts.push({ raw: ' nil' })
        set(parts.map((p) => p.raw).join(','))
        rebuild()
      })

      variant.className = 'flowVariant'
      variant.title = 'Проверяется, если предыдущие варианты не подошли'
      if (parts.length > 1)
        lv(
          area,
          'small',
          'Игра идёт сверху вниз и выбирает первый подходящий вариант. Вариант без условий ставьте последним.',
          'lvHint',
        )
    }
    rebuild()
  } else {
    const input = lv(area, 'input')
    input.value = val
    input.oninput = () => set(input.value)
    if (/info(por(t?ion)?)?$/.test(field.key)) infoControl(input)
    if (field.key === 'cfg') input.readOnly = true
    if (key === 'snd' || key.startsWith('snd_'))
      soundInput(
        input,
        key.startsWith('snd_') || section === 'ph_sound' ? true : section === 'sr_sound' ? false : 'npc',
      )
  }
  if (hint) {
    const help = lv(row.classList.contains('flowField') ? label : row, 'small', hint, 'lvHint')
    if (/^(meet_state|victim)(_wpn)?$/.test(key)) {
      const input = area.querySelector('input')
      const describe = () => {
        help.textContent = hint
        const parts = input.value.split('|')
        if (parts.length % 2 || /[{}%]/.test(input.value)) return
        const lines = []
        for (let i = 0; i < parts.length; i += 2) {
          const distance = parts[i].trim(),
            action = parts[i + 1].trim()
          if (!/^\d+(?:\.\d+)?$/.test(distance) || !action) return
          const [anim, sound] = action.split('@')
          const meaning = key.startsWith('victim')
            ? action === 'actor'
              ? 'смотрит на игрока'
              : action === 'nil'
                ? 'нет цели для взгляда'
                : 'цель с сюжетным ID ' + action
            : 'анимация ' + anim + (sound ? ' · звук ' + sound : '')
          lines.push('До ' + distance + ' м — ' + meaning)
        }
        for (const line of lines) lv(help, 'span', line, 'meetExplain')
      }
      if (input) {
        input.addEventListener('input', describe)
        describe()
      }
    }
  }
  if (field.key !== 'cfg')
    lvButton(row, '×', () => {
      field.remove = true
      if (camp) row.dispatchEvent(new Event('logicedit', { bubbles: true }))
      row.remove()
      change()
    }).title = 'Удалить параметр «' + name + '»'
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
function campRolePicker(parent, g, roles, initial, all, choose) {
  const categories = {
    zoneguard: 'Охрана территории',
    guard: 'Пост охраны',
    walker: 'Маршрут',
    kamp: 'У костра',
    sleeper: 'Сон',
    defend: 'Оборона',
    patrol: 'Патруль',
    camper: 'Наблюдение',
    leader: 'Лидер',
    sniper: 'Снайпер',
    volk: 'Волк',
    shustryi: 'Шустрый',
    fanat: 'Фанат',
  }
  const records = roles.map(({ name, fields }) => {
    const id = name.slice(6).replace(g.camp + '_', '')
    const [, base, num] = id.match(/^(.*?)(\d*)$/)
    const owner = g.owners?.get(name)
    const start = fields.find((f) => f.key === 'active')?.value.match(/\b(\w+)@/)?.[1]
    const shift = id.endsWith('_day')
      ? roles.some((r) => r.name === name.slice(0, -4) + '_night')
        ? ' · День'
        : ' · Круглосуточно'
      : id.endsWith('_night')
        ? ' · Ночь'
        : ''
    const title = start?.startsWith('mob_')
      ? (lvNames[start] || start) + shift
      : (categories[base] || base.replaceAll('_', ' ')) + (num ? ' № ' + num : '')
    return {
      name,
      title,
      info: owner || lvNames[start] || 'Назначает игра',
      group: owner ? 'Персональные' : 'Общие',
      id,
    }
  })
  if (all)
    records.unshift({
      name: '',
      title: 'Все роли и этапы',
      info: roles.length + ' в списке',
      group: '',
      id: '',
    })
  const picker = lvButton(parent, '', open)
  picker.className = 'roleCurrent'
  function paint(b, r) {
    b.replaceChildren()
    lv(b, 'strong', r.title)
    lv(b, 'small', r.info)
  }
  function select(r) {
    picker.value = r.name
    paint(picker, r)
    picker.title = r.name
  }
  select(records.find((r) => r.name === initial))
  if (records.length === 1) picker.disabled = true
  function open() {
    const d = logicPopup('Выберите роль')
    d.classList.add('roleBrowser')
    const search = lv(d, 'input')
    search.type = 'search'
    search.placeholder = 'Название роли, персонаж или ID…'
    const list = lv(d, 'div', '', 'roleList')
    function draw() {
      list.replaceChildren()
      const q = search.value.trim().toLowerCase()
      for (const group of ['', 'Персональные', 'Общие']) {
        const matches = records.filter(
          (r) => r.group === group && Object.values(r).join(' ').toLowerCase().includes(q),
        )
        if (!matches.length) continue
        if (group) lv(list, 'strong', group, 'roleGroup')
        for (const r of matches) {
          const b = lvButton(list, '', () => {
            select(r)
            choose(r.name)
            d.close()
          })
          paint(b, r)
          b.setAttribute('aria-pressed', String(r.name === picker.value))
          if (r.id) lv(b, 'span', r.id)
        }
      }
      if (!list.childElementCount) lv(list, 'p', 'Подходящих ролей нет')
    }
    search.oninput = draw
    draw()
    search.focus()
    list.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  }
  return picker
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
        for (const s of doc.sections) {
          if (s.remove || s.name.split('@')[0] !== 'mob_home') continue
          const radii = s.fields.filter((f) => !f.remove && /^home_(min|max)_radius$/.test(f.key))
          if (!radii.some((f) => f.value !== f.original)) continue
          const min = radii.find((f) => f.key === 'home_min_radius'),
            max = radii.find((f) => f.key === 'home_max_radius')
          check(
            radii.every((f) => f.value.trim() && Number.isFinite(+f.value) && +f.value >= 0) &&
              (!min || !max || +min.value < +max.value),
            'Проверьте радиусы логова · ' + s.name,
          )
        }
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
  const den = groups.some(
    (g) => g.camp && g.sections.some((s) => /^mob_(home|walker|jump)(@|$)/.test(s.name)),
  )
  const existing =
    !!state.cfg ||
    groups.some((g) =>
      g.sections.some((s) =>
        s.name === 'smart_terrains'
          ? s.fields.some((f) => f.key !== 'none' && f.value !== 'false')
          : s.name !== 'spawner' && s.fields.length > 0,
      ),
    )
  const bar = lv(host, 'div', '', 'lvBar lvHeading')
  lv(
    bar,
    'strong',
    state.camps.length
      ? (den ? 'Логово мутантов · ' : 'Лагерь · ') + state.camps.join(', ')
      : existing
        ? 'Текущее поведение'
        : 'Логика не задана',
  )
  const technical = lvButton(bar, 'Имена LTX', () => {
    technical.setAttribute('aria-pressed', String(host.classList.toggle('lvShowKeys')))
  })
  technical.title = 'Показать имена параметров из игровых файлов'
  technical.setAttribute('aria-pressed', 'false')
  const notices = lv(host, 'div')
  for (const msg of errors) lv(notices, 'p', msg, 'lvWarn')
  const pane = lv(host, 'div'),
    wizard = lv(host, 'div')
  const camp = it.r.cls === 'smart_terrain'
  if (!camp)
    for (const id of state.camps) {
      if (!groups.some((g) => g.camp === id))
        lv(
          notices,
          'p',
          id +
            ' · Личная роль не найдена. Лагерь может назначить работу во время игры. Общие роли доступны в свойствах лагеря.',
          'stepIntro',
        )
    }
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
      header.classList.add('lvSource')
      if (g.title !== 'В объекте') lv(header, 'strong', g.title)
      else if (visible.length <= 5) header.hidden = true
      const filter = visible.length > 5 ? lv(header, 'input') : null
      const roles = visible.filter((s) => s.name.startsWith('logic@'))
      const guide = g.camp && roles.length ? lv(entriesList, 'div', '', 'campGuide') : null
      const cards = lv(entriesList, 'div')
      const byName = new Map()
      let focus = null
      function filterCards() {
        const q = filter?.value.toLowerCase() || ''
        for (const [name, card] of byName)
          card.hidden = (focus && !focus.has(name)) || !card.dataset.filter.includes(q)
      }
      if (filter) {
        filter.placeholder = g.camp ? 'Найти этап выбранной роли' : 'Найти состояние'
        filter.oninput = filterCards
      }
      function jump(name) {
        const card = byName.get(name)
        if (!card) return
        if (filter) filter.value = ''
        if (focus) focus.add(name)
        filterCards()
        card.open = true
        card.scrollIntoView({ block: 'nearest' })
        card.querySelector('summary').focus({ preventScroll: true })
      }
      cards.addEventListener('logicjump', (e) => jump(e.detail))
      function setupRoles() {
        lv(
          guide,
          'strong',
          den ? (camp ? 'Поведение стаи' : 'Поведение мутанта') : camp ? 'Роли лагеря' : 'Роли персонажа',
        )
        const initial = roles.find((s) => g.assigned.includes(s.name)) || roles[0]
        const picker = campRolePicker(guide, g, roles, initial.name, camp, showRole)
        const steps = lv(guide, 'div', '', 'roleSteps')
        function showRole(name, reset = true) {
          steps.replaceChildren()
          if (filter && reset) {
            filter.value = ''
            filter.placeholder = name ? 'Найти этап выбранной роли' : 'Поиск по всем этапам'
          }
          focus = name ? new Set([name]) : null
          if (focus) {
            focus = new Set([...jobSections([{ sections: visible }], focus, [])].map((s) => s.name))
            lv(
              steps,
              'small',
              g.owners?.get(name)
                ? 'Связанные этапы роли'
                : camp
                  ? 'Исполнителя выбирает игра. Ниже показаны связанные этапы.'
                  : 'Связанные этапы роли',
            )
            for (const id of [name, ...[...focus].filter((id) => id !== name)]) {
              const b = lvButton(steps, id === name ? 'Старт' : lvTitle(id).replace(g.camp + '_', ''), () =>
                jump(id),
              )
              b.title = id
            }
            if (reset) for (const [id, card] of byName) card.open = id === name
          }
          filterCards()
        }
        showRole(initial.name)
        cards.addEventListener('logicedit', () => {
          if (picker.value) showRole(picker.value, false)
        })
      }
      for (const [idx, s] of visible.entries()) {
        const card = lv(cards, 'details', '', 'lvCard')
        byName.set(s.name, card)
        card.dataset.section = s.name
        card.dataset.filter = [s.name, lvTitle(s.name), ...s.fields.map((f) => f.value)]
          .join(' ')
          .toLowerCase()
        card.open = s.new || g.assigned?.includes(s.name) || (!g.camp && (idx < 2 || s === panelSection))
        const top = lv(card, 'summary', '', 'lvTop')
        const [kind, stateName] = s.name.split('@')
        const icons = {
          smart_terrain: 'M2 19L12 4L22 19ZM8 19L12 12L16 19M9 2L14 7M15 2L10 7',
          ph_door: 'M4 21V3H20V21M6 21V4L16 6V22ZM12 13H13',
          ph_code: 'M6 4H18V21H6ZM9 8H15M10 12H10.3M14 12H14.3M10 16H10.3M14 16H14.3',
          walker: 'M3 19L8 5L16 19L21 6M17 7L21 5L22 9',
        }
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        svg.setAttribute('viewBox', '0 0 24 24')
        const path = document.createElementNS(svg.namespaceURI, 'path')
        path.setAttribute('d', icons[kind] || 'M3 3H9V9H3ZM15 15H21V21H15ZM3 15H9V21H3ZM6 9V15M6 12H18V15')
        svg.append(path)
        top.append(svg)
        const title = lv(top, 'strong', g.camp && kind === 'logic' ? 'Начало роли' : lvNames[kind] || kind)
        if (stateName)
          lv(
            title,
            'span',
            '  /  ' +
              ({ closed: 'Закрыта', open: 'Открыта', locked: 'Заперта', unlocked: 'Отперта' }[stateName] ||
                stateName),
          )
        top.title = s.name
        if (g.assigned?.includes(s.name)) lv(top, 'span', 'Роль персонажа')
        lv(top, 'small', s.name, 'lvTechnical')
        const contents = lv(card, 'div')
        let loaded = false
        function draw() {
          if (!card.open || loaded) return
          loaded = true
          const intro = {
            smart_terrain:
              'Здесь задаются условия работы лагеря и число мест. Ниже выберите роль, чтобы настроить поведение её исполнителя.',
            mob_home: 'Мутант держится в районе логова. Точка задаёт центр, а радиусы — границы территории.',
            mob_walker: 'Мутант следует по точкам выбранного маршрута.',
            walker: 'Персонаж идёт по маршруту и смотрит на заданные точки во время остановок.',
            remark:
              'Персонаж выполняет анимацию или произносит реплику. Правила ниже определяют, что произойдёт дальше.',
            kamp: 'Персонаж отдыхает у костра.',
            meet: 'Здесь задаётся реакция на игрока с оружием и без него.',
          }[kind]
          if (intro) lv(contents, 'p', intro, 'stepIntro')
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
              s.name.split('@')[0],
              it.xyz,
            )
          if (kind === 'mob_home' && !s.fields.some((f) => f.key === 'aggressive_home'))
            s.fields.push({ key: 'aggressive_home', value: 'false' })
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
                  key === 'aggressive_home' || s.name === 'smart_terrains'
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
      }
      if (guide) setupRoles()
      for (const c of byName.values()) if (c.open) c.ontoggle()
      if (!g.camp || (camp && g.doc.path)) {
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
  if (camp && !features.gulag) {
    wizard.hidden = true
    lvButton(bar, '+ Создать отряд', () => squadWizard(it))
  } else if (!camp || !existing) {
    let template
    const switchMode = () => {
      if (!wizard.hidden) {
        wizard.hidden = true
        technical.hidden = false
        pane.hidden = false
        template.textContent = camp ? 'Создать лагерь' : 'Новый сценарий'
        return
      }
      if (!$('propForm').querySelector(':scope > .row button.primary').disabled) {
        $('propError').textContent = 'Сначала примените изменения свойств'
        return
      }
      wizard.hidden = false
      pane.hidden = true
      technical.hidden = camp
      template.textContent = camp ? 'Ручная настройка' : 'К состояниям'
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
