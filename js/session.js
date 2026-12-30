// Keep the base file in IndexedDB. Synchronous pagehide captures the last
// keystroke even when the browser cancels pending asynchronous work.
let cacheId,
  restoring = false
const viewKey = gameKey('view-v2')
function clearSession() {
  if (cacheId) remember({ empty: true }, cacheId).catch(() => {})
  cacheId = null
  try {
    sessionStorage.removeItem(viewKey)
  } catch {}
}
async function cacheProject() {
  if (gameId !== 'soc') return
  const revision = gamedata.revision
  const token = request
  const key = cacheId || 'spawn-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
  $('resume').textContent = ''
  cacheId = null
  const { images, atlases, ...metadata } = catalog
  const payload = {
    revision,
    bytes: project.bytes,
    metadata,
    sourceUrl,
    local,
    directory: local ? directory : null,
    folder: local ? folder : null,
  }
  if (local && !directory) {
    const paths = new Set(['textures/ui/ui_icon_equipment.dds', 'textures/ui/ui_icons_npc.dds'])
    for (const { name } of catalog.sprites.values())
      paths.add(
        'textures/' +
          name
            .replaceAll('\\', '/')
            .toLowerCase()
            .replace(/\.dds$/, '') +
          '.dds',
      )
    for (const { texture } of catalog.maps.values())
      if (texture)
        paths.add(
          'textures/' +
            texture
              .toLowerCase()
              .replaceAll('\\', '/')
              .replace(/\.dds$/, '') +
            '.dds',
        )
    payload.files = new Map(
      [...files].filter(
        ([path]) =>
          paths.has(path) ||
          /^c?textures\/map\/.*\.dds$/.test(path) ||
          path.startsWith('config/') ||
          path.startsWith('meshes/actors/') ||
          path.startsWith('textures/ui/'),
      ),
    )
  }
  try {
    await remember(payload, key)
    if (token !== request) {
      if (!project || revision !== gamedata.revision) await remember({ empty: true }, key)
      return
    }
    cacheId = key
  } catch {
    $('resume').textContent = 'Хранилище недоступно. Не обновляйте вкладку до сборки.'
  }
}
function saveView() {
  if (gameId !== 'soc') return
  if (!project || !cacheId || restoring) return false
  const dialog = $('properties').open
  const view = {
    cacheId,
    revision: gamedata.revision,
    local,
    tab,
    level: $('location').value,
    serviceLevels: $('serviceLevels').checked,
    graphical,
    modeTool,
    hidden: [...hiddenKinds],
    expanded: [...expandedKinds],
    groupVersion: 2,
    types: [...typeFilters].map(([k, v]) => [k, [...v]]),
    x: cx,
    z: cz,
    route: routeSelection?.r.id,
    point: pointSelection?.key,
    selected: selected?.r.id,
    row: current?.id,
    search: $('search').value,
    find: $('find').value,
    top: scrollY,
    ltxScroll: $('text').scrollTop,
    records: $('records').scrollTop,
    prefs: !$('prefs').hidden,
    dialog: dialog ? Object.fromEntries(new FormData($('propForm'))) : null,
    dialogTop: $('fields').scrollTop,
    compiledMessage:
      project.compiledVersion !== undefined && project.compiledVersion === spawnVersion()
        ? project.compiledMessage
        : null,
    spotEdits: [...project.spotEdits],
    deletedRoutes: [...project.deletedRoutes],
    copies: project.copies,
    removedLevels: [...project.removedLevels],
    purgedLevels: [...project.purgedLevels],
    aiEdits: [...project.aiEdits],
    camps: [...project.camps],
    logicFiles: [...project.logicFiles],
    deleted: [...project.deleted],
    historyStack,
    added: project.added.map((r) => [r.template.file, r.template.id, r.file, r.initial, r.generated]),
    drafts: [...drafts].map(([r, text]) => [r.file, r.id, text]),
  }
  try {
    sessionStorage.setItem(viewKey, JSON.stringify(view))
    return true
  } catch {
    $('resume').textContent = 'Недостаточно места для правок. Соберите файл перед обновлением.'
    return false
  }
}
async function restore() {
  let view
  try {
    if (gameId === 'soc' && sessionStorage.getItem('zone-view-v2')) {
      if (!sessionStorage.getItem(viewKey))
        sessionStorage.setItem(viewKey, sessionStorage.getItem('zone-view-v2'))
      sessionStorage.removeItem('zone-view-v2')
    }
    view = JSON.parse(sessionStorage.getItem(viewKey))
    if (view && (view.revision || 'legacy') !== gamedata.revision) {
      sessionStorage.removeItem(viewKey)
      view = null
    }
  } catch {}
  if (!view?.cacheId) {
    const initial = request
    if (supported && preference('folderType') !== 'files')
      try {
        const saved = await remember(null, gamedata.folderKey)
        const dir =
          saved && saved.revision === preference('folderRevision')
            ? saved.dir
            : gameId === 'soc' && !preference('folderType')
              ? await remember()
              : null
        if (dir && request === initial && !project && !directory && !folder) {
          directory = dir
          summary()
        }
      } catch {}
    return
  }
  restoring = true
  document.querySelector('.shell').inert = true
  $('status').textContent = 'Восстановление проекта…'
  try {
    const snap = await remember(null, view.cacheId)
    check(snap?.bytes && snap.local === view.local, 'Нет сохранённого проекта')
    check(
      (!snap.revision || snap.revision === gamedata.revision) &&
        snap.local === local &&
        (local || snap.sourceUrl === sourceUrl),
      'Источник проекта изменился',
    )
    if (!snap.local) sourceUrl = snap.sourceUrl || defaultSource
    local = snap.local
    syncSourceUI()
    directory = snap.directory
    folder = snap.folder
    files = snap.files || new Map()
    const clean =
      !view.drafts?.length &&
      !view.added?.length &&
      !view.deleted?.length &&
      !view.spotEdits?.length &&
      !view.deletedRoutes?.length &&
      !view.copies?.length &&
      !view.removedLevels?.length &&
      !view.aiEdits?.length &&
      !view.camps?.length &&
      !view.logicFiles?.length &&
      !view.dialog
    const refresh =
      clean && (!local || (directory && (await directory.queryPermission({ mode: 'read' })) === 'granted'))
    if (refresh) {
      const currentFile = local
        ? await localFile(directory, 'spawns/all.spawn')
        : await onlineFile('spawns/all.spawn')
      const bytes = new Uint8Array(await currentFile.arrayBuffer())
      if (
        view.compiledMessage &&
        (snap.bytes.length !== bytes.length || !bytes.every((b, i) => b === snap.bytes[i]))
      )
        view.compiledMessage = null
      snap.bytes = bytes
      snap.metadata = await loadCatalog(snap.bytes, request)
    }
    catalog = Object.assign(makeCatalog(), snap.metadata)
    if (!catalog.spots?.sources) await loadSpots(catalog)
    if (!local && !catalog.npcLoaded) {
      await onlineCharacters(catalog, request)
      snap.metadata = {
        ...snap.metadata,
        portraits: catalog.portraits,
        profiles: catalog.profiles,
        byClass: catalog.byClass,
        byVisual: catalog.byVisual,
        strings: catalog.strings,
        sprites: catalog.sprites,
        standardPortraits: catalog.standardPortraits,
        npcLoaded: true,
      }
      await remember(snap, view.cacheId).catch(() => {})
    }
    fillOutfitIcons(catalog)
    project = parse(snap.bytes, catalog.vertices)
    for (const [source, id, target, initial, spec] of view.added || []) {
      const template = spec ? freshPacket(spec) : project.groups.get(source).find((r) => r.id === id)
      cloneRow(template, target, initial)
    }
    project.spotEdits = new Map(view.spotEdits || [])
    project.deletedRoutes = new Set(view.deletedRoutes || [])
    for (const copy of view.copies || []) copyRoute(project, copy)
    project.removedLevels = new Set(view.removedLevels || [])
    project.purgedLevels = new Map(view.purgedLevels || [])
    project.camps = new Map(view.camps || [])
    project.logicFiles = new Map(view.logicFiles || [])
    project.aiEdits = new Map(view.aiEdits || [])
    project.deleted = new Set(view.deleted || [])
    historyStack = view.historyStack || []
    historyUI()
    for (const [file, id, text] of view.drafts) {
      const r = project.groups.get(file)?.find((r) => r.id === id)
      check(r, 'Секция не найдена')
      drafts.set(r, text)
    }
    if (view.compiledMessage) {
      project.compiledMessage = view.compiledMessage
      project.compiledVersion = spawnVersion()
    }
    cacheId = view.cacheId
    if (refresh) await cacheProject()
    summary()
    $('serviceLevels').checked = view.serviceLevels || serviceLevel(view.level)
    populateLocations()
    if ([...$('location').options].some((o) => o.value === view.level)) $('location').value = view.level
    else {
      view.graphical = false
      view.search = ''
      view.row = null
    }
    graphical = view.graphical
    expandedKinds.clear()
    for (const i of view.expanded || []) expandedKinds.add(i)
    typeFilters.clear()
    for (const [i, keys] of view.types || [])
      if (
        !flatCategories.has(i) &&
        (view.groupVersion === 2 || view.groupVersion === 1 || i === 4 || i === 5)
      ) {
        const oldLabels =
          i === 2
            ? { Кейсы: 'Дипломаты', 'Металлические ящики': 'Кейсы', 'Ящики-тайники': 'Ящики' }
            : i === 12
              ? { 'Взрывоопасные бочки': 'Взрывные объекты' }
              : {}
        const selected = new Set(view.groupVersion === 1 ? keys.map((k) => oldLabels[k] || k) : keys)
        if (view.groupVersion === 1 && i === 12 && (selected.has('Канистры') || selected.has('Взрывчатка')))
          selected.add('Взрывные объекты')
        typeFilters.set(i, selected)
      }
    hiddenKinds.clear()
    for (const i of view.hidden) hiddenKinds.add(i)
    showTab(view.tab)
    if (graphical) {
      $('find').value = view.find
      if (routeMode()) filterRoutes()
      else filterItems()
      document.querySelector('[data-tool="' + view.modeTool + '"]')?.click()
      cx = view.x
      cz = view.z
      if (routeMode()) {
        const t = shownRoutes.find((r) => r.r.id === view.route)
        selectRoute(t, t?.byKey.get(view.point))
      }
      selected = !routeMode() && visible.find((it) => it.r.id === view.selected)
      markSelected()
      draw()
      if (view.dialog && selected) {
        properties(selected, view.dialog)
        for (const [name, val] of Object.entries(view.dialog)) {
          const control = $('propForm').elements.namedItem(name)
          if (control && (!control.readOnly || name.startsWith('dest_'))) control.value = val
        }
        $('fields').scrollTop = view.dialogTop
      }
    } else {
      $('search').value = view.search
      list()
      const row = entries(tab).find((r) => r.id === view.row)
      if (row) focusRow(row)
      $('text').scrollTop = view.ltxScroll
      $('records').scrollTop = view.records
    }
    settings(view.prefs)
    scrollTo(0, view.top)
    $('resume').textContent = 'Восстановлено из вкладки'
    if (local && directory && (await directory.queryPermission({ mode: 'read' })) !== 'granted')
      $('reconnect').hidden = false
  } catch (err) {
    $('status').textContent = 'Не удалось восстановить проект. ' + err.message
  } finally {
    restoring = false
    document.querySelector('.shell').inert = false
  }
}
$('reconnect').onclick = async () => {
  try {
    await allow(directory, 'read')
    $('reconnect').hidden = true
    navigationCache.delete(project)
    thumbnails.delete(catalog)
    cacheByCatalog.delete(catalog)
    catalog.atlases.clear()
    if (graphical) syncMap()
  } catch (err) {
    $('status').textContent = err.message
  }
}
window.addEventListener('pagehide', saveView)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveView()
})
local = true
syncSourceUI()
if (gameId === 'soc') restore()
gamedata.register({
  name: 'all.spawn',
  dirty: () => spawnDirty() || worldEditor.dirty(),
  reset: resetSpawn,
})
$('closeProject').onclick = async () => {
  if (!(await mayReplace())) return
  resetSpawn()
}
function resetSpawn() {
  worldEditor.reset()
  clearSession()
  cancelPlacement()
  bounds = terrainRect = drag = routeSelection = pointSelection = routeGesture = null
  routes = shownRoutes = []
  typeFilters.clear()
  hiddenKinds.clear()
  expandedKinds.clear()
  $('serviceLevels').checked = false
  $('location').replaceChildren()
  $('categories').replaceChildren()
  $('panel').inert = $('load').disabled = false
  $('mapWarning').textContent = $('mapNote').textContent = $('vertexNote').textContent = ''
  $('find').value = $('search').value = ''
  $('terrain').width = 0
  request++
  loadId++
  project = current = selected = imageMap = null
  items = visible = []
  catalog = makeCatalog()
  drafts.clear()
  historyStack = []
  historyUI()
  $('records').replaceChildren()
  $('text').value = ''
  $('resume').textContent = $('status').textContent = ''
  summary()
}
$('locate').onclick = () => {
  const r = current
  graphical = true
  showTab('alife')
  if (!graphical) return
  const it = items.find((i) => i.r === r)
  if (!it) return
  revealItem(it)
  categories()
  focusMapItem(it)
  $('terrain').scrollIntoView({ block: 'center' })
}
// Another tab can change the shared source while this tab still holds old File objects.
function checkSourceRevision() {
  const next = preference('revision')
  if (!next || next === gamedata.revision) return
  if (
    [...gamedata.editors].some((e) => e.dirty?.() || e.busy?.()) ||
    document.querySelector('.shell').inert
  ) {
    $('status').textContent =
      'В другой вкладке изменена gamedata. Здесь открыт предыдущий источник. Сохраните правки перед обновлением.'
    return
  }
  clearSession()
  location.reload()
}
window.addEventListener('storage', (e) => {
  if (e.key === gameKey('revision')) setTimeout(checkSourceRevision, 150)
})
window.addEventListener('pageshow', checkSourceRevision)
