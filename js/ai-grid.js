// X-Ray SoC v8, NodeCompressedSOC. Four 23-bit links share bytes with each other and lighting.
function aiNodes(buffer) {
  const v = new DataView(buffer),
    u = (p) => v.getUint32(p, true),
    f = (p) => v.getFloat32(p, true)
  const n = u(4),
    size = f(8),
    height = f(12),
    x0 = f(16),
    y0 = f(20),
    z0 = f(24)
  const stride = Math.floor((f(36) - z0) / size + 1.501),
    columns = Math.floor((f(28) - x0) / size + 1.501)
  const step = u(0) === 10 ? 23 : 21
  const none = 0x7fffff
  check(
    [8,10].includes(u(0)) &&
      n > 0 &&
      n < none &&
      size > 0 &&
      height > 0 &&
      stride > 1 &&
      columns > 0 &&
      56 + n * step === buffer.byteLength,
    'Нужна сетка level.ai версии 8 или 10',
  )
  const edits = [],
    byKey = new Map()
  const key = (i) => (i < n ? u(51 + (i + 1) * step) & 0xffffff : edits[i - n].key)
  const y = (i) => (i < n ? y0 + (v.getUint16(54 + (i + 1) * step, true) * height) / 65535 : edits[i - n].y)
  const link = (i, j) =>
    i < n ? (u(56 + i * step + ((23 * j) >> 3)) >>> (23 * j) % 8) & none : edits[i - n].links[j]
  function first(k) {
    let a = 0,
      b = n
    while (a < b) {
      const m = (a + b) >>> 1
      if (key(m) < k) a = m + 1
      else b = m
    }
    return a
  }
  function near(k, h) {
    let best,
      dy = Infinity
    for (let i = first(k); i < n && key(i) === k; i++) {
      const d = Math.abs(y(i) - h)
      if (d < dy) {
        dy = d
        best = i
      }
    }
    const extra = byKey.get(k)
    return extra !== undefined && Math.abs(y(extra) - h) < dy ? extra : best
  }
  const offsets = [-stride, 1, stride, -1]
  // Determine the slot convention from existing horizontal links.
  const signs = new Map()
  for (let i = 0; i < n && signs.size < 4 && i < 10000; i++)
    for (let j = 0; j < 4; j++) {
      const to = link(i, j)
      if (to >= n) continue
      const delta = key(to) - key(i)
      if (offsets.includes(delta)) signs.set(j, delta)
    }
  for (const [j, delta] of signs) {
    offsets[j] = delta
    offsets[(j + 2) % 4] = -delta
  }
  function add(k, h, normal, clear) {
    if (
      k < 0 ||
      k >= stride * columns ||
      k > 0xffffff ||
      h < y0 ||
      h > y0 + height ||
      byKey.has(k) ||
      !Number.isFinite(h)
    )
      return false
    const old = near(k, h)
    if (old !== undefined && Math.abs(y(old) - h) < 1.7) return false
    const links = offsets.map((d, j) => {
      if (Math.abs(d) === 1 && Math.floor((k + d) / stride) !== Math.floor(k / stride)) return none
      const t = near(k + d, h)
      if (
        t === undefined ||
        Math.abs(y(t) - h) > Math.min(0.48, size * 0.7) ||
        link(t, (j + 2) % 4) !== none ||
        !clear(t)
      )
        return none
      return t
    })
    const parent = links.find((t) => t !== none)
    if (parent === undefined) return false
    check(
      new Set(offsets).size === 4 && n + edits.length < none,
      'Нестандартные связи или превышен лимит сетки',
    )
    const id = n + edits.length
    const scale = 126 / (Math.abs(normal.x) + Math.abs(normal.y) + Math.abs(normal.z))
    let a = Math.floor(Math.abs(normal.x) * scale),
      b = Math.floor(Math.abs(normal.y) * scale)
    if (a >= 64) {
      a = 127 - a
      b = 127 - b
    }
    const sign = normal.y < 0 ? -1 : 1
    const plane = (normal.x * sign < 0 ? 0x8000 : 0) | (normal.z * sign > 0 ? 0x2000 : 0) | (a << 7) | b
    edits.push({ key: k, y: h, plane, links, parent })
    byKey.set(k, id)
    return true
  }
  function restore(rows) {
    for (const e of rows) {
      check(
        e.key >= 0 &&
          e.key < stride * columns &&
          e.key <= 0xffffff &&
          e.links.length === 4 &&
          e.parent < n + edits.length &&
          e.parent >= 0 &&
          Number.isFinite(e.y) &&
          e.y >= y0 &&
          e.y <= y0 + height,
        'Ошибка черновика AI-сетки',
      )
      for (const id of e.links)
        check(
          id === none || (Number.isInteger(id) && id >= 0 && id < n + edits.length),
          'Неизвестная связь сетки',
        )
      byKey.set(e.key, n + edits.length)
      edits.push(e)
    }
  }
  function undo(length) {
    while (edits.length > length) byKey.delete(edits.pop().key)
  }
  function compile(table, options = {}) {
    const count = n + edits.length,
      order = new Uint32Array(count),
      remap = new Uint32Array(count)
    const extra = edits.map((_, i) => n + i).sort((a, b) => key(a) - key(b))
    let a = 0,
      b = 0
    for (let i = 0; i < count; i++) {
      const id = a < n && (b === extra.length || key(a) <= key(extra[b])) ? a++ : extra[b++]
      order[i] = id
      remap[id] = i
      check(!i || key(order[i - 1]) <= key(id), 'Нарушен порядок узлов AI')
    }
    check(table.byteLength === 60 + 6 * n, 'Не совпадает размер level.gct')
    const ai = new Uint8Array(56 + 21 * count),
      gct = new Uint8Array(60 + 6 * count),
      src = new Uint8Array(buffer)
    const out = new DataView(ai.buffer),
      g = new DataView(gct.buffer)
    ai.set(src.subarray(0, 56))
    out.setUint32(4, count, true)
    gct.set(new Uint8Array(table, 0, 60))
    g.setUint32(12, count, true)
    g.setUint32(56, count * 6, true)
    const cells = new Uint8Array(table)
    function write(id, j, t) {
      const p = 56 + remap[id] * 21 + ((23 * j) >> 3),
        shift = (23 * j) % 8
      check(t === none || t < count, 'Повреждённая связь AI')
      out.setUint32(
        p,
        (out.getUint32(p, true) & ~(none << shift)) | ((t === none ? none : remap[t]) << shift),
        true,
      )
    }
    for (let i = 0; i < count; i++) {
      const id = order[i],
        p = 56 + 21 * i
      if (id < n) {
        ai.set(src.subarray(56 + 21 * id, 77 + 21 * id), p)
        gct.set(cells.subarray(60 + 6 * id, 66 + 6 * id), 60 + i * 6)
      }
      for (let j = 0; j < 4; j++) write(id, j, link(id, j))
    }
    for (let i = 0; i < edits.length; i++) {
      const e = edits[i],
        id = n + i,
        p = 56 + 21 * remap[id],
        parent = 56 + 21 * remap[e.parent]
      ai[p + 11] |= ai[parent + 11] & 240
      ai.set(ai.subarray(parent + 12, parent + 14), p + 12)
      out.setUint16(p + 14, e.plane, true)
      out.setUint32(p + 16, e.key, true)
      out.setUint16(p + 19, Math.round(((e.y - y0) * 65535) / height), true)
      for (let j = 0; j < 4; j++) {
        const t = e.links[j]
        if (t !== none) write(t, (j + 2) % 4, id)
      }
    }
    const result = trimGrid({ ai, gct, remap }, options.deleted)
    const anchors = new Map()
    if (options.graph) {
      const graph = options.graph,
        v = new DataView(graph.vertices.buffer, graph.vertices.byteOffset)
      for (let i = 0; i < graph.n; i++)
        if (graph.names[i] === options.level) {
          const node = v.getUint32(42 * i + 24, true) >>> 8
          if (node < n) anchors.set(result.remap[node], i)
        }
    }
    bindGridEdits(result, n, options.level, options.graph?.names, anchors)
    return result
  }
  return {
    link,
    offsets,
    n,
    size,
    x0,
    z0,
    stride,
    columns,
    first,
    key,
    y,
    edits,
    add,
    restore,
    undo,
    compile,
  }
}

