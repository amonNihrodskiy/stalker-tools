let directory,
  files = new Map()
const supported = !!window.showDirectoryPicker && window.isSecureContext
async function remember(handle, key = 'gamedata') {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('zone-editor', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('folders')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('folders', handle ? 'readwrite' : 'readonly')
      const store = tx.objectStore('folders')
      const req = handle ? store.put(handle, key) : store.get(key)
      tx.oncomplete = () => resolve(req.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
async function allow(dir, mode) {
  const opts = { mode }
  check(
    (await dir.queryPermission(opts)) === 'granted' || (await dir.requestPermission(opts)) === 'granted',
    'Нет доступа к gamedata. Разрешите доступ в браузере.',
  )
}
// Editors use config/ internally. Only the top-level directory differs between games.
function directoryName(dir, name, profile) {
  if (name !== 'config' || dir.name?.toLowerCase() !== 'gamedata') return name
  return profile?.config ?? (typeof gameId === 'undefined' ? name : gameProfiles[gameId].config)
}
async function child(dir, name, sub = false, profile) {
  if (sub) name = directoryName(dir, name, profile)
  const get = (n) => (sub ? dir.getDirectoryHandle(n) : dir.getFileHandle(n))
  try {
    return await get(name)
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e
    for await (const key of dir.keys()) if (key.toLowerCase() === name.toLowerCase()) return get(key)
    throw e
  }
}
async function localFile(dir, path) {
  const parts = path.split('/')
  for (const name of parts.slice(0, -1)) dir = await child(dir, name, true)
  return (await child(dir, parts.at(-1))).getFile()
}
async function asset(path) {
  path = path.replaceAll('\\', '/').toLowerCase()
  const parts = path.split('/')
  check(
    (path === 'scripts/level_tasks.script' ||
      path === 'scripts/new_location.script' ||
      ['textures', 'meshes', 'config'].includes(parts[0]) ||
      /^levels\/[\w.-]+\/level(?:\.(ai|gct|cform|geomx?|ltx))?$/.test(path)) &&
      parts.every((s) => s && s !== '.' && s !== '..'),
    'Некорректный путь',
  )
  if (local) {
    let file
    for (const candidate of path.startsWith('textures/') ? [path, 'c' + path] : [path]) {
      try {
        file = directory ? await localFile(directory, candidate) : files.get(candidate)
      } catch (e) {
        if (e.name !== 'NotFoundError') throw e
      }
      if (file) break
    }
    check(file, 'Нет файла ' + path)
    return file.arrayBuffer()
  }
  const res = await onlineFile(path)
  return res.arrayBuffer()
}
async function verify(handle, expected, message) {
  const file = await handle.getFile()
  check(file.size === expected.length, message)
  const data = new Uint8Array(await file.arrayBuffer())
  check(
    data.every((v, i) => v === expected[i]),
    message,
  )
}
async function writeChecked(handle, bytes, parent, original) {
  if (parent && original) {
    const backup = await parent.getFileHandle(handle.name + '.bak', {create: true})
    await writeChecked(backup, original)
    await verify(handle, original, 'Файл изменился во время сохранения · ' + handle.name)
  }
  const writer = await handle.createWritable()
  try {
    await writer.write(bytes)
    await writer.close()
  } catch (e) {
    await writer.abort().catch(() => {})
    throw e
  }
  await verify(handle, bytes, 'Не удалось проверить запись ' + handle.name)
}
async function saveLocal(dir, original, bytes) {
  const spawns = await child(dir, 'spawns', true)
  const target = await child(spawns, 'all.spawn')
  const conflict = 'all.spawn изменён вне редактора. Откройте его заново.'
  await verify(target, original, conflict)
  const backup = await spawns.getFileHandle('all.spawn.bak', { create: true })
  await writeChecked(backup, original)
  await verify(target, original, conflict)
  await writeChecked(target, bytes)
}

const defaultSource = 'https://github.com/maxfu/gamedata'
function parseSource(input) {
  const url = new URL(input.trim())
  check(
    (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
    'Укажите публичный HTTPS-адрес папки без параметров и паролей.',
  )
  const parts = url.pathname.split('/').filter(Boolean)
  if (['github.com', 'www.github.com'].includes(url.hostname)) {
    const [owner, repo, type, branch, ...path] = parts
    check(
      owner && repo && (!type || (type === 'tree' && branch)),
      'Вставьте ссылку на репозиторий GitHub или папку в нём.',
    )
    url.hostname = 'raw.githubusercontent.com'
    url.pathname = '/' + [owner, repo.replace(/\.git$/, ''), branch || 'HEAD', ...path].join('/')
  }
  url.pathname = url.pathname.replace(/\/spawns\/all\.spawn$/i, '').replace(/\/*$/, '/')
  check(!/\.(zip|rar|7z)\/$/i.test(url.pathname), 'Нужна распакованная папка gamedata.')
  return url.href
}
async function onlineFile(path) {
  const url = parseSource(sourceUrl) + path.split('/').map(encodeURIComponent).join('/')
  let res
  try {
    res = await fetch(url, {
      signal: gamedata.controller.signal,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
  } catch {
    throw Error('Проверьте адрес, доступ к файлам и разрешение CORS.')
  }
  check(res.ok, 'HTTP ' + res.status + ' · ' + path)
  check(
    !res.headers.get('content-type')?.includes('text/html'),
    'Получена веб-страница. Нужна прямая ссылка на папку с файлами.',
  )
  return res
}

// Verify all inputs before backing up or writing. Commit the spawn last.
async function saveSpotProject(dir, original, bytes, changes, sources, mapPatch = null) {
  const records = []
  for (const [path, expected] of [
    ...(sources ? Object.entries(spotPaths).map(([key, path]) => [path, sources[key].bytes]) : []),
    ...(mapPatch ? [[mapPatch.path, mapPatch.expected]] : []),
    ['spawns/all.spawn', original],
  ]) {
    const [folder, name] = path.split('/')
    const parent = await child(dir, folder, true)
    const next =
      path === 'spawns/all.spawn'
        ? bytes
        : path === mapPatch?.path
          ? mapPatch.bytes
          : changes.find((c) => c.path === path)?.bytes
    const conflict = path + ' изменён вне редактора. Откройте gamedata заново.'
    let target
    try {
      target = await child(parent, name)
    } catch (err) {
      if (err.name !== 'NotFoundError') throw err
    }
    if (expected) {
      check(target, conflict)
      await verify(target, expected, conflict)
    } else check(!target, conflict)
    if (next) records.push({ parent, name, target, next, expected, conflict })
  }
  for (const r of records)
    if (r.expected) {
      const backup = await r.parent.getFileHandle(r.name + '.bak', { create: true })
      await writeChecked(backup, r.expected)
    }
  const touched = []
  try {
    for (const r of records) {
      if (r.target) await verify(r.target, r.expected, r.conflict)
      else {
        try {
          await child(r.parent, r.name)
          throw Error(r.conflict)
        } catch (err) {
          if (err.name !== 'NotFoundError') throw err
        }
        r.target = await r.parent.getFileHandle(r.name, { create: true })
      }
      touched.push(r)
      await writeChecked(r.target, r.next)
    }
  } catch (err) {
    const failed = []
    for (const r of touched.reverse()) {
      try {
        if (r.expected) await writeChecked(r.target, r.expected)
        else await r.parent.removeEntry(r.name)
      } catch {
        failed.push(r.name)
      }
    }
    if (failed.length)
      throw Error(err.message + ' Проверьте файлы и резервные копии .bak: ' + failed.join(', '))
    throw err
  }
}
