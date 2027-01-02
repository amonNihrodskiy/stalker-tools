// Category pictograms are rasterized once, including at high zoom levels.
const symbols = [
  'M8 10V7a4 4 0 1 1 8 0v3l-4 3z M4 21v-5l5-2 3 4 3-4 5 2v5',
  'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 12h6M12 9v6',
  'M3 7l9-4 9 4v11l-9 4-9-4zM3 7l9 4 9-4M12 11v10M8 5l9 4',
  'M9 16c0-4-4-4-4-8a7 7 0 0 1 14 0c0 4-4 4-4 8zM10 20h4',
  'M12 2l8 7-8 13-8-13zM4 9h16M12 2v20',
  'M12 12c9-2 11 7 2 9M12 12c-7 6-14-2-8-8M12 12c-2-9 8-13 10-4M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  'M12 2l9 6v9l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8',
  'M4 8l4 2 2-5M8 10a7 7 0 1 1-1 7M12 9v6M9 12h6',
  'M4 4h8v4M12 16v4H4zM8 12h13M16 7l5 5-5 5',
  'M3 17v-6l4-6h10l4 6v6zM3 11h18M6 17v3M18 17v3M7 14h1M16 14h1',
  'M2 13l5-5h12v4H8l-4 5zM19 10h3M11 12l-2 7M14 12l3 5',
  'M5 20V8l2-5 3 5v12zM14 20V8l2-5 3 5v12zM5 16h5M14 16h5',
  'M4 5l5 1 2 4 9 8-3 3-9-9-4-2zM4 20l5-5M14 9l5-5M17 3l4 4',
  'M4 8l3 1 2-5 3 4 3-4 2 5 3-1M6 18l3-5q3-4 6 0l3 5-6 2z',
  'M4 8h16v12H4zM8 8V4h8v4M9 14h6M12 11v6',
  'M3 20V9L12 3L21 9V20M7 20V12H17V20M3 20H21',
  'M5 22V3M5 5Q9 1 14 5T21 5V15Q18 18 14 15T5 15',
]
const badges = new Map()
function markerIcon(i) {
  if (!badges.has(i)) {
    const icon = document.createElement('canvas')
    icon.width = icon.height = 56
    const g = icon.getContext('2d')
    g.scale(2, 2)
    g.translate(2, 2)
    g.fillStyle = '#101917'
    g.strokeStyle = kinds[i][1]
    g.beginPath()
    g.roundRect(-1, -1, 26, 26, 6)
    g.fill()
    g.stroke()
    g.lineWidth = 2.3
    g.lineJoin = g.lineCap = 'round'
    g.stroke(new Path2D(symbols[i]))
    badges.set(i, icon)
  }
  return badges.get(i)
}
function categoryIcon(i) {
  const icon = document.createElement('canvas')
  icon.width = icon.height = 20
  icon.getContext('2d').drawImage(markerIcon(i), 0, 0, 20, 20)
  return icon
}
let frame = 0
function scheduleDraw() {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0
      draw()
    })
}
// Resources are scoped to the active source. Evict least recently used entries.
const cacheByCatalog = new WeakMap()
function cachedResource(path, decode = (b) => b) {
  path = path.replaceAll('\\', '/').toLowerCase()
  let cache = cacheByCatalog.get(catalog)
  if (!cache) {
    cache = new Map()
    cacheByCatalog.set(catalog, cache)
  }
  let promise = cache.get(path)
  if (!promise) promise = asset(path).then(decode)
  cache.delete(path)
  cache.set(path, promise)
  while (cache.size > 20) cache.delete(cache.keys().next().value)
  return promise
}
let historyStack = [],
  placing = null
