const kinds = [
  [
    'Сталкеры',
    '#63dcfc',
    /^(stalker($|_monolith|_zombied|_sakharov|_trader)|m_barman|m_osoznanie|m_trader|actor$)/,
  ],
  ['Рестрикторы', '#ffa75d', /^(space_restrictor|script_zone)/],
  ['Ящики и тайники', '#eec372', /^inventory_box$|^box_|^yashik/],
  ['Источники света', '#fff2a0', /lights_|search_light/],
  ['Артефакты', '#30ffcb', /^af_/],
  ['Аномалии', '#d891ff', /^zone_|^fireball_(?:(?:electric|acidic)_)?zone$/],
  ['Смарт-террейны', '#a6f67e', /^smart_terrain/],
  ['Спавнеры', '#ff829f', /^respawn/],
  ['Переходы', '#fff', /^level_changer/],
  ['Транспорт', '#61afff', /^(helicopter|m_car)/],
  ['Оружие', '#a8b7ff', /^(wpn_|grenade_|hunters_toz_34$)/],
  ['Боеприпасы', '#83dcc8', /^ammo_/],
  ['Физические объекты', '#beb5a4', /^(physic_|breakable_|climable_|climbable_|explosive_)/],
  ['Мутанты', '#ff635f', /./],
  ['Предметы', '#dfde93', /./],
  ['Укрытия и позиции', '#6acaac', /^smart_cover$/],
  ['Группировки', '#cfa9fa', /^sim_faction$/],
]
const hiddenKinds = new Set()
const canvas = $('terrain'),
  ctx = canvas.getContext('2d')
let graphical = false,
  modeTool = 'pick',
  items = [],
  visible = [],
  bulkSelection = null,
  selected,
  drag,
  scale = 1,
  cx = 0,
  cz = 0,
  bounds,
  imageMap,
  terrainRect,
  loadId = 0
const content = (r) => drafts.get(r) ?? r.initial ?? renderSection(r)
function values(r) {
  const text = content(r),
    matches = text.match(/\ncustom_data = <<END\n([\s\S]*?)\nEND(?=\n|$)/)
  const outer = matches ? text.replace(matches[0], '') : text
  const result = Object.fromEntries(Array.from(outer.matchAll(/^([\w:]+) = (.*)$/gm), (m) => [m[1], m[2]]))
  result.custom_data = matches?.[1] || ''
  return result
}
function updateRow(r, changes) {
  if (r.fields.has('fixed_bones') && (changes.position || changes.visual_name || changes.direction)) {
    const currentValues = values(r)
    if (
      isDoor(changes.visual_name || currentValues.visual_name || changes.name || r.name) &&
      !currentValues.fixed_bones &&
      !changes.fixed_bones
    )
      changes.fixed_bones = 'link'
  }
  let inside = false
  const lines = content(r)
    .split('\n')
    .map((line) => {
      if (line === 'custom_data = <<END') {
        inside = true
        return line
      }
      if (inside) {
        if (line === 'END') inside = false
        return line
      }
      const key = line.split(' = ')[0]
      return Object.hasOwn(changes, key) ? key + ' = ' + changes[key] : line
    })
  if (Object.hasOwn(changes, 'custom_data')) {
    const start = lines.indexOf('custom_data = <<END') + 1
    lines.splice(start, lines.indexOf('END', start) - start, changes.custom_data)
  }
  for (const key of (r.fields.get('shapes')?.value || '').split(',').filter(Boolean)) {
    const type = changes[key + ':type']
    if (!type) continue
    const start = lines.indexOf(key + ':type = ' + type) + 1
    let end = start
    while (lines[end]?.startsWith(key + ':')) end++
    lines.splice(
      start,
      end - start,
      ...shapeFields(type).map((k) => key + ':' + k + ' = ' + changes[key + ':' + k]),
    )
  }
  const text = lines.join('\n')
  sectionChanges(r, text)
  if (!r.template && text === renderSection(r)) drafts.delete(r)
  else drafts.set(r, text)
  if (r === current) $('text').value = text
  count()
}
function refreshItem(it) {
  const v = (it.v = values(it.r))
  it.xyz = (v.position || '').split(',').map(Number)
  it.name = v.name || it.r.name
  it.meta = metadata(it.r, v)
  it.kind = categoryOf(it.r, v.visual_name)
  it.model =
    !['ladder', 'breakable'].includes(it.meta.sign) && [2, 9, 12, 13].includes(it.kind)
      ? modelKey(v.visual_name || it.r.modelHint || settingsFor(catalog, it.r.cls).visual)
      : null
  it.subgroup = subgroup(it, catalog, project.spotEdits)
  it.stash = it.kind === 2 ? stashIcon(it.subgroup) : null
  it.anomaly = it.kind === 5 ? anomalyType(it.r.cls) : null
  it.caption = it.meta.title || (it.anomaly ? anomalySigns[it.anomaly][0] : it.name)
  return it
}
function categoryOf(r, visual) {
  if (r.fields.has('character_profile')) return 0
  const cls = r.cls
  if (cls === 'smart_cover') return 15
  if (cls === 'sim_faction') return 16
  if (cls === 'anomal_zone' || cls === 'camp_zone') return 1
  if (cls === 'campfire') return 5
  if (
    cls.startsWith('physic_') &&
    /(^|\/)(box|box_[^/]*|yashik[^/]*|equipment_cache)(\/|$)/.test(modelKey(visual))
  )
    return 2
  if (/^(zone_|anomaly_|fireball_(?:(?:electric|acidic)_)?zone$)/.test(cls) || r.fields.has('artefact_spawn_count')) return 5
  const kind = kinds.findIndex(([, , re], i) => (i === 13 ? r.fields.has('g_team') : re.test(cls)))
  if (kind !== 14) return kind
  const cfg = settingsFor(catalog, cls)
  if (cfg.class === 'AI_TRD_S') return 0
  if (cfg.class === 'SPC_RS_S') return 1
  if (cfg.class === 'O_PHYS_S') return 12
  // Unpacked CS/CoP data can lack the LTX definitions for scenery props.
  const path = modelKey(visual || r.modelHint || cfg.visual)
  if (!cfg.class && cfg.inv_grid_x == null && !cfg.inv_name && path.startsWith('dynamics/')) return 12
  return kind
}
function syncMap(keepWorld = false) {
  squadPin = null
  bulkSelection = null
  if (!keepWorld) worldEditor.leave()
  if (!graphical || $('flight').dataset.level !== $('location').value)
    $('flight').dispatchEvent(new Event('leaveScene'))
  cancelPlacement()
  const empty = !entries(tab).length
  if (empty) graphical = true
  for (const [b, a, w] of [
    [$('addObject'), 'Новый объект', 'Создать маршрут'],
    [$('removeMap'), 'Удалить объект', 'Удалить маршрут'],
    [document.querySelector('[data-tool=scale]'), 'Изменить размеры равномерно', 'Масштаб маршрута'],
  ]) {
    b.title = routeMode() ? w : a
    b.setAttribute('aria-label', b.title)
  }
  $('mapPanel').classList.toggle('routes', routeMode())
  $('all').title = routeMode() ? 'Показать все точки локации' : 'Показать все категории'
  $('none').title = routeMode() ? 'Скрыть все точки локации' : 'Скрыть все категории'
  $('find').placeholder = 'Название, имя или ID'
  if (routeMode() && ['scale','stretch','rotate'].includes(modeTool)) document.querySelector('[data-tool=pick]').click()
  $('mapMode').disabled = false
  $('ltxMode').disabled = empty
  $('mapMode').classList.toggle('on', graphical && $('flight').hidden)
  $('ltxMode').classList.toggle('on', !graphical)
  const actions = $('mapActions')
  const host = graphical ? $('mapTools') : document.querySelector('#panel > .tools')
  if (actions.parentElement !== host) host.append(actions)
  $('flightName').textContent =
    ($('location').selectedOptions[0]?.text || '') + ($('flight').hidden ? ' · 2D' : ' · 3D')
  $('mapPanel').hidden = !graphical
  $('ltxPanel').hidden = graphical
  const token = ++loadId
  if (!graphical) return
  try {
    for (const r of entries(tab)) if (drafts.has(r)) sectionChanges(r, content(r))
  } catch (err) {
    graphical = false
    syncMap()
    $('status').textContent = 'Исправьте LTX перед открытием карты. ' + err.message
    $('status').scrollIntoView({ block: 'nearest' })
    return
  }
  if (routeMode()) return initRoutes()
  items = entries('alife').map((r) => refreshItem({ r }))
  selected = drag = imageMap = null
  $('find').value = ''
  const xs = items.map((i) => i.xyz[0]).filter(Number.isFinite),
    zs = items.map((i) => i.xyz[2]).filter(Number.isFinite)
  bounds = !xs.length
    ? [-100, -100, 100, 100]
    : [Math.min(...xs) - 10, Math.min(...zs) - 10, Math.max(...xs) + 10, Math.max(...zs) + 10]
  categories()
  fitMap()
  loadTerrain(token, $('location').value)
  const sprites = new Map()
  for (const it of items) if (it.meta.sprite) sprites.set(it.meta.sprite.name, it.meta.sprite)
  for (const sprite of sprites.values())
    spriteImage(sprite).then(() => {
      if (token === loadId) scheduleDraw()
    })
  if (!catalog.local) loadWeapons(token)
}
async function loadTerrain(token, level) {
  const state = prepareLevel(level)
  vertexStatus(state)
  imageMap = terrainRect = null
  $('mapNote').textContent = 'Загрузка карты…'
  const { rect, texture } = levelMap(catalog, level) || {}
  if (validTerrain(rect)) {
    bounds = rect
    fitMap()
  }
  const background = await terrainFor(state, rect, texture, level, bounds)
  if (token !== loadId) return
  const warning = ' Границы карты приблизительные · нет корректного bound_rect.'
  const note = $('mapWarning')
  note.textContent = note.textContent.replace(warning, '') + (background?.estimated ? warning : '')
  imageMap = background?.image
  terrainRect = background?.rect
  $('mapNote').textContent = background?.label || 'Координатная сетка · нет отдельной карты уровня'
  draw()
}
function validTerrain(rect) {
  return rect?.length === 4 && rect.every(Number.isFinite) && rect[2] > rect[0] && rect[3] > rect[1]
}
async function terrainFor(state, rect, texture, level, fallback) {
  const source = catalog
  for (const path of mapTextures(level, texture)) {
    if (source !== catalog) return
    try {
      const image = await cachedResource(path, (b) => dds(b, true))
      const estimated = !validTerrain(rect)
      if (estimated) {
        const ai = await state.extent
        const [a, b, c, d] = validTerrain(ai)
          ? ai
          : validTerrain(fallback)
            ? fallback
            : [-100, -100, 100, 100]
        const ratio = image.width / image.height
        const h = Math.max(d - b, (c - a) / ratio),
          w = h * ratio
        rect = [(a + c - w) / 2, (b + d - h) / 2, (a + c + w) / 2, (b + d + h) / 2]
      }
      return {
        image,
        rect,
        estimated,
        label: path + (estimated ? ' · примерная привязка' : ' · X / Z в метрах'),
      }
    } catch {}
  }
  const plan = await state.plan
  if (plan) return { ...plan, label: 'Схема проходимости · level.ai · все этажи совмещены' }
}
const typeFilters = new Map(),
  expandedKinds = new Set()
