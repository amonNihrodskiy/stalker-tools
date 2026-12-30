const fs = require('node:fs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { parse, assemble, renderSection, freshPacket } = Function(
  fs.readFileSync(__dirname + '/../js/spawn.js', 'utf8') +
    ';' +
    fs.readFileSync(__dirname + '/../js/create.js', 'utf8').split('const schemas')[0] +
    ';return {parse,assemble,renderSection,freshPacket}',
)()
test('restrictor shape can grow and shrink without moving its centre or losing story ID', () => {
  const packet = freshPacket({ kind: 'restrictor', cls: 'space_restrictor' })
  let project = parse(packet.raw)
  const row = () => project.groups.values().next().value[0]
  const sphere = renderSection(row())
    .replace('shape0:offset = 0,0,0', 'shape0:offset = 1,2,3')
    .replace('story_id = 4294967295', 'story_id = 10003')
  const box = sphere
    .replace(
      'shape0:type = sphere',
      ['shape0:type = box', 'shape0:axis_x = 6,0,0', 'shape0:axis_y = 0,6,0', 'shape0:axis_z = 0,0,6'].join(
        '\n',
      ),
    )
    .replace('\nshape0:radius = 3', '')
  for (const next of [box, sphere]) {
    project = parse(assemble(project, new Map([[row(), next]])))
    assert.equal(renderSection(row()), next)
    assert.equal(row().fields.get('story_id').value, '10003')
    assert.equal(row().fields.get('shape0:offset').value, '1,2,3')
  }
})