// Compute cross-table assignments after all links (including reverse links) and
// deletions are final. Walk only through connected nodes, never across a wall.
function bindGridEdits(result, firstNew, level, names, anchors = new Map()) {
  const grid = aiNodes(result.ai.buffer),
    table = new DataView(result.gct.buffer)
  const fresh = new Set(result.remap.subarray(firstNew))
  fresh.delete(0xffffffff)
  const pending = [...fresh],
    incoming = new Map(),
    best = new Map(),
    queue = []
  function offer(id, vertex, distance) {
    if (distance >= (best.get(id)?.distance ?? Infinity)) return
    best.set(id, { vertex, distance })
    queue.push(id)
  }
  const seen = new Set(pending)
  for (let i = 0; i < pending.length; i++) {
    const id = pending[i]
    if (anchors.has(id)) offer(id, anchors.get(id), 0)
    for (let j = 0; j < 4; j++) {
      const next = grid.link(id, j)
      if (next >= grid.n) continue
      const cost = Math.hypot(grid.size, grid.y(id) - grid.y(next))
      if (!fresh.has(next)) {
        const at = 60 + 6 * next,
          vertex = table.getUint16(at, true),
          distance = table.getFloat32(at + 2, true)
        if (
          vertex !== 65535 &&
          (!names || names[vertex] === level) &&
          Number.isFinite(distance) &&
          distance >= 0 &&
          distance < 1e8
        ) {
          offer(id, vertex, distance + cost)
          continue
        }
      }
      if (!seen.has(next)) {
        seen.add(next)
        pending.push(next)
      }
      if (!incoming.has(next)) incoming.set(next, [])
      incoming.get(next).push([id, cost])
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i],
      { vertex, distance } = best.get(id)
    for (const [to, cost] of incoming.get(id) || []) offer(to, vertex, distance + cost)
  }
  for (const id of fresh) {
    const link = best.get(id)
    if (!link) {
      const k = grid.key(id),
        x = grid.x0 + Math.floor(k / grid.stride) * grid.size,
        z = grid.z0 + (k % grid.stride) * grid.size
      throw Error(
        level +
          ' · ячейка X ' +
          x.toFixed(2) +
          ', Z ' +
          z.toFixed(2) +
          ' не связана с графом локации. Проверьте проход к исходной сетке.',
      )
    }
    table.setUint16(60 + 6 * id, link.vertex, true)
    table.setFloat32(62 + 6 * id, link.distance, true)
  }
}

