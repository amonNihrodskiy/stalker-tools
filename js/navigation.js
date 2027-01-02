function nearestVertex(rows, x, z) {
  let nearest,
    dist = Infinity
  for (const v of rows) {
    const [a, , b] = nums(v.position)
    if (+v.level_vertex_id === 4294967295 || +v.game_vertex_id === 65535) continue
    const d = Math.hypot(a - x, b - z)
    if (d < dist) {
      nearest = v
      dist = d
    }
  }
  return nearest
}
// Once the drag threshold is crossed the gesture stays a pan, even when
// the pointer returns to its initial position before release.
function panOrPick(surface, down, pan, pick) {
  if (!down.isPrimary || down.button !== 0) return
  const id = down.pointerId
  let moved = false,
    last = down
  const controller = new AbortController()
  function move(e) {
    if (e.pointerId !== id) return
    const dx = e.clientX - down.clientX,
      dy = e.clientY - down.clientY
    moved ||= Math.hypot(dx, dy) >= 5
    if (moved) {
      surface.classList.add('panning')
      pan(e.clientX - last.clientX, e.clientY - last.clientY)
      last = e
    }
  }
  function end(e) {
    if (e.pointerId !== id) return
    controller.abort()
    surface.classList.remove('panning')
    if (e.type !== 'pointerup') return
    move(e)
    surface.classList.remove('panning')
    if (!moved) pick(e)
  }
  surface.setPointerCapture(id)
  surface.addEventListener('pointermove', move, { signal: controller.signal })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    surface.addEventListener(type, end, { signal: controller.signal })
}
function chooseDestination(existing, origin) {
  showXYZ($('entrance'), '1 · Вход — ' + $('location').selectedOptions[0].text, nums(origin))
  const dialog = $('destination'),
    level = $('destLevel'),
    surface = $('destMap'),
    g = surface.getContext('2d')
  const options = [...$('location').options].filter(
    (o) => o.value !== 'unknown' && activeRows('alife_' + o.value + '.ltx').length,
  )
  level.replaceChildren(...options.map((o) => new Option(o.text, o.value)))
  level.value =
    options.find((o) => o.value === existing?.dest_level_name.toLowerCase())?.value ||
    options.find((o) => o.value !== $('location').value)?.value ||
    options[0].value
  let x,
    z,
    s,
    rect,
    texture,
    points,
    choice,
    result,
    token = 0
  const W = surface.width,
    H = surface.height,
    X = (a) => W / 2 + (a - x) * s,
    Y = (b) => H / 2 - (b - z) * s
  function paint() {
    const light = document.documentElement.classList.contains('light')
    g.fillStyle = light ? '#e7ede5' : '#101b1b'
    g.fillRect(0, 0, W, H)
    const [a, b, c, d] = texture?.rect || rect
    ;[x, z, s] = mapView([a, b, c, d], W, H, x, z)
    if (texture) g.drawImage(texture.image, X(a), Y(d), (c - a) * s, (d - b) * s)
    g.fillStyle = light ? '#304634aa' : '#cadcd655'
    for (const p of points) {
      const [u, , v] = nums(p.position)
      g.fillRect(X(u) - 1, Y(v) - 1, 3, 3)
    }
    if (choice) {
      const [u, , v] = nums(choice.dest_position)
      g.save()
      g.translate(X(u), Y(v))
      g.strokeStyle = '#ffd15c'
      g.lineWidth = 3
      g.beginPath()
      g.arc(0, 0, 12, 0, Math.PI * 2)
      g.moveTo(-20, 0)
      g.lineTo(20, 0)
      g.moveTo(0, -20)
      g.lineTo(0, 20)
      g.stroke()
      g.restore()
    }
    $('destApply').disabled = !choice
    if (choice)
      showXYZ($('destCoords'), '2 · Выход — ' + level.selectedOptions[0].text, nums(choice.dest_position))
    else $('destCoords').textContent = 'Щёлкните по карте, чтобы выбрать место прибытия'
  }
  function fit() {
    const [a, b, c, d] = rect
    x = (a + c) / 2
    z = (b + d) / 2
    paint()
  }
  async function load() {
    const id = ++token,
      k = level.value,
      info = levelMap(catalog, k),
      state = prepareLevel(k)
    choice = existing?.dest_level_name.toLowerCase() === k ? existing : null
    texture = null
    points = activeRows('alife_' + k + '.ltx').map(values)
    const coords = points.map((p) => nums(p.position)),
      xs = coords.map((a) => a[0]),
      zs = coords.map((a) => a[2])
    rect = validTerrain(info?.rect)
      ? info.rect
      : !xs.length
        ? [-100, -100, 100, 100]
        : [Math.min(...xs) - 10, Math.min(...zs) - 10, Math.max(...xs) + 10, Math.max(...zs) + 10]
    fit()
    $('destSource').textContent = 'Загрузка карты…'
    const layer = await terrainFor(state, info?.rect, info?.texture, k, rect)
    if (id !== token) return
    texture = layer
    if (layer?.rect) {
      rect = layer.rect
      fit()
    }
    $('destSource').textContent = layer?.label || 'Схема по объектам уровня'
    paint()
  }
  const pointer = (e) => [
    ((e.offsetX * W) / surface.clientWidth - W / 2) / s,
    ((e.offsetY * H) / surface.clientHeight - H / 2) / s,
  ]
  function pan(dx, dy) {
    x -= (dx * W) / surface.clientWidth / s
    z += (dy * H) / surface.clientHeight / s
    paint()
  }
  wheelPan(surface, pan)
  surface.onpointerdown = (e) => panOrPick(surface, e, pan, pick)
  function pick(e) {
    const [a, b] = pointer(e),
      u = x + a,
      v = z - b
    const near = nearestVertex(points, u, v)
    if (!near) {
      $('destCoords').textContent = 'Нет подходящей вершины'
      return
    }
    const state = prepareLevel(level.value)
    const exact = state.lookup?.([u, nums(near.position)[1], v])
    if (state.lookup && !exact) {
      choice = null
      paint()
      $('destCoords').textContent = 'Нет узла AI-сетки. Выберите другую точку.'
      return
    }
    choice = {
      dest_position: [fmt(u), nums(near.position)[1], fmt(v)].join(','),
      dest_level_name: level.value,
      dest_game_vertex_id: exact?.game_vertex_id ?? near.game_vertex_id,
      dest_level_vertex_id: exact?.level_vertex_id ?? near.level_vertex_id,
      dest_graph_point: '',
    }
    paint()
    if (!exact) $('destCoords').append(' · Вершины приблизительные')
  }
  level.onchange = load
  $('destFit').onclick = fit
  $('destCancel').onclick = () => dialog.close()
  $('destApply').onclick = () => {
    result = choice
    dialog.close()
  }
  dialog.showModal()
  load()
  return new Promise((resolve) => {
    dialog.onclose = () => {
      surface.onwheel = surface.onpointerdown = null
      token++
      resolve(result)
    }
  })
}

