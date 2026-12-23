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
  let moved = false
  const controller = new AbortController()
  function move(e) {
    if (e.pointerId !== id) return
    const dx = e.clientX - down.clientX,
      dy = e.clientY - down.clientY
    moved ||= Math.hypot(dx, dy) >= 5
    if (moved) {
      surface.classList.add('panning')
      pan(dx, dy)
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
    const [a, b, c, d] = rect
    if (texture) g.drawImage(texture, X(a), Y(d), (c - a) * s, (d - b) * s)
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
    s = Math.min((W - 18) / (c - a), (H - 18) / (d - b))
    paint()
  }
  async function load() {
    const id = ++token,
      k = level.value,
      info = catalog.maps.get(k)
    prepareLevel(k)
    choice = existing?.dest_level_name.toLowerCase() === k ? existing : null
    texture = null
    points = activeRows('alife_' + k + '.ltx').map(values)
    const coords = points.map((p) => nums(p.position)),
      xs = coords.map((a) => a[0]),
      zs = coords.map((a) => a[2])
    rect =
      info?.rect?.length === 4 && info.rect.every(Number.isFinite)
        ? info.rect
        : [Math.min(...xs) - 10, Math.min(...zs) - 10, Math.max(...xs) + 10, Math.max(...zs) + 10]
    fit()
    $('destSource').textContent = 'Схема по объектам уровня'
    if (info?.texture)
      try {
        $('destSource').textContent = 'Загрузка карты…'
        const path = 'textures/' + info.texture.replaceAll('\\', '/').replace(/\.dds$/i, '') + '.dds'
        const image = await cachedResource(path, (b) => dds(b, true))
        if (id === token) {
          texture = image
          $('destSource').textContent = path
          paint()
        }
      } catch {
        if (id === token) $('destSource').textContent = 'Схема по объектам уровня'
      }
  }
  const pointer = (e) => [
    ((e.offsetX * W) / surface.clientWidth - W / 2) / s,
    ((e.offsetY * H) / surface.clientHeight - H / 2) / s,
  ]
  surface.onwheel = (e) => {
    e.preventDefault()
    const [a, b] = pointer(e),
      next = Math.max(0.05, Math.min(300, s * (e.deltaY < 0 ? 1.3 : 1 / 1.3)))
    x += a * (1 - s / next)
    z -= b * (1 - s / next)
    s = next
    paint()
  }
  surface.onpointerdown = (e) => {
    const startX = x,
      startZ = z
    panOrPick(
      surface,
      e,
      (dx, dy) => {
        x = startX - (dx * W) / surface.clientWidth / s
        z = startZ + (dy * H) / surface.clientHeight / s
        paint()
      },
      pick,
    )
  }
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
      surface.onpointerdown = null
      surface.onwheel = null
      token++
      resolve(result)
    }
  })
}

let routes = [],
  shownRoutes = [],
  routeSelection,
  pointSelection,
  routeGesture