function trimGrid(result, deleted) {
  if (!deleted?.length) return result
  const { ai, gct, remap } = result,
    grid = aiNodes(ai.buffer)
  const ids = new Int32Array(grid.n).fill(-1)
  for (const id of deleted) {
    check(id >= 0 && id < grid.n, 'Неизвестная ячейка')
    ids[remap[id]] = -2
  }
  let n = 0
  for (let i = 0; i < ids.length; i++) if (ids[i] !== -2) ids[i] = n++
  check(n > 0, 'Нельзя удалить всю сетку')
  const out = ai.slice(0, 56 + 21 * n),
    table = gct.slice(0, 60 + 6 * n),
    v = new DataView(out.buffer),
    t = new DataView(table.buffer)
  v.setUint32(4, n, true)
  t.setUint32(12, n, true)
  t.setUint32(56, 6 * n, true)
  for (let i = 0; i < grid.n; i++)
    if (ids[i] >= 0) {
      const p = 56 + 21 * ids[i]
      out.set(ai.subarray(56 + i * 21, 77 + i * 21), p)
      table.set(gct.subarray(60 + i * 6, 66 + i * 6), 60 + 6 * ids[i])
      for (let j = 0; j < 4; j++) {
        const a = p + ((23 * j) >> 3),
          shift = (23 * j) % 8,
          to = ids[grid.link(i, j)]
        v.setUint32(
          a,
          (v.getUint32(a, true) & ~(0x7fffff << shift)) | ((to >= 0 ? to : 0x7fffff) << shift),
          true,
        )
      }
    }
  return { ai: out, gct: table, remap: remap.map((id) => (ids[id] < 0 ? 0xffffffff : ids[id])) }
}
function nearestGrid(grid) {
  return (x, y, z) => {
    const a = Math.round((x - grid.x0) / grid.size),
      b = Math.round((z - grid.z0) / grid.size)
    let best = Infinity,
      id
    for (let r = 0; r <= Math.max(grid.columns, grid.stride) + Math.abs(a) + Math.abs(b); r = r ? 2 * r : 2) {
      if (!Number.isFinite(a + b + y) || r > 1e7) break
      for (let col = Math.max(0, a - r); col <= Math.min(grid.columns - 1, a + r); col++) {
        const end = col * grid.stride + Math.min(grid.stride - 1, b + r)
        for (
          let i = grid.first(col * grid.stride + Math.max(0, b - r));
          i < grid.n && grid.key(i) <= end;
          i++
        ) {
          const d =
            (grid.y(i) - y) ** 2 +
            (grid.x0 + col * grid.size - x) ** 2 +
            (grid.z0 + (grid.key(i) % grid.stride) * grid.size - z) ** 2
          if (d < best) {
            best = d
            id = i
          }
        }
      }
      if (best <= (r * grid.size) ** 2) break
    }
    check(id !== undefined, 'Не удалось привязать объект к AI-сетке')
    return id
  }
}
async function generateGrid(dir, level, graph, spawn, boxes, progress) {
  const g = LevelImport.graphData(graph, spawn),
    v = new DataView(g.vertices.buffer, g.vertices.byteOffset),
    seeds = []
  for (let i = 0; i < g.n; i++)
    if (g.names[i] === level) seeds.push([i, ...[0, 4, 8].map((p) => v.getFloat32(42 * i + p, true))])
  check(seeds.length, 'Нет вершин game.graph')
  const buffer = await (await localFile(dir, 'levels/' + level + '/level.cform')).arrayBuffer()
  const input = {
    buffer,
    seeds,
    boxes,
    guid: g.levels.find((l) => l.key === level).guid,
    graphGuid: graph.slice(11, 27),
    vertices: g.n,
  }
  if (typeof Worker === 'undefined' || location.protocol === 'file:') return bakeNavigation(input, progress)
  const worker = new Worker('js/ai-bake.js')
  try {
    return await new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message || 'Ошибка генерации'))
      worker.onmessage = ({ data }) => {
        if (data.error) reject(Error(data.error))
        else if (data.ai) resolve(data)
        else progress(data.progress)
      }
      worker.postMessage(input, [buffer])
    })
  } finally {
    worker.terminate()
  }
}

