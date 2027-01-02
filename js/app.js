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
let sourceUrl = ''
const drafts = new Map()
let project,
  current,
  folder,
  local = true,
  tab = 'alife',
  request = 0
function theme(light) {
  document.documentElement.classList.toggle('light', light)
  $('dark').classList.toggle('on', !light)
  $('light').classList.toggle('on', light)
  $('dark').setAttribute('aria-pressed', String(!light))
  $('light').setAttribute('aria-pressed', String(light))
  preference('theme', light ? 'light' : 'dark')
}
function editorLanding(id, start, editor) {
  const intro = $(id+'Intro')
  const close = $('closeProject').cloneNode(true)
  close.id = id+'Close'
  $(id).querySelector('.projectBar').append(close)
  close.onclick = async () => {
    if (editor.busy()) return operation('Дождитесь завершения операции')
    if (editor.dirty() && !await compassPrompt('Закрыть редактор и потерять несохранённые изменения?', 'Закрыть редактор')) return
    editor.reset()
    intro.hidden = false
    $(id+'Open').focus()
  }
  $(id+'Open').onclick = () => {
    if (!gamedata.root) return $('settings').click()
    intro.hidden = true
    start()
  }
  return () => {
    settings(false)
    $('workspace').hidden = true
    $('work').classList.remove('on')
    $(id+'Tool').classList.add('on')
    $(id).hidden = false
    if (intro.hidden) start()
  }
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
    project?.aiEdits.size ||
    project?.camps?.size ||
    project?.logicFiles?.size ||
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
    [...project.aiEdits],
    [...project.camps],
    [...project.logicFiles],
    project.copies,
    [...project.spotEdits],
  ])
}
function buildNotice(message, state, step) {
  const box = $('buildNotice')
  if (state === 'busy' || box.dataset.state !== state || box.title !== message)
    operation(message, state === 'busy' ? step * 100 / $('buildProgress').max : undefined, box)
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
  const repairs = project?.traderRepairs?.length
  const changed = compiled ? !saved : spawnDirty() || repairs
  $('build').disabled = !project || !changed
  if (saved) buildNotice(project.compiledMessage, 'saved')
  else if (!project || !changed) buildNotice('', 'clean')
  else if ($('buildNotice').dataset.state !== 'error' || project.failedVersion !== spawnVersion())
    buildNotice(repairs ? 'Соберите all.spawn для исправления профилей НПС · ' + repairs : 'Не забудьте сохранить перед закрытием', 'reminder')
}
function summary() {
  $('spawnJournal').hidden = !project
  $('panel').hidden = $('build').hidden = !project
  updateBuildState()
  $('intro').hidden = !!project
  $('reconnect').hidden = true
}
async function applySource(isLocal, url = sourceUrl, selection) {
  const changed = await gamedata.replace(isLocal, url, selection)
  syncSourceUI()
  return changed
}
$('folder').onchange = async (e) => {
  const paths = Array.from(e.target.files, (f) => [
    f.webkitRelativePath.split('/').slice(1).join('/').toLowerCase(),
    f,
  ])
  e.target.value = ''
  if (!paths.length) return
  const profile = gameProfiles[gameId]
  const next = new Map()
  for (const [path, file] of paths) {
    if (!path.startsWith('gamedata/')) continue
    const key = path.slice(9)
    next.set(key.startsWith(profile.config + '/') ? 'config/' + key.slice(profile.config.length + 1) : key, file)
  }
  if (!next.has('spawns/all.spawn') && ![...next.keys()].some(k => k.startsWith('config/gameplay/')))
    return operation('Выберите корневую папку игры с распакованной gamedata.')
  if (await applySource(true, sourceUrl, { files: next })) {
    folderState(gameId, paths[0][1].webkitRelativePath.split('/')[0])
    if (!$('workspace').hidden) openSpawn()
  }
}
async function readSpawnOrRecover(bytes, next, token) {
  try {
    return parse(bytes, next.vertices)
  } catch (error) {
    if (!directory || token !== request) throw error
    const dir = directory
    let backup, recovered
    try {
      const file = await localFile(dir, 'spawns/all.spawn.bak')
      check(file.size <= 32000000)
      backup = new Uint8Array(await file.arrayBuffer())
      const profile = gameProfiles[gameId]
      if (profile.version === 10) inspectSpawn(backup, profile)
      recovered = parse(backup, next.vertices)
      check(recovered.version === profile.version && recovered.objects > 0)
    } catch {
      throw Error(error.message + ' · Нет подходящей копии all.spawn.bak')
    }
    if (token !== request || !(await compassPrompt(
      error.message + ' В all.spawn.bak найдено объектов — ' + recovered.objects +
      '. Восстановить только all.spawn из копии? Текущий файл останется в spawns под именем all.spawn.failed-<дата>. Конфиги не изменятся. Если в них есть ссылки на новые лагеря, проверьте их после восстановления.',
      'Восстановить all.spawn',
    ))) throw error
    check(dir === directory && token === request, 'Папка игры изменилась')
    await allow(dir, 'readwrite')
    const parent = await child(dir, 'spawns', true)
    const target = await child(parent, 'all.spawn')
    const msg = 'Файл изменился. Откройте проект заново.'
    await verify(target, bytes, msg)
    const archive = await parent.getFileHandle('all.spawn.failed-' + Date.now(), {create:true})
    await writeChecked(archive, bytes)
    await verify(await child(parent, 'all.spawn.bak'), backup, msg)
    await verify(target, bytes, msg)
    await writeChecked(target, backup)
    return recovered
  }
}
async function openSpawn() {
  if (local && !gamedata.root) return chooseFolder()
  if (!(await mayReplace())) return
  resetSpawn()
  const token = ++request
  $('panel').inert = true
  $('load').disabled = true
  operation('Чтение all.spawn', 5)
  try {
    if (directory) await allow(directory, 'read')
    const file = directory ? await localFile(directory, 'spawns/all.spawn') : folder
    check(file, 'В выбранной папке нет spawns/all.spawn')
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (token !== request) return
    check(bytes.length <= 32000000, 'Файл больше 32 МБ')
    operation('Чтение конфигов и названий', 25)
    const next = await loadCatalog(bytes, token)
    if (token !== request) return
    operation('Декомпиляция all.spawn', 65)
    await new Promise((resolve) => setTimeout(resolve, 25))
    if (token !== request) return
    const loaded = await readSpawnOrRecover(bytes, next, token)
    if (token !== request) return
    check(loaded.version === gameProfiles[gameId].version, 'Версия спавна не соответствует выбранной игре')
    if (loaded.version === 10)
      check(loaded.vertices.includes(gameProfiles[gameId].level), 'Проверьте папку игры «' + gameProfiles[gameId].title + '»')
    next.vertices = loaded.vertices
    catalog = next
    check(loaded.groups.size, 'Спавн пуст')
    project = loaded
    current = null
    drafts.clear()
    historyStack = []
    historyUI()
    summary()
    populateLocations()
    operation('Сохранение проекта в кэше', 90)
    await cacheProject()
    if (token !== request) return
    $('status').textContent = ''
    showTab('alife')
  } catch (err) {
    if (token === request) $('status').textContent = 'Не удалось открыть all.spawn. ' + err.message
  } finally {
    if (token === request) {
      operation()
      $('panel').inert = $('load').disabled = false
    }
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
  tab = type === 'way' || (!entries('alife').length && entries('way').length) ? 'way' : 'alife'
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
    $(key).disabled = key === 'alife' && !entries(key).length && !!entries('way').length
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
  if (project.logicFiles.size) $('drafts').textContent += ' · Файлов логики — ' + project.logicFiles.size
  if (project.spotEdits.size) $('drafts').textContent += ' · Story ID и метки — ' + project.spotEdits.size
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
    if (features.startSquads) checkSquadCamps()
    for (const r of project.added) {
      if (
        r.cls !== 'smart_terrain' ||
        project.deleted.has(r.id) ||
        project.removedLevels.has(r.file.slice(6, -4))
      )
        continue
      const v = values(r)
      check(
        /^\s*\[smart_terrain\]/im.test(v.custom_data) && (features.startSquads || /^\s*type\s*=\s*\w+/im.test(v.custom_data)),
        'Настройте лагерь перед сборкой · ' + v.name,
      )
    }
    const patch = buildSpots(project, catalog)
    const direct = local && directory
    check(
      !patch || direct,
      'Для записи меток откройте локальную папку игры с доступом на запись в Chrome или Edge.',
    )
    if (direct) await allow(directory, 'readwrite')
    await buildStep('Сборка all.spawn', 2)
    const full = project.purgedLevels.size > 0
    const links = localLinks(project, drafts)
    check(!links.size || direct, 'Для связи с дверью нужна локальная папка игры')
    const fileCount = project.logicFiles.size
    check(!fileCount || direct, 'Нужна локальная папка для записи логики')
    const withCamp = project.camps.size > 0
    check(!withCamp || direct, 'Для лагеря нужен доступ к папке игры')
    const withGrid = project.aiEdits.size > 0
    check(!withGrid || direct, 'Для сборки сетки нужен доступ к папке игры')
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
          links,
        )
        bytes = saved.bytes
        mapPatch = saved.mapPatch
        catalog.vertices = saved.names
        for (const key of project.purgedLevels.keys()) {
          catalog.maps.delete(key)
          catalog.strings.delete(key)
          catalog.sections.delete(key)
        }
      } else if (withGrid || withCamp || links.size || fileCount) {
        const before = new Map(),
          writes = new Map()
        const progress = (msg, n, total) => buildNotice(msg, 'busy', total ? 2 + (2 * n) / total : 2)
        if (links.size) await stageLocalLinks(directory, links, before, writes)
        if (withCamp) await stageCamps(directory, project, before, writes, progress)
        if (fileCount) await stageLogicFiles(directory, project, before, writes)
        if (withGrid) bytes = await stageNavigation(directory, project, bytes, before, writes, progress)
        if (mapPatch) {
          const path = 'config/game_maps_single.ltx'
          before.set(path, mapPatch.expected)
          writes.set(path, mapPatch.bytes)
        }
        for (const change of patch || []) {
          const key = Object.keys(spotPaths).find((k) => spotPaths[k] === change.path)
          const raw = catalog.spots.sources[key].bytes
          if (raw) before.set(change.path, raw)
          writes.set(change.path, change.bytes)
        }
        before.set('spawns/all.spawn', project.bytes)
        writes.set('spawns/all.spawn', bytes)
        await LevelImport.commit(directory, { before, writes }, progress)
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
      for (const [path, change] of project.logicFiles)
        if (catalog.squadFiles?.has(path)) catalog.squadFiles.set(path, change.text)
      project = parse(bytes, catalog.vertices)
      logicInfoCache.delete(catalog)
      $('flight').dispatchEvent(new Event('compiled'))
      drafts.clear()
      historyStack = []
      historyUI()
      populateLocations()
      if ([...$('location').options].some((o) => o.value === level)) $('location').value = level
      await cacheProject()
      if ($('panel').classList.contains('world')) worldEditor.refresh()
      else showTab(tab)
      project.compiledMessage = fileCount
        ? 'Логика и all.spawn записаны · копии .bak'
        : withCamp
          ? 'Лагеря и all.spawn записаны · копии .bak'
          : withGrid
            ? 'AI-сетка, граф и all.spawn записаны · копии .bak'
            : full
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
for (const button of document.querySelectorAll('aside [data-planned]')) {
  button.title = 'В планах'
  button.onclick = () => {
    const popup = logicPopup(button.lastChild.textContent.trim())
    lv(popup, 'strong', 'Раздел в планах')
    lv(popup, 'p', button.dataset.planned)
  }
}
$('menuToggle').onclick = () => {
  const hidden = $('toolMenu').hidden = !$('toolMenu').hidden
  const button = $('menuToggle')
  button.setAttribute('aria-expanded', String(!hidden))
  button.title = hidden ? 'Показать меню' : 'Скрыть меню'
  button.setAttribute('aria-label',button.title)
  window.dispatchEvent(new Event('resize'))
}
$('settings').onclick = () => settings(true)
$('work').onclick = () => settings(false)
$('dark').onclick = () => theme(false)
$('light').onclick = () => theme(true)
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
  // A connected level may intentionally have no spawn records.
  const keys = new Set(
    [...project.groups.keys()].map((file) => file.replace(/^(alife|way)_/, '').slice(0, -4)),
  )
  const connected = new Set(project.vertices || [])
  const options = [...new Set([...levels, ...keys, ...connected])].filter(
    (key) =>
      !project.removedLevels.has(key) &&
      (connected.has(key) ||
        ['alife', 'way'].some((type) => project.groups.get(type + '_' + key + '.ltx')?.length)),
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

// A fixed activity surface is shared by the game editors, including fullscreen.
// New tools can call operation(message, percent, owner), or use role=status.
// null means unknown duration, undefined is a transient notification.
const activities = new Map()
const journal = $('projectLog').querySelector('ol')
function operation(text, percent, owner = 'main') {
  clearTimeout(activities.get(owner)?.timer)
  activities.delete(owner)
  if (text) {
    const item = { text, percent }
    if (percent === undefined) item.timer = setTimeout(() => operation('', undefined, owner), 4500)
    activities.set(owner, item)
    if (text !== journal.firstElementChild?.dataset.message) {
      const row = document.createElement('li')
      row.dataset.message = text
      row.textContent = new Date().toLocaleTimeString('ru-RU') + '  ' + text
      journal.prepend(row)
      if (journal.children.length > 80) journal.lastElementChild.remove()
    }
  }
  const el = $('operation'), bar = el.querySelector('progress')
  const active = [...activities.values()].at(-1)
  if (!active) {
    el.hidePopover?.()
    el.hidden = true
    return
  }
  const parent = document.fullscreenElement || document.body
  if (el.parentElement !== parent) parent.append(el)
  el.hidden = false
  el.firstElementChild.textContent = active.text
  bar.hidden = active.percent === undefined
  if (active.percent === null) bar.removeAttribute('value')
  else if (!bar.hidden) bar.value = active.percent
  if (el.showPopover) {
    if (el.matches(':popover-open') && document.querySelector('dialog:modal')) el.hidePopover()
    if (!el.matches(':popover-open')) el.showPopover()
  }
}
const statusSource = '[role="status"],[role="alert"],[data-operation],[id$="Status"],#resume,#mapWarning,#newError,#propError,#gridNote'
const progressSources = new Map([['gridProgress','gridNote'],['importProgress','importNote']])
const loadingText = /^(Чтение|Загрузка|Подготовка|Проверка|Восстановление|Сохранение|Удаление|Обработка).*…$/
new MutationObserver(records => {
  const sources = new Set()
  for (const record of records) {
    const target = record.target.nodeType === 3 ? record.target.parentElement : record.target
    if (!target || target.closest('#operation,#projectLog,#buildNotice,#selectionCount,#folderNote')) continue
    if (record.type === 'attributes') {
      if (progressSources.has(target.id)) sources.add($(progressSources.get(target.id)))
      continue
    }
    const source = target.closest(statusSource)
    if (source) sources.add(source)
    else if (target.hasAttribute('data-loading') || loadingText.test(target.firstChild?.nodeValue)) sources.add(target)
    for (const node of record.addedNodes) {
      if (node.nodeType !== 1 || node.id === 'operation') continue
      if (node.matches(statusSource) || loadingText.test(node.firstChild?.nodeValue)) sources.add(node)
      if (node.childElementCount) for (const s of node.querySelectorAll(statusSource)) sources.add(s)
    }
  }
  for (const el of activities.keys())
    if (el instanceof Element && !el.isConnected) operation('', undefined, el)
  for (const el of sources) {
    if (!el.isConnected || el.matches('#operation,#buildNotice,#selectionCount,#folderNote')) continue
    const bar = el.id === 'gridNote' ? $('gridProgress') : el.id === 'importNote' ? $('importProgress') : null
    const explicit = el.matches(statusSource) && el.id !== 'gridNote'
    const loading = !el.matches('button,option,textarea,script,style') && !el.childElementCount && loadingText.test(el.textContent.trim())
    el.toggleAttribute('data-loading', loading || !!bar && !bar.hidden)
    if (!explicit && !el.hasAttribute('data-loading')) {
      if (activities.has(el)) operation('', undefined, el)
      continue
    }
    const text = el.textContent.trim()
    const percent = bar && !bar.hidden ? 100 * bar.position : loading ? null : undefined
    const prev = activities.get(el)
    if (text !== (prev?.text || '') || percent !== prev?.percent) operation(text, percent, el)
  }
}).observe(document.body, {childList:true, subtree:true, characterData:true, attributeFilter:['value','max','hidden']})
