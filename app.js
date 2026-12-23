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
function preference(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key)
    localStorage.setItem(key, value)
  } catch {}
}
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
function mayReplace() {
  return (!drafts.size && !project?.deleted.size) || confirm('Несобранные правки будут потеряны. Продолжить?')
}
function mode(isLocal, url = sourceUrl) {
  if ((isLocal !== local || url !== sourceUrl) && mayReplace()) {
    sourceUrl = url
    preference('sourceUrl', url)
    loadId++
    request++
    if (project) clearSession()
    local = isLocal
    project = current = null
    drafts.clear()
    historyStack = []
    historyUI()
    $('load').disabled = $('start').disabled = false
  }
  preference('mode', local ? 'local' : 'online')
  $('sourceUrl').value = sourceUrl
  $('online').checked = !local
  $('local').checked = local
  $('folderButton').disabled = !local
  summary()
}
function summary() {
  const source = local
    ? directory?.name || folder?.webkitRelativePath.split('/')[0] || 'Выберите папку'
    : sourceUrl.replace(/^https?:\/\/(github.com\/)?/, '')
  $('source').textContent = (local ? 'Локально · ' : 'Онлайн · ') + source + ' ⚙'
  $('info').textContent =
    source +
    ' / spawns / all.spawn' +
    (project
      ? '   ·   Объекты ' +
        (project.objects + project.added.length - project.deleted.size) +
        '   ·   Маршруты ' +
        project.paths
      : '')
  $('load').textContent = project
    ? 'Открыть заново'
    : local && !directory && !folder
      ? 'Выбрать папку'
      : 'Открыть all.spawn'
  $('panel').hidden = $('build').hidden = !project
  $('build').textContent = local && directory ? 'Собрать и записать в gamedata' : 'Собрать all.spawn ↓'
  $('folderNote').textContent = directory
    ? 'Подключена папка ' + directory.name
    : supported
      ? 'Доступ к папке можно сохранить в этом браузере.'
      : 'Этот браузер поддерживает только чтение папки и скачивание сборки.'
  $('intro').hidden = !!project
  $('reconnect').hidden = true
}
async function chooseFolder() {
  if (!mayReplace()) return
  if (!supported) return $('folder').click()
  try {
    const dir = await window.showDirectoryPicker({ id: 'gamedata', mode: 'read' })
    await localFile(dir, 'spawns/all.spawn')
    directory = dir
    folder = null
    files.clear()
    if (project) clearSession()
    project = current = null
    drafts.clear()
    historyStack = []
    historyUI()
    summary()
    settings(false)
    const saved = remember(dir).then(
      () => true,
      () => false,
    )
    await openSpawn()
    if (!(await saved))
      $('folderNote').textContent = 'Браузер не сохранил доступ. После обновления выберите папку повторно.'
  } catch (err) {
    if (err.name !== 'AbortError')
      $('status').textContent = 'Выберите gamedata с spawns/all.spawn. ' + err.message
  }
}
$('folder').onchange = (e) => {
  const f = Array.from(e.target.files).find((f) => /^[^/]+\/spawns\/all\.spawn$/i.test(f.webkitRelativePath))
  if (f) {
    directory = null
    files = new Map(
      Array.from(e.target.files, (file) => [
        file.webkitRelativePath.split('/').slice(1).join('/').toLowerCase(),
        file,
      ]),
    )
  }
  e.target.value = ''
  if (!f) {
    $('status').textContent = 'В выбранной папке нет spawns/all.spawn'
    return
  }
  folder = f
  if (project) clearSession()
  project = current = null
  drafts.clear()
  historyStack = []
  historyUI()
  summary()
  settings(false)
  openSpawn()
}
async function openSpawn() {
  if (local && !directory && !folder) return chooseFolder()
  if (!mayReplace()) return
  const token = ++request
  $('panel').inert = true
  $('load').disabled = $('start').disabled = true
  $('status').textContent = 'Чтение all.spawn…'
  try {
    const fromFolder = local
    if (fromFolder && directory) await allow(directory, 'read')
    const file = fromFolder
      ? directory
        ? await localFile(directory, 'spawns/all.spawn')
        : folder
      : await onlineFile('spawns/all.spawn')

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
    if (token === request) $('panel').inert = $('load').disabled = $('start').disabled = false
  }
}
function fileName(type) {
  return type + '_' + $('location').value + '.ltx'
}
function activeRows(file) {
  const rows = project.groups.get(file) || []
  return project.deleted.size && file.startsWith('alife_')
    ? rows.filter((r) => !project.deleted.has(r.id))
    : rows
}
function entries(type) {
  return activeRows(fileName(type))
}
function showTab(type) {
  tab = entries(type).length ? type : entries('alife').length || !entries('way').length ? 'alife' : 'way'
  $('mapWarning').textContent =
    catalog.warning ||
    (!catalog.vertices && (!project.stock || !levels.includes($('location').value))
      ? 'Нет подходящего game.graph. Привязка по стандартным уровням ТЧ.'
      : '')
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
  syncMap()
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
  $('reset').disabled = !drafts.has(current)
}
$('text').oninput = (e) => {
  const before = content(current)
  if (!current.template && e.target.value === renderSection(current)) drafts.delete(current)
  else drafts.set(current, e.target.value)
  recordEdit(current, before, 'LTX')
  count()
}
$('reset').onclick = () => {
  const before = content(current)
  resetRow(current)
  recordEdit(current, before, 'Сброс')
  $('text').value = content(current)
  count()
}
$('build').onclick = async () => {
  document.querySelector('.shell').inert = true
  $('source').disabled = true
  try {
    const direct = local && directory
    if (direct) await allow(directory, 'readwrite')
    const bytes = assemble(project, drafts)
    if (direct) {
      await saveLocal(directory, project.bytes, bytes)
      const level = $('location').value
      project = parse(bytes, catalog.vertices)
      drafts.clear()
      historyStack = []
      historyUI()
      populateLocations()
      if ([...$('location').options].some((o) => o.value === level)) $('location').value = level
      await cacheProject()
      showTab(tab)
      $('status').textContent =
        'Записан spawns/all.spawn. Предыдущая версия сохранена в spawns/all.spawn.bak.'
    } else {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
      a.download = 'all.spawn'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      $('status').textContent = 'Собран all.spawn · ' + bytes.length + ' байт'
    }
  } catch (err) {
    $('status').textContent = 'Сборка остановлена. ' + err.message
  }
  document.querySelector('.shell').inert = false
  $('source').disabled = false
  $('status').scrollIntoView({ block: 'nearest' })
}
$('settings').onclick = $('source').onclick = () => settings(true)
$('work').onclick = $('back').onclick = () => settings(false)
$('dark').onclick = () => theme(false)
$('light').onclick = () => theme(true)
function connectOnline(open) {
  const url = $('sourceUrl').value.trim()
  try {
    parseSource(url)
  } catch (e) {
    $('status').textContent = e.message
    $('online').checked = !local
    $('local').checked = local
    return
  }
  mode(false, url)
  if (open && !local && url === sourceUrl) {
    settings(false)
    openSpawn()
  }
}
$('connectOnline').onsubmit = (e) => {
  e.preventDefault()
  connectOnline(true)
}
$('back').onclick = () => {
  if (!local && $('sourceUrl').value.trim() !== sourceUrl) return connectOnline(true)
  settings(false)
}
$('online').onchange = () => connectOnline(false)
$('local').onchange = () => mode(true)
$('folderButton').onclick = chooseFolder
$('load').onclick = $('start').onclick = openSpawn
$('location').onchange = () => showTab(tab)
$('alife').onclick = () => showTab('alife')
$('way').onclick = () => showTab('way')
$('search').oninput = list
window.onbeforeunload = (e) => {
  if ((drafts.size || project?.deleted.size) && !saveView()) {
    e.preventDefault()
    e.returnValue = true
  }
}
theme(preference('theme') === 'light')

function populateLocations() {
  const select = $('location')
  select.replaceChildren()
  const keys = new Set([
    ...levels,
    ...catalog.maps.keys(),
    ...[...project.groups.keys()].map((f) => f.replace(/^(alife|way)_/, '').slice(0, -4)),
  ])
  const options = []
  for (const key of keys) {
    const present = ['alife', 'way'].some((t) => project.groups.has(t + '_' + key + '.ltx'))
    if (!present && (serviceLevel(key) || !catalog.maps.get(key)?.texture)) continue
    options.push(key)
  }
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