// Remap references in copies only. Stage the copies before committing them alongside the spawn.
function aiReferences(graph, spawn, level, remap, nearest) {
  const parsed = LevelImport.graphData(graph, spawn)
  const graphBytes = graph.slice(),
    spawnBytes = spawn.slice()
  const v = new DataView(graphBytes.buffer),
    s = new DataView(spawnBytes.buffer)
  const base =
    graphBytes.length -
    parsed.tail.length -
    parsed.points.length -
    parsed.edges.length -
    parsed.vertices.length
  function mapped(id, view, pos) {
    if (id === 0xffffffff || id === 0xffffff) return id
    if (nearest && (!remap || remap[id] === 0xffffffff)) {
      check(Number.isInteger(pos), 'Нет координат привязки')
      return nearest(...[0, 4, 8].map((i) => view.getFloat32(pos + i, true)))
    }
    check(id < remap.length, 'Ссылка на неизвестный узел level.ai · ' + id)
    return remap[id]
  }
  for (let i = 0; i < parsed.n; i++)
    if (parsed.names[i] === level) {
      const p = base + 42 * i
      v.setUint32(p + 24, (mapped(v.getUint32(p + 24, true) >>> 8, v, p) << 8) | v.getUint8(p + 24), true)
      for (let j = 0; j < v.getUint8(p + 41); j++) {
        const q = base + v.getUint32(p + 36, true) + j * 20 + 12
        check(
          q >= base + parsed.vertices.length + parsed.edges.length &&
            q + 8 <= graphBytes.length - parsed.tail.length,
          'Неверный адрес точки графа',
        )
        v.setUint32(q, mapped(v.getUint32(q, true), v, q - 12), true)
      }
    }
  let points
  for (let p = 0; p < spawnBytes.length; p += 8 + s.getUint32(p + 4, true))
    if (s.getUint32(p, true) === 2) points = p + 8
  for (const rows of parse(spawn, parsed.names).groups.values())
    for (const r of rows) {
      const own = parsed.names[+r.fields.get('game_vertex_id')?.value] === level
      check(!own || !r.opaque, 'Нельзя перенумеровать узлы неизвестного объекта ' + r.name)
      for (const [name, f] of r.fields) {
        if (!/^(?:p\d+:|dest_)?level_vertex_id$/.test(name)) continue
        const vertex = r.fields.get(name.replace('level_vertex', 'game_vertex'))?.value
        if (
          parsed.names[+vertex] === level ||
          (name === 'dest_level_vertex_id' && r.fields.get('dest_level_name')?.value.toLowerCase() === level)
        )
          s.setUint32(
            f.pos,
            mapped(+f.value, s, r.fields.get(name.replace('level_vertex_id', 'position'))?.pos),
            true,
          )
      }
      if (!own) continue
      const count = +r.fields.get('artefact_spawn_count')?.value
      for (let i = 0; i < count; i++) {
        const index = i + Number(r.fields.get('artefact_position_offset').value)
        check(points && index < s.getUint32(points, true), 'Ошибка точек аномалии')
        const p = points + 4 + 20 * index + 12
        s.setUint32(p, mapped(s.getUint32(p, true), s, p - 12), true)
      }
    }
  parse(spawnBytes, LevelImport.graphData(graphBytes, spawnBytes).names)
  return { graphBytes, spawnBytes }
}

