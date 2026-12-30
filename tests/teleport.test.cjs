const fs = require('node:fs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { parse, assemble, renderSection, freshPacket, copyRoute, teleportLogic } = Function(
  fs.readFileSync(__dirname + '/../js/spawn.js', 'utf8') +
    ';' +
    fs.readFileSync(__dirname + '/../js/create.js', 'utf8').split('const schemas')[0] +
    fs.readFileSync(__dirname + '/../js/teleport.js', 'utf8') +
    ';return {parse,assemble,renderSection,freshPacket,copyRoute,teleportLogic}',
)()
test('teleport patrols survive compilation on the same level, including edits', () => {
  const project = parse(freshPacket({ kind: 'anomaly', cls: 'zone_teleport', shape: 'sphere' }).raw)
  const file = 'way_l01_escape.ltx'
  const add = (name, x) =>
    copyRoute(project, { file, name, point: { xyz: [x, 2, 3], level_vertex_id: 47, game_vertex_id: 83 } })
  const walk = add('esc_walk', 1),
    look = add('esc_look', 4)
  const compiled = parse(assemble(project, new Map([[walk, renderSection(walk).replace('1,2,3', '5,2,3')]])))
  const paths = compiled.groups.get(file)
  assert.deepEqual(
    paths.map((r) => r.name),
    [walk.name, look.name],
  )
  assert.match(renderSection(paths[0]), /p0:position = 5,2,3/)
  assert.match(renderSection(paths[1]), /p0:position = 4,2,3/)
  assert.match(renderSection(paths[0]), /p0:level_vertex_id = 47/)
  assert.equal(
    teleportLogic(walk.name, look.name),
    '[logic]\nactive = sr_teleport\n\n[sr_teleport]\npoint1 = esc_walk\nlook1 = esc_look\ntimeout = 0',
  )
})
