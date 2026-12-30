// Inspect only the common container. Version 10 object packets must never reach the SoC writer.
function inspectSpawn(bytes, profile) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunks = new Map()
  const u32 = (at) => view.getUint32(at, true)
  for (let start = 0; start < bytes.length; ) {
    check(start + 8 <= bytes.length, 'Оборван заголовок блока all.spawn')
    const id = u32(start)
    const end = start + 8 + u32(start + 4)
    check(end <= bytes.length && !chunks.has(id), 'Ошибка структуры all.spawn')
    chunks.set(id, bytes.subarray(start + 8, end))
    start = end
  }
  const header = chunks.get(0)
  check(header?.length >= 44 && header.byteOffset === bytes.byteOffset + 8, 'Нет заголовка all.spawn')
  check(u32(8) === profile.version, 'Другая версия all.spawn')
  function count(id) {
    const table = chunks.get(id)
    check(table?.length >= 12, 'Нет таблицы all.spawn')
    const data = new DataView(table.buffer, table.byteOffset, table.length)
    check(data.getUint32(0, true) === 0 && data.getUint32(4, true) === 4, 'Ошибка таблицы all.spawn')
    return data.getUint32(8, true)
  }
  const graph = chunks.get(4)
  check(graph?.length >= 28 && graph[0] === profile.version, 'Не найден встроенный граф')
  const levels = [
    ...new Set(graphLevels(graph.buffer.slice(graph.byteOffset, graph.byteOffset + graph.length), bytes)),
  ]
  check(levels.includes(profile.level), 'Проверьте папку игры «' + profile.title + '»')
  return { levels, objects: count(1), routes: count(3) }
}

async function cloudBytes(path) {
  const base = 'https://raw.githubusercontent.com/amonNihrodskiy/stalker-tools/gamedata/'
  const response = await fetch(
    base + gameProfiles[gameId].folder + '/' + path.split('/').map(encodeURIComponent).join('/'),
  )
  check(response.ok, 'GitHub · ' + response.status + ' · ' + path)
  return response.arrayBuffer()
}

async function workspaceFile(root, path, create = false) {
  const parts = path.split('/')
  check(
    parts.every((k) => k && k !== '.' && k !== '..' && !k.includes('\\')),
    'Некорректный путь',
  )
  const name = parts.pop()
  for (const part of parts) root = await root.getDirectoryHandle(part, { create })
  return root.getFileHandle(name, { create })
}

async function fingerprint(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('')
}

