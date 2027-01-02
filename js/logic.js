const sleepPoses = ['Спать лёжа', 'Дремать сидя']

// SoC expands relative job paths with the smart terrain's name.
function logicPlan({ name, camp, roles, mode, flag, delay, condition, hit, death }) {
  const paths = [],
    jobs = [],
    sections = []
  const type = 'compass_' + name
  const beast = (kind) => kind === 'home' || kind === 'monster'
  const den = !!camp && beast(roles[0]?.day)
  if (camp)
    check(
      roles.every((r) => beast(r.day) === den && (r.night === 'same' || beast(r.night) === den)),
      'Для сталкеров и мутантов нужны разные лагеря',
    )
  const ident = (s) =>
    check(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s || ''), 'Нужно уникальное имя латиницей без пробелов')
  ident(name)
  function path(key, field, title, options = {}) {
    const short = 'cp_' + key + '_' + field.replace(/^path_/, '')
    const full = name + '_' + short
    paths.push({ name: full, field, title, ...options })
    return camp ? short : full
  }
  function state(role, i, shift, kind) {
    const key = i + 1 + '_' + shift,
      id = type + '_' + key
    const title =
      role.name +
      ' · ' +
      (role.night === 'same'
        ? 'Круглосуточно'
        : condition
          ? shift === 'night'
            ? 'После события'
            : 'До события'
          : shift === 'night'
            ? 'Ночь'
            : 'День') +
      ' · ' +
      logicKinds[kind]
    const shifts = role.night === 'same' ? 3 : shift === 'day' ? 1 : 2
    const route = (field, opt) => path(key, field, title, { shifts, ...opt })
    let scheme = 'walker',
      body
    if (kind === 'fire') {
      scheme = 'kamp'
      const center = route('center_point')
      body = 'center_point = ' + center + '\npath_walk = ' + route('path_walk') + '\nradius = 2'
    } else if (kind === 'sleep') {
      scheme = 'sleeper'
      // xr_sleeper selects the sit animation when wakeable is true.
      body = 'path_main = ' + route('path_main') + '\nwakeable = ' + (role[shift + 'Seated'] === true)
    } else if (kind === 'home') {
      scheme = 'mob_home'
      const { min, max, aggressive } = role[shift + 'Home']
      check(
        Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max > min,
        'Проверьте радиусы логова для ' + role.name + ' · внешний радиус должен быть больше внутреннего',
      )
      body =
        'path_home = ' +
        route('path_home', { min, max }) +
        '\nhome_min_radius = ' +
        min +
        '\nhome_max_radius = ' +
        max +
        (aggressive ? '\naggressive_home' : '')
    } else if (kind === 'monster') {
      scheme = 'mob_walker'
      body = 'path_walk = ' + route('path_walk', { multi: true })
    } else {
      const patrol = kind === 'patrol'
      body =
        'path_walk = ' +
        route('path_walk', { multi: patrol, paired: true }) +
        '\npath_look = ' +
        route('path_look', { look: true, action: patrol ? null : kind })
    }
    const active = scheme + '@' + id
    if (camp) {
      const section = 'logic@' + id
      jobs.push({
        section,
        npc: role.name,
        online: role[shift + 'Online'] === true,
        title,
        states: role.night === 'same' ? '0,1' : shift === 'day' ? '0' : '1',
      })
      sections.push('[' + section + ']\nactive = ' + active)
    }
    const result = { active, text: '[' + active + ']\n' + body }
    return result
  }
  let logic = ''
  if (roles.length) {
    const seen = new Set()
    roles.forEach((role, i) => {
      ident(role.name)
      check(roles.length <= 255, 'Не более 255 участников')
      check(!seen.has(role.name), 'Повторяется имя ' + role.name)
      seen.add(role.name)
      const a = state(role, i, 'day', role.day),
        b = role.night === 'same' ? null : state(role, i, 'night', role.night)
      if (!camp) {
        if (condition) ident(condition)
        const first = condition ? '-' + condition : '=is_day',
          second = condition ? '+' + condition : '!is_day'
        logic = '[logic]\nactive = ' + (b ? '{' + first + '} ' + a.active + ', ' + b.active : a.active)
        if (b) {
          a.text += '\non_info = {' + second + '} ' + b.active
          b.text += '\non_info = {' + first + '} ' + a.active
        }
        for (const [event, info] of [
          ['hit', hit],
          ['death', death],
        ])
          if (info) {
            ident(info)
            logic += '\non_' + event + ' = ' + event
            sections.push('[' + event + ']\non_info = %+' + info + '%')
          }
      }
      sections.push(a.text)
      if (b) sections.push(b.text)
    })
  } else {
    check(!camp, 'Выберите участников')
    if (mode !== 'teleport') ident(flag)
    const section = { door: 'ph_door', button: 'ph_button', teleport: 'sr_teleport' }[mode] || 'sr_idle'
    logic = '[logic]\nactive = ' + section + '\n\n[' + section + ']\n'
    if (mode === 'teleport')
      logic +=
        'point1 = ' +
        path('exit', 'point1', 'Выход') +
        '\nlook1 = ' +
        path('exit', 'look1', 'Направление', { look: true }) +
        '\ntimeout = 0'
    else if (mode === 'door')
      logic +=
        'locked = true\nclosed = true\non_info = {+' +
        flag +
        '} ph_door@open\n\n[ph_door@open]\nlocked = false\nclosed = false'
    else if (mode === 'on_actor_outside')
      logic += 'on_actor_inside = sr_idle@inside\n\n[sr_idle@inside]\non_actor_outside = nil %+' + flag + '%'
    else {
      if (mode === 'on_timer') check(Number.isInteger(delay) && delay > 0, 'Укажите время в миллисекундах')
      logic +=
        (mode === 'button' ? 'on_press' : mode) +
        ' = ' +
        (mode === 'on_timer' ? delay + ' | ' : '') +
        'nil %+' +
        flag +
        '%'
    }
  }
  const ltx = sections.join('\n\n')
  if (!camp) logic = [logic, ltx].filter(Boolean).join('\n\n')
  else logic = '[smart_terrain]\ntype = ' + type + '\ncapacity = ' + roles.length
  return { name, type, paths, jobs, logic, ltx, den }
}
const logicKinds = {
  guard: 'Охраняет',
  ward: 'Лидер на посту',
  sit: 'Сидит',
  fire: 'У костра',
  patrol: 'Патрулирует',
  sleep: 'Спит',
  binocular: 'Наблюдает в бинокль',
  wait: 'Стоит',
  monster: 'Обход по маршруту',
  home: 'Территория логова',
}
function campRestrictions(job) {
  const { in_rest = [], out_rest = [] } = job
  for (const list of [in_rest, out_rest])
    check(
      Array.isArray(list) && list.every((n) => typeof n === 'string' && /^[a-zA-Z0-9_.-]+$/.test(n)),
      'Недопустимое имя рестриктора',
    )
  check(!in_rest.some((n) => out_rest.includes(n)), 'Одна зона одновременно запрещает вход и выход')
  return 'in_rest="' + in_rest.join(',') + '", out_rest="' + out_rest.join(',') + '"'
}
function campScript(source, plan) {
  const { type, jobs } = plan
  check(!source.includes('"' + type + '"'), 'Этот лагерь уже зарегистрирован')
  const inject = (fn, min, body) => {
    const re = new RegExp('^([ \\t]*function[ \\t]+' + fn + '\\s*\\(([^)]*)\\)[^\\r\\n]*)', 'm')
    const match = source.match(re),
      args = match?.[2].split(',').map((x) => x.trim())
    check(args?.length >= min && args.every((x) => /^\w+$/.test(x)), 'Несовместимый скрипт гулагов · ' + fn)
    source = source.replace(re, () => match[1] + '\n    -- COMPASS ' + type + '\n    ' + body(...args) + '\n')
  }
  inject(
    'load_job',
    3,
    (list, gname, t) =>
      'if ' +
      t +
      ' == "' +
      type +
      '" then\n' +
      jobs
        .map(
          (j) =>
            '        table.insert(' +
            list +
            ', {section="' +
            j.section +
            '", idle=0, prior=10, state={' +
            j.states +
            '}, ' +
            campRestrictions(j) +
            (j.online === true ? ', online=true' : '') +
            ', predicate=function(info) return info.name == "' +
            j.npc +
            '" end})',
        )
        .join('\n') +
      '\n        return\n    end',
  )
  inject(
    'load_states',
    2,
    (g, t) =>
      'if ' +
      t +
      ' == "' +
      type +
      '" then\n        return function(gulag)\n            local h = level.get_time_hours()\n            if h >= 6 and h < 21 then return 0 end\n            return 1\n        end\n    end',
  )
  if (plan.den) {
    // Stock Escape declares just two parameters. xr_gulag passes rank and the server object too.
    source = source.replace(/^(\s*function[ \t]+checkMonster\s*\()([^)]*)\)/m, (line, start, params) => {
      const args = params.split(',').map((x) => x.trim())
      if (args.length < 2 || args.length >= 4) return line
      if (args.length === 2) args.push('compass_rank')
      args.push('compass_obj')
      check(new Set(args).size === 4, 'Конфликт параметров checkMonster')
      return start + args.join(', ') + ')'
    })
  }
  inject(
    plan.den ? 'checkMonster' : 'checkStalker',
    4,
    (c, t, r, obj) =>
      'if ' +
      t +
      ' == "' +
      type +
      '" then\n        return ' +
      obj +
      ' ~= nil and (' +
      [...new Set(jobs.map((j) => obj + ':name() == "' + j.npc + '"'))].join(' or ') +
      ')\n    end',
  )
  return source
}
// SoC dispatches registered gulag modules globally. Prefer the level's own
// module, then the stock Escape module for maps without a dedicated one.
async function campFiles(dir, level, expected) {
  const suffix =
    {
      l03u_agr_underground: 'agroprom_underground',
      l04_darkvalley: 'dark_valley',
      l04u_labx18: 'labx18',
      l05_bar: 'bar',
      l10u_bunker: 'radar_u',
    }[level] || level.replace(/^l\d+u?_/, '')
  const tasks = await LevelImport.existing(dir, 'config/misc/gulag_tasks.ltx')
  const includes = tasks ? decodeConfig(await LevelImport.bytes(tasks)) : null
  const xr = await LevelImport.existing(dir, 'scripts/xr_gulag.script')
  const modules = xr
    ? decodeConfig(await LevelImport.bytes(xr)).match(/level_gulags\s*=\s*\{([^}]+)\}/)?.[1]
    : null
  for (const module of new Set(expected ? [expected] : ['gulag_' + suffix, 'gulag_escape'])) {
    if (!/^gulag_[a-z0-9_]+$/i.test(module)) continue
    if (modules && !new RegExp('\\b' + module + '\\b').test(modules)) continue
    if (includes !== null && !new RegExp('^[ \\t]*#include\\s+"' + module + '\\.ltx"', 'im').test(includes))
      continue
    const paths = ['scripts/' + module + '.script', 'config/misc/' + module + '.ltx']
    const files = await Promise.all(paths.map((p) => LevelImport.existing(dir, p)))
    if (files.every(Boolean)) {
      const raw = await Promise.all(files.map((f) => LevelImport.bytes(f)))
      return { module, paths, raw, texts: raw.map(decodeConfig) }
    }
  }
  throw new Error(
    'Не найдена подключённая пара .script и .ltx для ' +
      (expected || 'gulag_' + suffix + ' или gulag_escape') +
      '. Проверьте scripts и config/misc.',
  )
}
async function stageCamps(dir, proj, before, writes, progress) {
  progress('Проверка лагерей', 0, 1)
  const sources = new Map()
  for (const plan of proj.camps.values()) {
    const module = plan.module || 'gulag_escape'
    if (!sources.has(module)) sources.set(module, await campFiles(dir, plan.file.slice(6, -4), module))
    const { texts } = sources.get(module)
    check(!proj.removedLevels.has(plan.file.slice(6, -4)), 'Локация лагеря удалена')
    const rows = (file) =>
      (proj.groups.get(file) || []).filter(
        (r) => !(file === plan.way ? proj.deletedRoutes : proj.deleted)?.has(r.id),
      )
    const objects = new Map(),
      required = new Set([plan.name, ...plan.jobs.map((j) => j.npc)])
    const zones = new Set(plan.jobs.flatMap((j) => [...(j.in_rest || []), ...(j.out_rest || [])]))
    for (const zone of zones) required.add(zone)
    for (const r of rows(plan.file)) {
      const v = values(r)
      if (!required.has(v.name)) continue
      check(!objects.has(v.name), 'Повторяется имя ' + v.name)
      if (zones.has(v.name))
        check(
          ['space_restrictor', 'script_zone'].includes(r.cls) && v.shapes,
          'Проверьте рестриктор ' + v.name,
        )
      objects.set(v.name, v.custom_data)
    }
    for (const zone of zones) check(objects.has(zone), 'Нет рестриктора ' + zone)
    check(objects.get(plan.name)?.includes('type = ' + plan.type), 'Изменён лагерь ' + plan.name)
    for (const j of plan.jobs)
      check(objects.get(j.npc)?.includes(plan.name + ' = true'), 'Проверьте участника ' + j.npc)
    const routes = new Set(rows(plan.way).map((r) => values(r).name || r.name))
    for (const p of plan.paths) check(routes.has(p.name), 'Нет пути ' + p.name)
    check(!texts[1].includes('[logic@' + plan.type + '_'), 'Конфликт секций ' + plan.type)
    texts[0] = campScript(texts[0], plan)
    texts[1] += '\n\n; COMPASS ' + plan.name + '\n' + plan.ltx + '\n'
  }
  for (const { paths, raw, texts } of sources.values())
    paths.forEach((p, i) => {
      before.set(p, raw[i])
      writes.set(p, LevelImport.encodeLike(raw[i], texts[i]))
    })
}

// Shift bits are the two mutually exclusive states of the smart terrain.
function sleepConflict(paths, path, xyz) {
  return (
    path.field === 'path_main' &&
    paths.find(
      (other) =>
        other !== path &&
        other.field === 'path_main' &&
        path.shifts & other.shifts &&
        other.points.some(
          (pt) =>
            Math.abs(pt.xyz[1] - xyz[1]) < 1.3 && Math.hypot(pt.xyz[0] - xyz[0], pt.xyz[2] - xyz[2]) < 0.45,
        ),
    )
  )
}
function mergeCampCenters(plan, ltx, paths) {
  const centers = new Map()
  const kept = paths.filter((p) => {
    if (p.field !== 'center_point') return true
    const key = p.points[0].xyz.join(',')
    const name = p.name.slice(plan.name.length + 1)
    if (!centers.has(key)) {
      centers.set(key, name)
      return true
    }
    ltx = ltx
      .split('\n')
      .map((line) => (line === 'center_point = ' + name ? 'center_point = ' + centers.get(key) : line))
      .join('\n')
    return false
  })
  return { ltx, paths: kept }
}
