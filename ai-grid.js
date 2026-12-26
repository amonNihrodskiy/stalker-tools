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
  const none = 0x7fffff
  check(
    u(0) === 8 &&
      n > 0 &&
      n < none &&
      size > 0 &&
      height > 0 &&
      stride > 1 &&
      columns > 0 &&
      56 + n * 21 === buffer.byteLength,
    'Нужна сетка level.ai версии 8',
  )
  const edits = [],
    byKey = new Map()
  const key = (i) => (i < n ? u(72 + i * 21) & 0xffffff : edits[i - n].key)
  const y = (i) => (i < n ? y0 + (v.getUint16(75 + i * 21, true) * height) / 65535 : edits[i - n].y)
  const link = (i, j) =>
    i < n ? (u(56 + i * 21 + ((23 * j) >> 3)) >>> (23 * j) % 8) & none : edits[i - n].links[j]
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
  function compile(table) {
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
      let best = Infinity,
        vertex
      for (let j = 0; j < 4; j++) {
        const t = e.links[j]
        if (t === none) continue
        write(t, (j + 2) % 4, id)
        const q = 60 + remap[t] * 6,
          d = g.getFloat32(q + 2, true) + Math.hypot(size, e.y - y(t))
        if (g.getUint16(q, true) !== 65535 && d < best) {
          best = d
          vertex = g.getUint16(q, true)
        }
      }
      check(Number.isFinite(best), 'Нет привязки нового узла к game.graph')
      g.setUint16(60 + 6 * remap[id], vertex, true)
      g.setFloat32(62 + 6 * remap[id], best, true)
    }
    return { ai, gct, remap }
  }
  return { n, size, x0, z0, stride, columns, first, key, y, edits, add, restore, undo, compile }
}

