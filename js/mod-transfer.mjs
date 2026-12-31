import { scriptPlan, readScripts, battery, standalone } from './mod-scripts.mjs'
import { modelResources } from './mod-model.mjs'
const { existing, bytes, encodeLike, mapStrings } = LevelImport
const norm = (s) => s.trim().replaceAll('\\', '/').toLowerCase()
function safe(path) {
  check(
    path.split('/').every((p) => p && !/[<>:"|?*\x00-\x1f]|[. ]$/.test(p)),
    'Недопустимый путь · ' + path,
  )
  return path
}
export async function folder(root, key) {
  try {
    return await child(root, key, true)
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e
  }
}
export async function catalog(root, progress) {
  const cat = {
    root,
    sections: new Map(),
    blocks: new Map(),
    duplicates: new Set(),
    strings: new Map(),
    tables: [],
    rows: [],
    images: new Map(),
  }
  async function scan(dir, path) {
    for await (const h of dir.values()) {
      const p = path + '/' + h.name.toLowerCase()
      if (h.kind === 'directory') {
        if (
          !/^config\/(scripts|ui|mp|environment|weathers|gameplay|ai|text\/(?!rus$))($|\/)/.test(p) &&
          (!path.startsWith('config/text') || p === 'config/text/rus')
        )
          await scan(h, p)
        continue
      }
      const xml = p.startsWith('config/text/rus/') && p.endsWith('.xml')
      if (!xml && !p.endsWith('.ltx')) continue
      progress('Чтение · ' + p)
      const data = await bytes(await h.getFile()),
        text = decodeConfig(data)
      if (xml) {
        if (/<\/string_table>/i.test(text)) cat.tables.push({ p, data, text })
        for (const [id, { value }] of mapStrings(text))
          cat.strings.set(id, value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'))
        continue
      }
      if (p === 'config/system.ltx') cat.system = { data, text }
      readLtx(cat, text)
      const headers = [...text.matchAll(/^[ \t]*\[([^\]\r\n]+)\]/gm)]
      headers.forEach((m, i) => {
        const id = m[1].trim().toLowerCase()
        if (cat.blocks.has(id)) cat.duplicates.add(id)
        cat.blocks.set(id, {
          p,
          text: text
            .slice(m.index, headers[i + 1]?.index)
            .replace(/^[ \t]*#.*$/gm, '')
            .trim(),
        })
      })
    }
  }
  const config = await folder(root, gameProfiles[gameId].config)
  if (config) await scan(config, 'config')
  for (const [id, { p }] of cat.blocks) {
    if (
      !/^[\w.-]+$/.test(id) ||
      /_(hud|immunities|bones|protection|animations|sounds|params|particles)$/.test(id)
    )
      continue
    const cfg = settingsFor(cat, id)
    const mutant = /^monsters?\//.test(norm(cfg.visual || '')) && !cfg.inv_name
    if (!mutant && !cfg.inv_name && !(cfg.inv_grid_x != null && cfg.inv_weight != null)) continue
    const category = mutant ? 'Мутанты' : GearLtx.type(id, cfg, gameId)
    if (!category) continue
    const name =
      cat.strings.get(cfg.inv_name) ||
      cat.strings.get(cfg.name) ||
      cat.strings.get(id) ||
      (mutant
        ? mutantFamily(cat, id)
        : (Object.hasOwn(fallbackNames, id) && fallbackNames[id]) || cfg.inv_name || id)
    cat.rows.push({ id, p, name, category, cfg })
  }
  const levels = await folder(root, 'levels')
  if (levels)
    for await (const h of levels.values())
      if (h.kind === 'directory') {
        const id = h.name.toLowerCase()
        cat.rows.push({
          id,
          p: 'levels/' + id,
          name: cat.strings.get(id) || id,
          category: 'Локации',
          level: true,
        })
      }
  return cat
}
function grid(c) {
  if (c?.inv_grid_x == null || c.inv_grid_y == null) return
  const [x, y, w, h] = [c.inv_grid_x, c.inv_grid_y, c.inv_grid_width || 1, c.inv_grid_height || 1].map(Number)
  check(
    [x, y, w, h].every((n) => Number.isInteger(n) && n >= 0 && n < 164) && w && h,
    'Проверьте координаты иконки',
  )
  const path = safe(
    'textures/' + norm(c.icons_texture || 'ui/ui_icon_equipment').replace(/\.dds$/, '') + '.dds',
  )
  return { x, y, w, h, path }
}
async function atlas(cat, path) {
  if (!cat.images.has(path))
    cat.images.set(
      path,
      (async () => {
        const file = await existing(cat.root, path)
        if (file) return dds(await file.arrayBuffer())
      })(),
    )
  return cat.images.get(path)
}
export async function icon(cat, cfg) {
  const g = grid(cfg)
  if (!g) return
  const a = await atlas(cat, g.path)
  if (!a) return
  const { x, y, w, h } = g
  check((x + w) * 50 <= a.width && (y + h) * 50 <= a.height, 'Иконка за границей листа')
  const c = document.createElement('canvas')
  c.width = w * 50
  c.height = h * 50
  c.getContext('2d').drawImage(a, -x * 50, -y * 50)
  return c
}
function encodeAtlas(canvas) {
  const { width: w, height: h } = canvas,
    out = new Uint8Array(128 + w * h * 4),
    v = new DataView(out.buffer)
  for (const [at, val] of [
    [0, 0x20534444],
    [4, 124],
    [8, 0x100f],
    [12, h],
    [16, w],
    [20, w * 4],
    [76, 32],
    [80, 65],
    [88, 32],
    [92, 0xff0000],
    [96, 65280],
    [100, 255],
    [104, 0xff000000],
    [108, 4096],
  ])
    v.setUint32(at, val, true)
  const pixels = canvas.getContext('2d').getImageData(0, 0, w, h).data
  for (let i = 0; i < pixels.length; i += 4) {
    out[128 + i] = pixels[i + 2]
    out[129 + i] = pixels[i + 1]
    out[130 + i] = pixels[i]
    out[131 + i] = pixels[i + 3]
  }
  return out
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
async function mergeIcons(src, dst, blocks, plan, warn) {
  if (![...blocks.keys()].some((id) => grid(settingsFor(src, id)))) return
  const sheets = new Map(),
    occupied = dst.rows.map((r) => grid(r.cfg)).filter(Boolean)
  for (const [id, text] of blocks) {
    const cfg = settingsFor(src, id),
      g = grid(cfg)
    if (!g) continue
    const { path, w, h } = g
    const pic = await icon(src, cfg)
    if (!pic) {
      warn('Нет листа иконок в моде. Проверьте ячейку в основной игре · ' + id)
      continue
    }
    if (!sheets.has(path)) {
      const old = await existing(dst.root, path)
      if (!old) {
        plan.writes.set(path, await localFile(src.root, path))
        sheets.set(path, null)
      } else {
        const raw = await bytes(old),
          canvas = dds(raw.buffer)
        sheets.set(path, { raw, canvas, ctx: canvas.getContext('2d') })
      }
    }
    const sheet = sheets.get(path)
    if (!sheet) continue
    const { ctx, canvas } = sheet
    const pixels = pic.getContext('2d').getImageData(0, 0, pic.width, pic.height).data
    const fits = (x, y) => (x + w) * 50 <= canvas.width && (y + h) * 50 <= canvas.height
    const cell = (x, y) => ctx.getImageData(x * 50, y * 50, w * 50, h * 50).data
    if (fits(g.x, g.y) && same(pixels, cell(g.x, g.y))) continue
    function find() {
      for (let y = 0; fits(0, y); y++)
        for (let x = 0; fits(x, y); x++) {
          if (
            occupied.some(
              (r) => r.path === path && x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y,
            )
          )
            continue
          if (!cell(x, y).some((v, i) => i % 4 === 3 && v)) return { x, y }
        }
    }
    const pos = find()
    check(pos, 'Нет свободного места на листе иконок · ' + path)
    occupied.push({ ...g, ...pos })
    ctx.drawImage(pic, pos.x * 50, pos.y * 50)
    blocks.set(id, GearLtx.patch(text, id, { inv_grid_x: String(pos.x), inv_grid_y: String(pos.y) }))
    plan.before.set(path, sheet.raw)
  }
  for (const [path, sheet] of sheets)
    if (sheet && plan.before.has(path)) plan.writes.set(path, encodeAtlas(sheet.canvas))
}
// Full-size suits share a sheet with NPC portraits. X-Ray uses 64 px units in
// full_scale_icon and pixels in the named UI texture descriptors.
const figurePath = 'textures/ui/ui_icons_npc.dds'
const figureSheet = 'ui/ui_icons_npc'
const sheetName = (name) => norm(name).replace(/\.dds$/, '')
function legacyRect(cfg) {
  const m = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(cfg.full_scale_icon || '')
  if (m) return [+m[1] * 64, +m[2] * 64, 128, 320]
}
async function descriptors(cat) {
  if (cat.figures) return cat.figures
  const sprites = new Map()
  let table
  const config = await folder(cat.root, gameProfiles[gameId].config)
  const ui = config && (await folder(config, 'ui'))
  const sub = ui && (await folder(ui, 'textures_descr'))
  for (const [dir, base] of [
    [sub, 'config/ui/textures_descr/'],
    [ui, 'config/ui/'],
  ]) {
    if (!dir) continue
    for await (const entry of dir.values()) {
      if (
        entry.kind !== 'file' ||
        !entry.name.toLowerCase().endsWith('.xml') ||
        (dir === ui && !/icon|texture|outfit|npc/i.test(entry.name))
      )
        continue
      const path = base + entry.name,
        data = await bytes(await entry.getFile()),
        text = decodeConfig(data)
      if (!/<texture\s/i.test(text)) continue
      readXml({ sprites }, path, text)
      if (!table || entry.name.toLowerCase() === 'ui_icons_npc.xml') {
        const masked = text.replace(/<!--[\s\S]*?-->/g, (s) => ' '.repeat(s.length))
        const group =
          /<file\s+[^>]*name\s*=\s*["']ui[\\/]ui_icons_npc(?:\.dds)?["'][^>]*>[\s\S]*?<\/file>/i.exec(masked)
        if (group) table = { path, data, text, at: group.index + group[0].length - 7 }
      }
    }
  }
  return (cat.figures = { sprites, table })
}
function enlarge(sheet, minHeight) {
  const height = 2 ** Math.ceil(Math.log2(minHeight))
  check(height <= 8192 && sheet.width * height <= 16777216, 'Достигнут предел размера листа · ' + figurePath)
  const next = document.createElement('canvas')
  next.width = sheet.width
  next.height = height
  next.getContext('2d').drawImage(sheet, 0, 0)
  return next
}
async function mergeFigures(src, dst, blocks, plan, warn) {
  const figures = []
  for (const id of blocks.keys()) {
    const cfg = settingsFor(src, id)
    if (cfg.full_icon_name || cfg.full_scale_icon) figures.push({ id, cfg })
  }
  if (!figures.length) return
  const named = gameId !== 'soc'
  const from = named ? await descriptors(src) : null
  const target = named ? await descriptors(dst) : null
  const to = target && { table: target.table, sprites: new Map(target.sprites) }
  const occupied = dst.rows.map((row) => legacyRect(row.cfg || {})).filter(Boolean)
  for (const s of to?.sprites.values() || []) if (sheetName(s.name) === figureSheet) occupied.push(s.rect)
  const old = await existing(dst.root, figurePath)
  const raw = old && (await bytes(old))
  let sheet = raw && dds(raw.buffer),
    changed = false
  const entries = []
  for (const { id, cfg } of figures) {
    const key = cfg.full_icon_name?.toLowerCase(),
      sprite = from?.sprites.get(key)
    const rect = sprite?.rect || legacyRect(cfg)
    if (!rect) {
      warn('Нет координат фигуры · ' + (key || id))
      continue
    }
    const source = safe('textures/' + (sprite ? sheetName(sprite.name) : figureSheet) + '.dds')
    const image = await atlas(src, source)
    if (!image) {
      warn('Нет листа фигур в моде · ' + source)
      continue
    }
    const [sx, sy, w, h] = rect
    check(
      rect.every(Number.isInteger) &&
        sx >= 0 &&
        sy >= 0 &&
        w > 0 &&
        h > 0 &&
        sx + w <= image.width &&
        sy + h <= image.height,
      'Фигура за границей листа · ' + id,
    )
    const picture = image.getContext('2d').getImageData(sx, sy, w, h)
    if (!picture.data.some((v, i) => i % 4 === 3 && v)) {
      warn('Пустая фигура в моде · ' + id)
      continue
    }
    check(sheet, 'Нет листа в основной игре · ' + figurePath)
    check(w <= sheet.width, 'Фигура шире листа · ' + id)
    const fits = (x, y) => x + w <= sheet.width && y + h <= sheet.height
    const pixels = (x, y) => sheet.getContext('2d').getImageData(x, y, w, h).data
    const matches = (x, y) => fits(x, y) && same(picture.data, pixels(x, y))
    let pos
    const current = to?.sprites.get(key)
    if (
      current &&
      sheetName(current.name) === figureSheet &&
      current.rect[2] === w &&
      current.rect[3] === h &&
      matches(...current.rect)
    )
      pos = current.rect
    if (!pos && matches(sx, sy)) pos = rect
    if (!pos) pos = occupied.find(([x, y, a, b]) => a === w && b === h && matches(x, y))
    if (!pos) {
      const free = (x, y) =>
        !occupied.some(([a, b, c, d]) => x < a + c && x + w > a && y < b + d && y + h > b) &&
        !pixels(x, y).some((v, i) => i % 4 === 3 && v)
      search: for (let y = 384; fits(0, y); y += 320)
        for (let x = 0; fits(x, y); x += 128)
          if (free(x, y)) {
            pos = [x, y]
            break search
          }
      if (!pos) {
        const y = Math.ceil(Math.max(sheet.height, ...occupied.map((r) => r[1] + r[3])) / 64) * 64
        sheet = enlarge(sheet, y + h)
        pos = [0, y]
        warn('Лист фигур расширен до ' + sheet.width + ' × ' + sheet.height + ' пикселей.')
      }
      sheet.getContext('2d').putImageData(picture, pos[0], pos[1])
      changed = true
    }
    const [x, y] = pos
    occupied.push([x, y, w, h])
    const patch = {}
    if (!named || cfg.full_scale_icon || !key) {
      check(x % 64 === 0 && y % 64 === 0, 'Нестандартная сетка фигуры · ' + id)
      patch.full_scale_icon = x / 64 + ', ' + y / 64
    }
    if (named && key) {
      const present = [...to.sprites.values()].find(
        (s) => sheetName(s.name) === figureSheet && same([x, y, w, h], s.rect),
      )
      if (present) patch.full_icon_name = present.id
      else {
        check(to.table, 'Не найдено описание ui_icons_npc в XML основной игры.')
        let name = 'npc_icon_compass_' + id
        while (to.sprites.has(name)) name += '_new'
        entries.push(
          '    <texture id="' +
            name +
            '" x="' +
            x +
            '" y="' +
            y +
            '" width="' +
            w +
            '" height="' +
            h +
            '" />',
        )
        to.sprites.set(name, { id: name, name: figureSheet, rect: [x, y, w, h] })
        patch.full_icon_name = name
      }
    }
    blocks.set(id, GearLtx.patch(blocks.get(id), id, patch))
  }
  if (changed) {
    plan.before.set(figurePath, raw)
    plan.writes.set(figurePath, encodeAtlas(sheet))
  }
  if (entries.length) {
    const { path, data, text, at } = to.table
    plan.before.set(path, data)
    plan.writes.set(
      path,
      encodeLike(data, text.slice(0, at) + '\r\n' + entries.join('\r\n') + '\r\n' + text.slice(at)),
    )
  }
}

async function locationPlan(src, row, progress) {
  check(gameId === 'soc', 'Объединение графа и спавна доступно только для ТЧ.')
  const files = await LevelResources.openFolder(src.root)
  const rows = await LevelResources.inspect(directory, files, project || {}, progress)
  const r = rows.find((a) => a.key === row.id)
  check(r && !r.reason, r?.reason || 'Не найдена локация')
  const choices = new Map([
    [r.key, { label: r.caption || row.name, texture: files.maps.includes(r.map) ? r.map : '' }],
  ])
  return LevelImport.prepare(
    directory,
    await files.selected(choices, progress),
    await bytes(await localFile(directory, 'spawns/all.spawn')),
    choices,
    progress,
  )
}
export async function prepare(src, row, dst, progress) {
  if (row.level) return locationPlan(src, row, progress)
  const warnings = new Set(),
    warn = (s) => warnings.add(s)
  const plan = { writes: new Map(), before: new Map(), warnings: [] },
    blocks = new Map(),
    visiting = new Set(),
    scripts = new Set(),
    strings = new Map()
  check(dst.system, 'В основной gamedata отсутствует system.ltx')
  check(
    !dst.sections.has(row.id),
    'Секция [' + row.id + '] уже есть в основной gamedata. Она оставлена без изменений.',
  )
  const plain = row.category !== 'Мутанты' && standalone(row.id, row.cfg || {})
  if (row.category !== 'Мутанты' && !src.scripts)
    src.scripts = await readScripts(
      src.root.kind === 'directory' ? await folder(src.root, 'scripts') : null,
      progress,
    )
  const omitted = new Set()
  if (plain) warn('Обычный экзоскелет. Внешнее управление питанием из мода не подключается.')
  function visit(id, parent = false) {
    if (blocks.has(id)) return
    if (dst.sections.has(id)) {
      if (src.blocks.has(id) && src.blocks.get(id).text !== dst.blocks.get(id).text)
        warn('Используется местная секция [' + id + ']')
      return
    }
    check(src.blocks.has(id), 'Отсутствует секция [' + id + ']')
    if (visiting.has(id)) {
      check(!parent, 'Циклическое наследование · ' + id)
      return
    }
    check(!src.duplicates.has(id), 'Несколько определений [' + id + '] в моде')
    visiting.add(id)
    const s = src.sections.get(id)
    for (const base of s.parents.filter(Boolean)) visit(base, true)
    blocks.set(id, src.blocks.get(id).text)
    visiting.delete(id)
    for (const [key, val] of Object.entries(s.props)) {
      const callback =
        /^(?:script_binding|on_use(?:_functor)?|use_functor|use_callback|use_function|on_item_use|item_use|functor|on_eat|use_script|script_callback|use[0-9]+_functor)$/.test(
          key,
        )
      if (
        plain &&
        (battery.test(key) ||
          (callback && battery.test(val + ' ' + (src.scripts.get(val.split('.')[0]) || ''))) ||
          (/^(?:required_item|power_source|fuel|power_unit)$/.test(key) && battery.test(val)))
      ) {
        omitted.add(id + '=' + key)
        blocks.set(id, GearLtx.patch(blocks.get(id), id, { [key]: null }))
        warn('Исключена настройка питания · ' + key)
        continue
      }
      if (callback && val) {
        const ref = val.match(/^([a-zA-Z_]\w*)\.([a-zA-Z_]\w*)$/)
        if (ref) scripts.add(ref[0])
        else warn('Проверьте обработчик · ' + val)
        continue
      }
      if (/^(inv_name|inv_name_short|description|name|title|text)$/.test(key)) {
        const label = src.strings.get(val)
        if (label && !dst.strings.has(val)) strings.set(val, label)
        else if (label && label !== dst.strings.get(val)) warn('Используется местный перевод · ' + val)
        else if (!label && !dst.strings.has(val) && /^[\w.-]+$/.test(val)) warn('Нет перевода · ' + val)
        continue
      }
      if (/^(.*particles.*|.*particle_name)$/.test(key) && val)
        warn('Проверьте вручную · ' + key + ' = ' + val)
      for (const item of val.toLowerCase().split(/\s*,\s*/)) {
        if (!item || /^(true|false|none|on|off|[\d.+-]+)$/.test(item)) continue
        if (
          /(_sect$|_section$|^hud$|^ammo_class$|^upgrades$|^effects$|^bones_koeff_protection|^immunities|^hit_absorbation)/.test(
            key,
          ) ||
          (src.sections.has(item) && !/^class$/.test(key))
        )
          visit(item)
      }
    }
  }
  visit(row.id)
  const seen = new Set()
  async function resource(path, optional = false) {
    safe(path)
    if (seen.has(path)) return
    progress('Ресурсы · ' + path)
    const file = await existing(src.root, path)
    if (!file && optional) return
    const old = await existing(dst.root, path)
    check(file || old, 'Не найден ресурс · ' + path)
    seen.add(path)
    if (!file) return
    if (!old) plan.writes.set(path, file)
    else if (old.size !== file.size || !same(await bytes(old), await bytes(file))) {
      warn('Оставлен местный файл · ' + path)
      return
    }
    if (path.endsWith('.ogf')) {
      let refs
      try {
        refs = modelResources(await file.arrayBuffer())
      } catch {
        warn('Проверьте текстуры и анимации модели · ' + path)
        return
      }
      for (const name of refs.textures) if (name && !name.startsWith('$')) await texture(name)
      for (const name of refs.motions)
        if (name && name !== '$self') await resource('meshes/' + norm(name).replace(/\.omf$/, '') + '.omf')
    }
  }
  async function texture(name) {
    const p = 'textures/' + norm(name).replace(/\.dds$/, '')
    await resource(p + '.dds')
    for (const suffix of ['.thm', '_bump.dds', '_bump#.dds']) await resource(p + suffix, true)
  }
  const read = async (path) => {
    const file = await existing(dst.root, safe(path))
    return file && bytes(file)
  }
  async function link(value, kind) {
    const v = norm(value)
    if (src.sections.has(v) && /^[\w.-]+$/.test(v) && settingsFor(src, v).inv_name) visit(v)
    if (src.strings.has(value) && !dst.strings.has(value) && /^[\w.-]+$/.test(value))
      strings.set(value, src.strings.get(value))
    if (!/^[\w ./#-]+$/.test(v)) return
    if (kind === 'sound') await resource('sounds/' + v.replace(/\.ogg$/, '') + '.ogg')
    else if (v.endsWith('.dds')) await texture(v)
    else if (/\.(ogf|omf)$/.test(v)) await resource('meshes/' + v)
    else if (v.endsWith('.ogg')) await resource('sounds/' + v)
    else if (/\.(ppe|anm)$/.test(v)) await resource('anims/' + v)
    else if (v.includes('/')) await resource('sounds/' + v + '.ogg', true)
  }
  if (row.category !== 'Мутанты')
    await scriptPlan({
      files: src.scripts,
      ids: new Set([row.id]),
      bindings: scripts,
      plain,
      plan,
      warn,
      read,
      link,
      progress,
    })
  else for (const ref of scripts) warn('Проверьте привязку мутанта · ' + ref)
  for (const id of blocks.keys())
    for (const [key, value] of Object.entries(src.sections.get(id).props)) {
      if (omitted.has(id + '=' + key)) continue
      const v = norm(value.split(',')[0].replaceAll('"', ''))
      if (!v || /^(none|false|nil|\d+)$/.test(v)) continue
      if (
        /\.ogf$/.test(v) ||
        /^(visual|item_visual|actor_visual|corpse_visual|destroyed_vis_name)$/.test(key)
      )
        await resource('meshes/' + v.replace(/\.ogf$/, '') + '.ogf')
      else if (v.endsWith('.omf')) await resource('meshes/' + v)
      else if (v.endsWith('.dds') || (key === 'texture' && v.includes('/'))) await texture(v)
      else if (v.endsWith('.ogg') || (/^(snd_|sound_)/.test(key) && v.includes('/'))) {
        const base = 'sounds/' + v.replace(/\.ogg$/, '')
        await resource(base + '.ogg', true)
        for (let n = 0; n < 100; n++) {
          const path = base + n + '.ogg'
          await resource(path, true)
          if (!seen.has(path) && n > 0) break
        }
        if (!seen.has(base + '.ogg') && !seen.has(base + '0.ogg') && !seen.has(base + '1.ogg'))
          warn('Проверьте звук · ' + v)
      }
    }
  await mergeIcons(src, dst, blocks, plan, warn)
  await mergeFigures(src, dst, blocks, plan, warn)
  if (strings.size) {
    const table = dst.tables.find((t) => /item|artefact|enc_zone|equipment/.test(t.p)) || dst.tables[0]
    const path = table?.p || 'config/text/rus/string_table_compass.xml'
    let text =
      table?.text || '<?xml version="1.0" encoding="windows-1251"?>\r\n<string_table>\r\n</string_table>'
    for (const [key, value] of strings) text = LevelImport.mapTranslation(text, key, value)
    if (table) plan.before.set(path, table.data)
    else warn('Проверьте подключение новой таблицы в localization.ltx')
    const utf8 = table?.text.match(/<\?xml[^>]*encoding\s*=\s*["']utf-?8["']/i)
    plan.writes.set(
      path,
      utf8
        ? NpcXml.encode((table.data[0] === 239 ? '\uFEFF' : '') + text, 'utf-8')
        : encodeLike(table?.data || new Uint8Array(), text),
    )
  }
  const path = safe('misc/compass_' + row.id + '.ltx')
  check(!(await existing(dst.root, 'config/' + path)), 'Файл уже существует · ' + path)
  plan.writes.set(
    'config/' + path,
    NpcXml.encode([...blocks.values()].join('\r\n\r\n') + '\r\n', 'windows-1251'),
  )
  plan.before.set('config/system.ltx', dst.system.data)
  plan.writes.set(
    'config/system.ltx',
    encodeLike(dst.system.data, dst.system.text + '\r\n#include "' + path.replace('/', '\\') + '"\r\n'),
  )
  plan.warnings = [...warnings]
  plan.sections = [...blocks.keys()]
  return plan
}