const colors = ['#81e6dc', '#f6bb61', '#bba1ff', '#79c5ff', '#ef96a2']
function routeMode() {
  return graphical && tab === 'way'
}
function initRoutes() {
  selected = null
  drag = null
  imageMap = null
  routeSelection = pointSelection = routeGesture = null
  $('find').value = ''
  routes = entries('way').map((r) => {
    const fields = values(r),
      points = (fields.points || '')
        .split(',')
        .filter(Boolean)
        .map((key) => ({
          key,
          name: fields[key + ':name'],
          xyz: nums(fields[key + ':position']),
          targets: [...(fields[key + ':links'] || '').matchAll(/(p\d+)\(([^)]+)\)/g)].map((m) => ({
            key: m[1],
            weight: m[2],
          })),
        }))
    return { r, points, byKey: new Map(points.map((p) => [p.key, p])), color: colors[r.id % colors.length] }
  })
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
function filterRoutes() {
  const q = $('find').value.trim().toLowerCase()
  shownRoutes = routes.filter(
    (t) =>
      t.r.name.toLowerCase().includes(q) ||
      String(t.r.id) === q ||
      t.points.some((p) => p.name.toLowerCase().includes(q)),
  )
  if (!shownRoutes.includes(routeSelection)) routeSelection = pointSelection = null
  const list = $('categories')
  list.replaceChildren()
  for (const t of shownRoutes) {
    const b = document.createElement('button')
    b.className = 'routeRow'
    b.dataset.id = t.r.id
    b.title = t.r.name
    const label = document.createElement('span'),
      counter = document.createElement('small')
    label.textContent = t.r.name
    counter.textContent = t.points.length
    b.append(label, counter)
    b.style.borderLeftColor = t.color
    b.onclick = () => selectRoute(t, t.points[0], true)
    list.append(b)
  }
  routeInfo()
  draw()
}
function routeInfo() {
  const t = routeSelection,
    p = pointSelection
  $('categories').querySelector('.on')?.classList.remove('on')
  if (t)
    $('categories')
      .querySelector('[data-id="' + t.r.id + '"]')
      ?.classList.add('on')
  $('routeInfo').textContent = t
    ? t.r.name + ' · ' + t.points.length + ' т.'
    : 'Маршруты · ' + shownRoutes.length
  $('routeLtx').disabled = !t
  $('routePoint').replaceChildren(
    ...(t?.points || []).map((pt) => new Option(pt.key + ' · ' + pt.name, pt.key)),
  )
  $('routePoint').hidden = !t
  if (p) $('routePoint').value = p.key
  if (!p) {
    $('hover').textContent = 'Выберите точку или маршрут слева'
    return
  }
  showXYZ($('hover'), 'Точка маршрута ' + p.key, p.xyz)
  $('hover').append(
    ' · ' + (p.targets.map((d) => '→ ' + d.key + ' (' + d.weight + ')').join(' ') || 'Нет исходящих связей'),
  )
}
function selectRoute(t, p, focus = false) {
  routeSelection = t
  pointSelection = p
  if (focus && t?.points.length) {
    const xx = t.points.map((v) => v.xyz[0]),
      zz = t.points.map((v) => v.xyz[2])
    const a = Math.min(...xx),
      b = Math.min(...zz),
      c = Math.max(...xx),
      d = Math.max(...zz)
    cx = (a + c) / 2
    cz = (b + d) / 2
    scale = Math.min(
      35,
      (canvas.clientWidth - 80) / Math.max(10, c - a),
      (canvas.clientHeight - 80) / Math.max(10, d - b),
    )
  }
  routeInfo()
  draw()
}
function drawRoutes() {
  function render(t) {
    const active = t === routeSelection
    ctx.save()
    ctx.globalAlpha = active ? 1 : routeSelection ? 0.12 : 0.76
    ctx.strokeStyle = active ? '#ffcf63' : t.color
    ctx.lineWidth = active ? 3 : 1.5
    for (const p of t.points)
      for (const link of p.targets) {
        const q = t.byKey.get(link.key)
        if (!q) continue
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
    for (const p of t.points) {
      const x = px(p.xyz[0]),
        y = py(p.xyz[2])
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#101819'
      ctx.fillStyle = p === pointSelection ? '#fff' : active ? '#ffcf63' : t.color
      ctx.beginPath()
      ctx.arc(x, y, p === pointSelection ? 8 : active ? 6 : 4, 0, 2 * Math.PI)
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
    for (const p of t.points) {
      const d = Math.hypot(px(p.xyz[0]) - e.offsetX, py(p.xyz[2]) - e.offsetY)
      if (d < dist) {
        dist = d
        hit = { t, p }
      }
    }
  if (hit) selectRoute(hit.t, hit.p)
  canvas.setPointerCapture(e.pointerId)
  routeGesture = { x: e.offsetX, y: e.offsetY, cx, cz, hit, origin: hit?.p.xyz }
}
function routeMove(e) {
  if (!routeGesture) return
  const { x, y, hit, origin } = routeGesture,
    dx = e.offsetX - x,
    dy = e.offsetY - y
  if (!hit) {
    cx = routeGesture.cx - dx / scale
    cz = routeGesture.cz + dy / scale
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
  const { t, p } = hit,
    before = content(t.r)
  try {
    updateRow(t.r, { [p.key + ':position']: p.xyz.join(','), ...movedVertices(p.xyz, p.key + ':') })
    recordEdit(t.r, before, 'Перемещение точки')
    routeInfo()
  } catch (err) {
    p.xyz = origin
    $('hover').textContent = err.message
    draw()
  }
}
$('routePoint').onchange = (e) => {
  const p = routeSelection.byKey.get(e.target.value)
  cx = p.xyz[0]
  cz = p.xyz[2]
  selectRoute(routeSelection, p)
}
$('routeAll').onclick = () => {
  selectRoute(null, null)
  fitMap()
}
$('routeLtx').onclick = () => {
  const r = routeSelection.r
  graphical = false
  showTab('way')
  focusRow(r)
}
