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

async function gameSourceCard(id, profile) {
  const host = lv(document.querySelector('#prefs .prefGrid'), 'article')
  lv(host, 'h2', profile.title)
  lv(host, 'p', 'Проверка gamedata · только чтение. Редактирование пока доступно для ТЧ.')
  const row = lv(host, 'div', '', 'gameFolder')
  const source = lv(row, 'strong')
  const report = lv(host, 'p')
  const key = gameKey('directory', id)
  let dir
  const url =
    'https://raw.githubusercontent.com/amonNihrodskiy/stalker-tools/gamedata/' + profile.folder + '/gamedata/'
  async function inspect(folder) {
    operation('Проверка · ' + profile.title, null, id)
    row.inert = true
    try {
      const read = async (path) => {
        if (folder) return (await localFile(folder, path)).arrayBuffer()
        const response = await fetch(url + path)
        check(response.ok, 'GitHub · ' + response.status + ' · ' + path)
        return response.arrayBuffer()
      }
      if (folder) await allow(folder, 'read')
      const config = await read(profile.config + '/system.ltx')
      check(/\[dialogs\]/i.test(decodeConfig(config)), 'Проверьте system.ltx')
      const data = inspectSpawn(new Uint8Array(await read('spawns/all.spawn')), profile)
      if (dir !== folder) await remember({ dir: folder }, key)
      dir = folder
      verify.hidden = !dir
      source.textContent = dir ? dir.name : 'GitHub'
      report.textContent =
        'Локации · ' +
        data.levels.length +
        '　Объекты · ' +
        data.objects +
        '　Маршруты · ' +
        data.routes +
        '\n' +
        data.levels.join(' · ')
      operation('', undefined, id)
    } catch (e) {
      operation(profile.title + ' · ' + e.message, undefined, id)
    } finally {
      row.inert = false
    }
  }
  row.inert = true
  dir = (await remember(null, key).catch(() => null))?.dir ?? null
  source.textContent = dir ? dir.name : 'GitHub'
  const verify = lvButton(row, 'Проверить', () => inspect(dir))
  verify.hidden = !dir
  if (supported) {
    lvButton(row, 'Выбрать папку', async () => {
      try {
        const root = await window.showDirectoryPicker({ id: id + '-game', mode: 'read' })
        let folder = root
        try {
          folder = await child(root, 'gamedata', true)
        } catch (e) {
          if (e.name !== 'NotFoundError') throw e
        }
        await inspect(folder)
      } catch (e) {
        if (e.name !== 'AbortError') operation(e.message, undefined, id)
      }
    })
  }
  lvButton(row, 'Из облака', () => inspect(null))
  row.inert = false
}

for (const [id, profile] of Object.entries(gameProfiles)) if (profile.folder) gameSourceCard(id, profile)