function historyUI() {
  const last = historyStack.at(-1)
  $('undo').disabled = !last
  $('undo').title = last ? 'Ctrl+Z · ' + last.label : 'Отменять нечего'
}
function pushChange(action) {
  historyStack.push(action)
  if (historyStack.length > 100) historyStack.shift()
  historyUI()
}
function recordEdit(r, before, label) {
  if (content(r) === before) return
  const last = historyStack.at(-1)
  if (
    label === 'LTX' &&
    last?.label === label &&
    last.id === r.id &&
    last.file === r.file &&
    Date.now() - last.time < 700
  ) {
    last.time = Date.now()
    return
  }
  pushChange({ file: r.file, id: r.id, before, label, time: Date.now() })
}
function resetRow(r) {
  const before = content(r),
    previous = r.packet && project.spotEdits.get(r.id)
  if (r.template) drafts.set(r, r.initial)
  else drafts.delete(r)
  if (previous) {
    project.spotEdits.delete(r.id)
    pushChange({ file: r.file, id: r.id, before, previous, spot: true, label: 'Сброс' })
  } else recordEdit(r, before, 'Сброс')
}
function refreshAfterEdit(r) {
  summary()
  $('alife').textContent = 'Объекты · ' + entries('alife').length
  count()
  if (routeMode()) {
    if (r?.file === fileName('way')) {
      const t = routes.find((t) => t.r === r)
      if (t) for (const p of t.points) p.xyz = nums(values(r)[p.key + ':position'])
      refreshCrosses()
      routeInfo()
      draw()
    }
    return
  }
  if (!graphical) {
    list()
    if (r && r.file === fileName(tab)) focusRow(r)
    return
  }
  if (!r || r.file !== fileName('alife')) return
  const it = items.find((it) => it.r === r)
  if (!it) return
  if (!entries('alife').includes(r)) items.splice(items.indexOf(it), 1)
  else refreshItem(it)
  categories()
}
function undoChange() {
  if (!project || drag || $('properties').open) return
  const action = historyStack.pop()
  if (!action) return
  if (action.squadFiles) {
    for (const [path, old] of action.squadFiles) {
      if (old) project.logicFiles.set(path, old)
      else project.logicFiles.delete(path)
    }
    historyUI()
    count()
    if (graphical && !routeMode()) categories()
    return
  }
  if (action.portion) {
    if (action.previous) project.logicFiles.set(action.portion, action.previous)
    else project.logicFiles.delete(action.portion)
    logicInfoCache.delete(catalog)
    historyUI()
    count()
    return
  }
  if (action.removedPaths) {
    for (const id of action.removedPaths) project.deletedRoutes.delete(id)
    historyUI()
    refreshRoutes()
    return
  }
  if (action.removedObjects) {
    for (const id of action.removedObjects) project.deleted.delete(id)
    refreshObjectBatch(action.file)
    historyUI()
    $('resume').textContent = 'Восстановлено объектов · ' + action.removedObjects.length
    return
  }
  if (action.grid) return undoGrid(action)
  if (action.logic) {
    undoTeleport(action)
    if (action.camp) project.camps.delete(action.camp)
    historyUI()
    summary()
    showTab(tab)
    updateBuildState()
    return
  }
  if (action.teleport) {
    undoTeleport(action)
    historyUI()
    summary()
    showTab(tab)
    $('resume').textContent = 'Отменено · настройка телепорта'
    return
  }
  if (action.level) {
    project.removedLevels.delete(action.level)
    project.purgedLevels.delete(action.level)
    for (const id of action.ids) project.deleted.delete(id)
    summary()
    populateLocations()
    if (Array.from($('location').options).some((o) => o.value === action.level))
      $('location').value = action.level
    historyUI()
    worldEditor.refresh(action.level)
    return
  }
  const rows = project.groups.get(action.file),
    r = rows.find((r) => r.id === action.id)
  if (action.route) {
    if (action.route === 'add') {
      rows.splice(rows.indexOf(r), 1)
      project.copies.pop()
      drafts.delete(r)
    } else project.deletedRoutes.delete(r.id)
    historyUI()
    refreshRoutes()
    return
  }
  if (action.lootRows) {
    const affected = new Set()
    for (const { r, before } of action.lootRows) {
      if (before == null) drafts.delete(r)
      else drafts.set(r, before)
      affected.add(r)
    }
    for (const item of items) if (affected.has(item.r)) refreshItem(item)
  }
  for (const { key, pending, old } of action.documents || []) {
    const map = pending ? project.camps : project.logicFiles
    if (old) map.set(key, old)
    else map.delete(key)
  }
  if (action.spot) {
    if (action.previous) project.spotEdits.set(r.id, action.previous)
    else project.spotEdits.delete(r.id)
  }
  if (action.remove) {
    project.deleted.delete(r.id)
    if (graphical && !routeMode() && r.file === fileName('alife')) {
      const restored = refreshItem({ r })
      items.push(restored)
      selected = restored
    }
  } else if (action.add) {
    check(project.added.at(-1) === r, 'Нарушен порядок добавления')
    rows.splice(rows.indexOf(r), 1)
    project.added.pop()
    project.spotEdits.delete(r.id)
    drafts.delete(r)
  } else if (!r.template && action.before === renderSection(r)) drafts.delete(r)
  else drafts.set(r, action.before)
  refreshAfterEdit(r)
  historyUI()
  $('resume').textContent = 'Отменено · ' + action.label + ' #' + action.id
}
$('undo').onclick = undoChange
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && placing && !document.querySelector('dialog[open]')) {
    cancelPlacement()
    e.preventDefault()
  }
  if (
    (e.ctrlKey || e.metaKey) &&
    e.code === 'KeyZ' &&
    !e.shiftKey &&
    !document.querySelector('dialog[open]') &&
    e.target.tagName !== 'INPUT' &&
    project &&
    !document.querySelector('.shell').inert
  ) {
    e.preventDefault()
    undoChange()
  }
})
function cancelPlacement() {
  placing = null
  $('placement').hidden = true
  canvas.style.cursor = ''
}
$('cancelPlacement').onclick = cancelPlacement
function templates() {
  const unique = new Map()
  const source = [...project.groups.entries()].filter(([f]) => f.startsWith('alife_'))
  source.sort(([a], [b]) => Number(b === fileName('alife')) - Number(a === fileName('alife')))
  for (const [, rows] of source)
    for (const r of rows) {
      if (project.deleted.has(r.id) || r.template || r.partial || r.cls === 'actor') continue
      const model = r.fields.get('visual_name')?.value || ''
      const key =
        r.cls +
        '|' +
        model +
        '|' +
        (r.fields.get('character_profile')?.value || '') +
        '|' +
        (r.fields.get('shape0:type')?.value || '')
      if (unique.has(key)) continue
      const kind = categoryOf(r, model),
        meta = metadata(r)
      const packet = inferKind(r.cls, settingsFor(catalog, r.cls))
      if (kind === 5) {
        const info = anomalyLabel(r.cls, meta.title)
        meta.title = info.label
        meta.sign = info.type
      } else if (!meta.title && packet) {
        meta.title = sectionInfo({ cls: r.cls, kind: packet, visual: model }).label
      }
      unique.set(key, { r, model, kind, meta })
    }
  return [...unique.values()]
}
$('addObject').onclick = () => {
  if (routeMode()) return routeDialog('add')
  for (const host of [$('newForm'), $('copyForm')]) {
    host.querySelector('.storyRequest')?.remove()
    host.readStory = storyRequest(host)
    const before = host === $('newForm') ? $('newError') : $('templates')
    host.insertBefore(host.lastElementChild, before)
  }
  const library = templates()
  const groups = $('addCategory'),
    query = $('addQuery')
  groups.replaceChildren(new Option('Все категории', ''))
  for (const [i, [name]] of kinds.entries()) {
    const n = library.filter((t) => t.kind === i).length
    if (n) groups.add(new Option(name + ' · ' + n, String(i)))
  }
  query.value = ''
  function render() {
    const option = $('copyForm').querySelector('.storyRequest')
    option.hidden = groups.value !== '' && !storyTargetKind(+groups.value)
    const q = query.value.toLowerCase().trim()
    const box = $('templates')
    box.replaceChildren()
    const onlyTargets = !!$('copyForm').readStory()
    for (const { r, kind, meta, model } of library) {
      if (groups.value !== '' && kind !== +groups.value) continue
      if (onlyTargets && !storyTargetKind(kind)) continue
      if (![meta.title, r.cls, r.name, model].some((s) => s.toLowerCase().includes(q))) continue
      const b = document.createElement('button'),
        label = document.createElement('span'),
        sub = document.createElement('small')
      label.textContent = meta.title || r.name || r.cls
      b.title = [label.textContent, r.name, r.cls, model].filter(Boolean).join(' · ')
      sub.textContent = r.cls + ' · ' + (model || r.name) + ' · #' + r.id
      label.append(sub)
      b.append(label)
      if (meta.sprite) placeIcon(meta.sprite, b)
      else b.prepend(sectionBadge({ index: kind, sign: meta.sign }))
      b.onclick = () => {
        const request = $('copyForm').readStory()
        function startCopy(comment = '') {
          placing = request && storyTargetKind(kind) ? { ...r, storyRequest: request } : r
          if (comment) placing = { ...r, campComment: comment }
          $('library').close()
          $('placement').hidden = false
          $('placementText').textContent = placementHint(campLabel(comment) || meta.title || r.name)
          canvas.style.cursor = 'copy'
        }
        if (r.cls !== 'smart_terrain') return startCopy()
        const d = logicPopup('Название нового лагеря для поиска')
        const input = lv(d, 'input')
        input.maxLength = 80
        input.placeholder = 'Например, Бандиты у моста'
        const error = lv(d, 'p')
        lvButton(d, 'Выбрать место на карте', () => {
          try {
            const comment = campComment(input.value)
            d.close()
            startCopy(comment)
          } catch (e) {
            error.textContent = e.message
          }
        })
        input.focus()
      }
      box.append(b)
    }
    if (!box.childElementCount) box.textContent = 'Нет подходящих шаблонов'
  }
  $('copyForm').querySelector('.storyRequest input').addEventListener('change', render)
  groups.onchange = query.oninput = render
  $('copyTab').onclick = () => {
    creationMode(false)
    render()
    query.focus()
  }
  creationMode(true)
  openNew()
  $('library').showModal()
}
$('closeLibrary').onclick = () => $('library').close()
function cloneRow(template, file, initial) {
  const r = { ...template, id: project.objects + project.added.length, template, file, initial }
  if (!project.groups.has(file)) project.groups.set(file, [])
  project.groups.get(file).push(r)
  project.added.push(r)
  return r
}
async function placeObject(e, hit) {
  const x = hit?.[0] ?? cx + (e.offsetX - canvas.clientWidth / 2) / scale,
    z = hit?.[2] ?? cz - (e.offsetY - canvas.clientHeight / 2) / scale
  if (placing?.routeName) {
    try {
      placeFirstPoint(placing.routeName, x, z, hit?.[1])
    } catch (error) {
      $('placementText').textContent = error.message
    }
    return
  }
  let near,
    dist = Infinity
  for (const it of items) {
    if (it.r.template || +it.v.level_vertex_id === 4294967295) continue
    const d = Math.hypot(x - it.xyz[0], z - it.xyz[2], hit ? hit[1] - it.xyz[1] : 0)
    if (d < dist) {
      dist = d
      near = it
    }
  }
  if (!near || $('location').value === 'unknown') {
    $('placementText').textContent = 'Для размещения нужна локация с объектами и вершинами графа'
    return
  }
  const source = placing
  const position = hit ? hit.map(fmt).join(',') : [fmt(x), near.xyz[1], fmt(z)].join(',')
  let destination = {}
  if (source.cls === 'level_changer') {
    destination = await chooseDestination(null, position)
    if (!destination || placing !== source) return
  }
  const usedNames = new Set()
  for (const rows of project.groups.values())
    for (const row of rows)
      if (row.packet) usedNames.add(drafts.has(row) ? values(row).name : row.name)
  const r = cloneRow(source, fileName('alife'))
  let suffix = r.id
  while (usedNames.has(r.cls + '_added_' + suffix)) suffix++
  const changes = {
    position,
    name: r.cls + '_added_' + suffix,
    ...destination,
    game_vertex_id: near.v.game_vertex_id,
    level_vertex_id: near.v.level_vertex_id,
    distance: near.v.distance,
  }
  if (project.version === 10 && source.generated) {
    changes.custom_data = ''
    const {visual,profile} = source.generated
    if (visual && r.fields.has('visual_name')) changes.visual_name = visual
    if (profile && r.fields.has('character_profile')) {
      changes.character_profile = profile
      changes.specific_character = ''
      changes.character_name = ''
    }
    if (r.fields.has('shape0:offset')) changes['shape0:offset'] = '0,0,0'
  }
  if (r.cls === 'smart_terrain') {
    changes.custom_data = source.campComment || ''
    if (project.version === 10) {
      const config = ['[smart_terrain]', 'sim_type = default', 'squad_capacity = 1']
      changes.custom_data = [changes.custom_data, ...config].filter(Boolean).join('\r\n')
    }
  }
  if (isEntryZone(r)) {
    const v = values(source)
    if (v.custom_data.includes('new_location.metka'))
      changes.custom_data = zoneSpotLogic(v.custom_data, +v.story_id, false)
  }
  for (const key of ['story_id', 'spawn_story_id']) if (r.fields.has(key)) changes[key] = '4294967295'
  for (const key of ['upd:position', 'upd:ph_position']) if (r.fields.has(key)) changes[key] = position
  if (r.fields.has('artefact_spawn_count')) {
    changes.artefact_spawn_count = '0'
    changes.artefact_position_offset = '0'
  }
  try {
    Object.assign(changes, objectVertices(r, nums(position)))
    updateRow(r, changes)
    r.initial = content(r)
    if (source.storyRequest && r.fields.has('story_id')) {
      const sid = freeStoryId(storyIndex(project, catalog).used)
      updateRow(r, { story_id: String(sid) })
      project.spotEdits.set(r.id, { ...source.storyRequest, sid })
    }
  } catch (error) {
    project.added.pop()
    project.groups.get(r.file).pop()
    drafts.delete(r)
    $('placementText').textContent = error.message
    return
  }
  pushChange({ file: r.file, id: r.id, add: true, label: 'Добавление' })
  cancelPlacement()
  const it = refreshItem({ r })
  items.push(it)
  selected = it
  revealItem(it)
  $('find').value = ''
  if (it.meta.sprite) spriteImage(it.meta.sprite).then(scheduleDraw)
  refreshAfterEdit(r)
  if (r.cls === 'level_changer')
    properties(it, {
      _spotType: catalog.spotTypes?.size && !catalog.spotTypes.has('level_changer') ? '' : 'level_changer',
      _panel: 'dest',
    })
  else if (r.cls === 'smart_terrain') {
    if (features.startSquads) squadWizard(it)
    else properties(it, { _panel: 'logic' })
  } else if (source.generated) properties(it)
  $('resume').textContent = 'Добавлен #' + r.id + ' · Проверьте высоту, вершины и логику шаблона'
}
function refreshObjectBatch(file) {
  summary()
  count()
  $('alife').textContent = 'Объекты · ' + entries('alife').length
  if (file !== fileName('alife') || tab !== 'alife') return
  if (!graphical) return list()
  const existing = new Map(items.map((it) => [it.r, it]))
  items = entries('alife').map((r) => existing.get(r) || refreshItem({ r }))
  categories()
}
async function removeMapSelection() {
  if (routeMode()) return deleteRoute()
  const batch = bulkSelection
  if (!batch) return removeObject(selected?.r)
  if (project.table.hasEdges) return compassPrompt('Удаление недоступно для спавна со связями ALife.', null)
  const file = fileName('alife')
  const rows = batch.map((it) => it.r)
  if (rows.some((r) => !r.packet || r.file !== file || project.deleted.has(r.id)))
    return compassPrompt('Список объектов изменился. Повторите выделение.', null)
  const warning = rows.some((r) => r.cls === 'actor')
    ? ' В выделение входит главный герой. Без него игра может не запуститься.'
    : ''
  const categories = [...new Set(batch.map((it) => kinds[it.kind][0]))].join(', ')
  const message =
    'Удалить объекты на всей локации «' +
    $('location').selectedOptions[0].text +
    '»? Выбрано ' +
    rows.length +
    ' (' +
    categories +
    ').' +
    warning +
    ' До записи в gamedata всю группу можно вернуть через Ctrl+Z.'
  if (!(await compassPrompt(message, 'Удалить · ' + rows.length)) || bulkSelection !== batch) return
  const ids = rows.map((r) => r.id)
  for (const id of ids) project.deleted.add(id)
  pushChange({ file, removedObjects: ids, label: 'Удаление объектов · ' + ids.length })
  refreshObjectBatch(file)
  $('resume').textContent = 'Удалено объектов · ' + ids.length
}
async function removeObject(r) {
  if (!r?.packet || project.deleted.has(r.id)) return
  if (project.table.hasEdges) {
    return compassPrompt(
      'В этом спавне есть связи ALife. Удаление для такого формата пока не поддерживается.',
      null,
    )
  }
  const name = values(r).name || r.name
  const warning = r.cls === 'actor' ? ' Это главный герой, без него игра может не запуститься.' : ''
  if (
    !(await compassPrompt(
      'Удалить #' +
        r.id +
        ' «' +
        name +
        '»?' +
        warning +
        ' До записи в gamedata удаление можно отменить через Ctrl+Z.',
      'Удалить',
    ))
  )
    return
  if ($('properties').open) $('properties').close()
  project.deleted.add(r.id)
  pushChange({ file: r.file, id: r.id, remove: true, label: 'Удаление' })
  cancelPlacement()
  refreshAfterEdit(r)
  $('resume').textContent = 'Удалён #' + r.id + ' · ' + name
}
$('removeMap').onclick = removeMapSelection
$('removeLtx').onclick = () => removeObject(current)
document.addEventListener('keydown', (e) => {
  if (
    e.key !== 'Delete' ||
    !project ||
    drag ||
    (routeMode() && !selectedPoints.size) ||
    $('workspace').hidden ||
    document.querySelector('dialog[open]') ||
    e.target.matches('input,textarea,select,[contenteditable]')
  )
    return
  e.preventDefault()
  if (graphical) removeMapSelection()
  else removeObject(current)
})
function placementHint(name) {
  return (
    (placing.cls === 'level_changer' ? '1 · Вход — ' + $('location').selectedOptions[0].text : name) +
    ($('flight').hidden
      ? ' · Клик для установки, перетаскивание для прокрутки карты'
      : ' · Щёлкните по поверхности для установки')
  )
}
