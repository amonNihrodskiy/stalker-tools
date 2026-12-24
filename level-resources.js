// Enumerate names first. Geometry and unrelated assets stay on disk.
const LevelResources = (() => {
  const { bytes, ini, existing, graphData, combine, encodeLike, blocks, section } = LevelImport
  const norm = (s) => s.trim().toLowerCase().replaceAll('\\', '/')
  const required = ['level', 'level.geom', 'level.cform', 'level.ai', 'level.gct']
  async function inspect(dir, files, project) {
    const keys = new Set([...files.keys()].map((p) => p.match(/^levels\/([^/]+)\//)?.[1]).filter(Boolean))
    const lp = 'config/game_levels.ltx',
      mp = 'config/game_maps_single.ltx'
    const config = async (f) => ini(f ? decodeConfig(await bytes(f)) : '').sections
    const levels = await config(files.get(lp)),
      maps = await config(files.get(mp))
    const installed = new Set([...(await config(await existing(dir, mp)))].map(([key]) => key))
    for (const key of project.vertices || []) installed.add(key)
    for (const { props } of (await config(await existing(dir, lp))).values())
      if (props.name) installed.add(props.name.toLowerCase())
    for (const { props } of levels.values()) if (props.name) keys.add(props.name.toLowerCase())
    let graph, problem
    try {
      for (const path of ['game.graph', 'spawns/all.spawn', lp, mp])
        check(files.get(path)?.size, 'Нет ' + path)
      const spawn = files.get('spawns/all.spawn')
      check(spawn.size <= 32000000, 'Слишком большой all.spawn')
      const data = await bytes(spawn)
      graph = graphData(await bytes(files.get('game.graph')), data)
      for (const l of graph.levels) keys.add(l.key)
      const source = parse(data, graph.names)
      check(!source.table.hasEdges, 'Связи ALife в дополнении не поддерживаются')
      const used = new Set(),
        routes = new Set()
      for (const rows of project.groups.values())
        for (const r of rows) {
          if (r.packet) used.add(+r.fields.get('story_id')?.value)
          else routes.add(r.name)
        }
      for (const l of graph.levels) {
        for (const r of source.groups.get('alife_' + l.key + '.ltx') || []) {
          const id = +r.fields.get('story_id')?.value
          if (r.cls !== 'actor' && id >= 0 && id !== 65535 && id !== 4294967295 && used.has(id))
            l.conflict = 'Занят story_id ' + id
        }
        for (const r of source.groups.get('way_' + l.key + '.ltx') || [])
          if (routes.has(r.name)) l.conflict = 'Занят маршрут ' + r.name
      }
    } catch (e) {
      problem = e.message
    }
    const out = []
    for (const key of [...keys].sort()) {
      const src = [...levels.values()].find((s) => s.props.name?.toLowerCase() === key)?.props
      const map = maps.get(key)?.props
      const row = {
        key,
        caption: src?.caption?.replaceAll('"', '').trim(),
        map: 'textures/' + norm(map?.texture || '') + '.dds',
      }
      if (row.caption?.toLowerCase() === key) row.caption = ''
      out.push(row)
      try {
        check(/^[a-z0-9_][\w.-]*$/.test(key), 'Недопустимое имя')
        check(!installed.has(key), 'Уже подключена')
        try {
          await child(await child(dir, 'levels', true), key, true)
          throw Error('Папка уже существует')
        } catch (e) {
          if (e.name !== 'NotFoundError') throw e
        }
        if (problem) throw Error(problem)
        const l = graph.levels.find((l) => l.key === key)
        const folder = 'levels/' + key + '/'
        const missing = required.filter((name) => !files.get(folder + name)?.size)
        check(!missing.length, 'Нет файлов · ' + missing.join(', '))
        check(l && graph.names.includes(key), 'Нет вершин в game.graph')
        if (l.conflict) throw Error(l.conflict)
        check(src && map && Number(src.id) === l.id, 'Проверьте game_levels.ltx и game_maps_single.ltx')
        const ai = files.get(folder + 'level.ai'),
          gct = files.get(folder + 'level.gct')
        const a = await bytes(ai.slice(0, 56)),
          g = await bytes(gct.slice(0, 60))
        const n = new DataView(a.buffer).getUint32(4, true)
        check(
          a[0] === 8 &&
            g[8] === 8 &&
            n &&
            56 + 21 * n === ai.size &&
            60 + 6 * n === gct.size &&
            l.guid.every((x, i) => x === a[40 + i] && x === g[20 + i] && g[36 + i] === graph.bytes[11 + i]),
          'Несовместимы level.ai, level.gct и game.graph',
        )
        check(
          !(await existing(dir, 'textures/map/map_' + key + '.dds')),
          'Занят путь карты map_' + key + '.dds',
        )
      } catch (e) {
        row.reason = e.message
      }
    }
    return out
  }
  async function materials(file) {
    for (let p = 0; p + 8 <= file.size; ) {
      const h = new DataView(await file.slice(p, p + 8).arrayBuffer()),
        end = p + 8 + h.getUint32(4, true)
      if (end > file.size) break
      if (h.getUint32(0, true) === 2 && end >= p + 12) {
        const data = await bytes(file.slice(p + 12, end))
        return { p, end, lines: new TextDecoder('windows-1251').decode(data).split('\0') }
      }
      p = end
    }
  }
  async function identical(left, right) {
    if (left.size !== right.size) return false
    const step = 1024 * 1024
    for (let i = 0; i < left.size; i += step) {
      const a = await bytes(left.slice(i, i + step)),
        b = await bytes(right.slice(i, i + step))
      if (a.some((x, j) => x !== b[j])) return false
    }
    return true
  }
  async function collect({
    dir,
    files,
    included,
    writes,
    before,
    kept,
    warnings,
    progress,
    donor,
    b,
    maps,
    support,
  }) {
    const queue = new Set(),
      textures = new Set(),
      aliases = new Map(),
      missing = new Set()
    const checked = new Set()
    async function conflict(name) {
      if (checked.has(name)) return false
      checked.add(name)
      for (const suffix of [
        '.dds',
        '_mask.dds',
        '.thm',
        '_bump.dds',
        '_bump#.dds',
        '_det.dds',
        '_detail.dds',
      ]) {
        const path = 'textures/' + name + suffix
        if (!files.has(path)) continue
        const installed = await existing(dir, path)
        if (installed && !(await identical(installed, files.get(path)))) return true
      }
      return false
    }
    function add(path) {
      if (files.has(path) && !writes.has(path)) queue.add(path)
    }
    function texture(name) {
      const key = norm(name).replace(/\.dds$/, '')
      if (!key || textures.has(key) || key.startsWith('lmap#') || key.startsWith('$')) return
      textures.add(key)
      const path = 'textures/' + key
      for (const ext of [
        '.dds',
        '.thm',
        '_mask.dds',
        '_bump.dds',
        '_bump#.dds',
        '_det.dds',
        '_detail.dds',
        '_mask.thm',
      ])
        add(path + ext)
    }
    function references(text) {
      text = text.replaceAll('\\\\', '\\')
      for (const m of text.matchAll(/[a-z0-9_#-]+(?:[\\/][a-z0-9_#.-]+)+/gi)) {
        const name = norm(m[0])
        if (files.has('textures/' + name.replace(/\.dds$/, '') + '.dds')) texture(name)
        add('meshes/' + name.replace(/\.ogf$/, '') + '.ogf')
        add('sounds/' + name.replace(/\.ogg$/, '') + '.ogg')
        add('config/' + name)
      }
      for (const m of text.matchAll(/\b([\w-]+)\.[\w-]+\s*\(/g))
        add('scripts/' + m[1].toLowerCase() + '.script')
    }
    for (const [path, file] of files) {
      const [top, key] = path.split('/')
      if (top === 'levels' && included.has(key) && !writes.has(path) && !path.endsWith('.bak'))
        writes.set(path, file)
      if (
        top === 'config' &&
        /\.(ltx|xml)$/.test(path) &&
        path.split('/').some((v) => included.has(v.replace(/\.[^.]+$/, '')))
      )
        add(path)
    }
    if (donor)
      for (const rows of parse(donor, b.names).groups.values())
        for (const r of rows) {
          if (!r.packet || r.cls === 'actor') continue
          for (const [k, f] of r.fields) if (/visual|custom_data|model/.test(k)) references(String(f.value))
        }
    references(support.join('\n'))
    for (const key of included) {
      progress('Поиск материалов · ' + key)
      const folder = 'levels/' + key + '/',
        path = folder + 'level',
        file = files.get(path)
      if (files.has(folder + 'level.ltx'))
        references(decodeConfig(await bytes(files.get(folder + 'level.ltx'))))
      const table = await materials(file)
      if (!table) {
        warnings.push(key + ' · не удалось прочитать таблицу материалов')
        continue
      }
      let changed = false
      for (const line of table.lines) {
        const split = line.indexOf('/')
        if (split < 0) continue
        const shader = norm(line.slice(0, split))
        for (const renderer of ['r1', 'r2', 'r3', 'r4'])
          add('shaders/' + renderer + '/' + shader.replaceAll('/', '_') + '.s')
        for (const raw of line.slice(split + 1).split(',')) {
          const name = norm(raw).replace(/\.dds$/, '')
          texture(name)
          if (!/^(terrain|grnd|road|asfalt)\/[\w./-]+$/.test(name) || name.includes('..')) continue
          const dds = 'textures/' + name + '.dds'
          if (!files.has(dds)) {
            missing.add(dds)
            continue
          }
          if (await conflict(name)) {
            const alias = name + '_compass_' + key
            check(alias.length < 120, 'Слишком длинное имя текстуры ' + alias)
            aliases.set(name, alias)
            warnings.push('Отдельная текстура · ' + alias)
          }
          if (aliases.has(name)) changed = true
        }
      }
      if (changed) {
        const lines = table.lines.map((line) => {
          const i = line.indexOf('/') + 1
          if (!i) return line
          return (
            line.slice(0, i) +
            line
              .slice(i)
              .split(',')
              .map((raw) => aliases.get(norm(raw).replace(/\.dds$/, ''))?.replaceAll('/', '\\') || raw)
              .join(',')
          )
        })
        const data = NpcXml.encode(lines.join('\0'), 'windows-1251'),
          size = new DataView(new ArrayBuffer(4))
        size.setUint32(0, data.length + 4, true)
        writes.set(
          path,
          new Blob([
            file.slice(0, table.p + 4),
            size.buffer,
            file.slice(table.p + 8, table.p + 12),
            data,
            file.slice(table.end),
          ]),
        )
      }
    }
    for (const path of queue) {
      const file = files.get(path)
      if (!/\.(ogf|thm|ltx|s|script|xml|vs|ps|h)$/.test(path)) continue
      const text = new TextDecoder('windows-1251').decode(await bytes(file))
      references(text)
      if (path.startsWith('shaders/')) {
        const folder = path.slice(0, path.lastIndexOf('/') + 1)
        for (const m of text.matchAll(/#include\s+["<]([\w./-]+)[">]/gi)) add(folder + norm(m[1]))
        for (const m of text.matchAll(/\bbegin\s*\(\s*["']([\w-]+)["']\s*,\s*["']([\w-]+)["']/gi)) {
          add(folder + norm(m[1]) + '.vs')
          add(folder + norm(m[2]) + '.ps')
        }
      }
    }
    const dictionary = 'textures/textures.ltx'
    if (files.has(dictionary)) {
      let extra = ''
      const raw = await bytes(files.get(dictionary))
      for (const block of blocks(decodeConfig(raw))) {
        const [head, ...lines] = block.split(/\r?\n/)
        if (!section(block)) continue
        const keep = []
        for (const line of lines) {
          const i = line.indexOf('=')
          if (i < 1) continue
          const key = norm(line.slice(0, i))
          if (!textures.has(key)) continue
          keep.push(aliases.has(key) ? aliases.get(key).replaceAll('/', '\\') + line.slice(i) : line)
          references(line.slice(i + 1))
        }
        if (keep.length) extra += head + '\r\n' + keep.join('\r\n') + '\r\n'
      }
      if (extra) {
        const old = await existing(dir, dictionary)
        if (old) {
          const data = await bytes(old),
            text = decodeConfig(data),
            next = combine(text, extra)
          if (next !== text) {
            before.set(dictionary, data)
            writes.set(dictionary, encodeLike(data, next))
          }
        } else writes.set(dictionary, encodeLike(raw, extra))
      }
    }
    for (const source of queue) {
      const file = files.get(source)
      let path = source
      for (const [name, alias] of aliases) {
        const prefix = 'textures/' + name
        if (
          source.startsWith(prefix) &&
          /^(?:_(?:mask|bump#?|det|detail))?\.(dds|thm)$/.test(source.slice(prefix.length))
        ) {
          path = 'textures/' + alias + source.slice(prefix.length)
          break
        }
      }
      const old = await existing(dir, path)
      if (!old) writes.set(path, file)
      else if (path !== source) {
        check(await identical(old, file), 'Занят путь текстуры ' + path)
        kept.push(path)
      } else if (path.startsWith('config/') && path.endsWith('.ltx')) {
        const raw = await bytes(old),
          text = decodeConfig(raw),
          next = combine(text, decodeConfig(await bytes(file)))
        if (next !== text) {
          before.set(path, raw)
          writes.set(path, encodeLike(raw, next))
        }
      } else kept.push(path)
    }
    for (const path of missing)
      if (!(await existing(dir, path))) warnings.push('Не найдена текстура · ' + path)
  }
  async function repair(dir, source, key, progress) {
    check(/^[a-z0-9_][\w.-]*$/.test(key), 'Некорректное имя уровня')
    const path = 'levels/' + key + '/level'
    check(source.has(path), 'В исходной gamedata нет ' + path)
    const current = await existing(dir, path)
    check(current, 'В основной gamedata нет ' + path)
    const raw = await bytes(current),
      file = new Blob([raw])
    const table = await materials(file),
      origin = await materials(source.get(path))
    check(table && origin, 'Не удалось прочитать таблицу материалов уровня')
    const original = origin.lines.join('\0')
    check(
      table.lines.join('\0') === original,
      'Таблицы материалов различаются. Проверьте версию локации. Возможно, текстуры уже переназначены.',
    )
    const files = new Map([...source].filter(([p]) => p.startsWith('textures/') || p.startsWith('shaders/')))
    files.set(path, file)
    const plan = { keys: [key], writes: new Map(), before: new Map(), warnings: [], kept: [] }
    await collect({ ...plan, dir, files, included: new Set([key]), progress, support: [] })
    if (plan.writes.get(path) === file) plan.writes.delete(path)
    else plan.before.set(path, raw)
    return plan
  }
  return { inspect, collect, materials, repair }
})()