// Remap references in copies only. Stage the copies before committing them alongside the spawn.
function aiReferences(graph, spawn, level, remap) {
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
  function mapped(id) {
    if (id === 0xffffffff || id === 0xffffff) return id
    check(id < remap.length, 'Ссылка на неизвестный узел level.ai · ' + id)
    return remap[id]
  }
  for (let i = 0; i < parsed.n; i++)
    if (parsed.names[i] === level) {
      const p = base + 42 * i
      v.setUint32(p + 24, (mapped(v.getUint32(p + 24, true) >>> 8) << 8) | v.getUint8(p + 24), true)
      for (let j = 0; j < v.getUint8(p + 41); j++) {
        const q = base + v.getUint32(p + 36, true) + j * 20 + 12
        check(
          q >= base + parsed.vertices.length + parsed.edges.length &&
            q + 8 <= graphBytes.length - parsed.tail.length,
          'Неверный адрес точки графа',
        )
        v.setUint32(q, mapped(v.getUint32(q, true)), true)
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
          s.setUint32(f.pos, mapped(+f.value), true)
      }
      if (!own) continue
      const count = +r.fields.get('artefact_spawn_count')?.value
      for (let i = 0; i < count; i++) {
        const index = i + Number(r.fields.get('artefact_position_offset').value)
        check(points && index < s.getUint32(points, true), 'Ошибка точек аномалии')
        const p = points + 4 + 20 * index + 12
        s.setUint32(p, mapped(s.getUint32(p, true)), true)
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
    if (proj.purgedLevels.has(level) || !draft.edits.length) continue
    check(/^[a-z0-9_][\w.-]*$/.test(level), 'Неверный путь уровня')
    progress('Сборка AI-сетки · ' + level)
    await new Promise((r) => setTimeout(r, 20))
    const prefix = 'levels/' + level + '/level.',
      aiPath = prefix + 'ai',
      tablePath = prefix + 'gct'
    const [raw, table] = await Promise.all([read(aiPath), read(tablePath)])
    const g = LevelImport.graphData(graph, spawn)
    check(
      g.levels.find((l) => l.key === level)?.guid.every((x, i) => x === raw[40 + i]),
      'Несовместимая сетка · ' + level,
    )
    check(draft.signature === gridSignature(raw), 'Сетка изменилась после открытия · ' + level)
    levelIndex(raw.buffer, table.buffer, spawn, level, g.names)
    const grid = aiNodes(raw.buffer)
    grid.restore(draft.edits)
    const { ai, gct, remap } = grid.compile(table.buffer)
    const { graphBytes, spawnBytes } = aiReferences(graph, spawn, level, remap)
    const lookup = levelIndex(ai.buffer, gct.buffer, spawnBytes, level, g.names)
    for (const e of grid.edits) {
      check(
        lookup([
          grid.x0 + Math.floor(e.key / grid.stride) * grid.size,
          e.y,
          grid.z0 + (e.key % grid.stride) * grid.size,
        ]),
        'Новая ячейка вне навигации · ' + level,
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
  draft.edits.length = action.start
  if (!action.start) project.aiEdits.delete(action.grid)
  $('flight').dispatchEvent(new CustomEvent('gridUndo', { detail: action }))
  historyUI()
  updateBuildState()
}
function createAiGrid({ T, scene, cam, level, request, view, followMouse, surface, clear, surfaces }) {
  const toggle = $('aiToggle'),
    panel = document.createElement('div')
  let snapshot = project
  let active = false,
    disposed = false,
    model,
    overlay,
    center
  panel.id = 'gridEditor'
  panel.hidden = true
  panel.innerHTML =
    '<strong>AI-сетка · ТЧ</strong><select aria-label="Инструмент AI-сетки"><option value="view">Просмотр</option><option value="one">Добавить ячейку</option><option value="fill">Заполнить участок</option></select><label hidden>Радиус, м <input type="number" min="1" max="15" value="5"></label><small></small>'
  view.append(panel)
  const mode = panel.querySelector('select'),
    radius = panel.querySelector('input'),
    note = panel.querySelector('small')

  toggle.disabled = !level || !snapshot
  toggle.classList.remove('on')
  toggle.setAttribute('aria-pressed', 'false')
  function refresh() {
    radius.parentElement.hidden = mode.value !== 'fill'
    mode.disabled = !model || !directory
    if (!directory) mode.title = 'Для редактирования нужен доступ к папке игры'
    note.textContent = model
      ? 'Узлов ' +
        model.grid.n +
        ' · добавлено ' +
        model.grid.edits.length +
        (mode.value === 'view' ? '' : ' · Щёлкните по земле рядом с сеткой')
      : 'Чтение level.ai…'
    center = null
    request()
  }
  function update() {
    if (!active || !model || disposed) return
    if (center && Math.hypot(cam.position.x - center.x, cam.position.z - center.z) < 6) return
    center = cam.position.clone()
    const g = model.grid,
      lines = [],
      added = []
    const cx = Math.round((center.x - g.x0) / g.size),
      cz = Math.round((-center.z - g.z0) / g.size)
    const span = Math.min(90, Math.ceil(48 / g.size))
    function cell(i, arr) {
      const k = g.key(i),
        x = g.x0 + Math.floor(k / g.stride) * g.size,
        z = -g.z0 - (k % g.stride) * g.size,
        y = g.y(i) + 0.055,
        d = g.size * 0.48
      arr.push(
        x - d,
        y,
        z - d,
        x + d,
        y,
        z - d,
        x + d,
        y,
        z - d,
        x + d,
        y,
        z + d,
        x + d,
        y,
        z + d,
        x - d,
        y,
        z + d,
        x - d,
        y,
        z + d,
        x - d,
        y,
        z - d,
      )
    }
    for (let x = Math.max(0, cx - span); x <= Math.min(g.columns - 1, cx + span); x++) {
      const min = x * g.stride + Math.max(0, cz - span),
        max = x * g.stride + Math.min(g.stride - 1, cz + span)
      for (let i = g.first(min); i < g.n && g.key(i) <= max; i++) cell(i, lines)
    }
    g.edits.forEach((_, i) => cell(i + g.n, added))
    disposeOverlay()
    overlay = new T.Group()
    for (const [coords, color] of [
      [lines, 0x40eab4],
      [added, 0xffb533],
    ]) {
      if (!coords.length) continue
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
      overlay.add(
        new T.LineSegments(
          geometry,
          new T.LineBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }),
        ),
      )
    }
    scene.add(overlay)
  }
  function disposeOverlay() {
    if (!overlay) return
    scene.remove(overlay)
    for (const obj of overlay.children) {
      obj.geometry.dispose()
      obj.material.dispose()
    }
    overlay = null
  }
  toggle.onclick = async () => {
    active = !active
    panel.hidden = !active
    toggle.classList.toggle('on', active)
    toggle.setAttribute('aria-pressed', String(active))
    toggle.title = active ? 'Скрыть AI-сетку' : 'Показать AI-сетку'
    if (!active) {
      disposeOverlay()
      request()
      return
    }
    followMouse(false)
    refresh()
    try {
      if (!model) {
        const owner = snapshot
        const raw = await asset('levels/' + level + '/level.ai')
        if (disposed || owner !== project) return
        const grid = aiNodes(raw),
          signature = gridSignature(new Uint8Array(raw))
        const draft = owner.aiEdits.get(level)
        if (draft) {
          check(draft.signature === signature, 'Исходная сетка изменилась')
          grid.restore(draft.edits)
        }
        model = { grid, signature }
      }
      refresh()
    } catch (e) {
      note.textContent = e.message
    }
  }
  mode.onchange = () => {
    followMouse(false)
    refresh()
  }
  function onUndo({ detail }) {
    if (detail.grid !== level || !model) return
    model.grid.undo(detail.start)
    refresh()
  }
  function onCompiled() {
    snapshot = project
    model = null
    disposeOverlay()
    if (active) {
      active = false
      toggle.onclick()
    }
  }
  $('flight').addEventListener('gridUndo', onUndo)
  $('flight').addEventListener('compiled', onCompiled)
  function paint(ray) {
    if (compiling || !model || snapshot !== project || !directory) return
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
        snapshot.aiEdits.set(level, { signature: model.signature, edits: g.edits.slice() })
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
    editing: () => active && !!model && mode.value !== 'view',
    update,
    paint,
    dispose() {
      disposed = true
      panel.remove()
      disposeOverlay()
      $('flight').removeEventListener('gridUndo', onUndo)
      $('flight').removeEventListener('compiled', onCompiled)
    },
  }
}
