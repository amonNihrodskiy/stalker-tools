const $ = (id) => document.getElementById(id)
const names = [
  'Кордон',
  'Свалка',
  'Агропром',
  'Подземелья Агропрома',
  'Тёмная долина',
  'Лаборатория X-18',
  'Бар',
  'Дикая территория',
  'Янтарь',
  'Лаборатория X-16',
  'Армейские склады',
  'Радар',
  'Припять',
  'ЧАЭС-1',
  'Саркофаг',
  'Управление Монолитом',
  'ЧАЭС-2',
  'Лаборатория X-10',
]
let sourceUrl = preference('sourceUrl') || defaultSource
$('sourceUrl').value = sourceUrl
const drafts = new Map()
let project,
  current,
  folder,
  local = false,
  tab = 'alife',
  request = 0
function theme(light) {
  document.documentElement.classList.toggle('light', light)
  $('dark').classList.toggle('on', !light)
  $('light').classList.toggle('on', light)
  preference('theme', light ? 'light' : 'dark')
}
function settings(open) {
  $('prefs').hidden = !open
  $('workspace').hidden = open
  $('work').classList.toggle('on', !open)
  $('settings').classList.toggle('on', open)
  $('status').textContent = ''
}
function spawnDirty() {
  return !!(
    drafts.size ||
    project?.deleted.size ||
    project?.removedLevels.size ||
    project?.spotEdits?.size ||
    project?.deletedRoutes?.size ||
    project?.copies?.length ||
    project?.added.length
  )
}
function mayReplace() {
  return (
    (!spawnDirty() && !worldEditor.dirty()) || compassPrompt('Несобранные правки будут потеряны. Продолжить?')
  )
}
function syncSourceUI() {
  $('sourceUrl').value = sourceUrl
  $('online').checked = !local
  $('local').checked = local
  $('folderButton').disabled = !local
  summary()
}
let compiling = false
// Downloads leave the editable drafts in memory. Compare them to the last exported version.
function spawnVersion() {
  return JSON.stringify([
    [...drafts].map(([r, text]) => [r.file, r.id, text]),
    project.added.map((r) => [r.file, r.template.file, r.template.id, r.initial, r.generated]),
    [...project.deleted],
    [...project.deletedRoutes],
    [...project.removedLevels],
    [...project.purgedLevels],
    project.copies,
    [...project.spotEdits],
  ])
}
function buildNotice(message, state, step) {
  const box = $('buildNotice')
  box.dataset.state = state
  box.title = message
  $('buildMessage').textContent = message
  $('buildProgress').hidden = step === undefined
  if (step !== undefined) $('buildProgress').value = step
}
async function buildStep(message, step) {
  buildNotice(message, 'busy', step)
  // Let the browser paint the stage before synchronous binary processing.
  await new Promise((resolve) => setTimeout(resolve, 30))
}
function updateBuildState() {
  if (compiling) return
  const compiled = project?.compiledVersion !== undefined
  const saved = compiled && project.compiledVersion === spawnVersion()
  const changed = compiled ? !saved : spawnDirty()
  $('build').disabled = !project || !changed
  if (saved) buildNotice(project.compiledMessage, 'saved')
  else if (!project || !changed) buildNotice('', 'clean')
  else if ($('buildNotice').dataset.state !== 'error' || project.failedVersion !== spawnVersion())
    buildNotice('Не забудьте сохранить перед закрытием', 'reminder')
}
function summary() {
  const source = local
    ? directory?.name || files.values().next().value?.webkitRelativePath.split('/')[0] || 'Выберите папку'
    : sourceUrl.replace(/^https?:\/\/(github.com\/)?/, '')
  $('info').textContent =
    source +
    ' / spawns / all.spawn' +
    (project
      ? '   ·   Объекты ' +
        (project.objects + project.added.length - project.deleted.size) +
        '   ·   Маршруты ' +
        (project.paths + project.copies.length - removedRoutes(project).size)
      : '')
  $('info').hidden = !project
  $('load').classList.toggle('primary', !project)
  $('panel').hidden = $('build').hidden = !project
  updateBuildState()
  $('folderNote').textContent = directory
    ? 'Подключена папка ' + directory.name
    : files.size
      ? 'Подключена папка ' + files.values().next().value.webkitRelativePath.split('/')[0]
      : supported
        ? 'Доступ к папке можно сохранить в этом браузере.'
        : 'Этот браузер поддерживает только чтение папки и скачивание сборки.'
  $('intro').hidden = !!project
  $('reconnect').hidden = true
}
async function applySource(isLocal, url = sourceUrl, selection) {
  const changed = await gamedata.replace(isLocal, url, selection)
  syncSourceUI()
  return changed
}
async function chooseFolder() {
  if (!supported) return $('folder').click()
  try {
    const dir = await window.showDirectoryPicker({ id: gameId + '-gamedata', mode: 'read' })
    let valid = false
    for (const path of ['config/gameplay', 'spawns']) {
      try {
        if (path === 'spawns') await localFile(dir, 'spawns/all.spawn')
        else await child(await child(dir, 'config', true), 'gameplay', true)
        valid = true
        break
      } catch (e) {
        if (e.name !== 'NotFoundError') throw e
      }
    }
    check(valid, 'В gamedata не найдены config/gameplay или spawns/all.spawn.')
    if (!(await applySource(true, sourceUrl, { directory: dir }))) return
    const saved = remember({ dir, revision: gamedata.revision }, gamedata.folderKey).catch(() => null)
    if (!$('workspace').hidden) await openSpawn()
    if (!(await saved) && dir === directory)
      $('folderNote').textContent = 'Не удалось запомнить папку. Выберите её снова после обновления.'
  } catch (err) {
    if (err.name !== 'AbortError') $('status').textContent = err.message
  }
}
$('folder').onchange = async (e) => {
  const next = new Map(
    Array.from(e.target.files, (f) => [f.webkitRelativePath.split('/').slice(1).join('/').toLowerCase(), f]),
  )
  e.target.value = ''
  if (!next.size) return
  if (!next.has('spawns/all.spawn') && ![...next.keys()].some((k) => k.startsWith('config/gameplay/'))) {
    $('status').textContent = 'В gamedata не найдены config/gameplay или spawns/all.spawn.'
    return
  }
  if ((await applySource(true, sourceUrl, { files: next })) && !$('workspace').hidden) openSpawn()
}
async function openSpawn() {
  if (local && !gamedata.root) return chooseFolder()
  if (!(await mayReplace())) return
  resetSpawn()
  const token = ++request
  $('panel').inert = true
  $('load').disabled = true
  $('status').textContent = 'Чтение all.spawn…'
  try {
    const fromFolder = local
    if (fromFolder && directory) await allow(directory, 'read')
    const file = fromFolder
      ? directory
        ? await localFile(directory, 'spawns/all.spawn')
        : folder
      : await onlineFile('spawns/all.spawn')

    check(file, 'В выбранной папке нет spawns/all.spawn')
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (token !== request) return
    check(bytes.length <= 32000000, 'Файл больше 32 МБ')
    const next = await loadCatalog(bytes, token)
    if (token !== request) return
    const loaded = parse(bytes, next.vertices)
    catalog = next
    check(loaded.groups.size, 'Спавн пуст')
    project = loaded
    current = null
    drafts.clear()
    historyStack = []
    historyUI()
    summary()
    populateLocations()
    await cacheProject()
    if (token !== request) return
    $('status').textContent = ''
    showTab('alife')
  } catch (err) {
    if (token === request) $('status').textContent = 'Не удалось открыть all.spawn. ' + err.message
  } finally {
    if (token === request) $('panel').inert = $('load').disabled = false
  }
}
function fileName(type) {
  return type + '_' + $('location').value + '.ltx'
}
function activeRows(file) {
  if (project.removedLevels.has(file.replace(/^(alife|way)_/, '').slice(0, -4))) return []
  const rows = project.groups.get(file) || []
  if (file.startsWith('way_') && project.deletedRoutes?.size)
    return rows.filter((r) => !project.deletedRoutes.has(r.id))
  return project.deleted.size && file.startsWith('alife_')
    ? rows.filter((r) => !project.deleted.has(r.id))
    : rows
}
function entries(type) {
  return activeRows(fileName(type))
}
function showTab(type, keepWorld = false) {
  tab = entries(type).length ? type : entries('alife').length || !entries('way').length ? 'alife' : 'way'
  $('mapWarning').textContent =
    catalog.warning ||
    (!catalog.vertices && (!project.stock || !levels.includes($('location').value))
      ? 'Нет подходящего game.graph. Привязка по стандартным уровням ТЧ.'
      : '')
  if (project.opaque)
    $('mapWarning').textContent +=
      ' Нераспознанных пакетов: ' + project.opaque + '. Сохранены в «Без привязки» (служебные разделы).'
  for (const key of ['alife', 'way']) {
    $(key).textContent = (key === 'alife' ? 'Объекты' : 'Маршруты') + ' · ' + entries(key).length
    $(key).disabled = !entries(key).length
    $(key).classList.toggle('on', tab === key)
  }
  $('filename').textContent =
    fileName(tab) +
    (catalog.vertices ? ' · game.graph' : project.stock ? '' : ' · Уровни оценены по графу ТЧ')
  $('search').value = ''
  list()
  syncMap(keepWorld)
}
function list() {
  const q = $('search').value.toLowerCase().trim()
  const rows = entries(tab).filter((r) =>
    [r.name, r.cls, metadata(r).title, String(r.id)].some((v) => v.toLowerCase().includes(q)),
  )
  const box = $('records')
  box.replaceChildren()
  for (const r of rows) {
    const b = document.createElement('button')
    const info = metadata(r)
    b.textContent = info.title || (r.template ? values(r).name : r.name) || r.cls
    b.title = info.description || r.name
    if (info.sprite) placeIcon(info.sprite, b)
    const sub = document.createElement('small')
    sub.textContent =
      '#' +
      r.id +
      '  ' +
      (info.title ? r.name : r.cls) +
      (r.guessed ? ' · ' + r.guessed : '') +
      (r.partial ? ' · частично' : '')
    b.append(sub)
    b.dataset.id = r.id
    b.onclick = () => select(r, b)
    box.append(b)
  }
  box.scrollTop = 0
  select(rows[0], box.firstChild)
}
function select(r, b) {
  current = r
  $('records').querySelector('.on')?.classList.remove('on')
  b?.classList.add('on')
  $('title').textContent = r ? '#' + r.id + '  ' + r.name : 'Нет совпадений'
  $('locate').hidden = !r || tab !== 'alife'
  $('text').disabled = !r
  $('text').value = r ? (drafts.get(r) ?? renderSection(r)) : ''
  $('text').scrollTop = $('text').scrollLeft = 0
  count()
}
function count() {
  $('drafts').textContent = 'Изменено секций в проекте — ' + drafts.size
  $('removeLtx').hidden = tab !== 'alife' || !current
  if (project.deleted.size) $('drafts').textContent += ' · Удалено объектов — ' + project.deleted.size
  if (project.spotEdits.size) $('drafts').textContent += ' · Меток КПК — ' + project.spotEdits.size
  $('reset').disabled = !drafts.has(current) && !(current?.packet && project.spotEdits.has(current.id))
  updateBuildState()
}
$('text').oninput = (e) => {
  const before = content(current)
  if (!current.template && e.target.value === renderSection(current)) drafts.delete(current)
  else drafts.set(current, e.target.value)
  recordEdit(current, before, 'LTX')
  count()
}
$('reset').onclick = () => {
  resetRow(current)
  $('text').value = content(current)
  count()
}
$('build').onclick = async () => {
  compiling = true
  $('build').disabled = true
  document.querySelector('.shell').inert = true
  try {
    await buildStep('Проверка меток и сюжетных ID', 1)
    const patch = buildSpots(project, catalog)
    const direct = local && directory
    check(
      !patch || direct,
      'Для записи меток откройте локальную папку gamedata с доступом на запись в Chrome или Edge.',
    )
    if (direct) await allow(directory, 'readwrite')
    await buildStep('Сборка all.spawn', 2)
    const full = project.purgedLevels.size > 0
    check(!full || direct, 'Полное удаление требует локальной папки с правом записи.')
    let mapPatch = await worldEditor.removalPatch()
    let bytes = assemble(project, drafts)
    await buildStep(direct ? 'Резервное копирование и запись' : 'Подготовка загрузки', 3)
    if (direct) {
      if (full) {
        const saved = await LevelRemoval.save(
          directory,
          project,
          bytes,
          patch,
          catalog.spots?.sources,
          mapPatch,
          (msg, n, total) => buildNotice(msg, 'busy', total ? 2 + (2 * n) / total : 2),
        )
        bytes = saved.bytes
        mapPatch = saved.mapPatch
        catalog.vertices = saved.names
        for (const key of project.purgedLevels.keys()) {
          catalog.maps.delete(key)
          catalog.strings.delete(key)
          catalog.sections.delete(key)
        }
      } else if (patch || mapPatch)
        await saveSpotProject(
          directory,
          project.bytes,
          bytes,
          patch || [],
          patch ? catalog.spots.sources : null,
          mapPatch,
        )
      else await saveLocal(directory, project.bytes, bytes)
      if (patch) {
        const sources = { ...catalog.spots.sources }
        for (const [key, path] of Object.entries(spotPaths)) {
          const updated = patch.find((c) => c.path === path)
          if (updated) sources[key] = spotSource(updated.bytes)
        }
        catalog.spots = indexSpots(sources)
      }
      worldEditor.saved(mapPatch)
      await buildStep('Проверка и обновление проекта', 4)
      const level = $('location').value
      project = parse(bytes, catalog.vertices)
      drafts.clear()
      historyStack = []
      historyUI()
      populateLocations()
      if ([...$('location').options].some((o) => o.value === level)) $('location').value = level
      await cacheProject()
      if ($('panel').classList.contains('world')) worldEditor.refresh()
      else showTab(tab)
      project.compiledMessage = full
        ? 'Удаление завершено · резервные копии .bak и compass-backups'
        : mapPatch
          ? 'Спавн и список локаций записаны · копии .bak'
          : patch
            ? 'Спавн и метки записаны · копии .bak'
            : 'all.spawn записан · копия .bak'
    } else {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
      a.download = 'all.spawn'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      if (mapPatch) {
        await compassPrompt(
          'Для удаления с глобальной карты замените также config/game_maps_single.ltx.',
          'Скачать LTX',
        ).then((ok) => {
          if (!ok) return
          const link = document.createElement('a')
          link.href = URL.createObjectURL(new Blob([mapPatch.bytes]))
          link.download = 'game_maps_single.ltx'
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 30000)
        })
      }
      project.compiledMessage = 'all.spawn собран · ' + bytes.length.toLocaleString('ru') + ' байт'
    }
    project.compiledVersion = spawnVersion()
    delete project.failedVersion
  } catch (err) {
    project.failedVersion = spawnVersion()
    buildNotice('Сборка остановлена. ' + err.message, 'error')
  } finally {
    compiling = false
    document.querySelector('.shell').inert = false
    updateBuildState()
  }
}
$('settings').onclick = () => settings(true)
$('work').onclick = () => settings(false)
$('dark').onclick = () => theme(false)
$('light').onclick = () => theme(true)
function connectOnline() {
  const url = $('sourceUrl').value.trim()
  try {
    parseSource(url)
  } catch (e) {
    $('status').textContent = e.message
    $('online').checked = !local
    $('local').checked = local
    return
  }
  applySource(false, url)
}
$('connectOnline').onsubmit = (e) => {
  e.preventDefault()
  connectOnline()
}
$('online').onchange = connectOnline
$('local').onchange = () => applySource(true)
$('folderButton').onclick = chooseFolder
$('load').onclick = openSpawn
$('location').onchange = () => showTab(tab)
function switchLayer(type) {
  if (type === tab) return
  const view = graphical && [cx, cz]
  showTab(type)
  if (view && graphical) {
    ;[cx, cz] = view
    draw()
  }
}
for (const type of ['alife', 'way']) $(type).onclick = () => switchLayer(type)
$('search').oninput = list
window.onbeforeunload = (e) => {
  if ((spawnDirty() && !saveView()) || worldEditor.dirty()) {
    e.preventDefault()
    e.returnValue = true
  }
}
theme(preference('theme') === 'light')

