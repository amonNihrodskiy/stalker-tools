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
  const vertices = graphLevels(graph.buffer.slice(graph.byteOffset, graph.byteOffset + graph.length), bytes)
  const levels = [...new Set(vertices)]
  check(levels.includes(profile.level), 'Проверьте папку игры «' + profile.title + '»')
  return { vertices, levels, objects: count(1), routes: count(3) }
}

async function gameSourceCard(id, profile) {
  const card = lv($('gameFolders'), 'div', '', 'gameFolder')
  const text = lv(card, 'div')
  lv(text, 'strong', profile.title)
  lv(text, 'small').id = 'folderNote-' + id
  const button = lvButton(card, 'Выбрать папку', () => chooseFolder(id))
  button.id = 'folderButton-' + id
  button.setAttribute('aria-label', 'Выбрать папку игры «' + profile.title + '»')
  button.disabled = !supported && id !== gameId
  folderState(id)
  if (!supported) return
  const saved = await remember(null, gameKey('directory', id)).catch(() => null)
  if ((saved?.dir || saved?.root) && saved.revision === preference('folderRevision', undefined, id))
    folderState(id, saved.name || saved.dir.name)
  else if (id === 'soc' && !preference('folderType', undefined, id)) {
    const legacy = await remember().catch(() => null)
    if (legacy) folderState(id, legacy.name)
  }
}

function folderState(id, name) {
  const note = $('folderNote-' + id)
  note.textContent = name || 'Папка не выбрана'
  note.title = note.textContent
  $('folderButton-' + id).textContent = name ? 'Сменить папку' : 'Выбрать папку'
}

async function gameDirectory(root, profile) {
  check(root.name.toLowerCase() !== 'gamedata', 'Выберите папку игры на уровень выше gamedata.')
  let dir
  try {
    dir = await child(root, 'gamedata', true)
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error
    if ((await gameArchives(root, profile)).length) return null
    throw error
  }
  let valid = false
  try {
    await child(await child(dir, 'config', true, profile), 'gameplay', true)
    valid = true
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e
  }
  let spawn
  try {
    spawn = await localFile(dir, 'spawns/all.spawn')
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e
  }
  check(
    valid || spawn || (await gameArchives(root, profile)).length,
    'Нужна распакованная gamedata с ' + profile.config + '/gameplay или spawns/all.spawn.',
  )
  if (spawn) {
    try {
      const bytes = new Uint8Array(await spawn.arrayBuffer())
      check(
        bytes.length >= 12 && new DataView(bytes.buffer).getUint32(8, true) === profile.version,
        'Версия all.spawn не соответствует игре «' + profile.title + '».',
      )
      if (profile.version === 10) inspectSpawn(bytes, profile)
    } catch (error) {
      // A broken primary file shouldn't make the recovery dialog unreachable.
      if (profile.version !== 10) throw error
      try {
        const backup = await localFile(dir, 'spawns/all.spawn.bak')
        inspectSpawn(new Uint8Array(await backup.arrayBuffer()), profile)
      } catch {
        throw error
      }
    }
  }
  return dir
}

async function chooseFolder(id = gameId) {
  if (!supported) return $('folder').click()
  const profile = gameProfiles[id]
  try {
    const root = await window.showDirectoryPicker({ id: id + '-game', mode: 'readwrite' })
    document.querySelector('.shell').inert = true
    operation('Проверка папки · ' + profile.title, null)
    const dir = await gameDirectory(root, profile)
    let revision
    if (id === gameId) {
      if (!(await applySource(true, sourceUrl, { directory: dir }))) return operation('')
      revision = gamedata.revision
    } else revision = crypto.getRandomValues(new Uint32Array(4)).join('-')
    await remember({ root, dir, name: root.name, revision }, gameKey('directory', id))
    if (id !== gameId || !dir) {
      preference('folderType', 'handle', id)
      preference('folderRevision', revision, id)
      preference('revision', revision, id)
    }
    folderState(id, root.name)
    operation('Папка подключена · ' + profile.title)
    if (dir && id === gameId && !$('workspace').hidden) await openSpawn()
  } catch (error) {
    operation(
      error.name === 'AbortError'
        ? ''
        : error.name === 'NotFoundError'
          ? 'В папке игры не найдена gamedata.'
          : error.message,
    )
  } finally {
    document.querySelector('.shell').inert = false
  }
}

for (const [id, profile] of Object.entries(gameProfiles)) gameSourceCard(id, profile)
if (!supported)
  $('folderMode').textContent =
    'В этом браузере доступно чтение папки активной игры. Для прямой записи откройте COMPASS в Chrome или Edge.'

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
}

async function gameArchives(root, profile) {
  const archives = []
  async function scan(dir, base = '') {
    for await (const [name, handle] of dir.entries()) {
      if (
        handle.kind === 'file' &&
        (base ? /\.db(?:[0-9]+|[a-z])?$/i : /^gamedata\.db(?:[0-9]+|[a-z])?$/i).test(name)
      )
        archives.push({ handle, path: base + name })
      if (
        !base &&
        handle.kind === 'directory' &&
        profile.version !== 8 &&
        /^(resources|levels|localization|mp|patches)$/i.test(name)
      )
        await scan(handle, name + '/')
    }
  }
  await scan(root)
  const rank = (p) => (/^(resources|levels|mp)\//i.test(p) ? 0 : /^localization\//i.test(p) ? 1 : 2)
  return archives.sort(
    (a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path, 'en', { numeric: true }),
  )
}
