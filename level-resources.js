// Enumerate names first. Geometry and unrelated assets stay on disk.
const LevelResources = (() => {
  const { bytes, ini, existing, graphData, combine, encodeLike, blocks, section } = LevelImport
  const norm = (s) => s.trim().toLowerCase().replaceAll('\\', '/')
  const required = ['level', 'level.geom', 'level.cform', 'level.ai', 'level.gct']
  // Keep directory handles instead of creating File objects for the entire mod.
  async function openFolder(root, repairKey) {
    const folders = new Map(),
      files = new Map()
    async function list(path) {
      if (!folders.has(path))
        folders.set(
          path,
          (async () => {
            const at = path.lastIndexOf('/')
            const dir = path ? (await list(path.slice(0, Math.max(0, at)))).get(path.slice(at + 1)) : root
            const result = new Map()
            if (dir?.kind === 'directory')
              for await (const handle of dir.values()) {
                const key = handle.name.toLowerCase()
                if (result.has(key)) result.set(key, null)
                else result.set(key, handle)
              }
            return result
          })(),
        )
      return folders.get(path)
    }
    async function load(paths) {
      const target = this
      const pending = [...paths].filter(
        (p) => !target.has(p) && p.split('/').every((k) => k && k !== '.' && k !== '..' && !k.includes('\\')),
      )
      let index = 0
      async function worker() {
        while (index < pending.length) {
          const p = pending[index++],
            at = p.lastIndexOf('/')
          const entry = (await list(p.slice(0, Math.max(0, at)))).get(p.slice(at + 1))
          check(entry !== null, 'Повтор имени файла · ' + p)
          if (entry?.kind === 'file') target.set(p, await entry.getFile())
        }
      }
      await Promise.all(Array.from({ length: Math.min(8, pending.length) }, worker))
    }
    files.load = load
    if (repairKey) {
      await files.load(['levels/' + repairKey + '/level'])
      check(files.size, 'Не найден levels/' + repairKey + '/level')
      return files
    }
    await files.load([
      'config/game_levels.ltx',
      'config/game_maps_single.ltx',
      'game.graph',
      'spawns/all.spawn',
    ])
    files.translations = async () =>
      [...(await list('config/text/rus'))]
        .filter(([name, h]) => h?.kind === 'file' && name.endsWith('.xml'))
        .map(([name]) => 'config/text/rus/' + name)
    files.levels = [...(await list('levels'))].filter(([, h]) => h?.kind === 'directory').map(([k]) => k)
    files.maps = [...(await list('textures/map'))]
      .filter(([k, h]) => h?.kind === 'file' && k.endsWith('.dds'))
      .map(([k]) => 'textures/map/' + k)
    files.selected = async (choices, progress) => {
      const selected = new Map(files)
      selected.load = load
      const paths = new Set()
      async function tree(path, config = false) {
        for (const [name, entry] of await list(path)) {
          const p = path + '/' + name
          check(entry, 'Повтор имени · ' + p)
          if (entry.kind === 'directory') await tree(p, config)
          else if (config ? /\.(ltx|xml)$/.test(name) : !name.endsWith('.bak')) paths.add(p)
        }
      }
      for (const [key, opt] of choices) {
        progress('Поиск файлов · ' + key, 2 + (6 * [...choices.keys()].indexOf(key)) / choices.size, 100)
        await tree('levels/' + key)
        if (opt.texture) paths.add(opt.texture)
        if (opt.empty) continue
        for (const base of [
          'config',
          'config/misc',
          'config/scripts',
          'config/text/rus',
          'config/creatures',
          'config/weathers',
        ]) {
          await tree(base + '/' + key, true)
          for (const ext of ['ltx', 'xml']) paths.add(base + '/' + key + '.' + ext)
        }
      }
      await selected.load(paths)
      return selected
    }
    return files
  }
  async function resolveNames(files, rows) {
    const pending = rows.filter((r) => !r.reason)
    if (!pending.length) return
    const paths = files.translations
      ? await files.translations()
      : [...files.keys()].filter((p) => /^config\/text\/rus\/[^/]+\.xml$/.test(p))
    const priority = (p) => (/level|location|map|zone|general|st_land/i.test(p) ? 0 : 1)
    paths.sort((a, b) => priority(a) - priority(b))
    const translations = new Map()
    const ids = new Set(
      pending
        .filter((r) => !r.candidates.some((c) => /[а-яё]/i.test(c)))
        .flatMap((r) => r.candidates.map((s) => s.toLowerCase())),
    )
    for (let i = 0; i < paths.length && ids.size; i += 6) {
      const batch = paths.slice(i, i + 6)
      if (files.load) await files.load(batch)
      const texts = await Promise.all(batch.map(async (p) => decodeConfig(await bytes(files.get(p)))))
      for (const text of texts) {
        if (!text.includes('<string')) continue
        for (const [name, { value }] of LevelImport.mapStrings(text)) {
          const id = name.toLowerCase()
          if (!ids.has(id) || !value.trim() || value.trim().toLowerCase() === id) continue
          translations.set(
            id,
            value.trim().replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
          )
        }
      }
      for (const r of pending)
        if (r.candidates.some((c) => translations.has(c.toLowerCase()) || /[а-яё]/i.test(c)))
          for (const c of r.candidates) ids.delete(c.toLowerCase())
    }
    for (const r of pending) {
      const resolved = r.candidates.map((c) => translations.get(c.toLowerCase()) || c)
      r.caption =
        resolved.find((c) => /[а-яё]/i.test(c)) ||
        resolved.find((c) => c.toLowerCase() !== r.key && !/^(?:st_|level_|location_)/i.test(c)) ||
        ''
      delete r.candidates
    }
  }
  async function inspect(dir, files, project, progress = () => {}) {
    const keys = new Set(
      files.levels || [...files.keys()].map((p) => p.match(/^levels\/([^/]+)\//)?.[1]).filter(Boolean),
    )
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
      // The graph GUID is in the first 44 bytes. Parse the full spawn only after selection.
      graph = graphData(await bytes(files.get('game.graph')), await bytes(spawn.slice(0, 44)))
      for (const l of graph.levels) keys.add(l.key)
    } catch (e) {
      problem = e.message
    }
    const out = []
    for (const key of [...keys].sort()) {
      progress('Проверка локаций', 25 + (60 * out.length) / keys.size, 100)
      const src = [...levels.values()].find((s) => s.props.name?.toLowerCase() === key)?.props
      const map = maps.has(key) && settingsFor({ sections: maps }, key)
      const row = {
        key,
        candidates: [map?.compass_label, map?.caption, src?.caption, map?.level_name, map?.name, key]
          .filter(Boolean)
          .map((s) => s.replaceAll('"', '').trim()),
        map:
          'textures/' +
          norm(map?.texture || '')
            .replaceAll('"', '')
            .replace(/^c?textures\//, '')
            .replace(/\.dds$/, '') +
          '.dds',
      }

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
        await files.load?.(required.map((name) => folder + name))
        const missing = required.filter((name) => !files.get(folder + name)?.size)
        check(!missing.length, 'Нет файлов · ' + missing.join(', '))
        check(l && graph.names.includes(key), 'Нет вершин в game.graph')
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
    progress('Поиск названий для КПК', 85, 100)
    await resolveNames(files, out)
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
    resources = [],
    support,
  }) {
    const queue = new Set(),
      textures = new Set(),
      aliases = new Map(),
      missing = new Set()
    // Index each destination directory once for this check. Commit still verifies every path.
    const indexes = new Map()
    const directories = new Map([['', dir]])
    async function destinationFolder(path) {
      if (!directories.has(path)) {
        const parts = path.split('/'),
          name = parts.pop()
        const parent = await destinationFolder(parts.join('/'))
        let folder
        try {
          if (parent) folder = await child(parent, name, true)
        } catch (e) {
          if (e.name !== 'NotFoundError') throw e
        }
        directories.set(path, folder)
      }
      return directories.get(path)
    }
    async function lookup(path, metadata = false) {
      if (!dir.values) return existing(dir, path)
      const slash = path.lastIndexOf('/'),
        folder = path.slice(0, slash)
      if (!indexes.has(folder)) {
        const parent = await destinationFolder(folder)
        const entries = new Map()
        if (parent) for await (const item of parent.values()) entries.set(item.name.toLowerCase(), item)
        indexes.set(folder, entries)
      }
      const handle = indexes.get(folder).get(path.slice(slash + 1))
      if (!handle || metadata) return handle
      return handle.getFile()
    }
    const localTerrain = new Map()
    for (const key of included) {
      const prefix = 'levels/' + key + '/terrain/'
      for (const [path, file] of files) {
        if (!path.startsWith(prefix) || path.endsWith('.bak')) continue
        const target = 'textures/terrain/' + path.slice(prefix.length)
        if (!localTerrain.has(target)) localTerrain.set(target, file)
        else warnings.push('Повтор текстуры в пакете · ' + target + ' · сохранён первый файл')
      }
    }
    progress('Проверка текстур земли', 54, 100)
    for (const [path, file] of localTerrain) {
      if (writes.has(path)) continue
      if (await lookup(path, true)) kept.push(path)
      else writes.set(path, file)
    }
    const pending = new Set()
    async function resolve() {
      if (!pending.size) return
      await files.load(pending)
      for (const path of pending) if (files.has(path) && !writes.has(path)) queue.add(path)
      pending.clear()
    }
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
        if (localTerrain.has(path)) continue
        const installed = await lookup(path)
        if (installed && !(await identical(installed, files.get(path)))) return true
      }
      return false
    }
    function add(path) {
      if (localTerrain.has(path) || writes.has(path)) return
      if (files.load) pending.add(path)
      else if (files.has(path) && !writes.has(path)) queue.add(path)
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
        if (files.load || files.has('textures/' + name.replace(/\.dds$/, '') + '.dds')) texture(name)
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
    for (const text of resources) references(text)
    references(support.join('\n'))
    for (const key of included) {
      progress('Поиск материалов · ' + key, 55 + (12 * [...included].indexOf(key)) / included.size, 100)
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
      if (files.load) {
        for (const line of table.lines) {
          const split = line.indexOf('/')
          if (split >= 0) for (const raw of line.slice(split + 1).split(',')) texture(raw)
        }
        await resolve()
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
          if (localTerrain.has(dds)) continue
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
    progress('Проверка моделей и материалов', 68, 100)
    const scanned = new Set()
    do {
      await resolve()
      for (const path of queue) {
        if (scanned.has(path)) continue
        scanned.add(path)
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
    } while (pending.size)
    const dictionary = 'textures/textures.ltx'
    await files.load?.([dictionary])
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
    await resolve()
    let done = 0
    for (const source of queue) {
      if (done++ % 16 === 0) progress('Проверка ресурсов · ' + source, 75 + (19 * done) / queue.size, 100)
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
      const old = await lookup(
        path,
        path === source && !(path.startsWith('config/') && path.endsWith('.ltx')),
      )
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
      if (!(await lookup(path, true))) warnings.push('Не найдена текстура · ' + path)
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
    if (source.load)
      files.load = async function (paths) {
        await source.load.call(
          this,
          [...paths].filter((p) => /^(textures|shaders)\//.test(p)),
        )
      }
    files.set(path, file)
    const plan = { keys: [key], writes: new Map(), before: new Map(), warnings: [], kept: [] }
    await collect({ ...plan, dir, files, included: new Set([key]), progress, support: [] })
    if (plan.writes.get(path) === file) plan.writes.delete(path)
    else plan.before.set(path, raw)
    return plan
  }
  return { openFolder, resolveNames, inspect, collect, materials, repair }
})()