function itemType(it) {
  return it.anomaly || it.subgroup || it.r.cls
}
function typeLabel(it) {
  if (it.anomaly) return anomalySigns[it.anomaly][0]
  return it.subgroup || it.meta.title || it.r.cls
}
function typeVisible(it) {
  return (
    !hiddenKinds.has(it.kind) && (!typeFilters.has(it.kind) || typeFilters.get(it.kind).has(itemType(it)))
  )
}
function revealItem(it) {
  hiddenKinds.delete(it.kind)
  typeFilters.get(it.kind)?.add(itemType(it))
}
function categories() {
  const container = $('categories'),
    scroll = container.scrollTop
  container.replaceChildren()
  squadMenu(container)
  kinds.forEach(([name, color], i) => {
    const members = items.filter((it) => it.kind === i)
    if (!members.length) return
    const types = new Map()
    for (const it of members) {
      const key = itemType(it)
      if (!types.has(key)) types.set(key, { it, count: 0 })
      types.get(key).count++
    }
    const group = document.createElement('div'),
      head = document.createElement('div'),
      children = document.createElement('div'),
      arrow = document.createElement('button')
    head.className = 'filterHead'
    children.className = 'filterTypes'
    arrow.type = 'button'
    arrow.setAttribute('aria-label', name + ' · типы')
    function expand() {
      children.hidden = !expandedKinds.has(i)
      arrow.textContent = children.hidden ? '▸' : '▾'
      arrow.setAttribute('aria-expanded', String(!children.hidden))
    }
    arrow.onclick = () => {
      if (children.hidden) expandedKinds.add(i)
      else expandedKinds.delete(i)
      expand()
    }
    expand()
    function row(parent, label, count, icon) {
      const box = document.createElement('label'),
        input = document.createElement('input'),
        text = document.createElement('span'),
        num = document.createElement('small')
      input.type = 'checkbox'
      input.style.accentColor = color
      input.style.setProperty('--check-color', color)
      text.textContent = label
      num.textContent = count
      num.title = 'На выбранной локации · ' + count
      box.append(input)
      if (icon) box.append(icon)
      box.append(text, num)
      parent.append(box)
      return input
    }
    const main = row(head, name, members.length, categoryIcon(i))
    if (flatCategories.has(i)) {
      head.classList.add('singleKind')
      main.checked = !hiddenKinds.has(i)
      main.onchange = () => {
        if (main.checked) hiddenKinds.delete(i)
        else hiddenKinds.add(i)
        filterItems()
      }
      container.append(head)
      return
    }
    head.prepend(arrow)
    const controls = new Map()
    function sync() {
      let checked = 0
      for (const [key, control] of controls) {
        control.checked = typeVisible(types.get(key).it)
        if (control.checked) checked++
      }
      main.checked = checked === types.size
      main.indeterminate = checked > 0 && !main.checked
    }
    main.onchange = () => {
      typeFilters.delete(i)
      if (main.checked) hiddenKinds.delete(i)
      else hiddenKinds.add(i)
      sync()
      filterItems()
    }
    for (const [key, { it, count }] of [...types].sort((a, b) =>
      typeLabel(a[1].it).localeCompare(typeLabel(b[1].it), 'ru', { numeric: true }),
    )) {
      let icon
      if (i === 1 && (key === 'Без меток' || key === 'С метками')) {
        icon = categoryIcon(i)
        if (key === 'С метками') {
          const g = icon.getContext('2d')
          g.beginPath()
          g.arc(15.5, 4.5, 3.5, 0, Math.PI * 2)
          g.fillStyle = '#ffcf55'
          g.strokeStyle = '#101917'
          g.lineWidth = 1.5
          g.fill()
          g.stroke()
        }
      } else if (it.anomaly || it.stash || (i === 1 && it.meta.sign)) {
        icon = document.createElement('canvas')
        icon.width = icon.height = 20
        icon.getContext('2d').drawImage(it.stash || anomalyIcon(it.anomaly || it.meta.sign), 0, 0, 20, 20)
      }
      const child = row(children, typeLabel(it), count, icon)
      child.parentElement.title = key
      controls.set(key, child)
      child.onchange = () => {
        const hiddenBefore = hiddenKinds.has(i)
        const selectedTypes = new Set([...controls].filter(([, c]) => c.checked).map(([id]) => id))
        hiddenKinds.delete(i)
        typeFilters.delete(i)
        if (!selectedTypes.size) hiddenKinds.add(i)
        else if (selectedTypes.size < types.size || (child.checked && hiddenBefore))
          typeFilters.set(i, selectedTypes)
        sync()
        filterItems()
      }
    }
    sync()
    group.append(head, children)
    container.append(group)
  })
  container.scrollTop = scroll
  filterItems()
}
function filterItems() {
  bulkSelection = null
  const q = $('find').value.trim().toLowerCase()
  filterSquadPins(q)
  visible = items.filter(
    (it) =>
      typeVisible(it) &&
      it.xyz.length === 3 &&
      it.xyz.every(Number.isFinite) &&
      [it.name, it.caption, it.r.cls, typeLabel(it), String(it.r.id)].some((s) =>
        s.toLowerCase().includes(q),
      ),
  )
  if (!visible.includes(selected)) selected = null
  $('flight').dispatchEvent(new Event('sceneFilter'))
  markSelected()
  $('hover').textContent = visible.length + ' из ' + items.length + ' объектов'
  draw()
}
function markSelected() {
  if (selected || bulkSelection || routeMode()) squadPin = null
  $('inspect').disabled = routeMode() ? !routeSelection : !selected && !squadPin
  const size = routeMode() ? selectedPoints.size : bulkSelection?.length || 0
  const count = $('selectionCount')
  count.hidden = !size
  count.textContent = (routeMode() ? 'Выбрано точек · ' : 'Выбрано объектов · ') + size
  const remove = $('removeMap')
  remove.disabled = !!squadPin || (!size && !remove.dataset.grid && $('inspect').disabled)
  if (!routeMode() && !remove.dataset.grid) {
    remove.title = size ? 'Удалить выделенные объекты · ' + size : 'Удалить объект'
    remove.setAttribute('aria-label', remove.title)
  }
  document.querySelector('[data-tool=scale]').disabled = routeMode() && !(routeSelection?.points.length > 1)
}
function focusMapItem(item) {
  squadPin = null
  bulkSelection = null
  selected = visible.includes(item) ? item : null
  if (selected) {
    cx = selected.xyz[0]
    cz = selected.xyz[2]
  }
  markSelected()
  draw()
}
$('inspect').onclick = () => {
  if (routeMode()) return routeDialog('edit')
  if (squadPin) return inspectSquad()
  if (selected) properties(selected)
}
// Cover the viewport with a little extra room to pan along the shorter axis.
function mapView([a, b, c, d], w, h, x, z) {
  const s = 1.12 * Math.max(w / (c - a), h / (d - b))
  const rx = w / (2 * s),
    rz = h / (2 * s)
  return [Math.max(a + rx, Math.min(c - rx, x)), Math.max(b + rz, Math.min(d - rz, z)), s]
}
function constrainMap() {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (w && h) {
    ;[cx, cz, scale] = mapView(terrainRect || bounds, w, h, cx, cz)
  }
}
function wheelPan(surface, pan) {
  surface.onwheel = (e) => {
    if (e.ctrlKey || e.metaKey) return
    e.preventDefault()
    // Some browsers already translate Shift + wheel into deltaX.
    const dx = e.shiftKey ? e.deltaY || e.deltaX : e.deltaX
    const dy = e.shiftKey ? 0 : e.deltaY
    const unit = (size) => (e.deltaMode === 2 ? size : e.deltaMode === 1 ? 16 : 1)
    pan(-dx * unit(surface.clientWidth), -dy * unit(surface.clientHeight))
  }
}
wheelPan(canvas, panMap)
function panMap(dx, dy) {
  cx -= dx / scale
  cz += dy / scale
  constrainMap()
  if (drag?.tool === 'move' && drag.pointer) updateDrag(...drag.pointer)
  scheduleDraw()
}
function fitMap() {
  if (!graphical || !bounds) return
  const [a, b, c, d] = terrainRect || bounds
  cx = (a + c) / 2
  cz = (b + d) / 2
  draw()
}
const px = (x) => canvas.clientWidth / 2 + (x - cx) * scale
const py = (z) => canvas.clientHeight / 2 - (z - cz) * scale
let mapAxis = 'x'
function mapAxes() {
  const bar = $('flightAxes')
  bar.hidden = modeTool !== 'stretch' || routeMode()
  for (const b of bar.children) {
    const axis = b.dataset.axis
    b.disabled = axis === 'y'
    b.classList.toggle('on', axis === mapAxis)
    b.setAttribute('aria-pressed', String(axis === mapAxis))
    b.title = { x: 'Ширина X', y: 'Высота Y доступна только в 3D', z: 'Длина Z' }[axis]
    b.setAttribute('aria-label', b.title)
  }
}
$('flightAxes').onclick = (e) => {
  const axis = e.target.dataset.axis
  if (!$('flight').hidden || !['x', 'z'].includes(axis)) return
  mapAxis = axis
  mapAxes()
}
const nums = (s) => s.split(',').map(Number)
function zoneAxis(v) {
  return v.shapes.split(',').some((k) => v[k + ':type'] === 'box') ? mapAxis : 'all'
}
function zoneGesture(state, dx, dy) {
  // Lock the axis on the first movement beyond the drag threshold.
  if (state.axis === 'auto') {
    state.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'z'
  }
  const axis = state.axis
  state.vertical ??= axis !== 'x' && Math.abs(dy) > Math.abs(dx)
  const delta = state.vertical ? -dy : dx
  return { axis, delta }
}
function scaleZone(changes, v, ratios) {
  for (const key of Object.keys(v)) {
    const match = /^shape\d+:(?:offset|axis_([xyz])|radius)$/.exec(key)
    if (!match) continue
    const ratio = ratios.all * (ratios[match[1]] ?? 1)
    if (ratio !== 1)
      changes[key] = nums(v[key])
        .map((x) => fmt(x * ratio))
        .join(',')
  }
}
function scaleMapZone(changes, v, axis, ratio) {
  if (axis !== 'all') return scaleZone(changes, v, { all: 1, [axis]: ratio })
  scaleZone(changes, v, { all: 1, x: ratio, z: ratio })
  for (const key of v.shapes.split(',').filter(Boolean)) {
    if (v[key + ':type'] === 'sphere') changes[key + ':radius'] = fmt(v[key + ':radius'] * ratio)
    const offset = key + ':offset'
    if (v[offset]) changes[offset] = v[offset].split(',').map((n, i) => i === 1 ? n : fmt(n * ratio)).join(',')
  }
}
function shape(it, test = null) {
  const color = kinds[it.kind][1]
  return drawZoneShape(it, ctx, px, py, scale, color, test, inBatch(it) || it === selected)
}
function drawZoneShape(it, ctx, px, py, scale, color, test = null, highlight = false) {
  let found = false
  const [x, y, z] = it.xyz,
    v = it.v
  const angle = nums(v.direction || '0,0,0')[1]
  ctx.save()
  ctx.translate(px(x), py(z))
  ctx.rotate(-angle)
  ctx.strokeStyle = highlight ? 'white' : color
  ctx.fillStyle = color + '20'
  for (const k of (v.shapes || '').split(',').filter(Boolean)) {
    const [ox, , oz] = nums(v[k + ':offset'])
    ctx.beginPath()
    if (v[k + ':type'] === 'sphere')
      ctx.arc(ox * scale, -oz * scale, Math.abs(+v[k + ':radius'] * scale), 0, Math.PI * 2)
    else {
      const axes = ['x', 'y', 'z'].map((a) => nums(v[k + ':axis_' + a]))
      const pts = []
      for (let j = 0; j < 8; j++) {
        let u = 0,
          w = 0
        axes.forEach(([a, , b], i) => {
          const sign = j & (1 << i) ? 0.5 : -0.5
          u += a * sign
          w += b * sign
        })
        pts.push([u, w])
      }
      pts.sort((a, b) => a[0] - b[0] || a[1] - b[1])
      const half = (arr) => {
        const h = []
        for (const p of arr) {
          while (h.length >= 2) {
            const a = h.at(-2),
              b = h.at(-1)
            if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break
            h.pop()
          }
          h.push(p)
        }
        return h
      }
      for (const [a, b] of [...half(pts), ...half(pts.reverse())])
        ctx.lineTo((ox + a) * scale, -(oz + b) * scale)
      ctx.closePath()
    }
    if (test) {
      found = found || ctx.isPointInPath(test.offsetX * devicePixelRatio, test.offsetY * devicePixelRatio)
      continue
    }
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
  return found
}
// Divisions stay on the instrument. Only their world coordinates change on pan.
function drawAxis(axis, horizontal, length, span, center, light) {
  const dpr = devicePixelRatio
  const w = axis.clientWidth,
    h = axis.clientHeight
  if (axis.width !== Math.round(w * dpr)) axis.width = Math.round(w * dpr)
  if (axis.height !== Math.round(h * dpr)) axis.height = Math.round(h * dpr)
  const g = axis.getContext('2d')
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, h)
  g.font = '11px monospace'
  g.textAlign = horizontal ? 'center' : 'right'
  g.textBaseline = 'middle'
  g.fillStyle = light ? '#292c20' : '#eed9a4'
  g.strokeStyle = light ? '#696b56' : '#9d967b'
  const spacing = horizontal ? 100 : 80
  const digits = scale >= 10 ? 2 : scale >= 1 ? 1 : 0
  g.beginPath()
  for (let i = -Math.floor((length * 2.5) / spacing); i <= (length * 2.5) / spacing; i++) {
    const offset = (i * spacing) / 5
    const pos = length / 2 + offset
    const major = i % 5 === 0
    const tick = major ? 7 : 3
    g.moveTo(horizontal ? pos : w, horizontal ? h : pos)
    g.lineTo(horizontal ? pos : w - tick, horizontal ? h - tick : pos)
    if (!major) continue
    const value = center + (horizontal ? offset : -offset) / scale
    const label = String(+value.toFixed(digits))
    const margin = horizontal ? g.measureText(label).width / 2 + 2 : 7
    if (pos >= margin && pos <= length - margin)
      g.fillText(label, horizontal ? pos : w - 9, horizontal ? 9 : pos, horizontal ? spacing - 4 : w - 11)
    ctx.moveTo(horizontal ? pos : 0, horizontal ? 0 : pos)
    ctx.lineTo(horizontal ? pos : span, horizontal ? span : pos)
  }
  g.stroke()
}
function draw() {
  if (!graphical || !bounds) return
  constrainMap()
  const W = canvas.clientWidth,
    H = canvas.clientHeight,
    dpr = devicePixelRatio
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const light = document.documentElement.classList.contains('light')
  ctx.fillStyle = light ? '#e4e4d5' : '#171c17'
  ctx.fillRect(0, 0, W, H)
  const [a, b, c, d] = terrainRect || bounds
  if (imageMap) ctx.drawImage(imageMap, px(a), py(d), (c - a) * scale, (d - b) * scale)
  ctx.strokeStyle = light ? '#40574540' : '#bacac323'
  ctx.beginPath()
  drawAxis($('axisX'), true, W, H, cx, light)
  drawAxis($('axisZ'), false, H, W, cz, light)
  ctx.font = '11px monospace'
  ctx.stroke()
  if (routeMode()) return drawRoutes()
  for (const it of visible) if (it.v.shapes) shape(it)
  function marker(it) {
    const x = px(it.xyz[0]),
      y = py(it.xyz[2])
    if (x < -24 || y < -24 || x > W + 24 || y > H + 24) return
    const sprite = it.meta.sprite,
      img = sprite && catalog.images.get(sprite.name)
    const usable =
      img && sprite.rect[0] + sprite.rect[2] <= img.width && sprite.rect[1] + sprite.rect[3] <= img.height
    const model = !usable && (!sprite || catalog.images.has(sprite.name)) && mapModel(it)
    const size = it === selected ? 30 : Math.min(26, Math.max(15, 15 + 3 * Math.log2(scale + 1)))
    ctx.save()
    const highlight = it === selected ? '#ffdb72' : kinds[it.kind][1]
    if (usable || model) {
      ctx.fillStyle = '#101816dc'
      ctx.strokeStyle = highlight
      ctx.lineWidth = 1.6
      ctx.shadowColor = highlight
      ctx.shadowBlur = 7
      ctx.beginPath()
      ctx.roundRect(x - size / 2 - 4, y - size / 2 - 4, size + 8, size + 8, 6)
      ctx.fill()
      ctx.stroke()
      ctx.shadowBlur = 0
    }
    if (inBatch(it) || it.r.template || it === selected) {
      ctx.beginPath()
      ctx.arc(x, y, size * 0.76 + 4, 0, Math.PI * 2)
      ctx.strokeStyle = '#ffd56d'
      ctx.lineWidth = 2
      ctx.stroke()
    }
    ctx.restore()
    if (usable) {
      const [sx, sy, w, h] = sprite.rect,
        ratio = (size + 6) / Math.max(w, h)
      ctx.drawImage(img, sx, sy, w, h, x - (w * ratio) / 2, y - (h * ratio) / 2, w * ratio, h * ratio)
    } else if (model) {
      const side = size + 6
      ctx.drawImage(model, x - side / 2, y - side / 2, side, side)
    } else {
      const side = it.anomaly || it.stash ? size + 4 : size
      ctx.drawImage(
        it.anomaly || it.meta.sign
          ? anomalyIcon(it.anomaly || it.meta.sign)
          : it.stash || markerIcon(it.kind),
        x - side / 2,
        y - side / 2,
        side,
        side,
      )
    }
    if (it === selected) {
      ctx.fillStyle = '#111e'
      ctx.fillRect(x + 8, y - 12, ctx.measureText(it.caption).width + 10, 20)
      ctx.fillStyle = 'white'
      ctx.fillText(it.caption, x + 13, y + 2)
    }
  }
  for (const it of visible) if (it !== selected && !it.meta.sprite) marker(it)
  for (const it of visible) if (it !== selected && it.meta.sprite) marker(it)
  if (selected) marker(selected)
  drawSquadPin()
}
// Project each local half-axis to the map and invert the basis for pointer deltas.
function boxHandle(it, e) {
  if (!it?.v.shapes) return
  const v = it.v,
    angle = -nums(v.direction || '0,0,0')[1],
    c = Math.cos(angle),
    s = Math.sin(angle)
  const project = ([x, , z]) => [scale * (x * c + z * s), scale * (x * s - z * c)]
  for (const key of v.shapes.split(',')) {
    if (v[key + ':type'] !== 'box') continue
    const [ox, oy] = project(nums(v[key + ':offset']))
    const [a, b] = project(nums(v[key + ':axis_x'])),
      [d, f] = project(nums(v[key + ':axis_z']))
    const det = a * f - b * d
    if (Math.abs(det) < 1) continue
    const local = (x, y) => [(2 * (x * f - y * d)) / det, (2 * (y * a - x * b)) / det]
    const [u, w] = local(e.offsetX - px(it.xyz[0]) - ox, e.offsetY - py(it.xyz[2]) - oy)
    const tx = Math.min(0.4, (20 * Math.hypot(d, f)) / Math.abs(det)),
      tz = Math.min(0.4, (20 * Math.hypot(a, b)) / Math.abs(det))
    if (Math.abs(u) > 1 + tx || Math.abs(w) > 1 + tz) continue
    const x = Math.abs(u) >= 1 - tx ? Math.sign(u) : 0,
      z = Math.abs(w) >= 1 - tz ? Math.sign(w) : 0
    if (!x && !z) continue
    const direction = Math.atan2(
      (x * b) / Math.hypot(a, b) + (z * f) / Math.hypot(d, f),
      (x * a) / Math.hypot(a, b) + (z * d) / Math.hypot(d, f),
    )
    const cursor = ['ew', 'nwse', 'ns', 'nesw'][(Math.round((direction * 4) / Math.PI) + 4) % 4] + '-resize'
    return {
      it,
      cursor,
      ratios(dx, dy) {
        const [du, dw] = local(dx, dy)
        const clamp = (n) => Math.min(20, Math.max(0.05, n))
        return { all: 1, x: clamp(1 + x * du), z: clamp(1 + z * dw) }
      },
    }
  }
}
function resizeHandle(e, it) {
  if (!['scale', 'stretch'].includes(modeTool) || placing) return
  return (selected && visible.includes(selected) && boxHandle(selected, e)) || boxHandle(it, e)
}
function hit(e) {
  let best,
    dist = 10
  for (const it of visible) {
    const d = Math.hypot(px(it.xyz[0]) - e.offsetX, py(it.xyz[2]) - e.offsetY)
    if (d < dist) {
      best = it
      dist = d
    }
  }
  if (!best)
    for (let i = visible.length - 1; i >= 0; i--) {
      const it = visible[i]
      if (it.v.shapes && shape(it, e)) return it
    }
  return best
}
canvas.onpointerdown = (e) => {
  if (e.button === 0 && !placing && !routeMode() && modeTool === 'pick' && selectSquadAt(e.offsetX,e.offsetY)) return
  if (squadPin) {
    squadPin = null
    markSelected()
    draw()
  }
  if (routeMode() && !placing) return routeDown(e)
  if (placing) {
    const source = placing
    panOrPick(canvas, e, panMap, (event) => {
      if (placing === source) placeObject(event)
    })
    return
  }
  const target = hit(e),
    handle = resizeHandle(e, target)
  if (e.shiftKey && e.button === 0 && target) return toggleObject(target)
  const it = handle?.it || target
  bulkSelection = null
  selected = it
  markSelected()
  const tool = it ? modeTool : 'pan'
  if (tool === 'rotate' && !it.v.direction) {
    $('hover').textContent = 'У объекта нет параметра поворота'
    draw()
    return
  }
  if (['scale', 'stretch'].includes(tool) && !it.v.shapes) {
    $('hover').textContent = 'У объекта нет зоны'
    draw()
    return
  }
  if (tool === 'stretch' && zoneAxis(it.v) === 'all') {
    $('hover').textContent = 'Для сферы доступно только равномерное изменение размера'
    draw()
    return
  }
  canvas.setPointerCapture(e.pointerId)
  drag = {
    before: it && content(it.r),
    ground: tool === 'move' ? dragGround(it.xyz) : null,
    startX: cx,
    startZ: cz,
    it,
    tool,
    x: e.offsetX,
    y: e.offsetY,
    handle,
    axis: tool === 'stretch' ? mapAxis : 'all',
    v: { ...it?.v },
    xyz: it?.xyz,
  }
  draw()
}
const fmt = (n) => String(+n.toFixed(5))
canvas.onpointermove = (e) => {
  if (routeMode()) return routeMove(e)
  if (!drag) {
    const it = hit(e)
    if (['scale', 'stretch'].includes(modeTool) && !placing)
      canvas.style.cursor = resizeHandle(e, it)?.cursor || (modeTool === 'stretch' && mapAxis === 'z' ? 'ns-resize' : 'ew-resize')
    $('hover').textContent = it
      ? '#' + it.r.id + ' · ' + it.caption + ' · ' + it.name + ' · ' + it.r.cls
      : 'X ' +
        (cx + (e.offsetX - canvas.clientWidth / 2) / scale).toFixed(1) +
        '   Z ' +
        (cz - (e.offsetY - canvas.clientHeight / 2) / scale).toFixed(1) +
        '   ·   ' +
        visible.length +
        ' объектов'
    return
  }
  if (drag.tool === 'pan') {
    panMap(e.offsetX - drag.x, e.offsetY - drag.y)
    drag.x = e.offsetX
    drag.y = e.offsetY
    return
  }
  if (drag.tool === 'move') {
    if (!drag.pointer && Math.hypot(e.offsetX - drag.x, e.offsetY - drag.y) < 2) return
    // Pointer capture continues outside the canvas. Keep the grab point at its edge.
    drag.pointer = [
      Math.max(0, Math.min(canvas.clientWidth, e.offsetX)),
      Math.max(0, Math.min(canvas.clientHeight, e.offsetY)),
    ]
    updateDrag(...drag.pointer)
    if (!drag.frame) startEdgePan(drag)
  } else updateDrag(e.offsetX, e.offsetY)
}
function edgeSpeed(position, size) {
  const margin = Math.min(56, size / 4)
  if (!margin) return 0
  const depth = Math.max(0, 1 - Math.min(position, size - position) / margin)
  return Math.sign(position - size / 2) * 650 * depth * depth
}
function startEdgePan(state) {
  let previous = performance.now()
  function step(now) {
    state.frame = null
    if (drag !== state || !graphical || routeMode()) return
    const [x, y] = state.pointer
    const vx = edgeSpeed(x, canvas.clientWidth)
    const vy = edgeSpeed(y, canvas.clientHeight)
    if (!vx && !vy) return
    const seconds = Math.min(0.05, (now - previous) / 1000)
    previous = now
    const oldX = cx,
      oldZ = cz
    if (seconds > 0) {
      panMap(-vx * seconds, -vy * seconds)
      if (oldX === cx && oldZ === cz) return
    }
    state.frame = requestAnimationFrame(step)
  }
  state.frame = requestAnimationFrame(step)
}
function updateDrag(x, y) {
  const { it, v, tool, xyz } = drag
  // Use actual camera movement after clamping, including manual wheel scrolling.
  const dx = x - drag.x + (tool === 'move' ? (cx - drag.startX) * scale : 0)
  const dy = y - drag.y - (tool === 'move' ? (cz - drag.startZ) * scale : 0)
  if (tool === 'pick') return
  if (Math.hypot(dx, dy) < 2) {
    if (drag.changes) {
      drag.changes = null
      refreshItem(it)
      scheduleDraw()
    }
    return
  }
  const changes = {}
  if (tool === 'move') {
    const tx = xyz[0] + dx / scale,
      tz = xyz[2] - dy / scale
    const pos = [fmt(tx), drag.ground ? fmt(drag.ground(tx, tz)) : xyz[1], fmt(tz)].join(',')
    showXYZ($('hover'), 'Положение объекта', nums(pos))
    changes.position = pos
    if (v['upd:position']) changes['upd:position'] = pos
    if (v['upd:ph_position']) changes['upd:ph_position'] = pos
  } else if (tool === 'rotate') {
    const angles = v.direction.split(',')
    angles[1] = String(+(Number(angles[1]) + dx * Math.PI / 300).toFixed(9))
    changes.direction = angles.join(',')
    $('hover').textContent = 'Поворот · ' + Math.round(angles[1] * 180 / Math.PI) + '°'
  } else {
    const { axis, delta } = zoneGesture(drag, dx, dy)
    const edge = drag.handle?.ratios(dx, dy)
    let ratio = Math.max(0.05, Math.min(20, Math.exp(delta / 100)))
    if (edge) {
      const dominant = Math.abs(edge.x - 1) >= Math.abs(edge.z - 1) ? edge.x : edge.z
      ratio = axis === 'all' ? dominant : edge[axis] === 1 ? ratio : edge[axis]
    }
    canvas.style.cursor = drag.handle?.cursor || (drag.vertical ? 'ns-resize' : 'ew-resize')
    $('hover').textContent =
      (axis === 'all' ? 'Размер' : axis === 'x' ? 'Ширина' : 'Длина') + ' · ' + Math.round(ratio * 100) + ' %'
    scaleMapZone(changes, v, axis, ratio)
    it.v = { ...v }
  }
  try {
    drag.changes = changes
    Object.assign(it.v, changes)
    if (changes.position) it.xyz = nums(changes.position)
    scheduleDraw()
  } catch (err) {
    $('hover').textContent = err.message
  }
}
canvas.onlostpointercapture =
  canvas.onpointercancel =
  canvas.onpointerup =
    () => {
      if (routeMode()) return routeUp()
      if (drag?.frame) cancelAnimationFrame(drag.frame)
      if (drag?.changes) {
        try {
          if (drag.changes.position) Object.assign(drag.changes, objectVertices(drag.it.r, drag.it.xyz))
          updateRow(drag.it.r, drag.changes)
          refreshItem(drag.it)
          recordEdit(drag.it.r, drag.before, drag.tool === 'rotate' ? 'Поворот' : drag.tool === 'move' ? 'Перемещение' : 'Размер зоны')
        } catch (err) {
          refreshItem(drag.it)
          draw()
          $('hover').textContent = err.message
        }
      }
      drag = null
    }