let routeGroups = [],
  routes = [],
  shownRoutes = [],
  routeSelection,
  pointSelection,
  routeGesture
const colors = ['#81e6dc', '#f6bb61', '#bba1ff', '#79c5ff', '#ef96a2']
function routeMode() {
  return graphical && tab === 'way'
}
function readRoute(r) {
  const fields = values(r),
    points = (fields.points || '')
      .split(',')
      .filter(Boolean)
      .map((key) => ({
        key,
        viewKey: r.file + ':' + r.name + ':' + key,
        name: fields[key + ':name'],
        xyz: nums(fields[key + ':position']),
        targets: [...(fields[key + ':links'] || '').matchAll(/(p\d+)\(([^)]+)\)/g)].map((m) => ({
          key: m[1],
          weight: m[2],
        })),
      }))
  return { r, points, byKey: new Map(points.map((p) => [p.key, p])), color: colors[r.id % colors.length] }
}
function initRoutes() {
  selected = null
  drag = null
  imageMap = null
  routeSelection = pointSelection = routeGesture = null
  $('find').value = ''
  routes = entries('way').map(readRoute)
  routeGroups = groupRoutes(routes)
  const pts = routes.flatMap((r) => r.points),
    xx = pts.map((p) => p.xyz[0]),
    zz = pts.map((p) => p.xyz[2])
  bounds = pts.length
    ? [Math.min(...xx) - 10, Math.min(...zz) - 10, Math.max(...xx) + 10, Math.max(...zz) + 10]
    : [-100, -100, 100, 100]
  $('find').placeholder = 'Маршрут или точка'
  filterRoutes()
  fitMap()
  loadTerrain(loadId, $('location').value)
}
let selectedPoints = new Set()
function selectPoints(points) {
  selectedPoints = new Set(points)
  routeSelection = pointSelection = null
  routeInfo()
  refreshCrosses()
  draw()
}
function togglePoints(points) {
  const next = new Set(selectedPoints)
  if (pointSelection) next.add(pointSelection)
  const remove = points.every((p) => next.has(p))
  for (const p of points) {
    if (remove) next.delete(p)
    else next.add(p)
  }
  selectPoints(next)
}
function filterRoutes() {
  routeTree(routeGroups, $('find').value.toLowerCase().trim(), visible => {
    selectedPoints.clear()
    shownRoutes = visible
    if (!visible.includes(routeSelection) || !routeSelection.visiblePoints.includes(pointSelection))
      routeSelection = pointSelection = null
    routeInfo()
    $('flight').dispatchEvent(new Event('sceneFilter'))
    draw()
  })
}
function routeInfo() {
  markSelected()
  const t = routeSelection,
    p = pointSelection
  $('categories').querySelectorAll('.on').forEach((row) => row.classList.remove('on'))
  if (selectedPoints.size) {
    const ids = new Set(selectedRoutes().map((route) => String(route.r.id)))
    for (const row of $('categories').querySelectorAll('[data-id]'))
      row.classList.toggle('on', ids.has(row.dataset.id))
    $('hover').textContent = 'Точек · ' + selectedPoints.size + '   Маршрутов · ' + ids.size + '   Esc — снять выделение'
    return
  }
  if (t)
    $('categories')
      .querySelector('[data-id="' + t.r.id + '"]')
      ?.classList.add('on')
  if (p && t) $('categories').querySelector('[data-point="' + t.r.id + ':' + p.key + '"]')?.classList.add('on')
  if (!p) {
    $('hover').textContent = routes.length ? 'Выберите точку или маршрут слева' : 'Нажмите «Создать» на панели и поставьте первую точку на карте'
    return
  }
  showXYZ($('hover'), 'Точка маршрута ' + p.key, p.xyz)
  $('hover').append(
    ' · ' + (p.targets.map((d) => '→ ' + d.key + ' (' + d.weight + ')').join(' ') || 'Нет исходящих связей'),
  )
}
function selectRoute(t, p, focus = false) {
  selectedPoints.clear()
  if (t && !t.visiblePoints.includes(p)) p = t.visiblePoints[0]
  routeSelection = p ? t : null
  pointSelection = p
  if (focus && p) {
    $('flight').dispatchEvent(new Event('routeFocus'))
    const focusPoints = focus === 'point' ? [p] : t.visiblePoints
    const xx = focusPoints.map((v) => v.xyz[0]),
      zz = focusPoints.map((v) => v.xyz[2])
    const a = Math.min(...xx),
      b = Math.min(...zz),
      c = Math.max(...xx),
      d = Math.max(...zz)
    cx = (a + c) / 2
    cz = (b + d) / 2
  }
  routeInfo()
  $('flight').dispatchEvent(new Event('sceneFilter'))
  draw()
}
function drawRoutes() {
  function render(t) {
    const active = t === routeSelection
    ctx.save()
    ctx.globalAlpha = active ? 1 : routeSelection ? 0.12 : 0.76
    ctx.strokeStyle = active ? '#ffcf63' : t.color
    ctx.lineWidth = active ? 3 : 1.5
    for (const p of t.visiblePoints)
      for (const link of p.targets) {
        const q = t.byKey.get(link.key)
        if (!q || routeView().hidden.has(q.viewKey)) continue
        const x = px(p.xyz[0]),
          y = py(p.xyz[2]),
          a = px(q.xyz[0]),
          b = py(q.xyz[2])
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(a, b)
        ctx.stroke()
        if (active) {
          ctx.save()
          ctx.translate(x + (a - x) * 0.65, y + (b - y) * 0.65)
          ctx.rotate(Math.atan2(b - y, a - x))
          ctx.beginPath()
          ctx.moveTo(-7, -5)
          ctx.lineTo(0, 0)
          ctx.lineTo(-7, 5)
          ctx.stroke()
          ctx.restore()
        }
      }
    for (const p of t.visiblePoints) {
      const x = px(p.xyz[0]),
        y = py(p.xyz[2])
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#101819'
      ctx.fillStyle = p === pointSelection || selectedPoints.has(p) ? '#fff' : active ? '#ffcf63' : t.color
      ctx.beginPath()
      ctx.arc(x, y, p === pointSelection || selectedPoints.has(p) ? 8 : active ? 6 : 4, 0, 2 * Math.PI)
      ctx.fill()
      ctx.stroke()
      if (active) {
        ctx.fillStyle = '#10191ceb'
        ctx.fillRect(x + 9, y - 18, 34, 18)
        ctx.fillStyle = '#fff'
        ctx.fillText(p.key, x + 13, y - 5)
      }
    }
    ctx.restore()
  }
  for (const t of shownRoutes) if (t !== routeSelection) render(t)
  if (routeSelection) render(routeSelection)
}
function routeDown(e) {
  let hit,
    dist = 12
  for (const t of shownRoutes)
    for (const p of t.visiblePoints) {
      const d = Math.hypot(px(p.xyz[0]) - e.offsetX, py(p.xyz[2]) - e.offsetY)
      if (d < dist) {
        dist = d
        hit = { t, p }
      }
    }
  if (hit && e.shiftKey) return togglePoints([hit.p])
  if (hit) selectRoute(hit.t, hit.p)
  else if (e.button === 0) return panOrPick(canvas, e, panMap, () => {
    if (routeMode() && (routeSelection || selectedPoints.size)) selectPoints([])
  })
  canvas.setPointerCapture(e.pointerId)
  routeGesture = { x: e.offsetX, y: e.offsetY, hit, origin: hit?.p.xyz }
}
function routeMove(e) {
  if (!routeGesture) return
  const { x, y, hit, origin } = routeGesture,
    dx = e.offsetX - x,
    dy = e.offsetY - y
  if (!hit) {
    routeGesture.x = e.offsetX
    routeGesture.y = e.offsetY
    return panMap(dx, dy)
  } else if (modeTool === 'move' && Math.hypot(dx, dy) > 2) {
    hit.p.xyz = [+fmt(origin[0] + dx / scale), origin[1], +fmt(origin[2] - dy / scale)]
    showXYZ($('hover'), 'Точка маршрута ' + hit.p.key, hit.p.xyz)
  }
  scheduleDraw()
}
function routeUp() {
  if (!routeGesture) return
  const { hit, origin } = routeGesture
  routeGesture = null
  if (!hit || hit.p.xyz === origin) return
  const { t, p } = hit
  try {
    editPoints(t, [[p, p.xyz]])
  } catch (err) {
    p.xyz = origin
    $('hover').textContent = err.message
    draw()
  }
}
function refreshCrosses() {
  shownRoutes = shownRoutes.slice()
  $('flight').dispatchEvent(new Event('sceneFilter'))
}
function refreshRoutes(id) {
  const view = [cx, cz]
  summary()
  showTab(tab)
  if (!graphical) return
  ;[cx, cz] = view
  if (routeMode()) {
    const t = routes.find((t) => t.r.id === id)
    if (t) selectRoute(t, t.points[0])
  }
  draw()
}
function editPoints(t, positions) {
  const changes = {},
    before = content(t.r)
  for (const [p, xyz] of positions) {
    check(xyz.every(Number.isFinite), 'Проверьте координаты')
    const prefix = p.key + ':'
    changes[prefix + 'position'] = xyz.map(fmt).join(',')
    Object.assign(changes, movedVertices(xyz, prefix))
  }
  updateRow(t.r, changes)
  recordEdit(t.r, before, 'Точки маршрута')
  for (const [p, xyz] of positions) p.xyz = xyz.map((x) => +fmt(x))
  refreshCrosses()
  routeInfo()
  draw()
}
function selectedRoutes() {
  return shownRoutes.filter((t) => t.points.some((p) => selectedPoints.has(p)))
}
async function deleteRoute() {
  if (selectedPoints.size) {
    const batch = selectedRoutes()
    if (!batch.length || batch.some((t) => t.points.some((p) => !selectedPoints.has(p)))) {
      $('hover').textContent = 'Удалять можно только целые пути. Нажмите Shift и выберите маршрут в списке.'
      return
    }
    const ids = batch.map((t) => t.r.id)
    if (!(await compassPrompt('Удалить маршруты (' + ids.length + ') и все их точки (' + selectedPoints.size + ')? Ссылки из логики могут перестать работать.', 'Удалить'))) return
    for (const id of ids) project.deletedRoutes.add(id)
    pushChange({ removedPaths: ids, file: batch[0].r.file, label: 'Удаление маршрутов · ' + ids.length })
    refreshRoutes()
    return
  }
  const r = routeSelection?.r
  if (
    !r ||
    !(await compassPrompt(
      'Удалить маршрут «' + r.name + '» со всеми точками? Ссылки из игровой логики могут перестать работать.',
      'Удалить',
    ))
  )
    return
  project.deletedRoutes.add(r.id)
  pushChange({ route: 'delete', file: r.file, id: r.id, label: 'Удаление маршрута' })
  refreshRoutes()
}
function placeFirstPoint(name, x, z, y) {
  const level = $('location').value
  const state = prepareLevel(level)
  if (y === undefined) {
    state.samples ??= samples(level)
    let best = Infinity
    for (const { xyz } of state.samples) {
      const distance = Math.hypot(x - xyz[0], z - xyz[2])
      if (distance < best) {
        best = distance
        y = xyz[1]
      }
    }
  }
  const xyz = [x, y ?? 0, z]
  const node = movedVertices(xyz)
  if (state.lookup) xyz[1] = state.lookup.height(node.level_vertex_id)
  const r = copyRoute(project, { file: fileName('way'), name, point: { xyz, ...node } })
  cancelPlacement()
  pushChange({ route: 'add', file: r.file, id: r.id, label: 'Создание маршрута' })
  refreshRoutes(r.id)
}
function routeDialog(kind) {
  let t = routeSelection || shownRoutes[0] || routes[0]
  if (!t && kind !== 'add') return
  const dialog = document.createElement('dialog')
  dialog.className = 'compassPrompt routeDialog'
  dialog.innerHTML =
    '<form><strong></strong><section></section><p role="status"></p><footer><button type="button">Отмена</button><button class="primary">Применить</button></footer></form>'
  const form = dialog.firstChild,
    body = form.querySelector('section')
  form.firstChild.textContent = kind === 'add' ? 'Создать маршрут' : t.r.name
  form.querySelector('button').onclick = () => dialog.close()
  dialog.onclose = () => dialog.remove()
  let apply
  if (kind === 'add') {
    dialog.classList.add('routeCreate')
    body.innerHTML =
      '<label>Имя маршрута<input required maxlength="120" pattern="[a-zA-Z0-9_]+" placeholder="Например, esc_patrol" autocomplete="off"></label><small>Латинские буквы, цифры и подчёркивания</small>'
    const input = body.querySelector('input')
    const submit = form.querySelector('.primary')
    const hint = lv(body, 'div', '', 'routeHint')
    const location = $('location').selectedOptions[0]?.text || ''
    lv(hint, 'strong', location)
    const info = lv(hint, 'span')
    const prompt = 'Укажите первую точку на карте или на поверхности в 3D.'
    info.textContent = prompt
    input.autofocus = true
    submit.textContent = 'Выбрать место'
    let source = null
    if (t) {
      const choose = document.createElement('button')
      choose.type = 'button'
      choose.textContent = 'Новый маршрут ▾'
      choose.onclick = () => questPicker.sections(
        'Способ создания маршрута',
        [['new', 'С нуля'], ...routes.map(row => [String(row.r.id), row.r.name])],
        source ? String(source.r.id) : 'new',
        key => {
          source = routes.find(row => String(row.r.id) === key)
          choose.textContent = source ? 'Копия · ' + source.r.name : 'Новый маршрут ▾'
          info.textContent = source ? 'Скопируются все точки и связи исходного маршрута.' : prompt
          input.value = source ? source.r.name + '_copy' : ''
          submit.textContent = source ? 'Скопировать' : 'Выбрать место'
        },
      )
      body.prepend(choose)
    }
    apply = () => {
      const name = input.value
      for (const [file, rows] of project.groups)
        if (file.startsWith('way_'))
          check(!rows.some((r) => !project.deletedRoutes.has(r.id) && r.name.toLowerCase() === name.toLowerCase()), 'Имя уже занято')
      if (!source) {
        placing = { routeName: name }
        $('placement').hidden = false
        $('placementText').textContent = placementHint('Первая точка · ' + name)
        canvas.style.cursor = 'crosshair'
        return
      }
      t = source
      const r = copyRoute(project, { file: t.r.file, source: t.r.id, name })
      if (drafts.has(t.r)) drafts.set(r, '[' + name + ']' + content(t.r).slice(content(t.r).indexOf('\n')))
      pushChange({ route: 'add', file: r.file, id: r.id, label: 'Создание маршрута' })
      refreshRoutes(r.id)
    }
  } else if (kind === 'scale') {
    body.innerHTML =
      '<label>Масштаб по X и Z, %<input type="number" required value="100" min="1" max="1000"></label>Выбранная точка остаётся на месте.'
    apply = () => {
      const f = body.querySelector('input').valueAsNumber / 100,
        a = pointSelection.xyz
      if (f !== 1)
        editPoints(
          t,
          t.points
            .filter((p) => p !== pointSelection)
            .map((p) => [p, p.xyz.map((v, i) => (i === 1 ? v : a[i] + (v - a[i]) * f))]),
        )
    }
  } else {
    body.innerHTML =
      '<label>Точка<select></select></label><div class="xyz"></div><small></small><button type="button">Открыть в LTX</button>'
    const select = body.querySelector('select')
    const inputs = [...'XYZ'].map((axis) => {
      const label = document.createElement('label'),
        input = document.createElement('input')
      input.type = 'number'
      input.step = 'any'
      input.required = true
      label.append(axis, input)
      body.querySelector('.xyz').append(label)
      return input
    })
    const pending = new Map()
    for (const p of t.visiblePoints)
      select.add(new Option(p.key + ' · ' + p.name, p.key, false, p === pointSelection))
    select.onchange = () => {
      const p = t.byKey.get(select.value)
      if (!p) return
      selectRoute(t, p)
      inputs.forEach((input, i) => {
        input.value = (pending.get(p) || p.xyz)[i]
        input.oninput = () =>
          pending.set(
            p,
            inputs.map((n) => n.valueAsNumber),
          )
      })
      body.querySelector('small').textContent =
        p.targets.map((v) => '→ ' + v.key + ' (' + v.weight + ')').join(' ') || 'Нет исходящих связей'
    }
    select.onchange()
    apply = () => {
      if (pending.size) editPoints(t, pending)
    }
    body.querySelector('button').onclick = () => {
      if (form.reportValidity()) {
        form.requestSubmit()
        if (!dialog.open) $('ltxMode').click()
      }
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    try {
      apply()
      dialog.close()
    } catch (err) {
      form.querySelector('p').textContent = err.message
    }
  }
  ;(document.fullscreenElement || document.body).append(dialog)
  dialog.showModal()
}