// All edits stay in the spawn draft. Prepare one transaction with all.spawn written last.
async function stageNavigation(dir, proj, spawn, before, writes, progress) {
  const gp = 'game.graph'
  async function read(path) {
    if (writes.has(path)) return writes.get(path)
    const raw = await LevelImport.bytes(await localFile(dir, path))
    before.set(path, raw)
    return raw
  }
  let graph = await read(gp)
  for (const [level, draft] of proj.aiEdits) {
    if (proj.purgedLevels.has(level) || (!draft.edits.length && !draft.deleted?.length && !draft.generated))
      continue
    check(/^[a-z0-9_][\w.-]*$/.test(level), 'Неверный путь уровня')
    progress('Сборка AI-сетки · ' + level)
    await new Promise((r) => setTimeout(r, 20))
    const prefix = 'levels/' + level + '/level.',
      aiPath = prefix + 'ai',
      tablePath = prefix + 'gct'
    const g = LevelImport.graphData(graph, spawn)
    let raw, table
    if (draft.generated) {
      for (const path of [aiPath, tablePath])
        if (writes.has(path) || (await LevelImport.existing(dir, path))) await read(path)
      const baked = await generateGrid(dir, level, graph, spawn, draft.boxes, (n) =>
        progress('Генерация AI · ' + level, n, 100),
      )
      raw = baked.ai
      table = baked.gct
    } else {
      raw = await read(aiPath)
      table = await read(tablePath)
    }
    check(
      g.levels.find((l) => l.key === level)?.guid.every((x, i) => x === raw[40 + i]),
      'Несовместимая сетка · ' + level,
    )
    check(draft.signature === gridSignature(raw), 'Сетка изменилась после открытия · ' + level)
    levelIndex(raw.buffer, table.buffer, spawn, level, g.names)
    const grid = aiNodes(raw.buffer)
    grid.restore(draft.edits)
    const result = grid.edits.length
      ? grid.compile(table.buffer, { level, graph: draft.generated ? null : g, deleted: draft.deleted })
      : {
          ai: raw,
          gct: table,
          remap: draft.deleted?.length ? Uint32Array.from({ length: grid.n }, (_, i) => i) : null,
        }
    const { ai, gct, remap } = grid.edits.length ? result : trimGrid(result, draft.deleted)
    const { graphBytes, spawnBytes } = aiReferences(
      graph,
      spawn,
      level,
      draft.generated ? null : remap,
      nearestGrid(aiNodes(ai.buffer)),
    )
    const lookup = levelIndex(ai.buffer, gct.buffer, spawnBytes, level, g.names)
    for (const [i, e] of grid.edits.entries()) {
      if (remap[grid.n + i] === 0xffffffff) continue
      check(
        lookup([
          grid.x0 + Math.floor(e.key / grid.stride) * grid.size,
          e.y,
          grid.z0 + (e.key % grid.stride) * grid.size,
        ])?.level_vertex_id === remap[grid.n + i],
        level + ' · не удалось проверить ячейку №' + remap[grid.n + i] + ' (ключ ' + e.key + ')',
      )
    }
    graph = graphBytes
    spawn = spawnBytes
    writes.set(aiPath, ai)
    writes.set(tablePath, gct)
  }
  writes.set(gp, graph)
  return spawn
}
function gridSignature(raw) {
  let sum = 2166136261
  for (let i = 0; i < raw.length; i++) sum = Math.imul(sum ^ raw[i], 16777619)
  return raw.length + '-' + sum
}
function undoGrid(action) {
  const draft = project.aiEdits.get(action.grid)
  if (!draft) return
  if (action.replace) {
    if (action.previous) project.aiEdits.set(action.grid, action.previous)
    else project.aiEdits.delete(action.grid)
  } else {
    if (action.erase) {
      draft.deleted.splice(-(action.ids?.length || 1))
      if (!draft.deleted.length) delete draft.deleted
    } else draft.edits.length = action.start
    if (!draft.generated && !draft.edits.length && !draft.deleted?.length) project.aiEdits.delete(action.grid)
  }
  $('flight').dispatchEvent(new CustomEvent('gridUndo', { detail: action }))
  historyUI()
  updateBuildState()
}
function gridEdgeColor(mask) {
  if (mask === 15) return null
  if (!mask) return '#ef3052'
  if (!(mask & (mask - 1))) return '#c040ff'
  if (mask === 5 || mask === 10) return '#00dc77'
  return [3, 6, 9, 12].includes(mask) ? '#005aff' : '#ff6000'
}

