import { parse, pack, extract, safe, crc } from './db-format.mjs?v=130'
let root,
  saved,
  busy = false,
  stop = false,
  packing = false,
  active = '',
  groups = new Map(),
  archives = new Map(),
  issues = [],
  chosen = new Set(),
  visible = [],
  limit = 0
const fileCount = (n) => 'Файлов · ' + n.toLocaleString('ru')
const status = (s) => ($('dbMessage').textContent = s)
const size = (n) =>
  n < 1024 ? n + ' Б' : n < 1048576 ? (n / 1024).toFixed(1) + ' КБ' : (n / 1048576).toFixed(1) + ' МБ'
function reset() {
  root = saved = null
  groups.clear()
  archives.clear()
  chosen.clear()
  $('dbIntro').hidden = false
  $('dbWork').hidden = true
  $('dbList').replaceChildren()
  $('dbGroups').replaceChildren()
  visible = []
}
gamedata.register({ name: 'Редактор gamedata', busy: () => busy, dirty: () => false, reset })
const close = $('closeProject').cloneNode(true)
close.id = 'dbClose'
$('db').querySelector('.projectBar').append(close)
close.onclick = () => {
  if (!busy) reset()
}
const tools = ['talk', 'quest', 'npc', 'gear', 'fac', 'mut']
$('dbTool').onclick = () => {
  settings(false)
  $('workspace').hidden = true
  $('work').classList.remove('on')
  for (const id of tools) {
    $(id).hidden = true
    $(id + 'Tool').classList.remove('on')
  }
  $('db').hidden = false
  $('dbTool').classList.add('on')
}
for (const id of ['work', 'settings', ...tools.map((v) => v + 'Tool')])
  $(id).addEventListener(
    'click',
    () => {
      $('db').hidden = true
      $('dbTool').classList.remove('on')
    },
    true,
  )
function tick(n, total, path) {
  if (stop) throw Error('Остановлено. Уже записанные файлы остались на диске.')
  const bar = $('dbProgress')
  bar.max = total || 1
  if (total) bar.value = n
  else bar.removeAttribute('value')
  status(path)
}
async function run(fn) {
  if (busy) return
  busy = true
  stop = false
  const lock = (b) => {
    close.disabled = b
    $('dbCount').hidden = b
    for (const id of ['dbRefresh', 'dbPack', 'dbUnpack', 'dbRun', 'dbOpen']) $(id).disabled = b
    $('dbContent').inert = b
    $('dbProgress').hidden = $('dbStop').hidden = !b
  }
  lock(true)
  try {
    await fn()
  } catch (e) {
    status(e.message || String(e))
  } finally {
    busy = false
    lock(false)
    count()
  }
}
$('dbStop').onclick = () => {
  stop = true
}
$('dbOpen').onclick = () =>
  run(async () => {
    $('dbIntro').hidden = true
    $('dbWork').hidden = false
    if (!supported) {
      status('Для записи в папку игры откройте COMPASS в Chrome или Edge.')
      return
    }
    saved = await remember(null, gamedata.folderKey)
    if (
      !saved?.root ||
      saved.revision !== preference('folderRevision') ||
      preference('folderType') === 'files'
    ) {
      saved = null
      status(
        'В общих настройках укажите корневую папку игры «' +
          gameProfiles[gameId].title +
          '». Для старого подключения выберите её заново один раз.',
      )
      $('dbRoot').textContent = 'Нет доступа к корню игры'
      return
    }
    root = saved.root
    $('dbRoot').textContent = gameProfiles[gameId].title + '  /  ' + root.name
    await scan()
  })
