// X-Ray SoC v8. Keep base vertex IDs and graph GUID so existing level.gct files stay valid.
const LevelImport = (() => {
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.length)
  function join(parts) {
    const out = new Uint8Array(parts.reduce((n, b) => n + b.length, 0))
    let at = 0
    for (const b of parts) {
      out.set(b, at)
      at += b.length
    }
    return out
  }
  function graphData(bytes, spawn) {
    const data = view(bytes),
      names = graphLevels(bytes.slice().buffer, spawn)
    check(bytes[0] === 8, 'Нужен game.graph версии 8')
    let at = 28
    const string = () => {
      const end = bytes.indexOf(0, at)
      check(end >= at, 'Ошибка заголовка game.graph')
      const s = decodeConfig(bytes.subarray(at, end)).toLowerCase()
      at = end + 1
      return s
    }
    const levels = []
    for (let i = 0; i < bytes[27]; i++) {
      const start = at,
        key = string()
      check(
        /^[a-z0-9_][a-z0-9_.-]*$/.test(key) && !levels.some((l) => l.key === key),
        'Недопустимое имя локации ' + key,
      )
      const offset = [0, 4, 8].map((n) => data.getFloat32(at + n, true))
      at += 12
      const id = bytes[at++],
        headerEnd = at,
        section = string(),
        guid = bytes.slice(at, at + 16)
      at += 16
      levels.push({
        key,
        id,
        offset,
        section,
        guid,
        original: bytes.slice(start, at),
        head: bytes.slice(start, headerEnd),
      })
    }
    const n = names.length,
      e = data.getUint32(3, true),
      d = data.getUint32(7, true)
    const edge = at + n * 42,
      death = edge + 6 * e,
      end = death + d * 20
    check(end <= bytes.length, 'Повреждены связи game.graph')
    const tail = bytes.slice(end)
    check(
      !tail.length ||
        (tail.length === 4 * levels.length &&
          levels.every((_, i) => view(tail).getUint32(i * 4, true) === 4)),
      'Встроенные таблицы game.graph не поддерживаются',
    )
    return {
      bytes,
      n,
      e,
      d,
      names,
      levels,
      vertices: bytes.slice(at, edge),
      edges: bytes.slice(edge, death),
      points: bytes.slice(death, end),
      tail,
    }
  }
  function mergeGraphs(a, b, config) {
    check(a.n + b.n < 65535 && a.levels.length + b.levels.length <= 255, 'Превышен лимит графа')
    const ids = new Set(a.levels.map((l) => l.id)),
      sections = new Set([...config.sections.keys(), ...a.levels.map((l) => l.section)])
    for (const s of config.sections.values()) if (s.props.id !== undefined) ids.add(+s.props.id)
    const assigned = new Map(),
      headers = a.levels.map((l) => l.original)
    for (const l of b.levels) {
      let id = 1,
        section
      check(!a.levels.some((x) => x.key === l.key), 'Локация уже подключена: ' + l.key)
      while (ids.has(id)) id++
      check(id < 255, 'Нет свободного ID локации')
      ids.add(id)
      let num = id
      do {
        section = 'level' + String(num++).padStart(2, '0')
      } while (sections.has(section))
      sections.add(section)
      assigned.set(l.id, { ...l, id, section })
      const head = l.head.slice()
      head[head.length - 1] = id
      headers.push(head, NpcXml.encode(section + '\0', 'windows-1251'), l.guid)
    }
    const header = a.bytes.slice(0, 28),
      h = view(header)
    h.setUint16(1, a.n + b.n, true)
    h.setUint32(3, a.e + b.e, true)
    h.setUint32(7, a.d + b.d, true)
    header[27] += b.levels.length
    const vertices = [],
      edges = [],
      points = [],
      tails = []
    for (const source of [a, b]) {
      const incoming = source === b,
        v = source.vertices.slice(),
        links = source.edges.slice(),
        vv = view(v),
        ev = view(links)
      for (let i = 0; i < v.length; i += 42) {
        if (incoming) v[i + 24] = assigned.get(v[i + 24]).id
        for (const [pos, count, width, oldStart, newStart, limit] of [
          [32, v[i + 40], 6, source.n * 42, (a.n + b.n) * 42 + (incoming ? a.e * 6 : 0), source.e],
          [
            36,
            v[i + 41],
            20,
            source.n * 42 + source.e * 6,
            (a.n + b.n) * 42 + (a.e + b.e) * 6 + (incoming ? a.d * 20 : 0),
            source.d,
          ],
        ]) {
          const relative = vv.getUint32(i + pos, true) - oldStart
          check(
            !count || (relative >= 0 && relative % width === 0 && relative + count * width <= limit * width),
            'Нестандартные смещения game.graph',
          )
          vv.setUint32(i + pos, newStart + (relative >= 0 && relative <= limit * width ? relative : 0), true)
        }
      }
      for (let i = 0; i < links.length; i += 6) {
        const to = ev.getUint16(i, true)
        check(to < source.n, 'Некорректная связь game.graph')
        if (incoming) ev.setUint16(i, to + a.n, true)
      }
      vertices.push(v)
      edges.push(links)
      points.push(source.points)
      if (a.tail.length) tails.push(...source.levels.map(() => Uint8Array.of(4, 0, 0, 0)))
    }
    return { bytes: join([header, ...headers, ...vertices, ...edges, ...points, ...tails]), assigned }
  }
  function chunks(bytes) {
    const result = new Map(),
      v = view(bytes)
    for (let i = 0; i < bytes.length; ) {
      const key = v.getUint32(i, true),
        end = i + 8 + v.getUint32(i + 4, true)
      check(end <= bytes.length && !result.has(key))
      result.set(key, bytes.slice(i + 8, end))
      i = end
    }
    return result
  }
  function pack(ch) {
    const parts = []
    for (const [id, b] of ch) {
      const h = new Uint8Array(8)
      view(h).setUint32(0, id, true)
      view(h).setUint32(4, b.length, true)
      parts.push(h, b)
    }
    return join(parts)
  }
  function mergeSpawn(base, donor, a, b, merged) {
    const main = parse(base, a.names),
      extra = parse(donor, b.names),
      root = chunks(base),
      src = chunks(donor)
    check(
      !extra.table.hasEdges && !extra.groups.has('alife_unknown.ltx') && !extra.groups.has('way_unknown.ltx'),
      'Есть неизвестные привязки или связи ALife в дополнении',
    )
    const stories = new Set(),
      routes = new Set(),
      names = new Set(),
      rename = new Map()
    const records = (p) => [...p.groups.values()].flat().sort((x, y) => x.id - y.id)
    const story = (r) => Number(r.fields.get('story_id')?.value)
    for (const r of records(main)) {
      if (r.packet) {
        names.add(r.name)
        stories.add(story(r))
      } else routes.add(r.name)
    }
    for (const group of [root, src]) if (!group.has(2)) group.set(2, new Uint8Array(4))
    const points = view(root.get(2)).getUint32(0, true),
      more = view(src.get(2)).getUint32(0, true)
    check(
      root.get(2).length === 4 + points * 20 && src.get(2).length === 4 + more * 20,
      'Ошибка таблицы точек аномалий',
    )
    const combined = join([root.get(2), src.get(2).subarray(4)])
    view(combined).setUint32(0, points + more, true)
    root.set(2, combined)
    const rows = records(extra)
    const resources = []
    for (const r of rows)
      if (r.packet && r.cls !== 'actor') {
        for (const [k, f] of r.fields) if (/visual|custom_data|model/.test(k)) resources.push(String(f.value))
      }
    let skipped = 0
    for (const kind of [1, 3]) {
      const table = chunks(root.get(kind)),
        list = [table.get(1)]
      let id = kind === 1 ? main.objects : main.paths
      for (const r of rows) {
        if (Boolean(r.packet) !== (kind === 1)) continue
        if (r.cls === 'actor') {
          skipped++
          continue
        }
        const [start, end] = r.packet ? [r.packet.start, r.packet.end] : [r.range[0], r.range[3]]
        const block = donor.slice(start, end),
          v = view(block)
        v.setUint32(0, id, true)
        if (r.packet) {
          check(id < 65535, 'Превышен лимит объектов')
          const sid = story(r)
          if (sid !== 4294967295 && sid !== 65535) {
            check(!stories.has(sid), 'Конфликт story_id ' + sid + ' у ' + r.name)
            stories.add(sid)
          }
          for (const p of [r.packet.spawn, r.packet.vertex]) {
            check(v.getUint16(p - start, true) === r.id, 'Ошибка ID ' + r.name)
            v.setUint16(p - start, id, true)
          }
          if (names.has(r.name)) {
            let key = b.names[+r.fields.get('game_vertex_id').value] + '_' + r.name
            if (names.has(key)) key += '_' + id
            check(!names.has(key), 'Повтор имени ' + key)
            rename.set(id, key)
            names.add(key)
          } else names.add(r.name)
        } else {
          check(!routes.has(r.name), 'Повтор маршрута ' + r.name)
          routes.add(r.name)
        }
        for (const [key, f] of r.fields) {
          if (/(^|:)game_vertex_id$|^(?:dest|upd:next|upd:prev)_game_vertex_id$/.test(key)) {
            const old = Number(f.value)
            if (key.startsWith('upd:') && old >= b.n) continue
            if (
              old === 65535 ||
              (!r.packet &&
                Number(r.fields.get(key.replace('game_vertex', 'level_vertex'))?.value) === 4294967295)
            )
              continue
            check(old < b.n, 'Неизвестная вершина у ' + r.name)
            v.setUint16(f.pos - start, old + a.n, true)
          }
          if (key === 'artefact_position_offset' && Number(r.fields.get('artefact_spawn_count').value)) {
            check(
              Number(f.value) + Number(r.fields.get('artefact_spawn_count').value) <= more,
              'Ошибка точек аномалии',
            )
            v.setUint32(f.pos - start, points + Number(f.value), true)
          }
        }
        list.push(block)
        id++
      }
      table.set(1, join(list))
      view(table.get(0)).setUint32(0, id, true)
      root.set(kind, pack(table))
      if (kind === 1) view(root.get(0)).setUint32(36, id, true)
    }
    view(root.get(0)).setUint32(40, view(root.get(0)).getUint32(40, true) + b.levels.length, true)
    const bytes = pack(root),
      vertices = graphLevels(merged.buffer, bytes),
      out = parse(bytes, vertices),
      edits = new Map()
    for (const r of records(out))
      if (r.packet && rename.has(r.id))
        edits.set(
          r,
          renderSection(r).replace(/^name = .*$/m, () => 'name = ' + rename.get(r.id)),
        )
    const result = edits.size ? assemble(out, edits) : bytes
    check(result.length <= 32000000, 'Общий all.spawn превышает 32 МБ')
    const checked = parse(result, vertices)
    check(
      checked.objects === main.objects + extra.objects - skipped &&
        checked.paths === main.paths + extra.paths,
      'Ошибка проверки спавна',
    )
    return {
      bytes: result,
      resources,
      objects: extra.objects - skipped,
      paths: extra.paths,
      skipped,
      renamed: rename.size,
    }
  }
  function matchTable(ai, gct, l, source, base, spawn) {
    levelIndex(ai.buffer, gct.buffer, spawn, l.key, source.names)
    check(
      l.guid.every((x, i) => x === ai[40 + i]),
      l.key + ' · level.ai из другой версии локации',
    )
    const out = gct.slice(),
      v = view(out)
    out.set(base.bytes.subarray(11, 27), 36)
    v.setUint32(16, base.n + source.n, true)
    for (let p = 60; p < out.length; p += 6) {
      const old = v.getUint16(p, true)
      if (old === 65535) continue
      check(source.names[old] === l.key, l.key + ' · чужая вершина в level.gct')
      v.setUint16(p, base.n + old, true)
    }
    return out
  }
  function ini(text) {
    const cat = { sections: new Map() }
    readLtx(cat, text.replace(/^\uFEFF/, ''))
    return cat
  }
  function blocks(text) {
    return text.split(/(?=^[ \t]*\[[^\]\r\n]+\])/m)
  }
  function section(block) {
    return block
      .match(/^[ \t]*\[([^\]]+)\]/)?.[1]
      .trim()
      .toLowerCase()
  }
  // Preserve existing values and comments. Only append missing keys and complete new sections.
  function combine(text, additional) {
    const cat = ini(text),
      pending = new Map()
    let extra = ''
    for (const block of blocks(additional)) {
      const key = section(block)
      if (!key) continue
      const dest = cat.sections.get(key)
      if (!dest) {
        extra += '\r\n' + block.trim() + '\r\n'
        cat.sections.set(key, ini(block).sections.get(key))
        continue
      }
      for (const line of block.split(/\r?\n/).slice(1)) {
        const name = line.split(/[;=]/)[0].trim().toLowerCase()
        if (
          !name ||
          ['__proto__', 'constructor', 'prototype'].includes(name) ||
          name.startsWith('#') ||
          Object.hasOwn(dest.props, name)
        )
          continue
        pending.set(key, (pending.get(key) || '') + line + '\r\n')
        dest.props[name] = ''
      }
    }
    return (
      blocks(text)
        .map((b) => {
          const k = section(b),
            lines = pending.get(k)
          pending.delete(k)
          return lines ? b.trimEnd() + '\r\n' + lines : b
        })
        .join('') + extra
    )
  }
  function encodeLike(data, text) {
    let encoding = 'windows-1251'
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(data)
      if (data.some((x) => x >= 128)) encoding = 'utf-8'
    } catch {}
    return NpcXml.encode(
      (data[0] === 239 && data[1] === 187 && data[2] === 191 ? '\uFEFF' : '') + text,
      encoding,
    )
  }
  // OGSR translates MapName() through a loaded string table. Reuse the table
  // containing the stock level names so localization.ltx needs no new entries.
  function mapStrings(text) {
    const entries = new Map()
    for (const m of text.matchAll(
      /<!--[\s\S]*?-->|<string\s+id\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<\/string\s*>/gi,
    )) {
      if (!m[1]) continue
      const value = /<text\s*>([\s\S]*?)<\/text\s*>/i.exec(m[0])
      if (value) entries.set(m[1], { value: value[1], at: m.index + value.index + value[0].indexOf('>') + 1 })
    }
    return entries
  }
  function mapTranslation(text, key, label) {
    check(/^[\w.-]+$/.test(key) && label.trim(), 'Проверьте название локации')
    const entry = mapStrings(text).get(key)
    const safe = label.trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    if (entry) {
      if (entry.value.trim() !== key) return text
      return text.slice(0, entry.at) + safe + text.slice(entry.at + entry.value.length)
    }
    const end = text.toLowerCase().lastIndexOf('</string_table>')
    check(end >= 0, 'Не найден конец таблицы строк')
    return (
      text.slice(0, end) +
      '\t<string id="' +
      key +
      '"><text>' +
      safe +
      '</text></string>\r\n' +
      text.slice(end)
    )
  }
  async function stageNames(dir, labels, plan) {
    const prefix = 'config/text/rus/',
      paths = new Set(),
      tables = []
    try {
      const rus = await child(await child(await child(dir, 'config', true), 'text', true), 'rus', true)
      for await (const name of rus.keys()) if (/\.xml$/i.test(name)) paths.add(prefix + name.toLowerCase())
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e
    }
    for (const p of plan.writes.keys()) if (/^config\/text\/rus\/[^/]+\.xml$/.test(p)) paths.add(p)
    for (const path of paths) {
      const file = plan.writes.get(path) || (await existing(dir, path))
      const raw = file instanceof Uint8Array ? file : await bytes(file)
      const text = decodeConfig(raw),
        entries = mapStrings(text)
      const score = ['l01_escape', 'l02_garbage', 'l05_bar', 'l08_yantar'].filter((k) =>
        entries.has(k),
      ).length
      if (score || [...labels.keys()].some((k) => entries.has(k)))
        tables.push({ path, raw, text, entries, score })
    }
    tables.sort((a, b) => b.score - a.score)
    for (const [key, label] of labels) {
      if (key === label) continue
      const target = tables.find((t) => t.entries.has(key)) || tables.find((t) => t.score)
      if (!target) {
        plan.warnings.push(
          'Для ' + key + ' не найдена таблица названий в config/text/rus. Добавьте перевод вручную.',
        )
        continue
      }
      const { path, raw, text } = target
      const next = mapTranslation(text, key, label)
      if (next === text) {
        plan.warnings.push('В ' + path + ' уже есть перевод ' + key + '. Существующее название сохранено.')
        continue
      }
      if (!plan.writes.has(path)) plan.before.set(path, raw)
      plan.writes.set(path, encodeLike(raw, next))
      target.text = next
    }
  }
  function mapDDS(ai) {
    const { image } = walkablePlan(ai.buffer)
    const c = document.createElement('canvas')
    c.width = c.height = 512
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#242d27'
    ctx.fillRect(0, 0, 512, 512)
    ctx.drawImage(image, 0, 0, 512, 512)
    const out = new Uint8Array(128 + 512 * 512 * 4),
      v = view(out)
    for (const [p, n] of [
      [0, 0x20534444],
      [4, 124],
      [8, 0x100f],
      [12, 512],
      [16, 512],
      [20, 2048],
      [76, 32],
      [80, 65],
      [88, 32],
      [92, 0xff0000],
      [96, 65280],
      [100, 255],
      [104, 0xff000000],
      [108, 4096],
    ])
      v.setUint32(p, n, true)
    const pixels = ctx.getImageData(0, 0, 512, 512).data
    for (let p = 0; p < pixels.length; p += 4)
      out.set([pixels[p + 2], pixels[p + 1], pixels[p], 255], 128 + p)
    return out
  }
  const bytes = async (f) => new Uint8Array(await f.arrayBuffer())
  async function existing(dir, path) {
    try {
      return await localFile(dir, path)
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e
    }
  }
  function selectLevels(source, spawn, choices, warnings) {
    const removed = new Set(source.levels.map((l) => l.key).filter((k) => !choices.has(k)))
    check(choices.size && choices.size + removed.size === source.levels.length, 'Проверьте выбранные локации')
    if (!removed.size) return { spawn, graph: source }
    const next = LevelRemoval.pruneGraph(source, removed),
      p = parse(spawn, source.names)
    let skipped = 0
    for (const [file, rows] of p.groups) {
      const selected = choices.has(file.replace(/^(alife|way)_/, '').slice(0, -4))
      for (const r of rows) {
        if (!selected) (r.packet ? p.deleted : p.deletedRoutes).add(r.id)
        else if (r.cls === 'level_changer') {
          const v = Object.fromEntries([...r.fields].map(([k, f]) => [k, f.value]))
          if (
            (v.dest_level_name && !choices.has(v.dest_level_name.trim().toLowerCase())) ||
            removed.has(source.names[+v.dest_game_vertex_id])
          ) {
            p.deleted.add(r.id)
            skipped++
          }
        }
      }
    }
    if (skipped) warnings.push('Пропущено переходов за пределы выбранных локаций — ' + skipped)
    const { result } = LevelRemoval.remapSpawn(assemble(p, new Map()), source, next, removed)
    return { spawn: result, graph: graphData(next.graph, result), next }
  }
  function combinePackage({ source, donor, choices, base, a, lc }) {
    const warnings = []
    const subset = selectLevels(source, donor, choices, warnings)
    const graph = mergeGraphs(a, subset.graph, lc)
    const merged = mergeSpawn(base, subset.spawn, a, subset.graph, graph.bytes)
    return { warnings, subset, graph, merged }
  }
  async function combineAsync(input) {
    if (typeof Worker === 'undefined' || location.protocol === 'file:') return combinePackage(input)
    const worker = new Worker('level-worker.js')
    try {
      return await new Promise((resolve, reject) => {
        worker.onerror = (e) => reject(Error(e.message || 'Не удалось запустить проверку спавна'))
        worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data.result))
        worker.postMessage(input)
      })
    } finally {
      worker.terminate()
    }
  }
  async function prepare(dir, files, original, choices, progress) {
    const writes = new Map(),
      warnings = [],
      before = new Map()
    async function required(path, base = false) {
      const file = base ? await existing(dir, path) : files.get(path)
      check(file, (base ? 'В основном проекте' : 'В дополнении') + ' отсутствует ' + path)
      const data = await bytes(file)
      if (base) before.set(path, data)
      return data
    }
    const sp = 'spawns/all.spawn',
      gp = 'game.graph',
      lp = 'config/game_levels.ltx',
      mp = 'config/game_maps_single.ltx'
    const base = await required(sp, true)
    let donor = await required(sp)
    check(
      base.length === original.length && base.every((v, i) => v === original[i]),
      'Основной all.spawn изменён. Откройте его заново.',
    )
    check(donor.length <= 32000000, 'Слишком большой all.spawn в дополнении')
    const a = graphData(await required(gp, true), base),
      source = graphData(await required(gp), donor)
    const lt = decodeConfig(await required(lp, true)),
      mt = decodeConfig(await required(mp, true)),
      sourceMap = decodeConfig(await required(mp))
    const incoming = ini(decodeConfig(await required(lp))),
      maps = ini(sourceMap)
    const lc = ini(lt),
      mc = ini(mt)
    check(
      lc.sections.has('levels') && mc.sections.has('level_maps_single'),
      'Нет списков уровней в основной gamedata',
    )
    const global = worldLayout(mt).bounds,
      width = global[2] - global[0],
      height = global[3] - global[1]
    const {
      subset,
      graph,
      merged,
      warnings: skipped,
    } = await combineAsync({ source, donor, choices, base, a, lc })
    warnings.push(...skipped)
    donor = subset.spawn
    const b = subset.graph
    const reloaded = graphData(graph.bytes, merged.bytes)
    check(
      reloaded.names.every((key, i) => key === (i < a.n ? a.names[i] : b.names[i - a.n])),
      'Не совпадают уровни после сборки графа',
    )
    let levelsText = lt,
      mapsText = mt,
      index = 0
    const included = new Set()
    for (const l of graph.assigned.values()) {
      const key = l.key,
        folder = 'levels/' + key + '/',
        opt = choices.get(key)
      included.add(key)
      progress('Проверка ' + key)
      check(b.names.includes(key), 'Нет вершин game.graph для ' + key)
      const src = [...incoming.sections.values()].find((s) => s.props.name?.toLowerCase() === key)
      const map = maps.sections.get(key)?.props
      check(src && map && opt, 'Нет конфигурации или папки levels/' + key)
      check(
        src.props.id !== undefined && Number(src.props.id) === b.levels.find((x) => x.key === key).id,
        'ID в game_levels.ltx не совпадает с game.graph для ' + key,
      )
      check(!lc.sections.has(l.section), 'Секция уже занята: ' + l.section)
      check(
        !mc.sections.has(key) && ![...lc.sections.values()].some((s) => s.props.name?.toLowerCase() === key),
        'Локация уже есть в конфигах: ' + key,
      )
      try {
        await child(await child(dir, 'levels', true), key, true)
        throw Error('Папка уже существует: ' + folder)
      } catch (e) {
        if (e.name !== 'NotFoundError') throw e
      }
      for (const file of ['level', 'level.geom', 'level.cform', 'level.ai', 'level.gct'])
        check(files.get(folder + file)?.size, 'Отсутствует ' + folder + file)
      const ai = await required(folder + 'level.ai'),
        rawTable = await required(folder + 'level.gct'),
        gct = subset.next ? LevelRemoval.remapTable(rawTable, source, subset.next, key) : rawTable
      const table = matchTable(ai, gct, l, b, a, donor)
      for (let i = 0; i < b.n; i++)
        if (b.names[i] === key) {
          const node = view(b.vertices).getUint32(i * 42 + 24, true) >>> 8
          check(node < view(ai).getUint32(4, true), 'Вершина game.graph за пределами level.ai · ' + key)
        }
      levelIndex(ai.buffer, table.buffer, merged.bytes, key, a.names.concat(b.names))
      writes.set(folder + 'level.gct', table)
      const label = opt.label.trim()
      check(label && !/[;"\[\]\r\n]/.test(label), 'Проверьте название ' + key)
      const block = (name, props) =>
        '[' +
        name +
        ']\r\n' +
        Object.entries(props)
          .map(([k, v]) => k + ' = ' + v)
          .join('\r\n') +
        '\r\n'
      levelsText = combine(
        levelsText,
        '[levels]\r\n' +
          l.section +
          '\r\n' +
          block(l.section, {
            ...src.props,
            name: key,
            caption: '"' + label + '"',
            offset: l.offset.join(', '),
            id: l.id,
          }),
      )
      const coords = (s) =>
        s
          ?.trim()
          .split(/[,\s]+/)
          .map(Number)
      let rect = coords(map.bound_rect),
        region = coords(map.global_rect)
      if (!validTerrain(rect)) {
        rect = [16, 24, 28, 36].map((p) => view(ai).getFloat32(p, true))
        check(validTerrain(rect), 'Не удалось определить границы ' + key)
        warnings.push(key + ' · границы взяты из level.ai')
      }
      if (
        !validTerrain(region) ||
        region[0] < global[0] ||
        region[1] < global[1] ||
        region[2] > global[2] ||
        region[3] > global[3]
      ) {
        const w = width * 0.18,
          h = Math.min(height * 0.22, (w * (rect[3] - rect[1])) / (rect[2] - rect[0]))
        const x = global[0] + width * (0.03 + 0.2 * (index % 4)),
          y = global[1] + height * (0.03 + 0.24 * (Math.floor(index / 4) % 4))
        region = [x, y, x + w, y + h].map(Math.round)
        warnings.push(key + ' · уточните положение на глобальной карте')
      }
      index++
      const texture = 'map/map_' + key,
        target = 'textures/' + texture + '.dds'
      check(!(await existing(dir, target)), 'Занят путь ' + target)
      if (opt.texture) {
        const file = files.get(opt.texture)
        check(
          file && view(await bytes(file.slice(0, 128))).getUint32(0, true) === 0x20534444,
          'Проверьте DDS ' + key,
        )
        writes.set(target, file)
      } else {
        writes.set(target, mapDDS(ai))
        warnings.push(key + ' · создана схематическая карта по AI-сетке')
      }
      mapsText = combine(
        mapsText,
        '[level_maps_single]\r\n' +
          key +
          '\r\n' +
          block(key, {
            ...map,
            texture: texture.replace('/', '\\'),
            bound_rect: rect.join(', '),
            global_rect: region.join(', '),
            compass_label: label,
          }),
      )
    }
    const related = new Set(
      [...included].flatMap((k) => Object.values(maps.sections.get(k).props).map((v) => v.toLowerCase())),
    )
    const support = blocks(sourceMap).filter(
      (block) => related.has(section(block)) && !maps.sections.get(section(block))?.props.global_rect,
    )
    if (support.length) mapsText = combine(mapsText, support.join('\r\n'))
    worldLayout(mapsText)
    const kept = []
    await LevelResources.collect({
      dir,
      files,
      included,
      writes,
      before,
      kept,
      warnings,
      progress,
      resources: merged.resources,
      support,
    })
    const labels = new Map([...included].map((key) => [key, choices.get(key).label.trim()]))
    await stageNames(dir, labels, { writes, before, warnings })
    writes.set(lp, encodeLike(before.get(lp), levelsText))
    writes.set(mp, encodeLike(before.get(mp), mapsText))
    writes.set(gp, graph.bytes)
    writes.set(sp, merged.bytes)
    return { writes, before, warnings, kept, merged, keys: [...included] }
  }
  async function commit(dir, plan, progress) {
    const undo = [],
      created = [],
      stamp = '.compass-' + Date.now() + '.bak'
    async function destination(path) {
      const parts = path.split('/'),
        name = parts.pop()
      let parent = dir
      for (const part of parts) {
        try {
          parent = await child(parent, part, true)
        } catch (e) {
          if (e.name !== 'NotFoundError') throw e
          const holder = parent
          parent = await parent.getDirectoryHandle(part, { create: true })
          created.push(() => holder.removeEntry(part))
        }
      }
      return { parent, name }
    }
    const conflict = 'Файлы изменились после проверки. Повторите импорт.'
    let i = 0
    const total = plan.writes.size + plan.before.size
    try {
      for (const [path, raw] of plan.before) {
        progress('Резервная копия · ' + path, i, total)
        const { parent, name } = await destination(path)
        await verify(await child(parent, name), raw, conflict)
        await writeChecked(await parent.getFileHandle(name + stamp, { create: true }), raw)
        i++
      }
      for (const [path, data] of plan.writes) {
        progress('Запись · ' + path, i, total)
        const { parent, name } = await destination(path),
          old = plan.before.get(path)
        let handle
        if (old) {
          handle = await child(parent, name)
          await verify(handle, old, conflict)
          undo.push(() => writeChecked(handle, old))
        } else {
          check(!(await existing(parent, name)), conflict + ' ' + path)
          handle = await parent.getFileHandle(name, { create: true })
          undo.push(() => parent.removeEntry(name))
        }
        if (data instanceof Uint8Array) await writeChecked(handle, data)
        else {
          const writer = await handle.createWritable()
          try {
            await data.stream().pipeTo(writer)
          } catch (e) {
            await writer.abort().catch(() => {})
            throw e
          }
          check((await handle.getFile()).size === data.size, 'Ошибка записи ' + path)
        }
        progress('Записано · ' + path, ++i, total)
      }
      await plan.finalize?.(undo)
    } catch (e) {
      progress('Откат изменений…')
      let failed = false
      for (const restore of [...undo.reverse(), ...created.reverse()])
        try {
          await restore()
        } catch {
          failed = true
        }
      throw Error(e.message + (failed ? ' Откат неполный. Проверьте копии ' + stamp : ' Изменения отменены.'))
    }
    return stamp
  }
  return {
    selectLevels,
    graphData,
    join,
    chunks,
    pack,
    encodeLike,
    existing,
    ini,
    blocks,
    section,
    combinePackage,
    mergeGraphs,
    mergeSpawn,
    matchTable,
    combine,
    prepare,
    commit,
    bytes,
    mapTranslation,
    stageNames,
  }
})()