function createAiGrid({ T, scene, cam, level, request, view, followMouse, surface, clear, surfaces }) {
  const host = $('gridFilter'),
    toggle = $('aiToggle'),
    panel = $('gridEditor')
  let snapshot = project,
    active = false,
    disposed = false,
    model,
    overlay,
    center,
    chosen = new Set(),
    busy = false,
    serial = 0
  host.hidden = !level || !snapshot
  panel.hidden = true
  const mode = $('gridMode'),
    radius = $('gridRadius'),
    note = $('gridNote'),
    generate = $('gridGenerate'),
    bar = $('gridProgress')
  mode.value = 'view'
  $('gridCount').textContent = ''
  function refresh() {
    radius.parentElement.hidden = mode.value !== 'fill'
    mode.disabled = !model || busy || !directory || snapshot?.version === 10
    generate.disabled = busy || !directory || snapshot?.version === 10
    toggle.disabled = busy
    bar.hidden = !busy
    const count = model ? model.grid.n + model.grid.edits.length - model.deleted.size : 0
    $('gridCount').textContent = model ? count.toLocaleString('ru') : ''
    note.textContent = busy
      ? 'Проверка проходимости…'
      : !directory
        ? 'Для правок подключите папку игры'
        : !model
          ? 'Чтение level.ai…'
          : chosen.size
            ? (chosen.size === 1
                ? 'Ячейка №' + chosen.values().next().value
                : 'Выбрано ячеек · ' + chosen.size) + ' · Shift + клик для выбора · Delete для удаления'
            : mode.value === 'view'
              ? 'Клик — выбрать ячейку, Shift + клик — добавить или снять выделение'
              : 'Щёлкните по земле у края сетки'
    $('removeMap').dataset.grid = !chosen.size ? '' : '1'
    markSelected()
    if (chosen.size && !directory) $('removeMap').disabled = true
    if (chosen.size)
      $('removeMap').title =
        chosen.size === 1 ? 'Удалить ячейку AI-сетки' : 'Удалить ячейки AI-сетки · ' + chosen.size
    else if (!routeMode()) $('removeMap').title = 'Удалить объект'
    center = null
    request()
  }
  function update() {
    if (!active || !model || disposed || routeMode()) {
      if (overlay) disposeOverlay()
      center = null
      return
    }
    if (center && Math.hypot(cam.position.x - center.x, cam.position.z - center.z) < 5) return
    center = cam.position.clone()
    disposeOverlay()
    overlay = new T.Group()
    const { grid: g, deleted } = model,
      extra = new Map()
    const cx = Math.round((center.x - g.x0) / g.size),
      cz = Math.round((-center.z - g.z0) / g.size),
      span = Math.min(80, Math.ceil(42 / g.size))
    g.edits.forEach((e, i) =>
      e.links.forEach((t, j) => {
        if (t !== 0x7fffff && !deleted.has(g.n + i)) extra.set(t * 4 + ((j + 2) % 4), g.n + i)
      }),
    )
    const groups = Array.from({ length: 16 }, () => [])
    function cell(i) {
      if (deleted.has(i)) return
      const k = g.key(i),
        col = Math.floor(k / g.stride),
        row = k % g.stride
      if (Math.abs(col - cx) > span || Math.abs(row - cz) > span) return
      let mask = 0,
        sx = 0,
        sz = 0,
        nx = 0,
        nz = 0
      for (let j = 0; j < 4; j++) {
        const t = extra.get(i * 4 + j) ?? g.link(i, j)
        if (t >= g.n + g.edits.length || deleted.has(t)) continue
        const d = g.key(t) - k,
          dy = (g.y(t) - g.y(i)) / g.size
        if (Math.abs(d) === g.stride) {
          mask |= d > 0 ? 1 : 4
          sx += dy * Math.sign(d)
          nx++
        } else if (Math.abs(d) === 1) {
          mask |= d > 0 ? 8 : 2
          sz += dy * Math.sign(d)
          nz++
        }
      }
      groups[mask].push([
        i,
        g.x0 + col * g.size,
        g.y(i) + 0.065,
        -g.z0 - row * g.size,
        sx / (nx || 1),
        sz / (nz || 1),
      ])
    }
    for (let x = Math.max(0, cx - span); x <= Math.min(g.columns - 1, cx + span); x++) {
      const end = x * g.stride + Math.min(g.stride - 1, cz + span)
      for (let i = g.first(x * g.stride + Math.max(0, cz - span)); i < g.n && g.key(i) <= end; i++) cell(i)
    }
    g.edits.forEach((_, i) => cell(g.n + i))
    groups.forEach((cells, mask) => {
      if (!cells.length) return
      const c = document.createElement('canvas')
      c.width = c.height = 96
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 96, 96)
      ctx.translate(48, 48)
      // Bits follow the arrows clockwise from the right. Paint only missing links.
      const edge = gridEdgeColor(mask)
      for (let j = 0; j < 4; j++) {
        if (mask & (1 << j)) {
          ctx.fillStyle = '#151918'
          ctx.fillRect(-5, -5, 31, 10)
          ctx.beginPath()
          ctx.moveTo(23, -15)
          ctx.lineTo(44, 0)
          ctx.lineTo(23, 15)
          ctx.fill()
        } else {
          ctx.fillStyle = edge
          ctx.fillRect(36, -48, 12, 96)
        }
        ctx.rotate(Math.PI / 2)
      }
      const tex = new T.CanvasTexture(c),
        mesh = new T.InstancedMesh(
          new T.PlaneGeometry(1, 1),
          new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide, transparent: true, opacity: 0.88 }),
          cells.length,
        )
      mesh.userData.ids = []
      const a = g.size * 0.91
      cells.forEach(([id, x, y, z, sx, sz], i) => {
        mesh.setMatrixAt(i, new T.Matrix4().set(a, 0, 0, x, a * sx, a * sz, 1, y, 0, -a, 0, z, 0, 0, 0, 1))
        mesh.setColorAt(i, new T.Color(chosen.has(id) ? 0x38caff : id >= g.n ? 0xffbf48 : 0xc4c7bd))
        mesh.userData.ids.push(id)
      })
      overlay.add(mesh)
    })
    scene.add(overlay)
  }
  function disposeOverlay() {
    if (!overlay) return
    scene.remove(overlay)
    for (const obj of overlay.children) {
      obj.dispose?.()
      obj.geometry.dispose()
      obj.material.map.dispose()
      obj.material.dispose()
    }
    overlay = null
  }
  async function load(generateNew = false) {
    const token = ++serial,
      owner = snapshot,
      previous = owner.aiEdits.get(level)
    const valid = () => !disposed && token === serial && owner === project
    busy = true
    chosen.clear()
    bar.value = 0
    refresh()
    let message
    try {
      let draft = previous,
        raw
      if (generateNew || draft?.generated) {
        const boxes = generateNew
          ? entries('alife').flatMap((r) => {
              const v = values(r)
              const visual = v.visual_name || settingsFor(catalog, r.cls).visual || ''
              if (categoryOf(r, visual) !== 9 && !/vehicle|btr|kamaz|avtobus|veh_/i.test(visual)) return []
              const xyz = (v.position || '').split(',').map(Number)
              if (xyz.length !== 3 || !xyz.every(Number.isFinite)) return []
              return [[...xyz, /avtobus|bus|kamaz/i.test(visual) ? 4.8 : 2.6]]
            })
          : draft.boxes
        const graph = await LevelImport.bytes(await localFile(directory, 'game.graph'))
        const result = await generateGrid(directory, level, graph, owner.bytes, boxes, (n) => {
          if (valid()) bar.value = n
        })
        raw = result.ai.buffer
        if (generateNew) draft = { generated: true, boxes, edits: [], signature: gridSignature(result.ai) }
      } else raw = await asset('levels/' + level + '/level.ai')
      if (!valid()) return
      const grid = aiNodes(raw),
        signature = gridSignature(new Uint8Array(raw))
      if (draft) {
        check(draft.signature === signature, 'Исходная сетка изменилась')
        grid.restore(draft.edits)
      }
      model = { grid, signature, deleted: new Set(draft?.deleted) }
      if (generateNew) {
        owner.aiEdits.set(level, draft)
        pushChange({ grid: level, replace: true, previous, label: 'Генерация AI-сетки' })
        updateBuildState()
        operation('Создано ячеек · ' + grid.n.toLocaleString('ru'))
      }
    } catch (e) {
      message = e.name === 'NotFoundError' ? 'Файл сетки или геометрии не найден' : e.message
    } finally {
      if (valid()) {
        busy = false
        refresh()
        if (message) note.textContent = message
      }
    }
  }
  toggle.disabled = false
  toggle.onchange = () => {
    active = toggle.checked
    panel.hidden = !active
    chosen.clear()
    if (!active) {
      disposeOverlay()
      refresh()
      return
    }
    followMouse(false)
    if (!model) load()
    else refresh()
  }
  generate.onclick = async () => {
    if (busy || compiling || disposed) return
    if (
      !(await compassPrompt(
        'Построить наружную AI-сетку заново по level.cform? Будет оставлен один нижний этаж. До компиляции замену можно отменить через Ctrl+Z.',
        'Создать',
      ))
    )
      return
    if (!disposed && !compiling && snapshot === project) load(true)
  }
  mode.onchange = () => {
    chosen.clear()
    followMouse(false)
    refresh()
  }
  function onUndo({ detail }) {
    if (detail.grid !== level) return
    chosen.clear()
    if (detail.replace || busy) {
      model = null
      disposeOverlay()
      load()
      return
    }
    if (!model) return
    if (detail.erase) {
      for (const id of detail.ids || [detail.id]) model.deleted.delete(id)
    } else model.grid.undo(detail.start)
    refresh()
  }
  function onCompiled() {
    serial++
    busy = false
    chosen.clear()
    snapshot = project
    model = null
    disposeOverlay()
    if (active) load()
    else refresh()
  }
  async function erase(e) {
    if (!chosen.size || routeMode() || !active || disposed || $('flight').hidden || $('workspace').hidden)
      return
    if (
      e.type === 'keydown' &&
      (e.key !== 'Delete' ||
        e.target.matches('input,textarea,select') ||
        document.querySelector('dialog[open]'))
    )
      return
    e.stopImmediatePropagation()
    e.preventDefault()
    if (!directory || busy || compiling) return
    const ids = [...chosen],
      old = model
    if (model.grid.n + model.grid.edits.length - model.deleted.size <= ids.length) {
      operation('Нельзя удалить последнюю ячейку')
      return
    }
    const question =
      ids.length === 1
        ? 'Удалить ячейку AI-сетки №' + ids[0] + '?'
        : 'Удалить выбранные ячейки AI-сетки (' + ids.length + ')?'
    if (!(await compassPrompt(question + ' Связи соседей будут обновлены.', 'Удалить'))) return
    if (
      model !== old ||
      disposed ||
      compiling ||
      chosen.size !== ids.length ||
      !ids.every((id) => chosen.has(id))
    )
      return
    for (const id of ids) model.deleted.add(id)
    const draft = snapshot.aiEdits.get(level) || { signature: model.signature, edits: [] }
    draft.deleted = [...model.deleted]
    snapshot.aiEdits.set(level, draft)
    pushChange({ grid: level, erase: true, ids, label: 'Удаление ячеек AI · ' + ids.length })
    chosen.clear()
    updateBuildState()
    refresh()
  }
  if (toggle.checked && !host.hidden) {
    active = true
    panel.hidden = false
    load()
  }
  document.addEventListener('keydown', erase, true)
  $('removeMap').addEventListener('click', erase, true)
  $('flight').addEventListener('gridUndo', onUndo)
  $('flight').addEventListener('compiled', onCompiled)
  function paint(ray, additive) {
    if (busy || compiling || !model || snapshot !== project) return
    if (mode.value === 'view') {
      const hit = overlay && ray.intersectObjects(overlay.children, false)[0]
      const id =
        hit && hit.distance <= (ray.intersectObjects(surfaces(), false)[0]?.distance ?? Infinity) + 0.12
          ? hit.object.userData.ids[hit.instanceId]
          : null
      if (!additive) chosen.clear()
      if (id !== null) {
        if (chosen.has(id)) chosen.delete(id)
        else chosen.add(id)
      }
      refresh()
      return
    }
    if (!directory) return
    const hit = ray.intersectObjects(surfaces(), false)[0]
    if (!hit || Math.abs(hit.face.normal.y) < 0.55) {
      note.textContent = 'Укажите проходимую поверхность'
      return
    }
    const g = model.grid,
      start = g.edits.length
    const x = Math.round((hit.point.x - g.x0) / g.size),
      z = Math.round((-hit.point.z - g.z0) / g.size)
    const r =
      mode.value === 'one'
        ? 0
        : Math.min(32, Math.floor(Math.min(15, Math.max(1, radius.valueAsNumber || 5)) / g.size))
    const cells = new Map(),
      up = new T.Vector3(0, 1, 0)
    try {
      for (let i = -r; i <= r; i++)
        for (let j = -r; j <= r; j++) {
          if (i * i + j * j > r * r || z + j < 0 || z + j >= g.stride || x + i < 0 || x + i >= g.columns)
            continue
          const p = new T.Vector3(g.x0 + (x + i) * g.size, hit.point.y, -g.z0 - (z + j) * g.size)
          const range = 0.6 + Math.hypot(i, j) * g.size * 0.45
          const floor = surface(p, range, range)
          if (!floor) continue
          const origin = floor.point.clone()
          origin.y += 0.05
          if (!clear(origin, up, 1.65)) continue
          cells.set((x + i) * g.stride + z + j, floor)
        }
      let changed
      do {
        changed = false
        for (const [k, floor] of cells) {
          const added = g.add(k, floor.point.y, floor.face.normal, (t) => {
            if (model.deleted.has(t)) return false
            const to = g.key(t)
            const vector = new T.Vector3(
              g.x0 + Math.floor(to / g.stride) * g.size,
              g.y(t),
              -g.z0 - (to % g.stride) * g.size,
            ).sub(floor.point)
            const length = vector.length()
            return clear(floor.point.clone().add(new T.Vector3(0, 0.55, 0)), vector.normalize(), length)
          })
          if (added) {
            cells.delete(k)
            changed = true
          }
        }
      } while (changed)
      if (g.edits.length > start) {
        snapshot.aiEdits.set(level, {
          ...snapshot.aiEdits.get(level),
          signature: model.signature,
          edits: g.edits.slice(),
        })
        pushChange({ grid: level, start, label: 'AI-сетка · ' + level })
        updateBuildState()
      }
      refresh()
      if (start === g.edits.length) note.textContent = 'Нет свободных ячеек у проходимого края сетки'
    } catch (e) {
      g.undo(start)
      note.textContent = e.message
    }
  }
  return {
    painting: () => mode.value !== 'view',
    clearSelection() {
      if (!chosen.size) return
      chosen.clear()
      refresh()
    },
    editing: () => active && !!model && !routeMode(),
    update,
    paint,
    dispose() {
      disposed = true
      host.hidden = false
      panel.hidden = true
      toggle.disabled = false
      $('gridCount').textContent = ''
      toggle.onchange = mode.onchange = generate.onclick = null
      document.removeEventListener('keydown', erase, true)
      $('removeMap').removeEventListener('click', erase, true)
      $('removeMap').dataset.grid = ''
      markSelected()
      disposeOverlay()
      $('flight').removeEventListener('gridUndo', onUndo)
      $('flight').removeEventListener('compiled', onCompiled)
    },
  }
}