canvas.ondblclick = (e) => {
  if (squadPin) return
  if (routeMode() || placing) return
  const it = hit(e)
  if (it && modeTool === 'pick') properties(it)
}
$('all').onclick = () => {
  if (routeMode()) return setAllRoutesVisible(true)
  typeFilters.clear()
  squadHidden = false
  squadOff.clear()
  hiddenKinds.clear()
  categories()
}
$('none').onclick = () => {
  if (routeMode()) return setAllRoutesVisible(false)
  typeFilters.clear()
  squadHidden = true
  kinds.forEach((_, i) => hiddenKinds.add(i))
  categories()
}
let batchMembers = new Set()
function inBatch(it) {
  return bulkSelection && (bulkSelection === visible || batchMembers.has(it))
}
function toggleObject(it) {
  const next = new Set(bulkSelection || (selected ? [selected] : []))
  if (next.has(it)) next.delete(it)
  else next.add(it)
  selectFilteredObjects(!!next.size, [...next])
}
function selectFilteredObjects(on, items = visible) {
  if (!project || !graphical || routeMode() || drag || !$('find').getClientRects().length) return
  if (on && !visible.length) return
  if (on && !$('flight').hidden && !$('flightApply').disabled) {
    $('flightStatus').textContent = 'Примените правки или отмените их'
    return
  }
  cancelPlacement()
  selected = null
  bulkSelection = on ? items : null
  batchMembers = new Set(on && items !== visible ? items : [])
  $('flight').dispatchEvent(new Event('sceneFilter'))
  markSelected()
  draw()
}
document.addEventListener('keydown', (e) => {
  if (
    e.defaultPrevented ||
    e.target.matches('input,textarea,select,[contenteditable]') ||
    document.querySelector('dialog[open]') ||
    !$('find').getClientRects().length
  )
    return
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyA') {
    e.preventDefault()
    if (!graphical || !project || routeGesture) return
    if (routeMode()) selectPoints(shownRoutes.flatMap((t) => t.visiblePoints))
    else selectFilteredObjects(true)
  } else if (e.key === 'Escape' && routeMode() && selectedPoints.size) {
    e.preventDefault()
    selectPoints([])
  } else if (e.key === 'Escape' && bulkSelection) {
    e.preventDefault()
    selectFilteredObjects(false)
  }
})
$('find').oninput = () => (routeMode() ? filterRoutes() : filterItems())
$('fit').onclick = fitMap
$('mapMode').onclick = () => {
  graphical = true
  showTab(tab)
}
$('ltxMode').onclick = () => {
  const route = routeMode() && routeSelection
  graphical = false
  showTab(tab)
  if (route) focusRow(route.r)
  if (selected && tab === 'alife' && entries(tab).includes(selected.r)) focusRow(selected.r)
}
for (const button of document.querySelectorAll('[data-tool]'))
  button.onclick = () => {
    if (!placing) canvas.style.cursor = ''
    if (routeMode() && button.dataset.tool === 'scale') return routeDialog('scale')
    modeTool = button.dataset.tool
    if ($('flight').hidden) mapAxes()
    for (const b of document.querySelectorAll('[data-tool]')) {
      b.classList.toggle('on', b.dataset.tool === modeTool)
      b.setAttribute('aria-pressed', String(b.dataset.tool === modeTool))
    }
  }