;(() => {
  if (typeof document === 'undefined') return
  const dialog = $('importDialog'),
    picker = $('importFolder'),
    note = $('importNote'),
    fields = $('importFields'),
    apply = $('importApply')
  let files,
    options,
    plan,
    busy = false
  const progress = (s, n, total) => {
    note.textContent = s
    const bar = $('importProgress')
    bar.hidden = !total
    if (total) {
      bar.max = total
      bar.value = n
    }
  }
  const blocked = $('importBlocked'),
    preview = $('importPreview'),
    controls = $('importControls')
  let previewId = 0
  let repairKey
  function resetCards() {
    previewId++
    fields.replaceChildren()
    blocked.open = false
    blocked.lastElementChild.replaceChildren()
    controls.replaceChildren()
    preview.replaceChildren()
  }
  async function showCard(o) {
    const id = ++previewId
    for (const item of options.values()) item.row.classList.toggle('current', item === o)
    if (!controls.contains(o.details)) controls.replaceChildren(o.details)
    const path = o.texture.value
    preview.textContent = 'Загрузка карты…'
    try {
      const source = files
      if (path) await source.load?.([path])
      if (id !== previewId) return
      const buffer = await source.get(path || 'levels/' + o.key + '/level.ai').arrayBuffer()
      if (id !== previewId) return
      const image = path ? dds(buffer, true, 512) : walkablePlan(buffer).image
      preview.replaceChildren(image)
      const caption = document.createElement('span')
      caption.textContent = path ? 'Карта КПК' : 'Схема по AI-сетке'
      preview.append(caption)
    } catch {
      if (id === previewId) preview.textContent = 'Предпросмотр недоступен'
    }
  }
  function sync() {
    let count = 0
    for (const o of options.values()) {
      o.row.classList.toggle('chosen', o.box.checked)
      o.box.disabled = !!o.reason
      if (!o.reason) {
        o.label.disabled = o.texture.disabled = !o.box.checked
        o.title.textContent = o.label.value.trim() || o.key
        o.title.nextElementSibling.textContent =
          o.title.textContent === o.key ? (o.box.checked ? 'К подключению' : 'Выбрать локацию') : o.key
      }
      if (o.box.checked && !o.reason) count++
    }
    $('importWorkspace').hidden = !options.size
    const unavailable = blocked.lastElementChild.childElementCount
    blocked.hidden = !unavailable
    blocked.firstElementChild.textContent = 'Недоступные локации · ' + unavailable
    $('importSettings').hidden = options.size === unavailable
    $('importWorkspace').classList.toggle('single', options.size - unavailable === 1)
    $('importAll').disabled = count === options.size - unavailable
    $('importNone').disabled = !count
    apply.disabled = repairKey ? !files?.size : !count
    $('importCount').textContent = 'Выбрано ' + count + ' из ' + (options.size - unavailable)
  }
  for (const id of ['importAll', 'importNone'])
    $(id).onclick = () => {
      for (const o of options.values()) o.box.checked = !o.reason && id === 'importAll'
      fields.oninput()
    }
  function clear() {
    plan = null
    $('importDetails').open = false
    $('importDetails').hidden = true
    $('importPaths').textContent = ''
    apply.textContent = 'Проверить пакет'
    sync()
  }
  function clean() {
    check(
      local && directory,
      'Для записи подключите основную папку gamedata через выбор каталога в Chrome или Edge.',
    )
    check(
      !compiling && !worldEditor.writing() && ![...gamedata.editors].some((e) => e.dirty?.() || e.busy?.()),
      'Сначала сохраните изменения в редакторах.',
    )
  }
$('repairTerrain').onclick = () => {
  const key = worldEditor.selectedLevel()
  if (key) openImport(key)
}
$('importLevel').onclick = () => openImport()

function openImport(key) {
  repairKey = key
  $('importTitle').textContent = key
    ? 'Текстуры · ' + key
    : 'Подключить локацию'
    files = null
    picker.value = ''
    $('addonName').textContent = ''
    $('pickAddon').hidden = !supported
    $('addonFallback').hidden = supported
    resetCards()
    options = new Map()
    clear()
    progress(
     key
  ? 'Выберите исходную gamedata этой локации. Сначала редактор покажет список изменений. Объекты и переходы сохранятся.'
  : 'Выберите gamedata дополнения с config, levels, spawns/all.spawn и game.graph. Отметьте нужные локации.',
    )
    dialog.showModal()
  }
  window.addEventListener('beforeunload', (event) => {
    if (busy && plan) {
      event.preventDefault()
      event.returnValue = true
    }
  })
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  dialog.onclose = () => {
    files = options = plan = null
    picker.value = ''
    resetCards()
  }
  $('importClose').onclick = () => dialog.close()
  $('pickAddon').onclick = async () => {
    try {
      const root = await window.showDirectoryPicker({ id: 'compass-addon', mode: 'read' })
      if (dialog.open) await readFolder(root)
    } catch (e) {
      if (e.name !== 'AbortError') progress(e.message)
    }
  }
  picker.onchange = () => readFolder()
  async function readFolder(root) {
    $('pickAddon').disabled = true
    $('addonName').textContent = root?.name || ''
    busy = true
    picker.disabled = true
    $('importClose').disabled = true
    progress('Поиск локаций…')
    options = new Map()
    files = new Map()
    resetCards()
    clear()
    try {
     if (root) files = await LevelResources.openFolder(root, repairKey)
      else
        for (const file of picker.files) {
          const path = file.webkitRelativePath.split('/').slice(1).join('/').toLowerCase()
          check(
            path.split('/').every((k) => k && k !== '.' && k !== '..' && !k.includes('\\')) &&
              !files.has(path),
            'Недопустимый или повторный путь ' + path,
          )
          files.set(path, file)
        }
      if (repairKey) {
  sync()
  progress('Нажмите «Проверить пакет», чтобы сравнить материалы.')
  return
}
      const rows = await LevelResources.inspect(directory, files, project)
      const textures = files.maps || [...files.keys()].filter((p) => /^textures\/map\/.*\.dds$/.test(p))
      const single = rows.filter((r) => !r.reason).length === 1
      for (const { key, reason, caption, map } of rows) {
        const row = document.createElement('fieldset'),
          title = document.createElement('strong'),
          box = document.createElement('input'),
          details = document.createElement('div'),
          label = document.createElement('input'),
          texture = document.createElement('select')
        box.type = 'checkbox'
        box.checked = single && !reason
        box.setAttribute('aria-label', 'Подключить ' + key)
        const o = { key, row, label, texture, box, details, reason, title }
        options.set(key, o)
        if (reason) {
          title.textContent = key
          row.append(box, title, reason)
          blocked.lastElementChild.append(row)
          continue
        }
        const card = document.createElement('button'),
          code = document.createElement('small')
        code.textContent = key
        card.append(title, code)
        card.onclick = () => {
          if (!box.checked) {
            box.checked = true
            fields.oninput()
          }
          showCard(o)
        }
        box.onchange = () => showCard(o)
        row.append(card, box)
        fields.append(row)
        label.value = caption || (key === 'l18_swamp' ? 'Болота' : key)
        label.setAttribute('aria-label', 'Название ' + key)
        texture.setAttribute('aria-label', 'Карта ' + key)
        texture.add(new Option('Схема по AI-сетке', ''))
        for (const t of textures) texture.add(new Option(t.slice(13), t))
        const match = textures.find((t) =>
          [key, key.replace(/^l\d+u?_/, '')].some(
            (k) => t === 'textures/map/map_' + k + '.dds' || t === 'textures/map/' + k + '.dds',
          ),
        )
        if (match || textures.includes(map)) texture.value = match || map
        for (const [name, input] of [
          ['Название в редакторе и КПК', label],
          ['Карта локации', texture],
        ]) {
          const field = document.createElement('label')
          field.append(name, input)
          details.append(field)
        }
        texture.onchange = () => showCard(o)
      }
      check(options.size, 'Нет папок levels/<локация>/')
      if (single) {
        $('importSettings').append(preview)
        fields.after(controls)
      } else $('importSettings').append(preview, controls)
      const first = [...options.values()].find((o) => !o.reason)
      if (first) showCard(first)
      else blocked.open = true
      progress(
        !first
          ? 'Нет доступных локаций. Разверните раздел с причинами.'
          : single
            ? 'Проверьте название и карту перед записью.'
            : 'Нажмите на карточку, чтобы выбрать и настроить локацию.',
      )
      clear()
    } catch (e) {
      progress(e.message)
    } finally {
      busy = false
      $('pickAddon').disabled = false
      picker.disabled = false
      $('importClose').disabled = false
    }
  }
  fields.oninput = () => {
    clear()
    progress(
      apply.disabled
        ? 'Отметьте одну или несколько доступных локаций.'
        : 'Проверьте выбранные локации перед записью.',
    )
  }
  controls.oninput = fields.oninput
  apply.onclick = async () => {
   if (busy || (repairKey ? !files?.size : !options?.size)) return
    busy = true
    const target = directory
    for (const el of dialog.querySelectorAll('button,input,select')) el.disabled = true
    try {
      clean()
if (!plan) {
  if (repairKey) {
    plan = await LevelResources.repair(target, files, repairKey, progress)
    if (!plan.writes.size) {
      progress(['Нет изменений для записи.', ...plan.warnings].join('\n'))
      plan = null
      return
    }
    progress(
      [
        'Будет записано файлов — ' + plan.writes.size + '. Объекты и переходы сохранятся.',
        ...plan.warnings,
      ].join('\n'),
    )
  } else {
    progress('Поиск файлов выбранных уровней…')
        const choices = new Map(
          [...options]
            .filter(([, o]) => o.box.checked && !o.reason)
            .map(([k, o]) => [k, { label: o.label.value, texture: o.texture.value }]),
        )
        const selected = files.selected ? await files.selected(choices, progress) : files
        progress('Проверка графа и спавна…')
        plan = await LevelImport.prepare(target, selected, project.bytes, choices, progress)
        const m = plan.merged
        progress(
          [
            'Объектов +' +
              m.objects +
              ' · маршрутов +' +
              m.paths +
              ' · пропущено игроков ' +
              m.skipped +
              ' · переименовано ' +
              m.renamed,
            'Будет записано файлов — ' +
              plan.writes.size +
              ', из них с резервными копиями — ' +
              plan.before.size +
              '. Совпадающие ресурсы сохранены из основной игры — ' +
              plan.kept.length +
              '.',
            'Существующие значения LTX сохраняются. Новые секции и ключи добавляются. Переходы между картами нужно настроить отдельно.',
            ...plan.warnings,
          ].join('\n'),
        )
       }
$('importDetails').hidden = false
        $('importPaths').textContent = [
          ...[...plan.writes.keys()].map(
            (path) => (plan.before.has(path) ? 'Обновить · ' : 'Добавить · ') + path,
          ),
         ...(plan.kept || []).map((path) => 'Оставить основной · ' + path),
        ].join('\n')
        apply.textContent = repairKey
  ? 'Записать материалы'
  : 'Подключить и записать в gamedata'
        return
      }
      await allow(target, 'readwrite')
const key = plan.keys?.[0],
  names = plan.keys?.join(', ')
      const stamp = await LevelImport.commit(target, plan, progress)
dialog.close()
if (repairKey) {
  await compassPrompt(
    'Материалы записаны. Перезапустите игру и обновите вкладку редактора.',
    null,
  )
  return
}
await openSpawn()
      if (project) {
        $('location').value = key
        if (!$('location').value) $('location').selectedIndex = 0
        showTab('alife')
        $('worldMode').click()
        $('resume').textContent = 'Подключено · ' + names + ' · резервные копии ' + stamp
      }
    } catch (e) {
      clear()
      progress(e.message)
    } finally {
      busy = false
      for (const el of dialog.querySelectorAll('button,input,select')) el.disabled = false
      if (options) sync()
    }
  }
})()
