const levels =
  'l01_escape l02_garbage l03_agroprom l03u_agr_underground l04_darkvalley l04u_labx18 l05_bar l06_rostok l08_yantar l08u_brainlab l07_military l10_radar l11_pripyat l12_stancia l12u_sarcofag l12u_control_monolith l12_stancia_2 l10u_bunker'.split(
    ' ',
  )
const graph = [
  0, 252, 416, 703, 811, 1109, 1168, 1308, 1438, 1529, 1545, 1862, 2117, 2273, 2402, 2467, 2517, 2661,
]
const prefixes = 'esc gar agr kat val dar bar ros yan x16 mil rad pri aes sar mon aes2 bun'.split(' ')
function check(ok, msg = 'Повреждённый файл или неподдерживаемая версия all.spawn') {
  if (!ok) throw Error(msg)
}
function parse(bytes, vertices = null) {
  const originalBytes = bytes
  let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const u = (i) => view.getUint32(i, true),
    short = (i) => view.getUint16(i, true)
  const traderRepairs = []
  let section = 'заголовок'
  function chunks(range) {
    check(range, 'Нет блока · ' + section)
    let [i, end] = range
    const out = new Map()
    while (i < end) {
      check(i + 8 <= end, 'Оборван заголовок · ' + section + ' · байт ' + i)
      const id = u(i),
        next = i + 8 + u(i + 4)
      check(next <= end, 'Оборван блок ' + id + ' · ' + section + ' · байт ' + i)
      check(!out.has(id), 'Повторный блок ' + id + ' · ' + section)
      out.set(id, [i + 8, next])
      i = next
    }
    return out
  }
  const root = chunks([0, bytes.length])
  check(root.has(0) && root.get(0)[1] - root.get(0)[0] >= 44, 'Нет полного заголовка all.spawn')
  const version = u(root.get(0)[0])
  check(
    version === 8 || (version === 10 && root.has(4) && typeof graphLevels === 'function'),
    'Версия all.spawn · ' + version + (version === 10 ? ' · нет встроенного графа' : ' · не поддерживается'),
  )
  if (version === 10) {
    const [a, b] = root.get(4)
    vertices = graphLevels(bytes.buffer.slice(bytes.byteOffset + a, bytes.byteOffset + b), bytes)
  }
  function records(c) {
    check(c.has(0) && c.has(1), 'Нет таблицы · ' + section)
    const r = chunks(c.get(1))
    check(r.size === u(c.get(0)[0]), 'Не совпадает число записей · ' + section)
    return r
  }
  section = 'объекты'
  const objects = records(chunks(root.get(1)))
  section = 'маршруты'
  const paths = records(chunks(root.get(3)))
  const decoder = new TextDecoder('windows-1251')
  const groups = new Map()
  function row(type, level, id, name, cls) {
    const file = type + '_' + (level || 'unknown') + '.ltx'
    if (!groups.has(file)) groups.set(file, [])
    const r = { id, name, cls, fields: new Map(), file }
    groups.get(file).push(r)
    return r
  }
  function stringAt(i, end) {
    let j = i
    while (j < end && bytes[j]) j++
    check(j < end, 'Не завершена строка · ' + section)
    return [decoder.decode(bytes.subarray(i, j)), j + 1]
  }
  // Every editable property points at the original packet. Unknown bytes stay intact.
  function reader(r, start, end, sizes = []) {
    let p = start,
      group = ''
    function read(key, type = 'u8', count = 1, hex = false) {
      const pos = p
      let value
      if (type === 'str') {
        const pair = stringAt(p, end)
        value = pair[0]
        p = pair[1]
      } else {
        const step = width[type]
        check(p + step * count <= end)
        const values = []
        for (let i = 0; i < count; i++, p += step) values.push(view['get' + methods[type]](p, true))
        value = count === 1 ? values[0] : values.join(',')
      }
      if (key)
        r.fields.set(key, {
          pos,
          end: p,
          type,
          count,
          group,
          sizes,
          value: hex && value ? '0x' + value.toString(16) : String(value),
        })
      return value
    }
    return {
      read,
      group: (g) => (group = g),
      left: () => end - p,
      skip: (n) => {
        p += n
        check(p <= end)
      },
      pos: () => p,
    }
  }
  function label(r, key, value, group = '') {
    r.fields.set(key, { value, group })
  }
  const stock =
    objects.size === 8660 &&
    paths.size === 4302 &&
    bytes.slice(12, 28).join() === '154,128,200,50,145,115,143,66,179,59,53,144,60,234,213,68'
  const byVertex = (g) =>
    vertices ? vertices[g] : g < 2800 ? levels[graph.findLastIndex((v) => g >= v)] : undefined
  for (const [id, c] of objects) {
    section = 'объект №' + id
    const rec = chunks(c),
      packets = chunks(rec.get(1)),
      [p, end] = packets.get(0),
      [update, last] = packets.get(1)
    check(
      short(p + 2) === 1 && p + 2 + short(p) === end && short(update) + update + 2 === last,
      'Неверная длина пакета · ' + section,
    )
    const [cls, j] = stringAt(p + 4, end),
      [name, k] = stringAt(j, end),
      pos = k + 2
    const modern = version === 10
    const packetVersion = short(pos + 34)
    check(
      modern ? [122, 128].includes(packetVersion) : packetVersion === 118,
      section + ' · ' + name + ' · неподдерживаемая версия пакета ' + packetVersion,
    )
    // The client data block precedes the spawn ID. Its length need not be zero.
    const clientSizeAt = pos + (modern ? 40 : 38)
    check(clientSizeAt + 6 <= end, 'Оборван пакет · ' + section)
    const sizeAt = clientSizeAt + 4 + short(clientSizeAt)
    check(
      sizeAt + 2 <= end && sizeAt + short(sizeAt) === end,
      'Неверная длина состояния · ' + section + ' · ' + name + ' · версия ' + packetVersion,
    )
    // v118 humans put the trader block BEFORE ALife. Mod section names are arbitrary.
    // Both identity strings and the displayed name may be non-empty.
    const start = sizeAt + 2
    function afterString(offset) {
      if (offset < start || offset >= end) return -1
      const zero = bytes.subarray(offset, end).indexOf(0)
      return zero < 0 ? -1 : offset + zero + 1
    }
    function alifeAt(offset) {
      if (offset < start || offset + 27 > end || u(offset + 6) !== 1) return false
      const tail = afterString(offset + 18)
      return tail >= 0 && tail + 8 <= end
    }
    let base = alifeAt(start) ? start : null
    if (base === null || last - update - 4 >= 52) {
      // Previous COMPASS v118 packets wrote flags=1 before an empty specific_character.
      const specificEnd = afterString(start + 4)
      const legacy = !modern && start + 9 < end && u(start + 4) === 1 && bytes[start + 8] === 0
      const profile = legacy ? start + 9 : specificEnd < 0 ? -1 : specificEnd + 4
      const stats = afterString(profile)
      const candidate = stats < 0 ? -1 : afterString(stats + 12)
      if (alifeAt(candidate)) {
        base = candidate
        if (legacy) {
          // Retain the unmodified input for backup and disk conflict checks.
          if (bytes === originalBytes) {
            bytes = new Uint8Array(bytes)
            view = new DataView(bytes.buffer)
          }
          bytes.set([0, 1], start + 4)
          traderRepairs.push(start + 4)
        }
      }
    }
    const human = base !== null && base !== start
    const level = base === null ? undefined : byVertex(short(base))
    const r = row('alife', level, id, name, cls)
    r.packet = { start: c[0] - 8, end: c[1], vertex: rec.get(0)[0], spawn: sizeAt - 2 }
    const sizes = [
      root.get(1)[0] - 4,
      chunks(root.get(1)).get(1)[0] - 4,
      c[0] - 4,
      rec.get(1)[0] - 4,
      p - 4,
      ~p,
    ]
    label(r, 'section_name', cls, 'cse_abstract')
    reader(r, j, k, sizes).read('name', 'str')
    const head = reader(r, pos, pos + 34)
    head.read('position', 'f', 3)
    head.read('direction', 'f', 3)
    head.skip(8)
    head.read('s_flags', 'u16', 1, true)
    if (base === null) {
      // The outer packet was validated. Keep opaque state and update bytes untouched.
      r.partial = r.opaque = true
      continue
    }
    const state = reader(r, start, end, [...sizes, ~sizeAt])
    const { read, group, skip, left } = state
    const str = (k) => read(k, 'str'),
      f = (k) => read(k, 'f'),
      vec = (k) => read(k, 'f', 3)
    const word = (k) => read(k, 'u16'),
      int = (k) => read(k, 'u32'),
      flag = (k) => read(k, 'u32', 1, true)
    function trader() {
      group('cse_alife_trader_abstract')
      int('money')
      str('specific_character')
      flag('trader_flags')
      str('character_profile')
      int('community_index')
      int('rank')
      int('reputation')
      str('character_name')
    }
    if (human) trader()
    group('cse_alife_object')
    word('game_vertex_id')
    f('distance')
    skip(4)
    int('level_vertex_id')
    flag('object_flags')
    str('custom_data')
    int('story_id')
    int('spawn_story_id')
    const upd = reader(r, update + 4, last)
    upd.group('update')
    const U = (k, t, n, h) => upd.read('upd:' + k, t, n, h)
    const z = upd.left()
    function skeleton() {
      group('cse_ph_skeleton')
      str('skeleton_name')
      read('skeleton_flags')
      word('skeleton_source_id')
    }
    function special() {
      const cls = human ? 'stalker' : r.cls
      if (
        /^(anomal_zone$|camp_zone$|campfire$|smart_cover$|sim_faction$|zone_|fireball_zone|script_zone|space_restrictor|smart_terrain|respawn|level_changer|climable_object)/.test(
          cls,
        )
      ) {
        group('cse_shape')
        const count = read()
        label(r, 'shapes', Array.from({ length: count }, (_, i) => 'shape' + i).join(','), 'cse_shape')
        for (let i = 0; i < count; i++) {
          const key = 'shape' + i + ':',
            box = read()
          check(box < 2)
          label(r, key + 'type', box ? 'box' : 'sphere', 'cse_shape')
          if (box) for (const axis of ['x', 'y', 'z']) vec(key + 'axis_' + axis)
          vec(key + 'offset')
          if (!box) f(key + 'radius')
        }
        if (cls === 'climable_object' || cls === 'smart_cover') return
        group('cse_alife_space_restrictor')
        read('restrictor_type')
        if (cls === 'level_changer') {
          group('cse_alife_level_changer')
          word('dest_game_vertex_id')
          int('dest_level_vertex_id')
          vec('dest_position')
          vec('dest_direction')
          str('dest_level_name')
          str('dest_graph_point')
          read('silent_mode')
        } else if (left() >= 20 && /^(zone_|fireball_zone)/.test(cls)) {
          group('cse_alife_custom_zone')
          f('max_power')
          int('owner_id')
          int('enabled_time')
          int('disabled_time')
          int('start_time_shift')
          if (cls === 'fireball_zone') str('motion_name')
          else if (left() >= 10) {
            group('cse_alife_anomalous_zone')
            f('offline_interactive_radius')
            word('artefact_spawn_count')
            flag('artefact_position_offset')
            if (cls.startsWith('zone_burning_fuzz')) {
              str('visual_name')
              read('visual_flags')
              str('idle_animation')
              str('attack_animation')
            }
          }
        }
        return
      }
      group('cse_visual')
      str('visual_name')
      read('visual_flags')
      if (cls === 'breakable_object') f('health')
      else if (cls === 'm_trader') trader()
      else if (cls === 'm_car') {
        skeleton()
        f('health')
      } else if (cls === 'helicopter') {
        str('motion_name')
        skeleton()
        str('startup_animation')
        str('engine_sound')
      } else if (cls.startsWith('physic_')) {
        skeleton()
        group('cse_alife_object_physic')
        flag('physic_type')
        f('mass')
        str('fixed_bones')
      } else if (cls === 'lights_hanging_lamp') {
        skeleton()
        group('cse_alife_object_hanging_lamp')
        flag('main_color')
        f('main_brightness')
        str('main_color_animator')
        f('main_range')
        read('light_flags', 'u16', 1, true)
        str('startup_animation')
        str('lamp_fixed_bones')
        f('health')
        f('main_virtual_size')
        f('ambient_radius')
        f('ambient_power')
        str('ambient_texture')
        str('main_texture')
        str('main_bone')
        f('main_cone_angle')
        str('glow_texture')
        f('glow_radius')
        str('ambient_bone')
      } else if (z >= 40) {
        group('cse_alife_creature_abstract')
        const teams = ['g_team', 'g_squad', 'g_group']
        for (const k of teams) read(k)
        f('health')
        for (const k of ['dynamic_out_restrictions', 'dynamic_in_restrictions']) {
          const count = int()
          if (count) read(k, 'u16', count)
          else label(r, k, '')
        }
        skip(10)
        U('health', 'f')
        U('timestamp', 'u32', 1, true)
        U('creature_flags', 'u8', 1, true)
        U('position', 'f', 3)
        U('o_model', 'f')
        U('o_torso', 'f', 3)
        for (const k of teams) U(k)
        if (cls === 'actor') {
          trader()
          skeleton()
          U('actor_state', 'u16', 1, true)
          for (const key of ['accel', 'velocity']) {
            U('actor_' + key + '_header', 'u16')
            U('actor_' + key + '_data', 'f')
          }
          U('actor_radiation', 'f')
          U('actor_weapon')
          U('num_items', 'u16')
        } else if (z >= 52) {
          group('cse_alife_monster_abstract')
          str('base_out_restrictors')
          str('base_in_restrictors')
          skip(3)
          U('next_game_vertex_id', 'u16')
          U('prev_game_vertex_id', 'u16')
          U('distance_from_point', 'f')
          U('distance_to_point', 'f')
          if (human) {
            group('cse_alife_human_abstract')
            for (const n of [5, 4]) {
              check(int() === n)
              read('predicate' + n, 'u8', n)
            }
            U('start_dialog', 'str')
          }
          skeleton()
        }
      } else if (z) {
        group('cse_alife_item')
        f('condition')
        const items = U('num_items', 'u8', 1, true)
        if (items) {
          U('ph_position', 'f', 3)
          U('ph_rotation', 'u8', 4)
          if (!(items & 128)) U('ph_linear_vel', 'u8', 3)
        }
        if (cls.startsWith('ammo_')) {
          word('ammo_left')
          U('ammo_left', 'u16')
        } else if (z === 10 || z === 11) {
          word('ammo_current')
          word('ammo_elapsed')
          read('weapon_state')
          read('addon_flags')
          read('ammo_type')
          U('condition')
          U('weapon_flags')
          U('ammo_elapsed', 'u16')
          for (const k of ['addon_flags', 'ammo_type', 'weapon_state', 'weapon_zoom', 'current_fire_mode'])
            U(k)
          if (upd.left()) U('ammo_ids')
        } else if (upd.left() === 1) U('condition')
      }
    }
    const before = r.fields.size
    try {
      special()
    } catch (err) {
      if (
        err instanceof RangeError ||
        err.message.startsWith('Повреждённый') ||
        err.message.startsWith('Не завершена строка')
      ) {
        // Keep a read-only preview hint when the rest of a prop packet is opaque.
        const visual = r.fields.get('visual_name')?.value
        if (modern && /^dynamics[\\/]/i.test(visual)) r.modelHint = visual
        for (const key of [...r.fields.keys()].slice(before)) r.fields.delete(key)
        r.partial = true
      } else throw err
    }
  }
  // A path without graph coordinates may be named by a single level's logic.
  const references = new Map()
  for (const [file, rows] of groups) {
    const level = file.slice(6, -4)
    for (const r of rows) {
      for (const token of r.fields.get('custom_data')?.value.match(/[a-z0-9_]+/gi) || []) {
        if (!references.has(token)) references.set(token, level)
        else if (references.get(token) !== level) references.set(token, null)
      }
    }
  }
  for (const [id, c] of paths) {
    section = 'маршрут №' + id
    const rec = chunks(c),
      [name] = stringAt(...rec.get(0)),
      body = chunks(rec.get(1)),
      points = []
    let level
    for (const [n, chunk] of records(body)) {
      const [p, end] = chunks(chunk).get(1),
        [, pos] = stringAt(p, end)
      check(pos + 22 === end, 'Неверная точка ' + n + ' · ' + section + ' · ' + name)
      if (u(pos + 16) !== 0xffffffff) level ??= byVertex(short(pos + 20))
      points.push({ n, p, end })
    }
    const ref = references.get(name)
    const guess =
      ref || (vertices ? undefined : levels[prefixes.findLastIndex((v) => name.toLowerCase().startsWith(v))])
    const r = row('way', level || guess, id, name, 'way')
    r.range = [c[0] - 8, ...rec.get(0), c[1]]
    r.guessed = !level && guess ? (ref ? 'по логике' : 'по имени') : ''
    label(r, 'points', points.map(({ n }) => 'p' + n).join(','))
    for (const { n, p, end } of points) {
      const { read, group } = reader(r, p, end),
        key = 'p' + n + ':'
      group('p' + n)
      read(key + 'name', 'str')
      read(key + 'position', 'f', 3)
      read(key + 'flags', 'u32', 1, true)
      read(key + 'level_vertex_id', 'u32')
      read(key + 'game_vertex_id', 'u16')
    }
    if (body.has(2)) {
      const edges = reader(r, ...body.get(2))
      while (edges.left()) {
        const n = edges.read(null, 'u32'),
          count = edges.read(null, 'u32'),
          links = []
        for (let i = 0; i < count; i++)
          links.push('p' + edges.read(null, 'u32') + '(' + edges.read(null, 'f') + ')')
        label(r, 'p' + n + ':links', links.join(','), 'links')
      }
    }
  }
  const alife = chunks(root.get(1))
  const table = {
    start: alife.get(1)[0],
    end: alife.get(1)[1],
    hasEdges: alife.has(2) && alife.get(2)[0] !== alife.get(2)[1],
    sizes: [root.get(1)[0] - 4, alife.get(1)[0] - 4],
    counts: [root.get(0)[0] + 36, alife.get(0)[0]],
  }
  return {
    groups,
    opaque: (groups.get('alife_unknown.ltx') || []).filter((r) => r.opaque).length,
    objects: objects.size,
    paths: paths.size,
    stock,
    bytes: originalBytes,
    traderRepairs,
    vertices,
    table,
    version,
    added: [],
    deleted: new Set(),
    spotEdits: new Map(),
    deletedRoutes: new Set(),
    copies: [],
    removedLevels: new Set(),
    purgedLevels: new Map(),
    aiEdits: new Map(),
    camps: new Map(),
    logicFiles: new Map(),
  }
}
const methods = { u8: 'Uint8', u16: 'Uint16', u32: 'Uint32', f: 'Float32' }
const width = { u8: 1, u16: 2, u32: 4, f: 4 }