new ResizeObserver(draw).observe(canvas)
new MutationObserver(() => scheduleDraw()).observe(document.documentElement, { attributeFilter: ['class'] })
function focusRow(r) {
  const b = $('records').querySelector('[data-id="' + r.id + '"]')
  if (b) {
    select(r, b)
    b.scrollIntoView({ block: 'nearest' })
  }
}
// Keep unrelated custom_data sections byte-for-byte when editing logic.
function blocks(text) {
  const headers = [...text.matchAll(/^[ \t]*\[([^\]\n]+)\][ \t]*.*$/gm)]
  const result = {}
  headers.forEach((m, i) => {
    const key = m[1].toLowerCase()
    if (!['logic', 'spawner', 'smart_terrains', 'drop_box', 'spawn'].includes(key)) return
    const next = headers
      .slice(i + 1)
      .find(
        (h) =>
          key !== 'logic' ||
          [
            'drop_box',
            'spawner',
            'smart_terrains',
            'spawn',
            'smart_terrain',
            'respawn',
            'logic',
            'dont_spawn_character_supplies',
            'collide',
            'ph_heavy',
            'dont_spawn_loot',
          ].includes(h[1].toLowerCase()),
      )
    const start = m.index + m[0].length
    const end = next?.index ?? text.length
    result[key] = { start, end, value: text.slice(start, end).trim() }
  })
  return result
}
function showXYZ(target, title, xyz) {
  target.replaceChildren(title)
  xyz.forEach((n, i) => {
    const part = document.createElement('span')
    part.className = 'axisValue'
    part.textContent = 'XYZ'[i] + ' ' + fmt(n)
    target.append(part)
  })
}
function properties(it, restored = {}) {
  const { v, r } = it,
    form = $('fields')
  $('properties').dispatchEvent(new Event('refreshProperties'))
  form.logicEditor = null
  form.boxLoot = null
  form.replaceChildren()
  const label = r.cls === 'smart_terrain' && campLabel(v.custom_data)
  $('objTitle').textContent = ['#' + r.id, label, it.name].filter(Boolean).join(' · ')
  $('propError').textContent = ''
  const controls = new Map()
  function field(key, label, val, multi = false, locked = false) {
    const box = document.createElement('label'),
      input = document.createElement(multi ? 'textarea' : 'input')
    box.dataset.field = key
    input.value = (!locked || key.startsWith('dest_')) && Object.hasOwn(restored, key) ? restored[key] : val
    input.name = key
    input.readOnly = locked
    input.spellcheck = false
    if (multi) input.rows = Math.min(16, Math.max(2, val.split('\n').length + 1))
    box.append(label, input)
    form.append(box)
    controls.set(key, { input, val })
  }
  const labels = {
    name: v.character_profile ? 'Техническое имя объекта' : 'Имя',
    section_name: 'Тип объекта',
    position:
      r.cls === 'level_changer'
        ? '1 · Вход — ' + $('location').selectedOptions[0].text
        : 'Положение объекта · м',
    direction: 'Поворот объекта · рад',
    level_vertex_id: 'Узел AI-сетки',
    game_vertex_id: 'Вершина игрового графа',
    story_id: 'Сюжетный ID',
    visual_name: 'Модель · visual_name',
    character_profile: 'Профиль',
    health: 'Здоровье',
    distance: 'Дистанция',
    object_flags: 'Флаги объекта',
    restrictor_type: 'Тип зоны',
    mass: 'Масса · кг',
    fixed_bones: 'Закреплённые кости',
    condition: 'Состояние · от 0 до 1',
    silent_mode: 'Подтверждение перехода',
    ammo_elapsed: 'Патронов в магазине',
    lamp_fixed_bones: 'Закреплённые кости',
    ambient_radius: 'Радиус фонового света · м',
    ambient_power: 'Мощность фонового света',
    dest_level_name: 'Переход на уровень',
    dest_position: '2 · Выход — точка прибытия',
    dest_direction: 'Поворот при выходе из перехода · рад',
    dest_game_vertex_id: 'Вершина графа назначения',
    dest_level_vertex_id: 'Вершина уровня назначения',
    dest_graph_point: 'Точка графа · dest_graph_point',
    ammo_left: 'Патроны в пачке',
    main_brightness: 'Яркость',
    main_range: 'Радиус света · м',
    max_power: 'Мощность',
  }
  const vectors = new Map()
  function property(key, label, locked = false, value = v[key]) {
    const meta = r.fields.get(key)
    // A converted shape may have fields absent in the original spawn packet.
    if (/^shape\d+:radius$/.test(key)) return field(key, label, value)

    if (meta?.count !== 3 && !/^shape\d+:axis_/.test(key))
      return field(key, label, value, false, locked || !meta?.type)
    const wrap = document.createElement('div')
    wrap.className = 'xyz'
    wrap.dataset.field = key
    wrap.setAttribute('role', 'group')
    wrap.setAttribute('aria-label', label)
    const caption = document.createElement('strong')
    caption.textContent = label
    wrap.append(caption)
    const parts = value.split(',')
    for (const [i, axis] of [...'XYZ'].entries()) {
      const id = key + '_' + axis
      field(id, axis, parts[i]?.trim() ?? '', false, locked)
      const input = controls.get(id).input
      input.inputMode = 'decimal'
      input.setAttribute('aria-label', label + ' · ' + axis)
      vectors.set(id, key)
      wrap.append(input.parentElement)
    }
    form.append(wrap)
  }
  for (const [key, label] of Object.entries(labels)) {
    if (v[key] === undefined || (key === 'story_id' && +v[key] === 4294967295)) continue
    property(
      key,
      label,
      [
        'position',
        'dest_position',
        'dest_level_name',
        'dest_level_vertex_id',
        'dest_game_vertex_id',
      ].includes(key),
    )
  }
  const shapeLabels = {
    type: 'тип фигуры',
    axis_x: 'вектор локальной оси X · м',
    axis_y: 'вектор локальной оси Y · м',
    axis_z: 'вектор локальной оси Z · м',
    offset: 'смещение центра относительно объекта · м',
    radius: 'радиус · м',
  }
  if (isEntryZone(r)) {
    for (const key of (v.shapes || '').split(',').filter(Boolean)) {
      const radius =
        v[key + ':radius'] ??
        Math.max(...[...'xyz'].map((a) => Math.hypot(...nums(v[key + ':axis_' + a])))) / 2
      for (const [i, a] of [...'xyz'].entries()) {
        const k = key + ':axis_' + a
        if (v[k] === undefined)
          property(
            k,
            shapeLabels['axis_' + a],
            false,
            [0, 1, 2].map((n) => (n === i ? radius * 2 : 0)).join(','),
          )
      }
      if (v[key + ':radius'] === undefined) field(key + ':radius', 'Радиус · м', String(radius))
    }
  }
  for (const key of Object.keys(v)) {
    const shape = key.match(/^shape(\d+):(.+)$/)
    if (shape)
      property(
        key,
        'Фигура ' + (+shape[1] + 1) + ' · ' + (shapeLabels[shape[2]] || shape[2]),
        shape[2] === 'type',
      )
  }
  if (r.cls === 'level_changer' && v.dest_position !== undefined) {
    const change = document.createElement('button')
    change.type = 'button'
    change.id = 'editDestination'
    change.textContent = 'Выбрать место прибытия на карте'
    change.onclick = async () => {
      const existing = Object.fromEntries(
        ['dest_game_vertex_id', 'dest_level_vertex_id', 'dest_level_name', 'dest_graph_point'].map((key) => [
          key,
          controls.get(key).input.value,
        ]),
      )
      existing.dest_position = [...'XYZ'].map((a) => controls.get('dest_position_' + a).input.value).join(',')
      const dest = await chooseDestination(existing, v.position)
      if (!dest) return
      for (const [key, value] of Object.entries(dest)) {
        if (key === 'dest_position')
          value.split(',').forEach((v, i) => (controls.get(key + '_' + 'XYZ'[i]).input.value = v))
        else controls.get(key).input.value = value
      }
      syncApply()
    }
    form.append(change)
  }
  const groups = blocks(v.custom_data)
  const container = r.cls === 'inventory_box' || /INVBOX/.test(settingsFor(catalog, r.cls).class || '')
  const lootSection = r.fields.has('custom_data') && (container ? 'spawn' : it.kind === 2 || groups.drop_box ? 'drop_box' : '')
  const sections = {
    spawn: container ? 'Содержимое тайника' : 'Содержимое рюкзака · [spawn]',
    drop_box: 'Содержимое ящика',
  }
  const picker = document.createElement('details')
  picker.className = 'sectionPicker'
  const summary = document.createElement('summary')
  summary.textContent = '+ Добавить секцию'
  picker.append(summary)
  function sectionField(key, label, value) {
    field(key, label, value, true)
    const input = controls.get(key).input
    input.placeholder = 'Введите содержимое без [' + key + '] и END'
    const section = document.createElement('details')
    section.className = 'logicSection'
    section.open = true
    const title = document.createElement('summary')
    title.textContent = label
    const editor = input.parentElement
    editor.replaceWith(section)
    section.append(title, editor)
    input.setAttribute('aria-label', label)
    if (key === lootSection || (key === 'drop_box' && !container)) {
      input.value = restored[key] ?? value
      mountBoxLoot(input, container, r)
    } else if (key === 'spawn' || key === 'drop_box') inventoryPanel(input, key, label, restored[key] ?? value)
    else editor.firstChild.remove()
    return input
  }
  for (const [key, label] of Object.entries(sections)) {
    const value = groups[key]?.value || ''
    if (lootSection && key !== lootSection && !value && !Object.hasOwn(restored,key)) continue
    if (key === lootSection || value || Object.hasOwn(restored, key)) {
      sectionField(key, label, value)
      continue
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.section = key
    button.textContent = label.includes('[') ? label : label + ' · [' + key + ']'
    button.onclick = () => {
      const input = sectionField(key, label, '')
      picker.before(input.closest('.logicSection'))
      button.remove()
      picker.open = false
      if (picker.childElementCount === 1) picker.remove()
      input.focus()
    }
    picker.append(button)
  }
  if (r.fields.has('custom_data') && picker.childElementCount > 1) form.append(picker)
  const healthState = propertyLayout(it, controls, restored)
  const apply = $('propForm').querySelector('button.primary')
  function syncApply() {
    $('propError').textContent = ''
    apply.disabled =
      !form.logicEditor?.dirty() &&
      !form.boxLoot?.dirty() &&
      ![...controls.values()].some(({ input, val }) => input.value !== val) &&
      !$('spotPanel')?.readSpot?.() &&
      !$('propSummary')?.readStory?.()
  }
  form.oninput = form.onchange = syncApply
  syncApply()
  $('removeProp').onclick = () => removeObject(r)
  $('dismiss').onclick = () => $('properties').close()
  $('undoObject').onclick = () => {
    resetRow(r)
    refreshItem(it)
    count()
    categories()
    $('properties').close()
  }
  function commit(toText) {
    try {
      const visual = form.logicEditor?.prepare() ?? { updates: [] }
      const loot = form.boxLoot?.prepare() || []
      for (const update of loot) {
        check(!visual.updates.some((v) => v.key === update.key), 'Конфликт правок · ' + update.key)
        visual.updates.push(update)
      }
      const changes = {},
        patches = [],
        additions = []
      for (const [key, { input, val }] of controls) {
        if (input.value === val) continue
        const vector = vectors.get(key)
        if (vector) {
          if (vector !== 'position')
            changes[vector] = [...'XYZ']
              .map((axis) => controls.get(vector + '_' + axis).input.value.trim())
              .join(',')
          continue
        }
        if (Object.hasOwn(sections, key)) {
          const part = visual?.inline != null ? blocks(visual.inline)[key] : groups[key]
          if (!val && !input.value.trim()) continue
          check(
            !/^[ \t]*END[ \t]*$/m.test(input.value) && !Object.keys(blocks(input.value)).length,
            'В поле «' + sections[key] + '» укажите только содержимое секции без основного заголовка и END.',
          )
          if (part && key === lootSection && !input.value.trim()) {
            const data = visual?.inline ?? v.custom_data
            patches.push({start:data.lastIndexOf('\n', part.start - 1)+1, end:part.end, text:''})
          } else if (part) patches.push({ ...part, text: '\n' + input.value + '\n' })
          else additions.push('[' + key + ']\n' + input.value.trimEnd())
        } else changes[key] = input.value
      }
      if (patches.length || additions.length || visual?.inline != null) {
        let data = visual?.inline ?? v.custom_data
        for (const p of patches.sort((a, b) => b.start - a.start))
          data = data.slice(0, p.start) + p.text + data.slice(p.end)
        if (additions.length) {
          if (data && !data.endsWith('\n')) data += '\n'
          data += additions.join('\n\n')
        }
        changes.custom_data = data
      }
      if (healthState) healthState(changes)
      for (const key of ['ammo_left', 'ammo_elapsed']) {
        if (changes[key] !== undefined && v['upd:' + key] !== undefined) changes['upd:' + key] = changes[key]
      }
      if (changes.condition !== undefined && v['upd:condition'] !== undefined) {
        const value = Number(changes.condition)
        check(changes.condition.trim() && value >= 0 && value <= 1, 'Укажите состояние от 0 до 1')
        changes['upd:condition'] = String(Math.round(value * 255))
      }
      const before = content(r)
      for (const key of (v.shapes || '').split(',').filter(Boolean)) {
        const type = changes[key + ':type']
        if (!type) continue
        for (const part of shapeFields(type)) {
          const name = key + ':' + part
          changes[name] =
            part === 'radius'
              ? controls.get(name).input.value
              : [...'XYZ'].map((a) => controls.get(name + '_' + a).input.value).join(',')
        }
      }
      const edit = prepareSpot(r, changes)
      updateRow(r, changes)
      if (edit) {
        pushChange({
          file: r.file,
          id: r.id,
          before,
          label: edit.type === undefined ? 'Story ID' : 'Метка КПК',
          spot: true,
          previous: project.spotEdits.get(r.id),
        })
        project.spotEdits.set(r.id, edit)
        count()
      } else if (visual?.updates.length)
        pushChange({ file: r.file, id: r.id, before, label: loot.length ? 'Добыча из ящиков' : 'Логика' })
      else recordEdit(r, before, 'Свойства')
      if (visual?.updates.length) {
        const linked = form.boxLoot?.linked() || []
        if (linked.length) {
          historyStack.at(-1).lootRows = linked.map(({ r, before }) => ({ r, before }))
          for (const change of linked) drafts.set(change.r, change.text)
          const affected = new Set(linked.map(change => change.r))
          for (const item of items) if (affected.has(item.r)) refreshItem(item)
        }
        historyStack.at(-1).documents = visual.updates.map(({ key, pending, old }) => ({ key, pending, old }))
        for (const { key, pending, next } of visual.updates) {
          const map = pending ? project.camps : project.logicFiles
          if (!pending && next.text === next.base) map.delete(key)
          else map.set(key, next)
        }
        count()
        updateBuildState()
      }
      refreshItem(it)
      categories()
      if (toText) {
        $('properties').close()
        graphical = false
        showTab('alife')
        focusRow(r)
      } else {
        // Rebuild from the committed row so subsequent edits use fresh section offsets and IDs.
        const top = $('fields').scrollTop
        const folded = [...form.querySelectorAll('.logicSection:not([open]) textarea')].map((el) => el.name)
        properties(it, { _panel: form.querySelector('[name="_panel"]').value })
        for (const el of form.querySelectorAll('.logicSection textarea')) {
          if (folded.includes(el.name)) el.closest('details').open = false
        }
        $('fields').scrollTop = top
      }
    } catch (err) {
      $('propError').textContent = err.message
    }
  }
  $('propForm').onsubmit = (e) => {
    e.preventDefault()
    if (!apply.disabled) commit(false)
  }
  $('toText').onclick = () => commit(true)
  if (!$('properties').open) $('properties').showModal()
  $('fields').scrollTop = 0
}