$('dbRefresh').onclick = () => (root ? run(scan) : $('settings').click())
$('dbPack').onclick = () => {
  if (root) {
    packing = true
    run(scan)
  }
}
$('dbUnpack').onclick = () => {
  if (root) {
    packing = false
    run(scan)
  }
}
async function optional(fn) {
  try {
    return await fn()
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e
  }
}
async function folder(base, name) {
  return (await optional(() => child(base, name, true))) || base.getDirectoryHandle(name, { create: true })
}
async function target(base, path, create) {
  const parts = safe(path).split('/'),
    name = parts.pop()
  for (const part of parts) base = create ? await folder(base, part) : await child(base, part, true)
  return (
    (await optional(() => child(base, name))) ||
    (create ? await base.getFileHandle(name, { create: true }) : null)
  )
}
function destination(key) {
  if (gameId === 'soc') return 'gamedata.db0'
  if (key.startsWith('levels/')) return 'levels/levels.db0'
  if (key.startsWith('configs/text/rus/')) return 'localization/xrussian.db'
  if (key.startsWith('configs/')) return 'resources/configs.db'
  return 'resources/resources.db0'
}
async function scan() {
  chosen.clear()
  archives.clear()
  groups.clear()
  issues = []
  active = ''
  $('dbFind').value = ''
  $('dbPack').setAttribute('aria-pressed', packing)
  $('dbUnpack').setAttribute('aria-pressed', !packing)
  $('dbGroupTitle').textContent = packing ? 'Куда записать' : 'Игровые архивы'
  $('dbRun').textContent = packing ? 'Запаковать' : 'Распаковать'
  render()
  tick(0, 0, 'Чтение папки игры…')
  await allow(root, 'readwrite')
  const found = await gameArchives(root, gameProfiles[gameId]),
    owners = new Map()
  for (const source of found) {
    tick(archives.size + issues.length, found.length, 'Чтение архива · ' + source.path)
    try {
      const db = await parse(await source.handle.getFile())
      Object.assign(db, source)
      archives.set(source.path.toLowerCase(), db)
      for (const [key, e] of db.entries) if (!e.dir) owners.set(key, db)
    } catch (e) {
      issues.push(source.path + ' · ' + e.message)
    }
  }
  function add(path, item) {
    if (!groups.has(path)) groups.set(path, [])
    groups.get(path).push(item)
  }
  if (packing) {
    const data = await optional(() => child(root, 'gamedata', true))
    const volumes = new Map(),
      pending = []
    tick(0, 0, 'Поиск файлов в gamedata…')
    async function walk(dir, base = '') {
      for await (const [name, h] of dir.entries()) {
        if (stop) tick(0, 1, '')
        if (/^(compass-backups|\.git|\.DS_Store|Thumbs.db)$|\.(bak|tmp)$/i.test(name)) continue
        const path = safe(base + name),
          key = path.toLowerCase()
        if (h.kind === 'directory') {
          await walk(h, path + '/')
          continue
        }
        pending.push({ path, key, h })
        if (pending.length % 100 === 0) tick(0, 0, 'Поиск в gamedata · найдено файлов: ' + pending.length)
      }
    }
    if (data) await walk(data)
    const total = pending.length
    let done = 0
    for (const { path, key, h } of pending) {
      tick(
        done,
        total,
        'Сравнение с архивами · ' +
          Math.floor((done * 100) / total) +
          '% · ' +
          done +
          ' из ' +
          total +
          ' · ' +
          path,
      )
      const file = await h.getFile(),
        owner = owners.get(key)
      const same =
        owner?.entries.get(key).size === file.size && (await crc(file)) === owner.entries.get(key).sum
      done++
      if (same) continue
      let dest = owner?.path || destination(key)
      if (!owner && /\.db0$/.test(dest)) {
        let vol = volumes.get(dest) || { number: 0, used: archives.get(dest)?.file.size || 0 }
        while (vol.used + file.size > 1500 * 1048576 && vol.used) {
          vol.number++
          vol.used = archives.get(dest.slice(0, -1) + vol.number.toString(36))?.file.size || 0
        }
        vol.used += file.size
        volumes.set(dest, vol)
        dest = dest.slice(0, -1) + vol.number.toString(36)
      }
      const db = archives.get(dest.toLowerCase())
      add(db?.path || dest, { key, path, size: file.size, file, owner })
    }
    if (total) {
      tick(total, total, 'Сравнение завершено · 100% · ' + total + ' из ' + total)
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  } else {
    for (const db of archives.values())
      for (const [key, e] of db.entries)
        if (!e.dir) add(db.path, { ...e, key, owner: db, shadow: owners.get(key) !== db })
  }
  for (const group of groups.values())
    group.sort((a, b) => a.path.localeCompare(b.path, 'ru', { numeric: true }))
  render()
  status(
    issues.length
      ? (packing ? 'Запаковка отключена до проверки нераспознанных архивов.\n' : 'Пропущены архивы · ') +
          issues.join('\n')
      : !groups.size
        ? packing
          ? 'В gamedata нет новых или изменённых файлов.'
          : 'Архивов DB не найдено. Для сборки из gamedata откройте «Запаковка».'
        : packing
          ? 'Показаны новые и изменённые файлы. Оригиналы архивов сохранятся в compass-backups.'
          : 'Назначение · gamedata. Если путь повторяется, используется последняя версия с учётом патчей.',
  )
}
function count() {
  let total = 0
  for (const e of chosen) total += e.size
  for (const input of $('dbGroups').querySelectorAll('input')) {
    const items = groups.get(input.value)
    let selected = 0,
      available = 0
    for (const e of items) {
      if (!e.shadow) available++
      if (chosen.has(e)) selected++
    }
    input.disabled = !available
    input.checked = !!available && selected === available
    input.indeterminate = selected > 0 && !input.checked
  }
  $('dbCount').textContent = 'Выбрано · ' + chosen.size + '   /   ' + size(total)
  $('dbRun').disabled = busy || !chosen.size || (packing && issues.length > 0)
}
function render() {
  const left = $('dbGroups')
  left.replaceChildren()
  if (!groups.has(active)) active = groups.keys().next().value || ''
  for (const [name, items] of groups) {
    const group = lv(left, 'div', '', 'dbArchive filterHead')
    const box = lv(group, 'input')
    box.type = 'checkbox'
    box.value = name
    box.setAttribute('aria-label', 'Выбрать архив ' + name)
    box.onchange = () => {
      for (const e of items)
        if (!e.shadow) {
          if (box.checked) chosen.add(e)
          else chosen.delete(e)
        }
      filter()
    }
    const button = lvButton(group, '▤  ' + name, () => {
      active = name
      $('dbFind').value = ''
      render()
    })
    button.setAttribute('aria-pressed', active === name)
    lv(button, 'small', fileCount(items.length) + ' · ' + size(items.reduce((s, e) => s + e.size, 0)))
  }
  filter()
}
function filter() {
  const q = $('dbFind').value.trim().toLowerCase().replaceAll('\\', '/')
  visible = (groups.get(active) || []).filter((e) => e.key.includes(q))
  const list = $('dbList')
  list.scrollTop = 0
  list.replaceChildren()
  limit = 0
  if (!visible.length) lv(list, 'p', q ? 'Совпадений нет' : 'Список пуст')
  page()
  count()
}
function page() {
  const list = $('dbList')
  list.querySelector('button')?.remove()
  for (const e of visible.slice(limit, limit + 150)) {
    const label = lv(list, 'label'),
      box = lv(label, 'input')
    box.type = 'checkbox'
    box.checked = chosen.has(e)
    box.disabled = !!e.shadow
    box.onchange = () => {
      if (box.checked) chosen.add(e)
      else chosen.delete(e)
      count()
    }
    lv(label, 'span', e.path)
    lv(
      label,
      'small',
      (e.shadow ? 'Есть обновление · ' : packing ? (e.owner ? 'Замена · ' : 'Новый · ') : '') + size(e.size),
    )
  }
  limit += 150
  if (limit < visible.length) lvButton(list, 'Показать ещё', page)
}
$('dbFind').oninput = filter
$('dbSelect').onclick = () => {
  for (const e of visible) if (!e.shadow) chosen.add(e)
  filter()
}
$('dbClear').onclick = () => {
  chosen.clear()
  filter()
}
$('dbAll').onclick = () => {
  for (const items of groups.values()) for (const e of items) if (!e.shadow) chosen.add(e)
  filter()
}
async function write(handle, fn) {
  const stream = await handle.createWritable()
  try {
    const result = await fn(stream)
    await stream.close()
    return result
  } catch (e) {
    await stream.abort().catch(() => {})
    throw e
  }
}
const copy = (handle, blob) => write(handle, (w) => w.write(blob))
async function backup(dir, path, file) {
  const dest = await target(dir, path + '.bak', true)
  await copy(dest, file)
  check((await dest.getFile()).size === file.size, 'Не удалось создать резервную копию · ' + path)
}
async function assemble(dir, path, items) {
  const db = archives.get(path.toLowerCase())
  const changes = new Map(items.map((e) => [e.key, e.file]))
  const tmp = await dir.getFileHandle('build.tmp', { create: true })
  try {
    const planned = await write(tmp, (w) =>
      pack(w, db, changes, gameId, (i, n, name) => tick(i, n, 'Сборка · ' + path + ' / ' + name)),
    )
    const result = await tmp.getFile(),
      next = await parse(result)
    check(next.entries.size === planned.size, 'Ошибка проверки списка файлов')
    let i = 0
    for (const [key, e] of planned) {
      const actual = next.entries.get(key)
      check(actual && actual.size === e.size && actual.sum === e.sum, 'Ошибка проверки · ' + key)
      if (e.changed) {
        tick(++i, changes.size, 'Проверка · ' + key)
        await extract(actual)
      }
    }
    if (db) {
      const original = await db.handle.getFile()
      check(
        original.size === db.file.size && original.lastModified === db.file.lastModified,
        'Архив изменился. Обновите список.',
      )
      tick(0, 0, 'Резервная копия · ' + path)
      await backup(dir, path, original)
    } else check(!(await optional(() => target(root, path, false))), 'Архив уже существует. Обновите список.')
    tick(0, 0, 'Запись · ' + path)
    await copy(db?.handle || (await target(root, path, true)), result)
  } finally {
    await dir.removeEntry('build.tmp').catch(() => {})
  }
}
// Index each destination folder once, including case variants on Linux.
function destinationTree() {
  const cache = new WeakMap()
  async function get(dir, name, sub, create) {
    if (!cache.has(dir)) {
      const index = new Map()
      for await (const [n, h] of dir.entries()) index.set(n.toLowerCase(), h)
      cache.set(dir, index)
    }
    const index = cache.get(dir),
      key = name.toLowerCase()
    if (!index.has(key) && create) {
      index.set(
        key,
        sub
          ? await dir.getDirectoryHandle(name, { create: true })
          : await dir.getFileHandle(name, { create: true }),
      )
    }
    const handle = index.get(key)
    check(!handle || handle.kind === (sub ? 'directory' : 'file'), 'Конфликт пути · ' + name)
    return handle
  }
  return async (base, path, create) => {
    const parts = safe(path).split('/'),
      name = parts.pop()
    for (const part of parts) {
      base = await get(base, part, true, create)
      if (!base) return null
    }
    return get(base, name, false, create)
  }
}
async function unpack(dir) {
  const unpackTarget = destinationTree()
  const data = await folder(root, 'gamedata')
  // Invalidate existing editor views before any loose file can change.
  for (const editor of gamedata.editors) if (editor.reset !== reset) editor.reset()
  let n = 0
  for (const e of chosen) {
    tick(++n, chosen.size, 'Распаковка · ' + e.path)
    const blob = await extract(e)
    const existing = await unpackTarget(data, e.path, false)
    if (existing) {
      const prev = await existing.getFile()
      if (prev.size === blob.size && (await crc(prev)) === e.sum) continue
      await backup(dir, 'gamedata/' + e.path, prev)
    }
    await copy(existing || (await unpackTarget(data, e.path, true)), blob)
  }
  saved.dir = data
  await remember(saved, gamedata.folderKey)
  directory = data
  local = true
  syncSourceUI()
}
$('dbRun').onclick = () =>
  run(async () => {
    const plan = [...groups]
      .map(([name, items]) => [name, items.filter((e) => chosen.has(e))])
      .filter(([, items]) => items.length)
    check(![...gamedata.editors].some((e) => e.dirty?.()), 'Сначала сохраните изменения в других редакторах.')
    const action = packing ? 'Запаковать' : 'Распаковать'
    if (
      !(await compassPrompt(
        action +
          ' выбранные файлы (' +
          chosen.size +
          ')?' +
          '\n' +
          plan.map(([p]) => p).join('\n') +
          '\n' +
          (packing ? 'Архивы будут пересобраны.' : 'Файлы в gamedata с теми же именами будут заменены.') +
          ' Оригиналы сохранятся в compass-backups.',
        action,
      ))
    )
      return
    check(
      !compiling && ![...gamedata.editors].some((e) => e.name !== 'Редактор gamedata' && e.busy?.()),
      'Дождитесь завершения записи в других редакторах.',
    )
    const dir = await folder(await folder(root, 'compass-backups'), 'db-' + Date.now())
    const total = chosen.size
    const shell = document.querySelector('.shell')
    const sidebar = shell.querySelector('aside')
    sidebar.inert = true
    let completed = 0
    try {
      check(
        saved.revision === preference('folderRevision'),
        'Папка игры изменилась. Откройте редактор заново.',
      )
      if (packing) {
        for (const [path, items] of plan) {
          try {
            await assemble(dir, path, items)
          } catch (error) {
            active = path
            $('dbFind').value = ''
            throw Error('Сборка остановлена · ' + path + '. ' + error.message)
          }
          for (const item of items) chosen.delete(item)
          completed++
        }
      } else await unpack(dir)
    } catch (e) {
      if (completed) {
        // Re-read the volumes already replaced before allowing another write.
        stop = false
        await scan()
      } else render()
      throw Error(e.message + ' Папка копий · compass-backups/' + dir.name)
    } finally {
      sidebar.inert = false
    }
    await scan()
    status(
      'Готово. ' +
        fileCount(total) +
        '. ' +
        (packing ? 'Архивов · ' + plan.length + '.' : 'Папка · gamedata.') +
        ' Копии заменённых файлов · compass-backups/' +
        dir.name,
    )
  })
window.addEventListener('beforeunload', (event) => {
  if (busy) {
    event.preventDefault()
    event.returnValue = ''
  }
})
