const fs = require('node:fs'),
  test = require('node:test'),
  assert = require('node:assert/strict')
const read = (file) => fs.readFileSync(__dirname + '/../js/' + file, 'utf8')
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
  assert.doesNotMatch(lua, /online=/)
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
    dayOnline: true,
    nightOnline: false,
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
  assert.match(lua, /state=\{0\}.*online=true/)
  assert.doesNotMatch(lua, /state=\{1\}.*online=/)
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

test('return patrol compiles as one deterministic cycle, preserving return stops', () => {
  const project = parse(freshPacket({ kind: 'camp', cls: 'smart_terrain' }).raw)
  const points = Array.from({ length: 5 }, (_, i) => ({
    xyz: [i, 1, 1],
    level_vertex_id: 10 + i,
    game_vertex_id: 83,
    flags: i === 3 ? 8 : 0,
    label: 'wp0' + i,
  }))
  const file = 'way_l01_escape.ltx'
  copyRoute(project, { name: 'esc_return', file, point: { points, loop: true, reverse: true } })
  const route = parse(assemble(project, new Map())).groups.get(file)[0]
  const text = renderSection(route)
  assert.deepEqual(
    [...text.matchAll(/p\d+:position = (\d+)/g)].map((m) => +m[1]),
    [0, 1, 2, 3, 4, 3, 2, 1],
  )
  assert.match(text, /p5:flags = (?:0x)?0*8/)
  assert.match(text, /p7:links = p0\(1\)/)
  assert.equal(points.length, 5)
})
const { sleepConflict, mergeCampCenters } = Function(
  read('logic.js') + ';return {sleepConflict,mergeCampCenters}',
)()
test('a bed may alternate between shifts but all-day and concurrent jobs conflict', () => {
  const plan = logicPlan({
    name,
    camp: true,
    roles: [
      { name: 'esc_a', day: 'sleep', night: 'guard' },
      { name: 'esc_b', day: 'guard', night: 'sleep' },
      { name: 'esc_c', day: 'sleep', night: 'same' },
      { name: 'esc_d', day: 'sleep', night: 'guard' },
    ],
  })
  const beds = plan.paths.filter((p) => p.field === 'path_main')
  const xyz = [3, 4, 5]
  beds.forEach((p) => (p.points = []))
  beds[0].points.push({ xyz })
  assert.ok(!sleepConflict(beds, beds[1], xyz))
  assert.equal(sleepConflict(beds, beds[2], xyz), beds[0])
  assert.equal(sleepConflict(beds, beds[3], xyz), beds[0])
  assert.ok(!sleepConflict(beds, beds[3], [3, 7, 5]))
})
test('only co-located campfires share a kamp center; walks remain independent', () => {
  const plan = logicPlan({
    name,
    camp: true,
    roles: ['a', 'b', 'c'].map((name) => ({ name, day: 'fire', night: 'same' })),
  })
  for (const [i, p] of plan.paths.entries()) p.points = [{ xyz: [i < 4 ? 0 : 1, 0, 0] }]
  const { ltx, paths } = mergeCampCenters(plan, plan.ltx, plan.paths)
  assert.equal(paths.length, 5)
  assert.equal((ltx.match(/center_point = cp_1_day_center_point/g) || []).length, 2)
  assert.match(ltx, /center_point = cp_3_day_center_point/)
  assert.match(ltx, /path_walk = cp_2_day_walk/)
})
test('spawn selection recognizes gigant and ignores technical sections', () => {
  const code = read('create.js')
  const infer = Function(
    code.slice(code.indexOf('function inferKind'), code.indexOf('const resources')) + ';return inferKind',
  )()
  for (const cls of ['gigant_normal', 'gigant_strong', 'giant_normal', 'giant_strong', 'flesh_weak'])
    assert.equal(infer(cls), 'monster')
  for (const cls of [
    'giant_terrain',
    'giant_immunities',
    'flesh_attack_params_weak',
    'pseudodog_immunities_normal',
    'dog_step_params',
  ])
    assert.equal(infer(cls), undefined)
})
test('camp boundaries apply independently to each shift and default to unrestricted', () => {
  const plan = logicPlan({ name, camp: true, roles })
  const source =
    'function load_job(sj,gname,type,squad,groups)\nend\nfunction load_states(gname,type)\nend\nfunction checkStalker(community,gtype,rank,obj)\nend'
  const [day, night] = plan.jobs
  day.in_rest = ['minefield', 'pit']
  night.out_rest = ['base']
  const lua = campScript(source, plan)
  assert.match(lua, /state=\{0\}, in_rest="minefield,pit", out_rest=""/)
  assert.match(lua, /state=\{1\}, in_rest="", out_rest="base"/)
  assert.match(lua, /state=\{0,1\}, in_rest="", out_rest=""/)
  day.out_rest = ['pit']
  assert.throws(() => campScript(source, plan), /вход и выход/)
  day.out_rest = ['bad"name']
  assert.throws(() => campScript(source, plan), /имя рестриктора/)
})

test('camp search label survives binary compilation without changing the engine name', () => {
  const { campLabel, campComment } = Function(read('spawn.js') + '\nreturn {campLabel, campComment}')()
  const project = parse(freshPacket({ kind: 'camp', cls: 'smart_terrain' }).raw)
  const terrain = [...project.groups.values()].flat().find(r => r.cls === 'smart_terrain')
  const label = 'Бандиты у моста'
  const data = campComment(label) + '\n\n[smart_terrain]\ntype = esc_test'
  const draft = renderSection(terrain).replace('<<END\n\nEND', '<<END\n' + data + '\nEND')
  const loaded = parse(assemble(project, new Map([[terrain, draft]])))
  const row = [...loaded.groups.values()].flat().find(r => r.cls === 'smart_terrain')
  assert.equal(row.name, terrain.name)
  assert.equal(campLabel(row.fields.get('custom_data').value), label)
  assert.equal(campComment('  '), '')
  assert.throws(() => campComment('Мост\n[logic]'))
})

test('sleep defaults to lying down and supports independent seated shifts for NPCs and camps', () => {
  for (const camp of [false, true]) {
    const role = { name: 'esc_mark', day: 'guard', night: 'sleep' }
    const build = () => logicPlan({ name, camp, roles: [role] })[camp ? 'ltx' : 'logic']
    assert.match(build(), /path_main = .*_night_main\nwakeable = false/)
    role.nightSeated = true
    role.day = 'sleep'
    assert.match(build(), /_day_main\nwakeable = false[\s\S]*_night_main\nwakeable = true/)
    role.daySeated = true
    role.night = 'same'
    assert.match(build(), /_day_main\nwakeable = true/)
  }
})

test('first route can replace the last deleted route before or after rebuilding', () => {
  const file = 'way_l01_escape.ltx'
  const point = { xyz: [12, 3, 4], level_vertex_id: 10, game_vertex_id: 83 }
  for (const rebuild of [false, true]) {
    let p = parse(freshPacket({ kind: 'camp', cls: 'smart_terrain' }).raw)
    copyRoute(p, { file, name: 'esc_old', point })
    p = parse(assemble(p, new Map()))
    p.deletedRoutes.add(p.groups.get(file)[0].id)
    if (rebuild) p = parse(assemble(p, new Map()))
    copyRoute(p, { file, name: 'esc_first', point })
    const rows = parse(assemble(p, new Map())).groups.get(file)
    assert.deepEqual(rows.map(r => r.name), ['esc_first'])
    assert.equal(rows[0].fields.get('p0:position').value, '12,3,4')
  }
})