function populateLocations() {
  const select = $('location')
  select.replaceChildren()
  // Map textures outlive spawn records. Only the two spawn tables establish membership.
  const keys = new Set(
    [...project.groups.keys()].map((file) => file.replace(/^(alife|way)_/, '').slice(0, -4)),
  )
  const options = [...new Set([...levels, ...keys])].filter(
    (key) =>
      !project.removedLevels.has(key) &&
      ['alife', 'way'].some((type) => project.groups.get(type + '_' + key + '.ltx')?.length),
  )
  $('dropLevel').disabled = !options.length
  const regular = options.some((k) => !serviceLevel(k))
  $('serviceToggle').hidden = !regular || !options.some(serviceLevel)
  for (const key of options) {
    if (regular && serviceLevel(key) && !$('serviceLevels').checked) continue
    select.add(new Option(levelLabel(catalog, key), key))
  }
}
$('serviceLevels').onchange = () => {
  const before = $('location').value
  populateLocations()
  if ([...$('location').options].some((o) => o.value === before)) $('location').value = before
  else showTab(tab)
}
$('dropLevel').onclick = async () => {
  if (worldEditor.dirty() || worldEditor.writing())
    return compassPrompt('Сначала сохраните расположение карт.', null)
  const dialog = $('removeDialog'),
    select = $('removeKey')
  select.replaceChildren(...Array.from($('location').options, (o) => new Option(o.text, o.value)))
  for (const layer of worldEditor.available())
    if (!Array.from(select.options).some((o) => o.value === layer.key))
      select.add(new Option(layer.label, layer.key))
  for (const key of new Set(project.vertices || []))
    if (!project.removedLevels.has(key) && !Array.from(select.options).some((o) => o.value === key))
      select.add(new Option(levelLabel(catalog, key), key))
  select.value = worldEditor.selectedLevel() || $('location').value
  if (!select.value) select.value = $('location').value
  const purge = $('purgeLevel')
  select.onchange = () => {
    const supported = local && directory && project.vertices?.includes(select.value)
    purge.disabled = !supported
    purge.checked = !!supported
    $('purgeNote').textContent = supported
      ? 'При компиляции будет создана резервная копия. Снимите флажок, чтобы убрать только спавн и карту.'
      : 'Для полного удаления подключите локальную папку с совместимым game.graph.'
  }
  select.onchange()
  dialog.returnValue = ''
  dialog.showModal()
  await new Promise((resolve) => (dialog.onclose = resolve))
  if (dialog.returnValue !== 'remove') return
  const level = select.value,
    ids = activeRows('alife_' + level + '.ltx').map((r) => r.id),
    paths = activeRows('way_' + level + '.ltx').length
  if (!level) return
  const full = purge.checked
  const incoming = full ? LevelRemoval.incoming(project, level) : []
  if (full && activeRows('alife_' + level + '.ltx').some((r) => r.cls === 'actor'))
    return compassPrompt('Сначала перенесите игрока на другую локацию.', null)
  if (project.table.hasEdges && (ids.length || incoming.length))
    return compassPrompt('Удаление недоступно при наличии связей графа ALife.', null)
  if (
    !(await compassPrompt(
      'Удалить «' +
        select.selectedOptions[0].text +
        (full ? '» полностью?' : '» из all.spawn и списка карт?') +
        '\nОбъектов — ' +
        ids.length +
        ', маршрутов — ' +
        paths +
        (full
          ? '. Входящих переходов — ' +
            incoming.length +
            '.\n\nПри компиляции будут удалены levels/' +
            level +
            ', записи графа и конфигов, маршруты и переходы на этот уровень. Копия папки останется в compass-backups. Общие файлы и сторонние скрипты останутся. Проверьте квесты и начните новую игру.'
          : '.\n\nИзменения запишутся при компиляции all.spawn. Папка уровня, связи в скриптах, входящие переходы и game.graph останутся. Возможны поломка квестов, вылеты и невозможность начать игру. Сделайте резервную копию. Продолжаете на свой страх и риск?'),
      'Удалить локацию',
    ))
  )
    return
  ids.push(...incoming)
  if (full) project.purgedLevels.set(level, ids)
  project.removedLevels.add(level)
  for (const id of ids) project.deleted.add(id)
  pushChange({ level, ids, label: 'Удаление локации' })
  summary()
  const previous = $('location').value
  populateLocations()
  if (Array.from($('location').options).some((o) => o.value === previous)) $('location').value = previous
  worldEditor.refresh()
  $('resume').textContent = 'Удалена локация ' + level + ' · Ctrl+Z для отмены до сборки'
}

function compassPrompt(message, action = 'Продолжить') {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'compassPrompt'
    dialog.setAttribute('aria-labelledby', 'promptTitle')
    dialog.innerHTML =
      '<strong id="promptTitle"></strong><p></p><footer><button autofocus>Отмена</button><button class="primary"></button></footer>'
    dialog.querySelector('strong').textContent = action ? 'Подтверждение действия' : 'Уведомление'
    dialog.querySelector('p').textContent = message
    const [cancel, accept] = dialog.querySelectorAll('button')
    cancel.hidden = !action
    cancel.onclick = () => dialog.close()
    accept.textContent = action || 'Понятно'
    accept.onclick = () => dialog.close('ok')
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === 'ok')
    }
    ;(document.fullscreenElement || document.body).append(dialog)
    dialog.showModal()
  })
}
