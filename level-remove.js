// Remove whole SoC levels without changing the IDs of surviving levels.
// Vertex indices, unlike level IDs, must remain dense in every binary table.
const LevelRemoval = (() => {
  const { graphData, join, chunks, pack, encodeLike, existing, bytes, ini, blocks, section } = LevelImport
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.length)
  function pruneGraph(g, removed) {
    const levels = g.levels.filter((l) => !removed.has(l.key))
    check(
      levels.length && levels.length + removed.size === g.levels.length,
      'Проверьте список удаляемых уровней game.graph. Нельзя удалить последний уровень.',
    )
    const index = new Int32Array(g.n).fill(-1)
    let size = 0
    for (let i = 0; i < g.n; i++) if (!removed.has(g.names[i])) index[i] = size++
    check(size, 'В графе не останется вершин.')
    const vertices = new Uint8Array(size * 42),
      edges = new Uint8Array(g.edges.length),
      points = new Uint8Array(g.points.length)
    const src = view(g.vertices),
      dest = view(vertices),
      links = view(g.edges),
      out = view(edges)
    let e = 0,
      d = 0
    for (let i = 0; i < g.n; i++) {
      if (index[i] < 0) continue
      const p = i * 42,
        q = index[i] * 42
      vertices.set(g.vertices.subarray(p, p + 42), q)
      const start = src.getUint32(p + 32, true) - 42 * g.n,
        end = start + 6 * g.vertices[p + 40]
      check(
        start === end || (start >= 0 && start % 6 === 0 && end <= g.edges.length),
        'Повреждены связи графа',
      )
      dest.setUint32(q + 32, size * 42 + e, true)
      vertices[q + 40] = 0
      for (let at = start; at < end; at += 6) {
        const id = links.getUint16(at, true)
        check(id < g.n, 'Неизвестная вершина графа')
        if (index[id] < 0) continue
        edges.set(g.edges.subarray(at, at + 6), e)
        out.setUint16(e, index[id], true)
        e += 6
        vertices[q + 40]++
      }
      const offset = src.getUint32(p + 36, true) - 42 * g.n - g.edges.length,
        len = g.vertices[p + 41] * 20
      check(
        !len || (offset >= 0 && offset % 20 === 0 && offset + len <= g.points.length),
        'Повреждены точки графа',
      )
      dest.setUint32(q + 36, d, true)
      if (len) points.set(g.points.subarray(offset, offset + len), d)
      d += len
    }
    for (let q = 0; q < vertices.length; q += 42)
      dest.setUint32(q + 36, vertices.length + e + dest.getUint32(q + 36, true), true)
    const header = g.bytes.slice(0, 28),
      h = view(header)
    h.setUint16(1, size, true)
    h.setUint32(3, e / 6, true)
    h.setUint32(7, d / 20, true)
    header[27] = levels.length
    const graph = join([
      header,
      ...levels.map((l) => l.original),
      vertices,
      edges.subarray(0, e),
      points.subarray(0, d),
      g.tail.slice(0, levels.length * 4),
    ])
    return { graph, index, levels, size }
  }
  function remapTable(data, g, next, key) {
    const out = data.slice(),
      v = view(out)
    check(
      out.length >= 60 &&
        v.getUint32(8, true) === 8 &&
        60 + 6 * v.getUint32(12, true) === out.length &&
        out.subarray(36, 52).every((x, i) => x === g.bytes[11 + i]),
      'Несовместимый level.gct у ' + key,
    )
    v.setUint32(16, next.size, true)
    for (let p = 60; p < out.length; p += 6) {
      const id = v.getUint16(p, true)
      if (id === 65535) continue
      check(g.names[id] === key && next.index[id] >= 0, 'Неверная вершина level.gct у ' + key)
      v.setUint16(p, next.index[id], true)
    }
    return out
  }
  function remapSpawn(data, g, next, removed) {
    const parsed = parse(data, g.names),
      dest = view(data)
    const zones = []
    for (const [file, rows] of parsed.groups) {
      check(
        !removed.has(file.replace(/^(alife|way)_/, '').slice(0, -4)),
        'В спавне остались записи удаляемой локации',
      )
      for (const r of rows) {
        check(
          !r.opaque || next.index.every((n, i) => n < 0 || n === i),
          'Нельзя перенумеровать вершины неизвестного объекта ' + r.name,
        )
        for (const [key, f] of r.fields) {
          if (!/(^|:)game_vertex_id$|^(?:dest|upd:next|upd:prev)_game_vertex_id$/.test(key)) continue
          const old = Number(f.value)
          if (
            old === 65535 ||
            (!r.packet &&
              Number(r.fields.get(key.replace('game_vertex', 'level_vertex'))?.value) === 4294967295)
          )
            continue
          if (key.startsWith('upd:')) {
            if (old >= g.n) continue
            if (next.index[old] < 0) {
              dest.setUint16(f.pos, 65535, true)
              continue
            }
          }
          check(next.index[old] >= 0, 'Осталась ссылка на удалённую вершину у ' + r.name)
          dest.setUint16(f.pos, next.index[old], true)
        }
        const count = Number(r.fields.get('artefact_spawn_count')?.value)
        if (count) zones.push({ count, field: r.fields.get('artefact_position_offset') })
      }
    }
    const root = chunks(data)
    view(root.get(0)).setUint32(40, next.levels.length, true)
    if (root.has(2)) {
      const points = root.get(2),
        length = view(points).getUint32(0, true)
      check(points.length === 4 + length * 20, 'Нестандартная таблица аномалий')
      const kept = [new Uint8Array(4)]
      let n = 0
      for (const { field, count } of zones) {
        const start = Number(field.value)
        check(start + count <= length && n + count <= length, 'Некорректный диапазон точек аномалий')
        dest.setUint32(field.pos, n, true)
        kept.push(points.subarray(4 + start * 20, 4 + (start + count) * 20))
        n += count
      }
      view(kept[0]).setUint32(0, n, true)
      root.set(1, chunks(data).get(1))
      root.set(2, join(kept))
    }
    const result = pack(root),
      names = graphData(next.graph, result).names
    const checked = parse(result, names)
    check(checked.objects === parsed.objects && checked.paths === parsed.paths, 'Ошибка проверки all.spawn')
    return { result, names }
  }
  function stripConfig(text, list, keys) {
    return blocks(text)
      .map((block) => {
        const k = section(block)
        if (keys.has(k)) return ''
        if (k !== list) return block
        return block.replace(/[^\r\n]+(?:\r?\n|$)/g, (line) => {
          const name = line
            .replace(/^\s*;?\s*/, '')
            .split(/[=;]/)[0]
            .trim()
            .toLowerCase()
          return keys.has(name) ? '' : line
        })
      })
      .join('')
  }
  function incoming(project, level) {
    const ids = []
    for (const [file, rows] of project.groups) {
      if (!file.startsWith('alife_') || file === 'alife_' + level + '.ltx') continue
      for (const r of rows) {
        if (r.cls !== 'level_changer' || project.deleted.has(r.id)) continue
        const v = values(r)
        if (
          v.dest_level_name?.trim().toLowerCase() === level ||
          project.vertices?.[+v.dest_game_vertex_id] === level
        )
          ids.push(r.id)
      }
    }
    return ids
  }
  // Copy the tree before touching live data. Delete only the files that were
  // verified, so a concurrent new file makes removal fail instead of disappearing.
  async function copyFile(file, handle) {
    await file.stream().pipeTo(await handle.createWritable())
    const saved = await handle.getFile()
    check(saved.size === file.size, 'Неполная копия ' + file.name)
    const step = 4 * 1024 * 1024
    for (let i = 0; i < file.size; i += step) {
      const a = await bytes(file.slice(i, i + step)),
        b = await bytes(saved.slice(i, i + step))
      check(
        a.every((x, j) => x === b[j]),
        'Ошибка проверки ' + file.name,
      )
    }
    return saved
  }
  async function backup(dir, targets, stamp, progress) {
    const root = await dir.getDirectoryHandle('compass-backups', { create: true })
    const folder = await root.getDirectoryHandle(stamp, { create: true })
    const records = []
    async function visit(parent, copy, name, path, source) {
      if (source.kind === 'directory') {
        const dest = await copy.getDirectoryHandle(name, { create: true })
        for await (const [key, value] of source.entries())
          await visit(source, dest, key, path + '/' + key, value)
        records.push({ path, folder: true })
      } else {
        progress('Резервная копия · ' + path)
        const original = await source.getFile()
        const saved = await copyFile(original, await copy.getFileHandle(name, { create: true }))
        records.push({ path, saved, original })
      }
    }
    for (const path of targets) {
      const parts = path.split('/'),
        name = parts.pop()
      let parent = dir,
        copy = folder,
        source
      try {
        for (const p of parts) {
          parent = await child(parent, p, true)
          copy = await copy.getDirectoryHandle(parent.name, { create: true })
        }
        source = await child(parent, name, path.startsWith('levels/'))
      } catch (e) {
        if (e.name !== 'NotFoundError') throw e
        continue
      }
      await visit(parent, copy, source.name, [...parts, source.name].join('/'), source)
    }
    return async (undo) => {
      let completed = 0
      for (const r of records) {
        progress('Удаление · ' + r.path, completed++, records.length)
        const parts = r.path.split('/'),
          name = parts.pop()
        let parent = dir
        for (const p of parts) parent = await child(parent, p, true)
        if (!r.folder) {
          const current = await (await child(parent, name)).getFile()
          check(
            current.size === r.original.size && current.lastModified === r.original.lastModified,
            'Файл изменился: ' + r.path,
          )
        }
        await parent.removeEntry(name)
        undo.push(async () => {
          let target = dir
          for (const p of parts) target = await child(target, p, true)
          if (r.folder) await target.getDirectoryHandle(name, { create: true })
          else await copyFile(r.saved, await target.getFileHandle(name, { create: true }))
        })
      }
    }
  }
  async function save(dir, project, spawn, patch, sources, mapPatch, progress, links) {
    const removed = new Set(project.purgedLevels.keys()),
      before = new Map(),
      writes = new Map()
    const gp = 'game.graph',
      lp = 'config/game_levels.ltx',
      mp = 'config/game_maps_single.ltx'
    async function get(path) {
      const f = await existing(dir, path)
      check(f, 'Не найден ' + path)
      const raw = await bytes(f)
      before.set(path, raw)
      return raw
    }
    const g = graphData(await get(gp), project.bytes)
    check(
      g.names.length === project.vertices?.length && g.names.every((name, i) => name === project.vertices[i]),
      'Изменился game.graph. Откройте проект заново.',
    )
    const next = pruneGraph(g, removed)
    const { result, names } = remapSpawn(spawn, g, next, removed)
    const levelData = await get(lp),
      levelText = decodeConfig(levelData),
      sections = new Set()
    for (const [key, s] of ini(levelText).sections)
      if (removed.has(s.props.name?.toLowerCase())) sections.add(key)
    check(sections.size === removed.size, 'Не все удаляемые уровни найдены в game_levels.ltx')
    writes.set(lp, encodeLike(levelData, stripConfig(levelText, 'levels', sections)))
    const mapData = mapPatch?.expected || (await get(mp))
    before.set(mp, mapData)
    const text = stripConfig(mapPatch?.text ?? decodeConfig(mapData), 'level_maps_single', removed)
    const maps = ini(text)
    const updated = { text, layout: worldLayout(text), bytes: encodeLike(mapData, text) }
    writes.set(mp, updated.bytes)
    const targets = []
    for (const key of removed) {
      check(/^[a-z0-9_][\w.-]*$/.test(key), 'Некорректный каталог уровня')
      targets.push('levels/' + key)
      const texture = 'map/map_' + key
      const old = ini(decodeConfig(mapData)).sections.get(key)?.props
      if (
        old?.compass_label &&
        old.texture?.toLowerCase().replaceAll('\\', '/') === texture &&
        ![...maps.sections.values()].some(
          (s) => s.props.texture?.toLowerCase().replaceAll('\\', '/') === texture,
        )
      )
        targets.push('textures/' + texture + '.dds')
    }
    let rus
    try {
      rus = await child(await child(await child(dir, 'config', true), 'text', true), 'rus', true)
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e
    }
    if (rus)
      for await (const name of rus.keys()) {
        if (!/\.xml$/i.test(name)) continue
        const path = 'config/text/rus/' + name,
          raw = await bytes(await localFile(dir, path)),
          original = decodeConfig(raw)
        const cleaned = original.replace(
          /<!--[\s\S]*?-->|<string\s+id\s*=\s*["']([^"']+)["']\s*>[\s\S]*?<\/string\s*>/gi,
          (match, id) => (removed.has(id) ? '' : match),
        )
        if (cleaned !== original) {
          before.set(path, raw)
          writes.set(path, encodeLike(raw, cleaned))
        }
      }
    const shifted = new Set(g.names.filter((key, i) => next.index[i] >= 0 && next.index[i] !== i))
    for (const l of next.levels) {
      const path = 'levels/' + l.key + '/level.gct'
      const file = await existing(dir, path)
      if (!file && !shifted.has(l.key)) continue
      check(file, 'Для перенумерации нужен ' + path)
      const raw = await bytes(file),
        table = remapTable(raw, g, next, l.key)
      if (table.some((x, i) => x !== raw[i])) {
        before.set(path, raw)
        writes.set(path, table)
      }
    }
    for (const change of patch || []) {
      const key = Object.keys(spotPaths).find((k) => spotPaths[k] === change.path)
      if (sources[key].bytes) before.set(change.path, sources[key].bytes)
      writes.set(change.path, change.bytes)
    }
    writes.set(gp, next.graph)
    before.set('spawns/all.spawn', project.bytes)
    if (links?.size) await stageLocalLinks(dir, links, before, writes)
    if (project.camps?.size) await stageCamps(dir, project, before, writes, progress)
    if (project.logicFiles?.size) await stageLogicFiles(dir, project, before, writes)
    const compiled = project.aiEdits?.size
      ? await stageNavigation(dir, project, result, before, writes, progress)
      : result
    writes.set('spawns/all.spawn', compiled)
    const stamp = 'levels-' + Date.now()
    const finalize = await backup(dir, targets, stamp, progress)
    await LevelImport.commit(dir, { before, writes, finalize }, progress)
    return { bytes: compiled, names, mapPatch: updated, stamp }
  }
  return { pruneGraph, remapTable, remapSpawn, stripConfig, incoming, save, backup }
})()
