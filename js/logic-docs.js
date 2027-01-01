// Keep every unedited line, including comments, inheritance and unknown mod keys.
function logicDocument(text, path = '') {
  const lines = text.split(/(\r\n|\n|\r)/),
    sections = []
  let section
  for (let i = 0; i < lines.length; i += 2) {
    const raw = lines[i]
    const head = raw.match(/^\s*\[([^\]]+)\]/)
    if (head) {
      if (section) section.end = i
      section = { name: head[1].trim(), start: i, end: lines.length, fields: [] }
      sections.push(section)
      continue
    }
    const flag = raw.match(/^(\s*)aggressive_home(\s*(?:;.*)?)$/)
    if (flag && section?.name.split('@')[0] === 'mob_home') {
      section.fields.push({
        i,
        key: 'aggressive_home',
        value: 'true',
        original: 'true',
        prefix: flag[1],
        suffix: flag[2],
      })
      continue
    }
    const m = raw.match(/^(\s*)([^;#=\s]+)(\s*=\s*)(.*?)(\s*(?:;.*)?)$/)
    if (section && m)
      section.fields.push({
        i,
        key: m[2],
        value: m[4],
        original: m[4],
        prefix: m[1] + m[2] + m[3],
        suffix: m[5],
      })
  }
  const nl = lines[1] || '\n'
  function serialize() {
    const out = lines.slice()
    for (const s of sections.slice().reverse()) {
      if (s.remove) {
        out.splice(s.start, s.end - s.start)
        continue
      }
      const add = []
      for (const f of s.fields) {
        const flag = f.key === 'aggressive_home' && s.name.split('@')[0] === 'mob_home'
        if (flag && f.i == null) {
          if (!f.remove && f.value === 'true') add.push(f.key)
          continue
        }
        if (flag && f.value !== f.original && !f.remove) {
          out[f.i] = f.value === 'true' ? 'aggressive_home' + f.suffix : f.suffix.trim()
          continue
        }
        if (f.i == null) {
          if (!f.remove) add.push(f.bare ? f.key : f.key + ' = ' + f.value)
          continue
        }
        if (f.remove) {
          out[f.i] = ''
          if (out[f.i + 1]) out[f.i + 1] = ''
        } else if (f.value !== f.original) out[f.i] = f.prefix + f.value + f.suffix
      }
      if (s.new) add.unshift('[' + s.name + ']')
      if (add.length) out.splice(s.end, 0, nl + add.join(nl) + nl)
    }
    return out.join('')
  }
  return {
    path,
    text,
    sections,
    serialize,
    add(name) {
      const s = { name, new: true, fields: [], start: lines.length, end: lines.length }
      sections.push(s)
      return s
    },
  }
}
function logicField(doc, section, key) {
  return doc.sections
    .find((s) => s.name.toLowerCase() === section)
    ?.fields.find((f) => f.key.toLowerCase() === key)?.value
}
function logicPath(base, ref) {
  const path = ref
    .trim()
    .replace(/^["']|["']$/g, '')
    .replaceAll('\\', '/')
    .toLowerCase()
  const parts = path.startsWith('config/') ? [] : base.split('/').slice(0, -1)
  for (const bit of path.split('/')) {
    if (bit === '..') {
      check(parts.length > 1, 'Путь вне config')
      parts.pop()
    } else if (bit && bit !== '.') parts.push(bit)
  }
  check(parts[0] === 'config' && /\.(ltx|xml)$/.test(parts.at(-1)), 'Недопустимый путь конфигурации')
  return parts.join('/')
}
async function logicRead(path) {
  return decodeConfig(new Uint8Array(await asset(path)))
}
async function logicTree(path, docs, errors, optional = false) {
  if (docs.has(path)) return
  let text
  try {
    text = project.logicFiles.get(path)?.text ?? (await logicRead(path))
  } catch (e) {
    if (!optional) errors.add('Не удалось открыть ' + path)
    return
  }
  const doc = logicDocument(text, path)
  docs.set(path, doc)
  for (const m of text.matchAll(/^\s*#include\s*["<]([^">]+\.ltx)[">]/gim)) {
    try {
      await logicTree(logicPath(path, m[1]), docs, errors)
    } catch (e) {
      errors.add(e.message)
    }
  }
  const cfg = logicField(doc, 'logic', 'cfg')
  if (cfg) await logicTree(logicPath('config/root.ltx', cfg), docs, errors)
}
function jobNames(script, type) {
  const found = new Set()
  const clean = script.replace(/--\[\[[\s\S]*?\]\]|--[^\n]*/g, '')
  let active = false
  for (const line of clean.split('\n')) {
    const test = line.match(/\b(?:if|elseif)\s+(?:type|gulag_type)\s*==\s*["']([^"']+)/)
    if (test) active = test[1] === type
    if (active) for (const m of line.matchAll(/\bsection\s*=\s*["'](logic@[^"']+)/g)) found.add(m[1])
  }
  return found
}
function jobSections(documents, names, keys) {
  const all = documents.flatMap((d) => d.sections)
  const index = new Map(all.map((s) => [s.name, s]))
  const chosen = new Set(
    all.filter(
      (s) =>
        names.has(s.name) ||
        keys.some((k) => s.name.startsWith('logic@' + k + '_') || s.name === 'logic@' + k),
    ),
  )
  for (const s of chosen)
    for (const f of s.fields.filter((f) => !f.remove))
      for (const token of f.value.match(/[\w.@-]+/g) || []) {
        const next = index.get(token)
        if (next && (token.includes('@') || /^(active|on_|meet|danger|combat|wounded)/.test(f.key)))
          chosen.add(next)
      }
  return chosen
}
// A job may be offered to several characters, or have both open and restricted slots.
function jobAssignments(script, name, profile, owners, assigned) {
  const clean = script.replace(/--\[\[[\s\S]*?\]\]|--[^\n]*/g, '')
  for (const [, role, body] of clean.matchAll(
    /\bsection\s*=\s*["'](logic@[^"']+)["']([\s\S]*?)(?=\bsection\s*=|\btable\.insert|$)/g,
  )) {
    const match = body.match(
      /\bpredicate\s*=\s*function\s*\(\s*(\w+)\s*\)\s*return\s+\1\.(name|profile_name)\s*==\s*["']([^"']+)["']\s*;?\s*end\b/,
    )
    const owner = match ? (match[2] === 'name' ? 'Объект · ' : 'Профиль · ') + match[3] : ''
    owners.set(role, owners.has(role) && owners.get(role) !== owner ? '' : owner)
    if (match && (match[2] === 'name' ? name : profile) === match[3]) assigned.add(role)
  }
}
function personalSections(sources, selected, assigned) {
  const roots = new Set([...selected].filter((s) => assigned.has(s.name)).map((s) => s.name))
  return jobSections(sources, roots, [])
}
async function resolveLogic(it) {
  const inline = logicDocument(values(it.r).custom_data),
    docs = new Map(),
    errors = new Set(),
    groups = []
  const common = inline.sections.filter(
    (s) => !['spawn', 'drop_box', 'collide'].includes(s.name.toLowerCase()),
  )
  const cfg = logicField(inline, 'logic', 'cfg')
  if (common.length && !(cfg && common.length === 1 && common[0].fields.length === 1))
    groups.push({ title: 'В объекте', doc: inline, sections: common })
  if (cfg) {
    try {
      await logicTree(logicPath('config/root.ltx', cfg), docs, errors)
    } catch (e) {
      errors.add(e.message)
    }
    for (const doc of docs.values())
      if (doc.sections.length) groups.push({ title: doc.path, doc, sections: doc.sections })
  }
  const membership = [...inline.sections, ...[...docs.values()].flatMap((d) => d.sections)].find(
    (s) => s.name.toLowerCase() === 'smart_terrains',
  )
  const camps =
    it.r.cls === 'smart_terrain'
      ? [it.name]
      : (membership?.fields || []).filter((f) => f.key !== 'none' && f.value !== 'false').map((f) => f.key)
  for (const camp of camps) {
    const r = entries('alife').find((r) => r.cls === 'smart_terrain' && values(r).name === camp)
    const terrain = r === it.r ? inline : r ? logicDocument(values(r).custom_data) : null
    const type = terrain && logicField(terrain, 'smart_terrain', 'type')
    if (!type && it.r === r) {
      if (terrain.sections.length) errors.add('Тип лагеря не указан')
      continue
    }
    const owners = new Map()
    const pending = project.camps.get(camp)
    let sources = [],
      names = new Set(),
      assigned = new Set()
    if (pending) {
      const doc = logicDocument(pending.ltx, '@' + camp)
      sources.push(doc)
      for (const j of pending.jobs) owners.set(j.section, j.npc)
      names = new Set(pending.jobs.map((j) => j.section))
    } else {
      const all = new Map()
      await logicTree('config/misc/gulag_tasks.ltx', all, errors, true)
      const suffix = $('location').value.replace(/^l\d+u?_/, '')
      for (const mod of new Set([suffix, 'escape']))
        if (/^\w+$/.test(mod)) await logicTree('config/misc/gulag_' + mod + '.ltx', all, errors, true)
      sources = [...all.values()]
      for (const d of sources) {
        const mod = d.path.match(/\/(gulag_\w+)\.ltx$/)?.[1]
        if (!mod || !type || !local) continue
        try {
          const path = 'scripts/' + mod + '.script',
            file = directory ? await LevelImport.existing(directory, path) : files.get(path)
          if (file) {
            const script = decodeConfig(await LevelImport.bytes(file))
            for (const n of jobNames(script, type)) names.add(n)
            jobAssignments(
              script,
              it.name,
              it.v.character_profile || settingsFor(catalog, it.r.cls).character_profile,
              owners,
              assigned,
            )
          }
        } catch {}
      }
    }
    for (const j of pending?.jobs || []) if (j.npc === it.name) assigned.add(j.section)
    let selected = jobSections(sources, names, [camp, type].filter(Boolean))
    if (!selected.size) errors.add('Лагерь ' + camp + ' · нет доступных секций работ в конфигах гулагов')
    if (it.r.cls !== 'smart_terrain') selected = personalSections(sources, selected, assigned)
    for (const d of sources) {
      const sections = d.sections.filter((s) => selected.has(s))
      if (!sections.length) continue
      const doc = docs.get(d.path) || d
      docs.set(d.path, doc)
      groups.push({
        title: 'Лагерь ' + camp + ' · ' + (pending ? 'Новые роли' : d.path),
        doc,
        sections: sections.map((s) => doc.sections[d.sections.indexOf(s)]),
        camp,
        owners,
        assigned: [...assigned],
      })
    }
  }
  return { inline, docs, groups, errors, camps, cfg }
}
async function stageLogicFiles(dir, proj, before, writes) {
  for (const [path, change] of proj.logicFiles) {
    if (path === 'scripts/xr_box.script') {
      const raw = await LevelImport.bytes(await localFile(dir,path))
      const source=decodeConfig(raw)
      check(source===change.base && !writes.has(path),'Скрипт ящиков изменён после открытия проекта')
      check(Array.isArray(change.boxGroups)&&(change.boxGroups.length||change.removed?.length),'Нет новых наборов')
      const text=registerBoxGroups(source,change.boxGroups,change.removed)
      before.set(path,raw)
      writes.set(path,LevelImport.encodeLike(raw,text))
      continue
    }
    if (change.portions) {
      check(
        /^config\/gameplay\/(?:[\w.-]+\/)*[\w.-]+\.xml$/i.test(path) && !path.split('/').includes('..'),
        'Недопустимый путь XML',
      )
      const raw = await LevelImport.bytes(await localFile(dir, path))
      check(decodeConfig(raw) === change.base, 'Файл изменён вне редактора · ' + path)
      const source = writes.has(path) ? decodeConfig(writes.get(path)) : change.base
      before.set(path, raw)
      writes.set(path, LevelImport.encodeLike(raw, insertPortions(source, change.portions)))
      continue
    }
    check(
      /^config\/(?:[\w.-]+\/)*[\w.-]+\.ltx$/i.test(path) && !path.split('/').includes('..'),
      'Недопустимый путь LTX',
    )
    const raw = await LevelImport.bytes(await localFile(dir, path))
    check(decodeConfig(raw) === change.base, 'Файл изменён вне редактора · ' + path)
    let text = change.text
    if (writes.has(path)) {
      const staged = decodeConfig(writes.get(path))
      check(staged.startsWith(change.base), 'Конфликт записи · ' + path)
      text += staged.slice(change.base.length)
    }
    before.set(path, raw)
    writes.set(path, LevelImport.encodeLike(raw, text))
  }
}
const logicInfoCache = new WeakMap()
async function logicInfos() {
  if (logicInfoCache.has(catalog)) return logicInfoCache.get(catalog)
  const cat = catalog
  const task = (async () => {
    const sources = new Set(),
      ids = new Map(),
      byFile = new Map(),
      missing = []
    try {
      const sys = await logicRead('config/system.ltx')
      const list = logicField(logicDocument(sys), 'info_portions', 'files')
      for (const id of (list || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean))
        sources.add(
          logicPath(
            'config/gameplay/root.xml',
            id.replace(/^gameplay[\\/]/i, '').replace(/\.xml$/i, '') + '.xml',
          ),
        )
    } catch {}
    if (!sources.size) {
      if (directory) {
        try {
          const folder = await child(await child(directory, 'config', true), 'gameplay', true)
          for await (const name of folder.keys())
            if (/^info.*\.xml$/i.test(name)) sources.add('config/gameplay/' + name)
        } catch {}
      } else
        for (const path of files.keys()) if (/^config\/gameplay\/info.*\.xml$/i.test(path)) sources.add(path)
    }
    for (const path of sources) {
      try {
        const xml = (await logicRead(path)).replace(/<!--[\s\S]*?-->/g, '')
        const own = new Set()
        byFile.set(path, own)
        for (const m of xml.matchAll(/<info_portion\b[^>]*?\bid\s*=\s*["']([^"']+)["']/gi)) {
          own.add(m[1])
          if (!ids.has(m[1])) ids.set(m[1], path)
        }
        for (const m of xml.matchAll(/^\s*#include\s*["<]([^">]+\.xml)[">]/gim))
          sources.add(logicPath(path, m[1]))
      } catch {
        missing.push(path)
      }
    }
    if (typeof project !== 'undefined')
      for (const [path, change] of project?.logicFiles || []) {
        for (const p of change.portions || []) {
          ids.set(p.id, path)
          byFile.get(path)?.add(p.id)
        }
      }
    return { ids, byFile, missing }
  })()
  logicInfoCache.set(cat, task)
  return task
}

function logicBranches(value) {
  const parts = []
  let start = 0,
    depth = 0,
    effect = false
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (c === '%') effect = !effect
    if (c === '{' || c === '(') depth++
    if (c === '}' || c === ')') depth--
    if (c === ',' && !depth && !effect) {
      parts.push(value.slice(start, i))
      start = i + 1
    }
  }
  parts.push(value.slice(start))
  return parts
}
