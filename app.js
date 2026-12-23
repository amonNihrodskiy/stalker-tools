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
  'ЧАЭС',
  'Саркофаг',
  'Управление Монолитом',
  'ЧАЭС-2',
  'Лаборатория X-10',
]
const raw = 'https://raw.githubusercontent.com/maxfu/gamedata/master/spawns/all.spawn'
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
  return !drafts.size || confirm('Несобранные правки будут потеряны. Продолжить?')
}
function mode(isLocal) {
  if (isLocal !== local && mayReplace()) {
    request++
    local = isLocal
    project = current = null
    drafts.clear()
    $('load').disabled = $('start').disabled = false
  }
  preference('mode', local ? 'local' : 'online')
  $('online').checked = !local
  $('local').checked = local
  $('folderButton').disabled = !local
  summary()
}
function summary() {
  const source = local ? folder?.webkitRelativePath.split('/')[0] || 'Выберите папку' : 'maxfu/gamedata'
  $('source').textContent = (local ? 'Локально · ' : 'GitHub · ') + source + ' ⚙'
  $('info').textContent =
    source +
    ' / spawns / all.spawn' +
    (project ? '   ·   Объекты ' + project.objects + '   ·   Маршруты ' + project.paths : '')
  $('load').textContent = project
    ? 'Открыть заново'
    : local && !folder
      ? 'Выбрать папку'
      : 'Открыть all.spawn'
  $('panel').hidden = $('build').hidden = !project
  $('intro').hidden = !!project
}
function chooseFolder() {
  if (!mayReplace()) return
  $('folder').click()
}
$('folder').onchange = (e) => {
  const f = Array.from(e.target.files).find((f) => /^[^/]+\/spawns\/all\.spawn$/i.test(f.webkitRelativePath))
  e.target.value = ''
  if (!f) {
    $('status').textContent = 'В выбранной папке нет spawns/all.spawn'
    return
  }
  folder = f
  project = current = null
  drafts.clear()
  summary()
  settings(false)
  openSpawn()
}
async function openSpawn() {
  if (local && !folder) return chooseFolder()
  if (!mayReplace()) return
  const token = ++request
  $('panel').inert = true
  $('load').disabled = $('start').disabled = true
  $('status').textContent = 'Чтение all.spawn…'
  try {
    const fromFolder = local
    const file = fromFolder ? folder : await fetch(raw, { credentials: 'omit' })
    if (!fromFolder) check(file.ok, 'GitHub вернул HTTP ' + file.status)
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (token !== request) return
    check(bytes.length <= 32000000, 'Файл больше 32 МБ')
    const loaded = parse(bytes)
    check(loaded.groups.size, 'Спавн пуст')
    project = loaded
    current = null
    drafts.clear()
    summary()
    const select = $('location')
    select.replaceChildren()
    for (const [i, key] of [...levels, 'unknown'].entries()) {
      if (['alife', 'way'].some((t) => project.groups.has(t + '_' + key + '.ltx')))
        select.add(new Option(names[i] || 'Без привязки', key))
    }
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
function entries(type) {
  return project.groups.get(fileName(type)) || []
}
function showTab(type) {
  tab = entries(type).length ? type : type === 'alife' ? 'way' : 'alife'
  for (const key of ['alife', 'way']) {
    $(key).textContent = (key === 'alife' ? 'Объекты' : 'Маршруты') + ' · ' + entries(key).length
    $(key).disabled = !entries(key).length
    $(key).classList.toggle('on', tab === key)
  }
  $('filename').textContent = fileName(tab) + (project.stock ? '' : ' · Уровни оценены по графу ТЧ')
  $('search').value = ''
  list()
}
function list() {
  const q = $('search').value.toLowerCase().trim()
  const rows = entries(tab).filter((r) =>
    [r.name, r.cls, String(r.id)].some((v) => v.toLowerCase().includes(q)),
  )
  const box = $('records')
  box.replaceChildren()
  for (const r of rows) {
    const b = document.createElement('button')
    b.textContent = r.name || r.cls
    b.title = r.name
    const sub = document.createElement('small')
    sub.textContent =
      '#' + r.id + '  ' + r.cls + (r.guessed ? ' · ' + r.guessed : '') + (r.partial ? ' · частично' : '')
    b.append(sub)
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
  $('text').disabled = !r
  $('text').value = r ? (drafts.get(r) ?? renderSection(r)) : ''
  $('text').scrollTop = $('text').scrollLeft = 0
  count()
}
function count() {
  $('drafts').textContent = 'Изменено секций в проекте — ' + drafts.size
  $('reset').disabled = !drafts.has(current)
}
$('text').oninput = (e) => {
  if (e.target.value === renderSection(current)) drafts.delete(current)
  else drafts.set(current, e.target.value)
  count()
}
$('reset').onclick = () => {
  drafts.delete(current)
  $('text').value = renderSection(current)
  count()
}
$('build').onclick = () => {
  try {
    const bytes = assemble(project, drafts)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
    a.download = 'all.spawn'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    $('status').textContent = 'Собран all.spawn · ' + bytes.length + ' байт'
  } catch (err) {
    $('status').textContent = 'Сборка остановлена. ' + err.message
  }
  $('status').scrollIntoView({ block: 'nearest' })
}
$('settings').onclick = $('source').onclick = () => settings(true)
$('work').onclick = $('back').onclick = () => settings(false)
$('dark').onclick = () => theme(false)
$('light').onclick = () => theme(true)
$('online').onchange = () => mode(false)
$('local').onchange = () => mode(true)
$('folderButton').onclick = chooseFolder
$('load').onclick = $('start').onclick = openSpawn
$('location').onchange = () => showTab(tab)
$('alife').onclick = () => showTab('alife')
$('way').onclick = () => showTab('way')
$('search').oninput = list
window.onbeforeunload = (e) => {
  if (drafts.size) {
    e.preventDefault()
    e.returnValue = true
  }
}
theme(preference('theme') === 'light')
mode(preference('mode') === 'local')