// Keep the editor label separate from the engine's smart terrain name.
function campLabel(data) {
  return /^; compass_camp = ([^\r\n]+)/m.exec(data || '')?.[1].trim() || ''
}
function campComment(text) {
  const label = text.trim()
  check(
    !/[\r\n\[\]]/.test(label) && [...label].every((c) => cp1251.has(c)),
    'В названии лагеря используйте символы Windows-1251 без квадратных скобок',
  )
  return label ? '; compass_camp = ' + label : ''
}
function renderSection(r) {
  let text = '[' + (r.cls === 'way' ? r.name : r.id) + ']',
    last = ''
  for (const [key, field] of r.fields) {
    if (field.group && field.group !== last) {
      last = field.group
      text += '\n\n; ' + last + ' properties'
    }
    const v = field.value.replace(/\r\n?/g, '\n')
    text += '\n' + key + ' = ' + (key === 'custom_data' ? '<<END\n' + v + '\nEND' : v)
  }
  return text
}
const cp1251 = new Map()
const encoding = new TextDecoder('windows-1251')
for (let i = 0; i < 256; i++) cp1251.set(encoding.decode(Uint8Array.of(i)), i)
function shapeFields(type) {
  return type === 'box' ? ['axis_x', 'axis_y', 'axis_z', 'offset'] : ['offset', 'radius']
}
function sectionChanges(r, text) {
  const original = renderSection(r).split('\n'),
    lines = text.split('\n')
  const changes = []
  let i = 0,
    j = 0
  while (i < original.length) {
    const line = original[i++],
      input = lines[j++]
    if (line === 'custom_data = <<END') {
      check(input === line, 'Сохраните начало блока custom_data')
      const a = original.indexOf('END', i),
        b = lines.indexOf('END', j)
      check(a >= 0 && b >= 0, 'Нет строки END в custom_data')
      const v = lines.slice(j, b).join('\n')
      if (v !== original.slice(i, a).join('\n')) change('custom_data', v)
      i = a + 1
      j = b + 1
    } else if (
      input !== line &&
      /^shape\d+:type = /.test(line) &&
      /^(space_restrictor|script_zone)/.test(r.cls)
    ) {
      const prefix = line.split('type = ')[0]
      const type = input?.slice(line.indexOf(' = ') + 3)
      check(['box', 'sphere'].includes(type) && input === prefix + 'type = ' + type, 'Проверьте форму зоны')
      const previous = shapeFields(r.fields.get(prefix + 'type').value)
      const first = r.fields.get(prefix + previous[0])
      const last = r.fields.get(prefix + previous.at(-1))
      i += previous.length
      const data = new Uint8Array(type === 'box' ? 49 : 17)
      data[0] = Number(type === 'box')
      const view = new DataView(data.buffer)
      let at = 1
      for (const key of shapeFields(type)) {
        const start = prefix + key + ' = '
        const row = lines[j++]
        check(row?.startsWith(start), 'Нет поля ' + start)
        const parts = row.slice(start.length).split(',')
        check(parts.length === (key === 'radius' ? 1 : 3), 'Проверьте ' + key)
        for (const part of parts) {
          check(
            part.trim() && Number.isFinite(Math.fround(+part)) && (key !== 'radius' || +part > 0),
            'Проверьте ' + key,
          )
          view.setFloat32(at, +part, true)
          at += 4
        }
      }
      changes.push({ pos: first.pos - 1, end: last.end, sizes: first.sizes, data })
    } else if (input !== line) {
      const at = line.indexOf(' = ')
      check(
        at > 0 && input?.startsWith(line.slice(0, at + 3)),
        'Сохраните структуру строки ' + j + ' и порядок полей',
      )
      change(line.slice(0, at), input.slice(at + 3))
    }
  }
  check(j === lines.length, 'Лишние строки после секции')
  return changes
  function change(key, value) {
    const field = r.fields.get(key)
    check(
      field?.type && !(field.type === 'str' && !field.sizes.length),
      'Поле ' + key + ' доступно только для чтения',
    )
    const { pos, end, type, count, sizes } = field
    let data
    if (type === 'str') {
      data = Uint8Array.from([...value, '\0'], (c) => {
        check(cp1251.has(c), 'Символ не входит в Windows-1251')
        return cp1251.get(c)
      })
      check(!value.includes('\0') && data.length <= 65535, 'Недопустимая строка ' + key)
    } else {
      const vals = value.split(',').map((v) => v.trim()),
        error = 'Проверьте значение ' + key
      check(vals.length === count, error)
      data = new Uint8Array(end - pos)
      const view = new DataView(data.buffer)
      vals.forEach((s, n) => {
        const valid =
          type === 'f'
            ? /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Number.isFinite(Math.fround(+s))
            : /^(?:0x[\da-f]+|\d+)$/i.test(s) && +s < 2 ** (width[type] * 8)
        check(valid, error)
        view['set' + methods[type]](n * width[type], +s, true)
      })
    }
    changes.push({ pos, end, data, sizes })
  }
}
// Keep editor IDs stable until assembly. Rebuild the vertex table in order,
// then resolve field offsets against the new packets before applying drafts.
function extendSpawn(project, drafts) {
  const { bytes, added, table, objects, vertices, deleted } = project
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const rows = []
  for (const list of project.groups.values()) for (const r of list) if (r.packet && !r.template) rows.push(r)
  rows.sort((a, b) => a.id - b.id)
  rows.push(...added)
  const kept = rows.filter((r) => !deleted.has(r.id))
  if (deleted.size)
    check(!table.hasEdges, 'Удаление в спавне с непустым графом связей ALife пока не поддерживается')
  check(
    kept.length < 65535 &&
      table.counts.every((p) => view.getUint32(p, true) === objects) &&
      rows.every((r, i) => r.id === i),
    'Неизвестная нумерация объектов',
  )
  const delta = kept.reduce((sum, r) => sum + r.packet.end - r.packet.start, 0) - (table.end - table.start)
  check(bytes.length + delta <= 32000000, 'Превышен размер спавна')
  const out = new Uint8Array(bytes.length + delta),
    dest = new DataView(out.buffer)
  out.set(bytes.subarray(0, table.start))
  const ids = new Map()
  let at = table.start
  for (const [id, r] of kept.entries()) {
    const { start, end, vertex, spawn } = r.packet
    const origin = r.raw || bytes,
      src = r.raw ? new DataView(origin.buffer) : view
    const originalId = r.template?.id ?? r.id
    check(
      src.getUint16(vertex, true) === originalId && src.getUint16(spawn, true) === originalId,
      'Неизвестная схема ID спавна',
    )
    out.set(origin.subarray(start, end), at)
    dest.setUint32(at, id, true)
    for (const p of [vertex, spawn]) dest.setUint16(at + p - start, id, true)
    ids.set(r.id, id)
    at += end - start
  }
  out.set(bytes.subarray(table.end), at)
  for (const p of table.sizes) dest.setUint32(p, view.getUint32(p, true) + delta, true)
  for (const p of table.counts) dest.setUint32(p, kept.length, true)
  const expanded = parse(out, vertices),
    remapped = new Map(),
    lookup = new Map()
  check(
    expanded.objects === kept.length && expanded.paths === project.paths,
    'Ошибка проверки числа объектов',
  )
  for (const list of expanded.groups.values())
    for (const r of list) lookup.set((r.packet ? 'a' : 'w') + r.id, r)
  for (const r of new Set([...drafts.keys(), ...added])) {
    if (r.packet && deleted.has(r.id)) continue
    const row = lookup.get(r.packet ? 'a' + ids.get(r.id) : 'w' + r.id)
    check(row, 'Не удалось найти секцию ' + r.id)
    let text = drafts.get(r) ?? r.initial
    if (r.packet && r.id !== row.id) {
      check(text.startsWith('[' + r.id + ']\n'), 'Проверьте заголовок секции ' + r.id)
      text = '[' + row.id + ']' + text.slice(text.indexOf('\n'))
    }
    remapped.set(row, text)
  }
  return assemble(expanded, remapped)
}
function isDoor(visual) {
  return /(?:^|[\\/_-])(?:doors?|dver|doorway)(?:[_.\\/0-9-]|$)/i.test(visual || '')
}
function removedRoutes(project) {
  const ids = new Set(project.deletedRoutes)
  for (const level of project.removedLevels || [])
    for (const r of project.groups.get('way_' + level + '.ltx') || []) ids.add(r.id)
  return ids
}
// Patrol records have their own chunk IDs, independent of object IDs.
function routeTable(bytes) {
  const src = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const read = (p) => src.getUint32(p, true)
  function find(start, end, key) {
    for (let p = start; p < end; p += 8 + read(p + 4)) if (read(p) === key) return p
    throw Error('Нет таблицы маршрутов')
  }
  const root = find(0, bytes.length, 3),
    end = root + 8 + read(root + 4)
  const count = find(root + 8, end, 0) + 8,
    list = find(root + 8, end, 1),
    limit = list + 8 + read(list + 4)
  return { root, count, list, limit, read }
}
// SoC v8 path. Look points are independent, patrol walk points form a loop.
// Parse our record through the regular reader to get editable field offsets.
function singleWaypoint(name, point) {
  check(/^[a-zA-Z0-9_]{1,120}$/.test(name), 'Недопустимое имя пути')
  const word = (n) => [n & 255, (n >>> 8) & 255],
    int = (n) => [...word(n), ...word(n >>> 16)]
  const chunk = (id, data) => [...int(id), ...int(data.length), ...data]
  const string = (s) => [...new TextEncoder().encode(s), 0]
  const table = (record, count = 0, edges = []) => [
    ...chunk(0, int(count)),
    ...chunk(1, record),
    ...chunk(2, edges),
  ]
  const points = point.points || [point],
    links = []
  check(points.length > 0 && points.length <= 32, 'Допустимо от 1 до 32 точек')
  // Reverse legs need distinct vertices: two outgoing edges would randomize the walk.
  const walk =
    point.loop && point.reverse
      ? points.concat(
          points
            .slice(1, -1)
            .reverse()
            .map((p, j) => ({
              ...p,
              label:
                'wp' + String(points.length + j).padStart(2, '0') + (p.label?.replace(/^[^|]*/, '') || ''),
            })),
        )
      : points
  const rows = walk.flatMap((point, i) => {
    const { xyz, level_vertex_id: node, game_vertex_id: vertex } = point
    check(
      xyz.length === 3 &&
        xyz.every((n) => Number.isFinite(Math.fround(n))) &&
        Number.isInteger(node) &&
        node >= 0 &&
        node < 4294967295 &&
        Number.isInteger(vertex) &&
        vertex >= 0 &&
        vertex < 65535,
      'Проверьте точку пути',
    )
    const pos = new Uint8Array(12)
    xyz.forEach((n, j) => new DataView(pos.buffer).setFloat32(j * 4, n, true))
    const label = point.label || 'name00'
    check(/^[a-zA-Z0-9_|=*.]+$/.test(label), 'Проверьте действие точки')
    const fields = [...string(label), ...pos, ...int(point.flags || 0), ...int(node), ...word(vertex)]
    return chunk(i, [...chunk(0, int(i)), ...chunk(1, fields)])
  })
  if (point.loop && walk.length > 1)
    walk.forEach((_, i) => links.push(...int(i), ...int(1), ...int((i + 1) % walk.length), 0, 0, 128, 63))
  const path = chunk(0, [...chunk(0, string(name)), ...chunk(1, table(rows, walk.length, links))])
  const rawRoute = Uint8Array.from([
    ...chunk(0, [...int(8), ...Array(40).fill(0)]),
    ...chunk(1, table([])),
    ...chunk(3, table(path, 1)),
  ])
  const route = parse(rawRoute).groups.values().next().value[0]
  return { ...route, rawRoute }
}
function copyRoute(proj, spec) {
  const source = spec.point
    ? singleWaypoint(spec.name, spec.point)
    : proj.groups.get(spec.file).find((r) => r.id === spec.source)
  if (!proj.groups.has(spec.file)) proj.groups.set(spec.file, [])
  const rows = proj.groups.get(spec.file)
  const r = { ...source, file: spec.file, id: proj.paths + proj.copies.length, name: spec.name }
  rows.push(r)
  proj.copies.push(spec)
  return r
}
function expandRoutes(proj, drafts) {
  const { bytes } = proj,
    { root, count, list, limit, read } = routeTable(bytes)
  const parts = proj.copies.map(({ file }, i) => {
    const id = proj.paths + i,
      r = proj.groups.get(file).find((r) => r.id === id)
    const [a, b, c, d] = r.range,
      name = new TextEncoder().encode(r.name + '\0')
    const raw = new Uint8Array(d - a + name.length - (c - b))
    const origin = r.rawRoute || bytes
    raw.set(origin.subarray(a, b))
    raw.set(name, b - a)
    raw.set(origin.subarray(c, d), b - a + name.length)
    const view = new DataView(raw.buffer)
    view.setUint32(0, id, true)
    view.setUint32(4, raw.length - 8, true)
    view.setUint32(b - a - 4, name.length, true)
    return raw
  })
  const delta = parts.reduce((n, p) => n + p.length, 0)
  check(bytes.length + delta <= 32000000, 'Превышен размер спавна')
  const out = new Uint8Array(bytes.length + delta),
    view = new DataView(out.buffer)
  out.set(bytes.subarray(0, limit))
  let at = limit
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  out.set(bytes.subarray(limit), at)
  for (const p of [root + 4, list + 4]) view.setUint32(p, read(p) + delta, true)
  view.setUint32(count, proj.paths + parts.length, true)
  const expanded = parse(out, proj.vertices),
    lookup = new Map()
  for (const rows of expanded.groups.values()) for (const r of rows) if (r.cls === 'way') lookup.set(r.id, r)
  const remap = new Map([...drafts].map(([r, text]) => [r.cls === 'way' ? lookup.get(r.id) : r, text]))
  return assemble({ ...proj, bytes: out, paths: expanded.paths, copies: [] }, remap)
}
function stripRoutes(bytes, ids, project) {
  const { root, count, list, limit, read } = routeTable(bytes)
  const output = bytes.slice(),
    dest = new DataView(output.buffer)
  let at = list + 8,
    n = 0
  for (let p = at; p < limit; ) {
    const next = p + 8 + read(p + 4)
    if (!ids.has(read(p))) {
      output.set(bytes.subarray(p, next), at)
      dest.setUint32(at, n++, true)
      at += next - p
    }
    p = next
  }
  output.set(bytes.subarray(limit), at)
  const delta = limit - at
  for (const p of [root + 4, list + 4]) dest.setUint32(p, read(p) - delta, true)
  dest.setUint32(count, n, true)
  const result = output.slice(0, bytes.length - delta)
  check(parse(result, project.vertices).paths === project.paths - ids.size, 'Ошибка удаления маршрутов')
  return result
}
function assemble(project, drafts) {
  if (project.copies?.length) return expandRoutes(project, drafts)
  const removed = removedRoutes(project)
  if (removed.size) {
    const keep = new Map([...drafts].filter(([r]) => r.packet || !removed.has(r.id)))
    return stripRoutes(
      assemble({ ...project, deletedRoutes: new Set(), removedLevels: new Set() }, keep),
      removed,
      project,
    )
  }
  if (project.added.length || project.deleted.size) return extendSpawn(project, drafts)
  const changes = [],
    deltas = new Map()
  for (const [row, text] of drafts) {
    try {
      changes.push(...sectionChanges(row, text))
    } catch (err) {
      throw Error(row.file + ' [' + row.id + '] ' + err.message)
    }
  }
  const bytes = project.bytes.slice(),
    view = new DataView(bytes.buffer)
  for (const pos of project.traderRepairs || []) bytes.set([0, 1], pos)
  let length = bytes.length
  for (const { pos, end, data, sizes } of changes) {
    const delta = data.length - (end - pos)
    length += delta
    if (delta) for (const key of sizes) deltas.set(key, (deltas.get(key) || 0) + delta)
  }
  check(length <= 64000000, 'Превышен размер файла')
  // Negative keys address the two nested 16-bit packet lengths.
  for (const [key, delta] of deltas) {
    if (key < 0) {
      const size = view.getUint16(~key, true) + delta
      check(size > 0 && size <= 65535, 'Слишком длинная секция')
      view.setUint16(~key, size, true)
    } else view.setUint32(key, view.getUint32(key, true) + delta, true)
  }
  const out = new Uint8Array(length)
  let from = 0,
    to = 0
  for (const { pos, end, data } of changes.sort((a, b) => a.pos - b.pos)) {
    check(pos >= from)
    out.set(bytes.subarray(from, pos), to)
    to += pos - from
    out.set(data, to)
    to += data.length
    from = end
  }
  out.set(bytes.subarray(from), to)
  if (changes.length) {
    const result = parse(out, project.vertices)
    check(
      result.objects === project.objects && result.paths === project.paths,
      'Ошибка повторной проверки сборки',
    )
  }
  return out
}
