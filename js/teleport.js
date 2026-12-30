// sr_teleport reads the start of each named patrol, not a point index.
function teleportLogic(exit, look) {
  return (
    '[logic]\nactive = sr_teleport\n\n[sr_teleport]\npoint1 = ' + exit + '\nlook1 = ' + look + '\ntimeout = 0'
  )
}
function undoTeleport(action) {
  for (const saved of action.changed) {
    const r = project.groups.get(saved.file).find((row) => row.id === saved.id)
    if (saved.text === undefined) drafts.delete(r)
    else drafts.set(r, saved.text)
  }
  if (action.added) {
    const r = project.added.pop()
    project.groups.get(r.file).pop()
    drafts.delete(r)
  }
  for (let i = 0; i < action.paths; i++) {
    const spec = project.copies.pop()
    drafts.delete(project.groups.get(spec.file).pop())
  }
}
function applyTeleport(it, level, name, zone, choices) {
  check(level === $('location').value && entries('alife').includes(it.r), 'Изменилась локация')
  check(
    choices.every(Boolean) &&
      Math.hypot(choices[0].xyz[0] - choices[1].xyz[0], choices[0].xyz[2] - choices[1].xyz[2]) > 0.01,
    'Точки выхода и взгляда должны отличаться',
  )
  const file = fileName('way'),
    used = new Set()
  for (const [key, rows] of project.groups)
    if (key.startsWith('way_')) for (const r of rows) used.add(r.name.toLowerCase())
  const action = { teleport: true, label: 'Настройка телепорта', changed: [], paths: 0, added: false }
  const rememberRow = (r) => action.changed.push({ file: r.file, id: r.id, text: drafts.get(r) })
  let trigger = zone?.r
  try {
    const names = choices.map((p, i) => {
      if (p.route) {
        check(entries('way').includes(p.route), 'Маршрут недоступен на текущей локации')
        return p.route.name
      }
      const point = { xyz: p.xyz, ...(p.vertices || movedVertices(p.xyz, '')) }
      const base = name + (i ? '_look' : '_walk')
      // Move only our own private waypoint. Shared and hand-picked paths stay intact.
      const previous = zone?.v.custom_data.match(i ? /^look1 = (\S+)/m : /^point1 = (\S+)/m)?.[1]
      const own = previous === base && entries('way').find((r) => r.name === base)
      if (
        own &&
        values(own).points === 'p0' &&
        !choices.some((c) => c.route === own) &&
        !items.some((o) => o !== zone && o.v.custom_data?.includes(base))
      ) {
        rememberRow(own)
        updateRow(own, {
          'p0:position': point.xyz.join(','),
          'p0:game_vertex_id': point.game_vertex_id,
          'p0:level_vertex_id': point.level_vertex_id,
        })
        return base
      }
      let routeName = base,
        n = 1
      while (used.has(routeName.toLowerCase())) routeName = base + '_' + n++
      copyRoute(project, { file, name: routeName, point })
      action.paths++
      return routeName
    })
    if (trigger) rememberRow(trigger)
    else {
      trigger = cloneRow(
        freshPacket({ cls: 'space_restrictor', kind: 'restrictor', shape: 'box' }, project),
        it.r.file,
      )
      action.added = true
    }
    const v = values(it.r)
    updateRow(trigger, {
      name,
      position: v.position,
      game_vertex_id: v.game_vertex_id,
      level_vertex_id: v.level_vertex_id,
      distance: v.distance,
      custom_data: teleportLogic(...names),
    })
    if (action.added) trigger.initial = content(trigger)
  } catch (e) {
    undoTeleport(action)
    count()
    throw e
  }
  pushChange(action)
  const obj = refreshItem(zone || { r: trigger })
  if (!zone) items.push(obj)
  revealItem(obj)
  $('way').disabled = false
  $('way').textContent = 'Маршруты · ' + entries('way').length
  refreshAfterEdit(trigger)
  $('resume').textContent = 'Телепорт · ' + name + ' · новых путей: ' + action.paths
}
function openTeleport(it) {
  const level = $('location').value
  if (!level || level === 'unknown') {
    $('propError').textContent = 'Не определена локация телепорта'
    return
  }
  const dialog = $('teleport'),
    surface = $('tpMap'),
    g = surface.getContext('2d')
  const state = prepareLevel(level)
  const origin = it.xyz,
    points = []
  const name = 'compass_tp_' + it.name.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 82)
  if (items.some((o) => o.r !== it.r && o.name === it.name)) {
    $('propError').textContent = 'Сначала задайте телепорту уникальное имя.'
    return
  }
  const zone = items.find((o) => o.name === name)
  if (
    zone &&
    (zone.r.cls !== 'space_restrictor' ||
      !/^\[logic\]\s+active = sr_teleport\s+\[sr_teleport\]\s+point1 = [\w.-]+\s+look1 = [\w.-]+\s+timeout = 0\s*$/.test(
        zone.v.custom_data,
      ))
  ) {
    $('propError').textContent = 'Имя ' + name + ' уже занято или логика изменена вручную.'
    return
  }
  const choices = [null, null]
  const buttons = [$('tpExit'), $('tpLook')]
  const previous = zone
    ? [...zone.v.custom_data.matchAll(/^(?:point1|look1) = (\S+)/gm)].map((m) => m[1])
    : []
  for (const r of entries('way')) {
    const v = values(r),
      keys = v.points.split(',')
    for (const key of keys) {
      const xyz = nums(v[key + ':position'])
      if (xyz.length !== 3 || !xyz.every(Number.isFinite)) continue
      const node = Number(v[key + ':level_vertex_id']),
        vertex = Number(v[key + ':game_vertex_id'])
      const vertices =
        node < 4294967295 &&
        vertex < 65535 &&
        (project.vertices ? project.vertices[vertex] : levels[graph.findLastIndex((n) => n <= vertex)]) ===
          level
          ? { level_vertex_id: node, game_vertex_id: vertex }
          : null
      const point = {
        xyz,
        vertices,
        route: vertices && keys.length === 1 && /^[\w.-]+$/.test(r.name) ? r : null,
        caption: r.name + ' · ' + key,
      }
      points.push(point)
      if (point.route && previous.includes(r.name)) choices[previous.indexOf(r.name)] = point
    }
  }
  let x = origin[0],
    z = origin[2],
    scale = 1,
    step = 0
  const X = (a) => surface.width / 2 + (a - x) * scale,
    Y = (b) => surface.height / 2 - (b - z) * scale
  const note = (s) => ($('tpNote').textContent = s)
  function draw() {
    const w = surface.width,
      h = surface.height
    const rect = terrainRect || bounds
    const [a, b, c, d] = rect
    ;[x, z, scale] = mapView(rect, w, h, x, z)
    g.fillStyle = '#141e19'
    g.fillRect(0, 0, w, h)
    if (imageMap) g.drawImage(imageMap, X(a), Y(d), (c - a) * scale, (d - b) * scale)
    g.fillStyle = '#0c130f42'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#76ed74'
    for (const {
      xyz: [u, , v],
    } of points) {
      g.fillRect(X(u) - 4, Y(v) - 1, 9, 2)
      g.fillRect(X(u) - 1, Y(v) - 4, 2, 9)
    }
    const mark = ([u, , v], text, color) => {
      g.beginPath()
      g.arc(X(u), Y(v), 11, 0, 2 * Math.PI)
      g.fillStyle = '#111b17'
      g.fill()
      g.strokeStyle = color
      g.lineWidth = 2
      g.stroke()
      g.fillStyle = color
      g.textAlign = 'center'
      g.font = 'bold 14px sans-serif'
      g.fillText(text, X(u), Y(v) + 5)
    }
    mark(origin, 'Т', '#fff')
    g.beginPath()
    for (const p of choices) if (p) g.lineTo(X(p.xyz[0]), Y(p.xyz[2]))
    g.strokeStyle = '#ffcc62'
    g.stroke()
    choices.forEach((p, i) => {
      if (p) mark(p.xyz, String(i + 1), i ? '#6ceaff' : '#ffcc62')
      buttons[i].classList.toggle('on', step === i)
      buttons[i].textContent =
        (i ? '2 · Направление взгляда' : '1 · Место выхода') +
        '\n' +
        (p
          ? (p.route?.name || 'Новая точка') + ' · ' + p.xyz.map((n) => n.toFixed(2)).join(' / ')
          : 'Выберите на карте')
    })
    $('tpApply').disabled = !choices.every(Boolean)
  }
  function pan(dx, dy) {
    x -= dx / scale
    z += dy / scale
    draw()
  }
  function pick(e) {
    const u = e.offsetX,
      v = e.offsetY
    let snap = null,
      dist = 8
    if (!e.shiftKey)
      for (const p of points) {
        const delta = Math.hypot(X(p.xyz[0]) - u, Y(p.xyz[2]) - v)
        if (delta < dist) {
          dist = delta
          snap = p
        }
      }
    try {
      let point = snap
      if (!point) {
        const a = x + (u - surface.width / 2) / scale,
          b = z - (v - surface.height / 2) / scale
        const near = nearestVertex(
          items.map((o) => o.v),
          a,
          b,
        )
        const xyz = [a, near ? nums(near.position)[1] : origin[1], b].map((n) => +fmt(n))
        const node = movedVertices(xyz)
        if (state.lookup) xyz[1] = +fmt(state.lookup.height(node.level_vertex_id))
        point = { xyz }
      }
      const other = choices[1 - step]
      check(
        !other || Math.hypot(point.xyz[0] - other.xyz[0], point.xyz[2] - other.xyz[2]) > 0.01,
        'Выберите другую точку для направления взгляда.',
      )
      choices[step] = point
      if (!choices[1 - step]) step = 1 - step
      note(
        (snap && !snap.route ? 'Точка патруля будет скопирована. ' : '') +
          (!state.lookup ? 'Высота и вершины новых точек приблизительные. ' : '') +
          (choices.every(Boolean) ? 'Проверьте выход и направление.' : 'Укажите вторую точку.'),
      )
      draw()
    } catch (err) {
      note(err.message)
    }
  }
  $('tpLevel').textContent = $('location').selectedOptions[0].text
  $('tpApply').textContent = zone ? 'Обновить телепорт' : 'Создать телепорт'
  $('tpApply').onclick = () => {
    try {
      applyTeleport(it, level, name, zone, choices)
      dialog.close()
      $('propError').textContent = ''
      $('chooseTeleport').textContent = 'Изменить точки телепортации'
    } catch (e) {
      note(e.message)
    }
  }
  $('tpCancel').onclick = () => dialog.close()
  $('tpCenter').onclick = () => {
    x = origin[0]
    z = origin[2]
    draw()
  }
  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        step = i
        draw()
      }),
  )
  surface.onpointerdown = (e) => panOrPick(surface, e, pan, pick)
  wheelPan(surface, pan)
  note('Т — вход. Укажите выход и направление взгляда. Карту можно перетаскивать.')
  dialog.showModal()
  const resize = new ResizeObserver(() => {
    surface.width = surface.clientWidth
    surface.height = surface.clientHeight
    draw()
  })
  resize.observe(surface)
  dialog.onclose = () => {
    resize.disconnect()
    surface.onwheel = surface.onpointerdown = null
    for (const b of [...buttons, $('tpApply'), $('tpCenter')]) b.onclick = null
    dialog.onclose = null
  }
  draw()
}
