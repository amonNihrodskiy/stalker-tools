// Run against a checkout of the gamedata branch. No files are changed.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const source = (id) => fs.readFileSync('js/' + id + '.js', 'utf8')
const { parse, assemble, renderSection, freshPacket } = Function(
  [
    source('spawn'),
    source('catalog').split('const fallbackNames')[0],
    source('create').split('const schemas')[0],
    'return {parse,assemble,renderSection,freshPacket}',
  ].join('\n'),
)()
for (const code of ['CS', 'CoP']) {
  const bytes = Uint8Array.from(fs.readFileSync(process.argv[2] + '/' + code + '/gamedata/spawns/all.spawn'))
  const data = parse(bytes)
  const rows = [...data.groups.values()].flat()
  assert.equal(data.version, 10)
  assert.equal(Buffer.compare(assemble(data, new Map(rows.map((r) => [r, renderSection(r)]))), bytes), 0)
  const template = freshPacket({ cls: 'space_restrictor', shape: 'sphere' }, data)
  const copy = { ...template, template, id: data.objects }
  copy.initial = renderSection(copy).replace('name = ' + copy.name, 'name = editor_test')
  data.added.push(copy)
  const result = parse(assemble(data, new Map()))
  assert.equal(result.objects, data.objects + 1)
  assert.equal(
    [...result.groups.values()].flat().find((r) => r.packet && r.id === copy.id).name,
    'editor_test',
  )
  console.log(code, 'verified', data.objects, 'objects and', data.paths, 'routes')
}
