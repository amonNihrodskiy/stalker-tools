// Persist the parameters with the generated callback so the picker can reopen it.
function createQuestRules() {
  const rules = new Map()
  const modes = new WeakMap()
  const blocks = new Map()
  function key(rule) {
    const s = JSON.stringify(rule)
    let a = 1,
      b = 7
    for (let i = 0; i < s.length; i++) {
      a = Math.imul(a ^ s.charCodeAt(i), 16777619)
      b = Math.imul(b, 31) + s.charCodeAt(i)
    }
    return 'compass_quests.rule_' + (a >>> 0).toString(36) + '_' + (b >>> 0).toString(36)
  }
  function add(rule) {
    const id = key(rule)
    rules.set(id, rule)
    return id
  }
  async function load(src) {
    rules.clear()
    blocks.clear()
    try {
      const text = new TextDecoder().decode(await src.read('scripts/compass_quests.script'))
      for (const m of text.matchAll(/^-- COMPASS rule (\S+)\r?\nfunction (rule_\w+)\(/gm)) {
        try {
          const rule = JSON.parse(decodeURIComponent(m[1]))
          if (key(rule) === 'compass_quests.' + m[2]) add(rule)
        } catch {}
      }
    } catch {}
  }
  const saved = `function cq_read(k, fallback)
    return xr_logic.pstor_retrieve(db.actor, "cq_"..k, fallback)
end
function cq_save(k, v)
    xr_logic.pstor_store(db.actor, "cq_"..k, v)
end`
  // Capture death before unregister_npc erases the association. A missing
  // server object alone never counts as a kill.
  const camp = `function cq_camp(k, name, sid)
    local g
    if sid and alife():story_object(sid) then
        g = xr_gulag.get_gulag_by_sid(sid)
    else
        g = xr_gulag.get_gulag_by_name(name)
    end
    if not g or not g.npc_info then return false end
    local saved = cq_read(k, "")
    local ids, pending, seen = {}, {}, false
    for n in (string.gmatch or string.gfind)(saved, "%d+") do ids[tonumber(n)] = true end
    for id, info in pairs(g.npc_info) do
        if info.class_id and IsStalker(nil, info.class_id) then ids[id] = true end
    end
    for id in pairs(ids) do
        seen = true
        local obj = alife():object(id)
        local w = "watch_"..id
        if obj and obj:alive() then
            if cq_read(w,0) ~= 1 then cq_save(w,1) end
            table.insert(pending,id)
        elseif not obj and cq_read(w,0) ~= 2 then
            table.insert(pending,id)
        end
    end
    if not seen then return false end
    if #pending == 0 then return true end
    table.sort(pending)
    local next_ids = table.concat(pending,",")
    if saved ~= next_ids then cq_save(k,next_ids) end
    return false
end
local cq_old_death = smart_terrain.on_death
smart_terrain.on_death = function(id)
    if db.actor and db.storage[db.actor:id()] then
        local w = "watch_"..id
        if cq_read(w,0) == 1 then cq_save(w,2) end
    end
    return cq_old_death(id)
end`
  const tracking = `function cq_minutes()
    local origin = game.CTime()
    origin:set(2000,1,1,0,0,0,0)
    return math.floor(game.get_game_time():diffSec(origin)/60)
end
function cq_start(id)
    cq_save("start_"..id, tostring(cq_minutes()))
    for _, t in ipairs({"npc","monster"}) do cq_save(t.."_"..id,cq_read(t,0)) end
end
function cq_progress(id, t)
    if not cq_read("start_"..id,nil) then cq_start(id) end
    if t == "time" then return cq_minutes()-tonumber(cq_read("start_"..id,"0")) end
    return cq_read(t,0)-cq_read(t.."_"..id,0)
end
local cq_old_task = task_manager.task_callback
task_manager.task_callback = function(id, idx, state)
    if idx == 0 and state == task.in_progress and db.actor and db.storage[db.actor:id()] then cq_start(id) end
    return cq_old_task(id,idx,state)
end
local cq_old_kill = xr_statistic.addKillCount
xr_statistic.addKillCount = function(obj)
    if db.actor and db.storage[db.actor:id()] then
        local t = IsStalker(obj) and "npc" or "monster"
        cq_save(t,cq_read(t,0)+1)
    end
    return cq_old_kill(obj)
end`
  const comparator = ['>=', '<=', '==', '>', '<']
  function literal(s) {
    if (typeof s !== 'string' || !/^[\w.-]+$/.test(s)) throw Error('Недопустимый идентификатор условия')
    return '"' + s + '"'
  }
  function expression(rule) {
    const { kind, value, amount = 1, op = '>=' } = rule
    if (!Number.isSafeInteger(amount) || !comparator.includes(op)) throw Error('Проверьте порог условия')
    const compare = (s) => s + ' ' + op + ' ' + amount
    const name = literal(value ?? 'none')
    const sid = Number(value)
    const numeric = {
      money: 'actor:money()',
      health: 'actor.health',
      power: 'actor.power',
      radiation: 'actor.radiation',
      rank: 'actor:character_rank()',
      reputation: 'actor:character_reputation()',
      goodwill: 'relation_registry.community_goodwill(' + name + ',actor:id())',
      hour: 'level.get_time_hours()',
    }
    if (Object.hasOwn(numeric, kind))
      return compare(
        ['health', 'power', 'radiation'].includes(kind)
          ? 'math.floor(' + numeric[kind] + '*100+0.5)'
          : numeric[kind],
      )
    if (kind === 'camp') {
      if (rule.sid != null && (!Number.isInteger(rule.sid) || rule.sid < 0 || rule.sid >= 65535))
        throw Error('Проверьте ID лагеря')
      return (
        'cq_camp(task_id.."_"..tostring(objective).."_' +
        key(rule).split('.')[1] +
        '",' +
        name +
        ',' +
        (rule.sid ?? 'nil') +
        ')'
      )
    }
    if (['time', 'npc', 'monster'].includes(kind)) return compare('cq_progress(task_id,"' + kind + '")')
    if (kind === 'rain') return 'level.rain_factor() ' + (value === 'wet' ? '>' : '<=') + ' 0'
    if (kind === 'weather') return 'level.get_weather() == ' + name
    if (kind === 'location') return 'level.name() == ' + name
    if (kind === 'missing') return 'not has_alife_info(' + name + ')'
    if (kind === 'absent')
      return (
        '(function() local found=false actor:iterate_inventory(function(_,o) if o:section()==' +
        name +
        ' then found=true end end,actor) return not found end)()'
      )
    if (kind === 'equipped')
      return (
        '(function() for i=0,10 do local o=actor:item_in_slot(i) if o and o:section()==' +
        name +
        ' then return true end end return false end)()'
      )
    if (['completed', 'fail', 'in_progress'].includes(kind))
      return 'actor:get_task_state(' + name + ',0) == task.' + kind
    if (!Number.isInteger(sid) || sid < 0 || sid >= 65535) throw Error('Не указан Story ID')
    const server = 'alife():story_object(' + sid + ')'
    const object = 'level.object_by_id(obj.id)'
    const checks = {
      alive: 'obj.alive and obj:alive()',
      dead: 'obj.alive and not obj:alive()',
      wounded: 'npc and npc:alive() and npc:wounded()',
      enemy: 'npc and npc:alive() and npc:relation(actor)==game_object.enemy',
      inside: 'npc and npc:inside(actor:position())',
      distance: 'npc and ' + compare('npc:position():distance_to(actor:position())'),
    }
    if (!Object.hasOwn(checks, kind)) throw Error('Неизвестный тип условия')
    return (
      '(function() local obj=' +
      server +
      ' if not obj then return false end local npc=' +
      object +
      ' return ' +
      checks[kind] +
      ' end)()'
    )
  }
  function emit(id) {
    const rule = rules.get(id)
    if (!rule || blocks.has(id)) return
    const lines = [
      '-- COMPASS rule ' + encodeURIComponent(JSON.stringify(rule)),
      'function ' + id.split('.')[1] + '(task_id, objective)',
      '    local actor = db.actor',
      '    if not actor then return false end',
    ]
    if (rule.kind === 'group') {
      const terms = rule.infos.map((v) => 'has_alife_info(' + literal(v) + ')')
      for (const fn of rule.functions) {
        if (!/^[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*$/.test(fn)) throw Error('Проверьте функцию ' + fn)
        if (rules.get(fn)?.kind === 'group') throw Error('Вложенная группа условий')
        emit(fn)
        terms.push(fn + '(task_id, objective)')
      }
      if (!terms.length) throw Error('Нет условий')
      // Stateful checks must observe the world even when another term is false.
      terms.forEach((term, i) => lines.push('    local v' + i + ' = ' + term))
      lines.push('    return ' + terms.map((_, i) => 'v' + i).join(rule.mode === 'any' ? ' or ' : ' and '))
    } else {
      if (['camp', 'time', 'npc', 'monster'].includes(rule.kind)) blocks.set('compass_quests.cq_read', saved)
      if (rule.kind === 'camp') blocks.set('compass_quests.cq_camp', camp)
      if (['time', 'npc', 'monster'].includes(rule.kind)) blocks.set('compass_quests.cq_minutes', tracking)
      lines.push('    return ' + expression(rule))
    }
    blocks.set(id, lines.concat('end').join('\n'))
  }
  function unwrap(node) {
    for (const suffix of ['complete', 'fail']) {
      const tag = 'function_' + suffix
      for (const n of [...node.children].filter((x) => x.tagName === tag)) {
        const rule = rules.get(n.textContent.trim())
        if (rule?.kind !== 'group') continue
        setMode(node, suffix, rule.mode)
        for (const [prefix, items] of [
          ['infoportion_', rule.infos],
          ['function_', rule.functions],
        ]) {
          for (const value of items) {
            const next = node.ownerDocument.createElement(prefix + suffix)
            next.textContent = value
            n.before(next)
          }
        }
        n.remove()
      }
    }
  }
  function setMode(node, suffix, mode) {
    if (!modes.has(node)) modes.set(node, {})
    modes.get(node)[suffix] = mode
  }
  function mode(node, suffix) {
    return (
      modes.get(node)?.[suffix] ||
      (node.querySelector('function_' + suffix) && node.querySelector('infoportion_' + suffix)
        ? 'native'
        : 'all')
    )
  }
  function compile(node, clone, suffix) {
    const infos = [...clone.querySelectorAll('infoportion_' + suffix)]
    const functions = [...clone.querySelectorAll('function_' + suffix)]
    const values = (nodes) => nodes.map((n) => n.textContent.trim())
    const policy = mode(node, suffix)
    for (const id of values(functions)) emit(id)
    if (policy === 'native' || infos.length + functions.length < 2) return
    if (
      policy === 'all' &&
      (!infos.length || !functions.length) &&
      !values(functions).some((v) => rules.has(v))
    )
      return
    const id = add({ kind: 'group', mode: policy, infos: values(infos), functions: values(functions) })
    emit(id)
    for (const n of [...infos, ...functions]) n.remove()
    const fn = clone.ownerDocument.createElement('function_' + suffix)
    fn.textContent = id
    clone.append(fn)
  }
  return { rules, add, blocks, load, mode, setMode, compile, unwrap, emit, expression, comparator }
}
const QuestRules = createQuestRules()
