// Keep the base file in IndexedDB. Synchronous pagehide captures the last
// keystroke even when the browser cancels pending asynchronous work.
let cacheId,
  restoring = false
const viewKey = 'zone-view-v2'
function clearSession() {
  if (cacheId) remember({ empty: true }, cacheId).catch(() => {})
  cacheId = null
  try {
    sessionStorage.removeItem(viewKey)
  } catch {}
}
async function cacheProject() {
  const key = cacheId || 'spawn-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
  $('resume').textContent = ''
  cacheId = null
  const { images, atlases, ...metadata } = catalog
  const payload = {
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
    payload.files = new Map([...files].filter(([path]) => paths.has(path)))
  }
  try {
    await remember(payload, key)
    cacheId = key
  } catch {
    $('resume').textContent = 'Хранилище недоступно. Не обновляйте вкладку до сборки.'
  }
}
function saveView() {
  if (!project || !cacheId || restoring) return false
  const dialog = $('properties').open
  const view = {
    cacheId,
    local,
    tab,
    level: $('location').value,
    serviceLevels: $('serviceLevels').checked,
    graphical,
    modeTool,
    hidden: [...hiddenKinds],
    expanded: [...expandedKinds],
    groupVersion: 1,
    types: [...typeFilters].map(([k, v]) => [k, [...v]]),
    x: cx,
    z: cz,
    scale,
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
    dialogTop: $('properties').scrollTop,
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
    view = JSON.parse(sessionStorage.getItem(viewKey))
  } catch {}
  if (!view?.cacheId) {
    const initial = request
    if (supported)
      try {
        const dir = await remember()
        if (dir && request === initial && !project && !directory && !folder) {
          directory = dir
          summary()
        }
      } catch {}
    return
  }
  restoring = true
  document.querySelector('.shell').inert = true
  $('source').disabled = true
  $('status').textContent = 'Восстановление проекта…'
  try {
    const snap = await remember(null, view.cacheId)
    check(snap?.bytes && snap.local === view.local, 'Нет сохранённого проекта')
    if (!snap.local) sourceUrl = snap.sourceUrl || defaultSource
    mode(snap.local)
    directory = snap.directory
    folder = snap.folder
    files = snap.files || new Map()
    catalog = Object.assign(makeCatalog(), snap.metadata)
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
    project.deleted = new Set(view.deleted || [])
    historyStack = view.historyStack || []
    historyUI()
    for (const [file, id, text] of view.drafts) {
      const r = project.groups.get(file)?.find((r) => r.id === id)
      check(r, 'Секция не найдена')
      drafts.set(r, text)
    }
    cacheId = view.cacheId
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
      if (!flatCategories.has(i) && (view.groupVersion === 1 || i === 4 || i === 5))
        typeFilters.set(i, new Set(keys))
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
      scale = view.scale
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
        $('properties').scrollTop = view.dialogTop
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
    $('source').disabled = false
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
mode(preference('mode') === 'local')
restore()
$('closeProject').onclick = () => {
  if (!mayReplace()) return
  clearSession()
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
  $('objectIndex').value = String(r.id)
  $('objectIndex').onchange()
  $('terrain').scrollIntoView({ block: 'center' })
}
