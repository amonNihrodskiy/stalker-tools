const fs = require('node:fs'),
  test = require('node:test'),
  assert = require('node:assert/strict')
const read = (file) => fs.readFileSync(file, 'utf8')
const { logicPlan, campScript, logicReplace, copyRoute, parse, assemble, renderSection, freshPacket } =
  Function(
    [
      read('spawn.js'),
      read('create.js').split('const schemas')[0],
      read('logic.js'),
      read('logic-studio.js'),
      read('map.js')
        .split('function blocks(text)')[1]
        .split('function showXYZ')[0]
        .replace(/^/, 'function blocks(text)'),
      'return {logicPlan,campScript,logicReplace,copyRoute,parse,assemble,renderSection,freshPacket}',
    ].join('\n'),
  )()
const name = 'esc_test',
  roles = [
    { name: 'esc_guard', day: 'guard', night: 'fire' },
    { name: 'esc_boss', day: 'ward', night: 'same' },
  ]
test('solo day and night use full patrol names and switch both ways', () => {
  const p = logicPlan({ name, roles: roles.slice(0, 1) })
  assert.match(p.logic, /active = \{=is_day\} walker@compass_esc_test_1_day, kamp@compass_esc_test_1_night/)
  assert.match(p.logic, /on_info = \{!is_day\}/)
  assert.match(p.logic, /on_info = \{=is_day\}/)
  for (const path of p.paths) assert.ok(p.logic.includes(path.name))
})
test('named camp jobs, states and short paths match full names', () => {
  const p = logicPlan({ name, camp: true, roles })
  assert.equal(p.jobs.length, 3)
  assert.match(p.logic, /capacity = 2/)
  for (const path of p.paths) assert.ok(p.ltx.includes(' = ' + path.name.slice(name.length + 1)))
  const source =
    'function load_job(sj,gname,type,squad,groups)\r\nend\r\nfunction load_states(gname,type)\r\nend\r\nfunction checkStalker(community,gtype,rank,obj)\r\nend'
  const lua = campScript(source, p)
  assert.match(lua, /state=\{0,1\}.*info.name == "esc_boss"/)
  assert.match(lua, /obj:name\(\) == "esc_guard"/)
  assert.throws(() => campScript(lua, p))
  assert.throws(() => campScript('', p))
  assert.throws(() => logicPlan({ name, camp: true, roles: [roles[0], roles[0]] }))
})
test('camp membership preserves spawn inventory and removes old logic', () => {
  const old =
    '[logic]\nactive = walker\n[walker]\npath_walk = old\n[spawn]\nconserva\n[smart_terrains]\nnone = true'
  const result = logicReplace(
    logicReplace(old, 'logic', ''),
    'smart_terrains',
    '[smart_terrains]\nesc_test = true',
  )
  assert.equal(result, '[spawn]\nconserva\n\n[smart_terrains]\nesc_test = true')
})
test('new terrain and cyclic patrol survive binary compilation including stop flags', () => {
  const project = parse(freshPacket({ kind: 'camp', cls: 'smart_terrain' }).raw)
  const points = [0, 1, 2].map((i) => ({
    xyz: [i, 1, 1],
    level_vertex_id: 10 + i,
    game_vertex_id: 83,
    flags: i === 1 ? 2 : 0,
    label: i === 1 ? 'wp01|a=binocular|t=5000' : 'wp0' + i,
  }))
  const file = 'way_l01_escape.ltx'
  copyRoute(project, { name: 'esc_test_patrol', file, point: { points, loop: true } })
  const result = parse(assemble(project, new Map()))
  const text = renderSection(result.groups.get(file)[0])
  assert.match(text, /p2:links = p0\(1\)/)
  assert.match(text, /p1:name = wp01\|a=binocular\|t=5000/)
  assert.match(text, /p1:flags = (?:0x)?0*2/)
  assert.equal(result.objects, 1)
})
test('restrictor waits for entry before firing exit event', () => {
  const p = logicPlan({ name, roles: [], mode: 'on_actor_outside', flag: 'esc_gone' })
  assert.match(p.logic, /on_actor_inside = sr_idle@inside/)
  assert.match(p.logic, /on_actor_outside = nil %\+esc_gone%/)
})
test('conditional solo switches and death actions use existing info IDs', () => {
  const p = logicPlan({ name, roles: roles.slice(0, 1), condition: 'alarm', death: 'guard_dead' })
  assert.match(p.logic, /on_info = \{\+alarm\} kamp@/)
  assert.match(p.logic, /on_info = \{-alarm\} walker@/)
  assert.match(p.logic, /on_death = death/)
  assert.match(p.logic, /\[death\]\non_info = %\+guard_dead%/)
})
test('door logic replacement preserves collision settings', () => {
  const old = '[logic]\ncfg = scripts\\dar\\dar_door1.ltx\n\n[collide]\nignore_static'
  const next = logicReplace(old, 'logic', '[logic]\nactive = ph_door')
  assert.ok(next.includes('[collide]\nignore_static'))
  assert.ok(!next.includes('cfg ='))
})
test('Monster den uses mob paths, server object checks and two shifts', () => {
  const dog = {
    name: 'esc_dog_1',
    day: 'home',
    night: 'monster',
    dayHome: { min: 10, max: 30, aggressive: true },
  }
  const plan = logicPlan({ camp: true, name, roles: [dog] })
  assert.match(plan.ltx, /active = mob_home@/)
  assert.match(
    plan.ltx,
    /path_home = cp_1_day_home\nhome_min_radius = 10\nhome_max_radius = 30\naggressive_home/,
  )
  assert.match(plan.ltx, /active = mob_walker@/)
  assert.equal(plan.paths[0].name, 'esc_test_cp_1_day_home')
  assert.equal(plan.paths[1].multi, true)
  assert.deepEqual(
    plan.jobs.map((j) => j.states),
    ['0', '1'],
  )
  const source =
    'function load_job(sj,gname,type)\nend\nfunction load_states(gname,type)\nend\nfunction checkMonster(comm,kind)\n return false\nend'
  const lua = campScript(source, plan)
  assert.match(lua, /function checkMonster\(comm, kind, compass_rank, compass_obj\)/)
  assert.match(lua, /compass_obj:name\(\) == "esc_dog_1"/)
  assert.match(
    campScript(source.replace('comm,kind', 'comm,kind,rank,obj'), plan),
    /obj:name\(\) == "esc_dog_1"/,
  )
  assert.throws(() => logicPlan({ camp: true, name, roles: [dog, roles[0]] }), /разные лагеря/)
  assert.throws(
    () => logicPlan({ camp: true, name, roles: [{ ...dog, dayHome: { min: 40, max: 30 } }] }),
    /радиусы/,
  )
})