async function gameSourceCard(id, profile) {
  const card = $('folderButton').closest('article')
  card.querySelector('h2').textContent = profile.title
  card.querySelector('p').textContent =
    'Исходные файлы загружаются из GitHub. Редакторы сохраняют изменения в рабочую копию этого браузера.'
  card.lastElementChild.textContent =
    'Для записи выберите корневую папку игры. Изменённые файлы попадут в gamedata с резервными копиями .bak.'
  const note = $('folderNote'),
    choose = $('folderButton')
  const publish = lvButton(card.querySelector('.gameFolder'), 'Записать в игру', () => run(publishChanges))
  publish.className = 'primary'
  const key = gameKey('gameRoot')
  let target = (await remember(null, key).catch(() => null))?.root
  const update = () => {
    note.textContent = target ? target.name + ' / gamedata' : 'Папка игры не выбрана'
    choose.hidden = !supported
    publish.disabled = !target || !directory
  }
  async function run(fn) {
    const shell = document.querySelector('.shell')
    shell.inert = true
    try {
      await fn()
    } catch (e) {
      if (e.name !== 'AbortError') operation(e.message)
    } finally {
      shell.inert = false
      update()
    }
  }
  choose.onclick = () =>
    run(async () => {
      const root = await window.showDirectoryPicker({ id: id + '-game', mode: 'read' })
      check(root.name.toLowerCase() !== 'gamedata', 'Выберите корень игры на один уровень выше gamedata')
      const names = []
      for await (const name of root.keys()) names.push(name.toLowerCase())
      check(names.includes('bin') || names.includes('fsgame.ltx'), 'Выберите папку игры с bin или fsgame.ltx')
      if (names.includes('gamedata')) {
        try {
          const file = await localFile(root, 'gamedata/spawns/all.spawn')
          inspectSpawn(new Uint8Array(await file.arrayBuffer()), profile)
        } catch (e) {
          if (e.name !== 'NotFoundError') throw e
        }
      }
      const stored = await remember(null, key)
      const same = stored?.root && (await root.isSameEntry(stored.root))
      await remember({ root, hashes: same ? stored.hashes : {} }, key)
      target = root
    })
  update()
  const home = await navigator.storage.getDirectory()
  const cache = await home.getDirectoryHandle('compass-' + id + '-v1', { create: true })
  const work = await cache.getDirectoryHandle('gamedata', { create: true })
  let baseline
  async function loadCloud() {
    try {
      baseline = JSON.parse(await (await localFile(cache, 'original.json')).text())
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e
      operation('Загрузка · ' + profile.title, null)
      const raw = await cloudBytes('workspace.gz')
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
      const end = new DataView(bytes.buffer).getUint32(0, true) + 4
      const files = Object.entries(JSON.parse(new TextDecoder().decode(bytes.subarray(4, end))))
      baseline = {}
      let i = 0
      async function worker() {
        while (i < files.length) {
          const [file, [offset, length, digest]] = files[i++]
          if (i % 30 === 0) operation('Подготовка · ' + profile.title, (100 * i) / files.length)
          const path = file.replace(/^configs\//, 'config/')
          const data = bytes.subarray(end + offset, end + offset + length)
          check((await fingerprint(data)) === digest, 'Ошибка загрузки ' + file)
          baseline[path] = digest
          await writeChecked(await workspaceFile(work, path, true), data)
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
      await writeChecked(
        await workspaceFile(cache, 'original.json', true),
        new TextEncoder().encode(JSON.stringify(baseline)),
      )
    }
    const spawn = new Uint8Array(await (await localFile(work, 'spawns/all.spawn')).arrayBuffer())
    inspectSpawn(spawn, profile)
    // Existing readers expect a separate game.graph.
    const view = new DataView(spawn.buffer)
    for (let i = 0; i < spawn.length; i += 8 + view.getUint32(i + 4, true)) {
      if (view.getUint32(i, true) !== 4) continue
      await writeChecked(
        await workspaceFile(work, 'game.graph', true),
        spawn.subarray(i + 8, i + 8 + view.getUint32(i + 4, true)),
      )
      break
    }
    directory = work
    summary()
    operation('')
    update()
  }
  async function publishChanges() {
    check(
      ![...gamedata.editors].some((e) => e.busy?.() || e.dirty?.()),
      'Сначала сохраните изменения в редакторах',
    )
    await allow(target, 'readwrite')
    operation('Сравнение файлов…', null)
    const before = new Map(),
      writes = new Map()
    async function scan(dir, base = '') {
      for await (const [name, h] of dir.entries()) {
        const path = base + name
        if (h.kind === 'directory') {
          await scan(h, path + '/')
          continue
        }
        if (path === 'game.graph' || name.endsWith('.bak')) continue
        const data = new Uint8Array(await (await h.getFile()).arrayBuffer())
        const digest = await fingerprint(data)
        const dest = 'gamedata/' + path.replace(/^config\//, 'configs/')
        if (digest === baseline[path] && !previous[dest]) continue
        try {
          const bytes = new Uint8Array(await (await localFile(target, dest)).arrayBuffer())
          const old = await fingerprint(bytes)
          if (old === digest) continue
          check(old === baseline[path] || old === previous[dest], 'В игре другая версия файла · ' + dest)
          before.set(dest, bytes)
        } catch (e) {
          if (e.name !== 'NotFoundError') throw e
        }
        writes.set(dest, data)
      }
    }
    const stored = await remember(null, key)
    check(
      stored?.root && (await stored.root.isSameEntry(target)),
      'Папка игры изменилась в другой вкладке. Откройте настройки заново.',
    )
    const previous = stored.hashes || {}
    await scan(work)
    operation('')
    if (!writes.size) return operation('Нет изменений для записи')
    if (
      !(await compassPrompt(
        profile.title + ' · ' + target.name + '\n' + [...writes.keys()].join('\n'),
        'Записать в игру',
      ))
    )
      return
    await LevelImport.commit(target, { before, writes }, (msg, i, n) =>
      operation(msg, n ? (100 * i) / n : null),
    )
    for (const [path, data] of writes) previous[path] = await fingerprint(data)
    await remember({ root: target, hashes: previous }, key)
    operation('Записано файлов · ' + writes.size)
  }
  await loadCloud()
}

for (const button of document.querySelectorAll('nav [data-game]')) {
  const active = button.dataset.game === gameId
  button.classList.toggle('on', active)
  button.setAttribute('aria-pressed', active)
  button.onclick = async () => {
    if (active) return
    const editors = [...gamedata.editors]
    if (document.querySelector('.shell').inert || compiling || editors.some((e) => e.busy?.()))
      return operation('Дождитесь завершения операции')
    if (
      editors.some((e) => e.dirty?.()) &&
      !(await compassPrompt('При смене игры несохранённые правки будут потеряны.', 'Сменить игру'))
    )
      return
    const url = new URL(location.href)
    url.searchParams.set('game', button.dataset.game)
    location.assign(url)
  }
}
if (gameId !== 'soc') {
  for (const name of ['importLevel', 'dropLevel']) $(name).hidden = true
  const shortcut = document.createElement('button')
  shortcut.textContent = 'Рабочая копия → В игру'
  shortcut.title = 'Настройки записи изменений в папку игры'
  shortcut.onclick = () => $('settings').click()
  $('bugReport').before(shortcut)
  const shell = document.querySelector('.shell')
  shell.inert = true
  gameSourceCard(gameId, gameProfiles[gameId])
    .catch((e) => {
      operation('Не удалось открыть данные · ' + e.message)
      $('intro').querySelector('p').textContent = e.message
      for (const tool of document.querySelectorAll('aside button')) tool.disabled = true
      $('load').textContent = 'Повторить загрузку'
      $('load').onclick = () => location.reload()
    })
    .finally(() => {
      shell.inert = false
    })
}
