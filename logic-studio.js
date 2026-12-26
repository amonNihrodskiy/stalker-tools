function logicReplace(text, key, body) {
  const block = blocks(text)[key]
  if (block) {
    const start = text.lastIndexOf('[', block.start - 1)
    text = text.slice(0, start).trimEnd() + '\n\n' + text.slice(block.end)
  }
  return [text.trim(), body].filter(Boolean).join('\n\n')
}

function openLogicStudio(it) {
  const camp = it.r.cls === 'smart_terrain',
    human = it.kind === 0,
    monster = it.kind === 13
  const level = $('location').value
  const fail = (msg) => ($('propError').textContent = msg)
  if (!$('propForm').querySelector('button.primary').disabled)
    return fail('Сначала примените изменения свойств')
  if (camp && /^\s*\[smart_terrain\]/im.test(values(it.r).custom_data))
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
  const dlg = document.createElement('dialog')
  dlg.className = 'logicStudio'
  document.body.append(dlg)
  dlg.onclose = () => dlg.remove()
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
    b.onclick = run(fn)
    return b
  }
  btn(header, 'Закрыть ×', () => dlg.close())
  function select(parent, options, value, change) {
    const input = el(parent, 'select')
    for (const [key, label] of Object.entries(options)) input.add(new Option(label, key))
    input.value = value
    input.onchange = () => change(input.value)
    return input
  }
  function page(title, help, map = false) {
    body.replaceChildren()
    foot.replaceChildren()
    error.textContent = ''
    body.className = map ? 'lsMap' : ''
    const side = el(body, 'article')
    el(side, 'h2', title)
    el(side, 'p', help)
    return side
  }
  const available = camp
    ? entries('alife')
        .filter((r) => r.cls !== 'actor' && r.fields.has('character_profile'))
        .map((r) => refreshItem({ r }))
        .filter((o) => Number(o.v.health ?? 1) > 0)
        .sort((a, b) => dist(a) - dist(b))
    : []
  function dist(o) {
    return Math.hypot(...o.xyz.map((v, i) => v - it.xyz[i]))
  }
  const selectedNpc = new Map()
  const stock = values(it.r).custom_data
  const existing = blocks(stock).logic
  let custom = existing
    ? '[logic]\n' + existing.value
    : '[logic]\nactive = ' +
      (human
        ? 'remark\n\n[remark]\nanim = wait'
        : it.kind === 1
          ? 'sr_idle\n\n[sr_idle]'
          : 'ph_idle\n\n[ph_idle]')
  let manual = false,
    byInfo = false,
    condition = '',
    hit = '',
    death = ''
  function role(o) {
    return { o, name: o.name, day: monster ? 'monster' : 'guard', night: 'same' }
  }
  if (human || monster) selectedNpc.set(it.r, role(it))
  let plan,
    index = 0,
    cx = it.xyz[0],
    cz = it.xyz[2],
    zoom = 9
  function map(side, pick) {
    const canvas = el(body, 'canvas'),
      g = canvas.getContext('2d')
    let drag, terrain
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
      dot(it, '#ffbd43', it.name)
      if (!pick)
        for (const o of available)
          dot(o, selectedNpc.has(o.r) ? '#87ff83' : '#addefa', zoom > 15 ? o.name : '')
      else
        for (const [i, p] of plan.paths.entries()) {
          g.beginPath()
          for (const pt of p.points) g.lineTo(X(pt.xyz[0]), Y(pt.xyz[2]))
          g.strokeStyle = '#ffd87a'
          g.stroke()
          p.points.forEach((pt, j) => dot(pt, i === index ? '#9dff71' : '#b2d6fc', String(j + 1)))
        }
    }
    canvas.onwheel = (e) => {
      e.preventDefault()
      const old = zoom
      zoom = Math.min(150, Math.max(0.2, zoom * Math.exp(-e.deltaY * 0.002)))
      cx += (e.offsetX - canvas.width / 2) * (1 / old - 1 / zoom)
      cz -= (e.offsetY - canvas.height / 2) * (1 / old - 1 / zoom)
      drawMap()
    }
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId)
      drag = { x: e.offsetX, y: e.offsetY, cx, cz }
    }
    canvas.onpointermove = (e) => {
      if (!drag) return
      cx = drag.cx - (e.offsetX - drag.x) / zoom
      cz = drag.cz + (e.offsetY - drag.y) / zoom
      drawMap()
    }
    canvas.onpointerup = (e) => {
      const d = drag
      drag = null
      if (!d || Math.hypot(e.offsetX - d.x, e.offsetY - d.y) > 4) return
      run(() => {
        if (pick)
          pick(cx + (e.offsetX - canvas.width / 2) / zoom, cz - (e.offsetY - canvas.height / 2) / zoom)
        else {
          const distance = (o) => Math.hypot(X(o.xyz[0]) - e.offsetX, Y(o.xyz[2]) - e.offsetY)
          const o = available.filter((o) => distance(o) <= 12).sort((a, b) => distance(a) - distance(b))[0]
          if (o) o.input.click()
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
    el(side, 'small', 'Колесо — масштаб · Потяните карту для перемещения')
    return drawMap
  }
  function members() {
    const side = page(
      '01   Участники',
      'Отметьте сталкеров на карте или в списке. Ближайшие показаны первыми.',
      true,
    )
    const redraw = map(side),
      list = el(side, 'div', '', 'lsMembers')
    const next = btn(
      foot,
      'Назначить роли',
      () => {
        check(selectedNpc.size, 'Выберите хотя бы одного сталкера')
        roles()
      },
      true,
    )
    function sync() {
      next.textContent = 'Назначить роли · ' + selectedNpc.size
      redraw()
    }
    for (const o of available) {
      const label = el(list, 'label'),
        input = (o.input = el(label, 'input'))
      input.type = 'checkbox'
      input.checked = selectedNpc.has(o.r)
      el(label, 'span', o.name + ' · ' + Math.round(dist(o)) + ' м')
      el(label, 'small', o.v.character_profile)
      input.onchange = () => {
        if (input.checked) selectedNpc.set(o.r, role(o))
        else selectedNpc.delete(o.r)
        sync()
      }
    }
    sync()
  }
  let mode = it.kind === 1 ? 'on_actor_inside' : 'door',
    flag = '',
    delay = 5000
  function roles() {
    const side = page(
      camp ? '02   Распорядок лагеря' : 'Поведение объекта',
      byInfo
        ? 'Укажите существующую инфопорцию и поведение до и после её получения.'
        : selectedNpc.size
          ? 'День с 06 до 21 часа. Для круглосуточной роли оставьте «Как днём».'
          : 'Выберите событие. Инфопорция должна существовать в игре.',
    )
    if (selectedNpc.size) {
      const opts = { ...logicKinds }
      delete opts.monster
      function info(parent, title, value, set) {
        const field = el(parent, 'input')
        field.placeholder = title
        field.value = value
        field.oninput = () => set(field.value.trim())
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
        el(line, 'strong', r.name)
        if (monster) {
          el(line, 'span', 'Замкнутый маршрут мутанта')
          continue
        }
        el(line, 'span', byInfo ? 'До' : 'День')
        select(line, opts, r.day, (v) => (r.day = v))
        el(line, 'span', byInfo ? 'После' : 'Ночь')
        select(line, { same: byInfo ? 'Без смены' : 'Как днём', ...opts }, r.night, (v) => (r.night = v))
      }
      if (human) {
        const more = el(side, 'details')
        el(more, 'summary', 'Выдать инфопорцию при попадании или гибели')
        info(more, 'При попадании', hit, (v) => (hit = v))
        info(more, 'При гибели', death, (v) => (death = v))
      }
    } else {
      const opts =
        it.kind === 1
          ? {
              on_actor_inside: 'Вход в зону',
              on_actor_outside: 'Выход из зоны',
              on_timer: 'Таймер',
              teleport: 'Телепортация',
            }
          : { door: 'Открыть дверь по инфопорции', button: 'Выдать инфопорцию при нажатии' }
      select(side, opts, mode, (v) => {
        mode = v
        roles()
      })
      if (mode !== 'teleport') {
        const input = el(side, 'input')
        input.placeholder = 'ID инфопорции'
        input.value = flag
        input.oninput = () => (flag = input.value.trim())
        if (mode === 'on_timer') {
          el(side, 'p', 'Задержка, мс')
          const time = el(side, 'input')
          time.type = 'number'
          time.value = delay
          time.oninput = () => (delay = +time.value)
        }
      }
    }
    if (camp) btn(foot, 'К участникам', members)
    else
      btn(foot, 'Своя схема LTX', () => {
        const edit = page(
          'Своя схема',
          'Задайте [logic] и связанные секции. Остальные блоки объекта сохранятся.',
        )
        const field = el(edit, 'textarea')
        field.value = custom
        field.spellcheck = false
        btn(foot, 'К шаблонам', () => {
          custom = field.value
          roles()
        })
        btn(
          foot,
          'Проверить',
          () => {
            custom = field.value.trim()
            check(
              /^\[logic\]/i.test(custom) &&
                !/^END$|^\[(spawn|smart_terrains|spawner|drop_box)\]/im.test(custom),
              'Оставьте только [logic] и секции поведения',
            )
            plan = { paths: [], logic: custom, ltx: '' }
            index = 0
            manual = true
            preview()
          },
          true,
        )
      })
    btn(
      foot,
      selectedNpc.size || mode === 'teleport' ? 'Расставить точки' : 'Проверить',
      async () => {
        manual = false
        const roles = [...selectedNpc.values()]
        if (camp) check(local && directory, 'Для записи лагеря нужна локальная папка игры')
        if (byInfo)
          check(
            condition && roles[0].night !== 'same',
            'Выберите действие после события и укажите инфопорцию',
          )
        const next = logicPlan({
          name: it.name,
          camp,
          roles,
          mode,
          flag,
          delay,
          condition: byInfo ? condition : '',
          hit,
          death,
        })
        if (camp) {
          foot.inert = true
          try {
            const source = await campFiles(directory, level)
            if (!dlg.open) return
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
          p.points = plan?.paths.find((old) => old.name === p.name && old.title === p.title)?.points || []
        }
        plan = next
        index = 0
        step()
      },
      true,
    )
  }
  function back() {
    if (!index) return roles()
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
    const side = page('Точка ' + (index + 1) + ' / ' + plan.paths.length, p.title, true)
    el(side, 'strong', p.field)
    el(
      side,
      'p',
      p.look
        ? 'Укажите направление взгляда для каждой остановки.'
        : p.multi
          ? 'Нажимайте на карту по порядку. Последняя точка соединится с первой.'
          : p.field === 'center_point'
            ? 'Укажите центр существующего костра.'
            : 'Укажите позицию на AI-сетке.',
    )
    const info = el(side, 'div'),
      list = el(side, 'div', '', 'lsMembers')
    let redraw
    function sync() {
      list.replaceChildren()
      info.textContent = targets
        ? 'Взглядов ' +
          p.points.length +
          ' из ' +
          targets.length +
          (targets[p.points.length]
            ? ' · Для точки №' + (prev.points.indexOf(targets[p.points.length]) + 1)
            : '')
        : 'Точек · ' + p.points.length
      p.points.forEach((pt, i) => {
        const line = el(list, 'div', '', 'lsPoint')
        el(line, 'small', i + 1 + ' · X ' + pt.xyz[0].toFixed(2) + '   Z ' + pt.xyz[2].toFixed(2))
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
      redraw?.()
    }
    redraw = map(side, (x, z) => {
      check(
        !targets || p.points.length < targets.length,
        'Все направления заданы. Для замены отмените последнюю точку.',
      )
      const xyz = [x, it.xyz[1], z],
        node = movedVertices(xyz, '', !!p.look || p.field === 'center_point')
      check(Number.isInteger(node.level_vertex_id), 'Нет навигации рядом с точкой')
      if (nav.lookup) xyz[1] = nav.lookup.height(node.level_vertex_id)
      if (p.look) {
        const anchor = targets?.[p.points.length] || prev.points[0]
        check(
          Math.hypot(anchor.xyz[0] - x, anchor.xyz[2] - z) > 0.1,
          'Укажите направление в стороне от позиции',
        )
      }
      if (p.multi)
        check(
          !p.points.some((a) => Math.hypot(a.xyz[0] - x, a.xyz[2] - z) < 0.1),
          'Точка уже есть в маршруте',
        )
      if (!p.multi && !targets) p.points = []
      check(p.points.length < 32, 'Максимум 32 точки')
      const i = p.points.length
      p.points.push({
        xyz,
        ...node,
        flags: p.paired && !p.multi ? 1 : 0,
        label: 'wp' + String(i).padStart(2, '0'),
      })
      if (p.paired) plan.paths[index + 1].points = []
      sync()
    })
    sync()
    btn(side, 'Убрать последнюю', () => {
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
          'Укажите все точки на карте',
        )
        if (targets)
          p.points.forEach((pt, i) => {
            const target = targets[i]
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
      'Проверка',
      'Изменения попадут в игру после компиляции all.spawn. Существующая логика и привязка выбранных сталкеров будут заменены. Инвентарь сохранится.',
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
    const logic = omit(plan.logic),
      ltx = omit(plan.ltx),
      paths = plan.paths.filter((p) => p.points.length)
    const updates = new Map()
    function set(o, key, value) {
      updates.set(o.r, logicReplace(updates.get(o.r) ?? values(o.r).custom_data, key, value))
    }
    if (camp) {
      updates.set(it.r, [values(it.r).custom_data.trim(), logic].filter(Boolean).join('\n\n'))
      for (const { o } of selectedNpc.values()) {
        set(o, 'logic', '')
        set(o, 'smart_terrains', '[smart_terrains]\n' + it.name + ' = true')
      }
    } else {
      set(it, 'logic', logic)
      if (!manual && (human || monster)) set(it, 'smart_terrains', '[smart_terrains]\nnone = true')
    }
    for (const [r, value] of updates) {
      const details = el(side, 'details')
      details.open = r === it.r
      el(details, 'summary', values(r).name + ' · custom_data')
      el(details, 'pre', value)
      const old = values(r).custom_data
      if (old) {
        const before = el(details, 'details')
        el(before, 'summary', 'До изменения')
        el(before, 'pre', old)
      }
    }
    if (camp) {
      el(side, 'strong', plan.module + '.script и ' + plan.module + '.ltx · ' + plan.jobs.length + ' смен')
      el(side, 'pre', ltx)
    }
    el(side, 'p', 'Новых маршрутов · ' + paths.length)
    btn(foot, 'Назад', back)
    btn(
      foot,
      'Применить',
      () => {
        check(level === $('location').value, 'Изменилась локация')
        check(
          manual || !stock.includes('new_location.metka'),
          'В объекте есть логика метки КПК. Используйте свою схему LTX для её сохранения.',
        )
        const action = {
          logic: true,
          label: 'Логика · ' + it.name,
          changed: [],
          paths: 0,
          camp: camp ? it.name : null,
        }
        try {
          for (const [r, custom_data] of updates) {
            check(entries('alife').includes(r), 'Объект недоступен')
            action.changed.push({ file: r.file, id: r.id, text: drafts.get(r) })
            updateRow(r, { custom_data })
          }
          for (const p of paths) {
            copyRoute(project, {
              file: fileName('way'),
              name: p.name,
              point: { points: p.points, loop: !!p.multi },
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
        pushChange(action)
        dlg.close()
        $('properties').close()
        for (const o of items) if (updates.has(o.r)) refreshItem(o)
        $('way').disabled = !entries('way').length
        $('way').textContent = 'Маршруты · ' + entries('way').length
        refreshAfterEdit(it.r)
        updateBuildState()
        $('resume').textContent = 'Логика применена · ' + it.name
      },
      true,
    )
  }
  dlg.showModal()
  if (camp) members()
  else roles()
}
