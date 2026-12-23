const fs = require('node:fs'),
  assert = require('node:assert/strict')
const { parse, assemble, renderSection } = Function(
  fs.readFileSync('spawn.js', 'utf8') + ';return {parse,assemble,renderSection}',
)()
const src = new Uint8Array(fs.readFileSync(process.argv[2]))
const data = parse(src),
  rows = [...data.groups.values()].flat()
console.log(data.objects, data.paths, data.groups.size)
assert.deepEqual(assemble(data, new Map(rows.map((r) => [r, renderSection(r)]))), src)
const [obj] = data.groups.get('alife_l01_escape.ltx')
const point = data.groups.get('way_l01_escape.ltx').find((r) => r.fields.has('p0:position'))
const changes = new Map([
  [
    obj,
    renderSection(obj)
      .replace('name = ' + obj.name, 'name = проверка')
      .replace('<<END', '<<END\n; тест логики')
      .replace(/\nposition = .*/, '\nposition = 1,2,3'),
  ],
  [point, renderSection(point).replace(/p0:position = .*/, 'p0:position = 4,5,6')],
])
const next = parse(assemble(data, changes))
for (const [r, text] of changes)
  assert.equal(renderSection(next.groups.get(r.file).find((x) => x.id === r.id)), text)
assert.throws(() =>
  assemble(data, new Map([[obj, renderSection(obj).replace(/\nposition = .*/, '\nposition = abc')]])),
)
assert.deepEqual(data.bytes, src)

// Optional comparison with the original Cordon LTX. The maxfu build begins
// with extra level changers. Align on the first object, never replace values.
if (process.argv[3]) {
  const ref = new TextDecoder('windows-1251').decode(fs.readFileSync(process.argv[3])).replace(/\r/g, '')
  const sections = ref.split(/^\[\d+\]\n/m).slice(1)
  const cordon = data.groups.get('alife_l01_escape.ltx')
  const offset = cordon.findIndex((r) => r.name === sections[0].match(/^name = (.*)$/m)[1])
  assert(offset >= 0)
  let total = 0
  const diffs = []
  function same(a, b) {
    if (a.trim() === b.trim()) return true
    const x = a.split(','),
      y = b.split(',')
    return (
      x.length === y.length &&
      x.every((v, i) => v.trim() && y[i].trim() && Math.abs(+v - Number(y[i])) <= 1e-13 * Math.abs(+v))
    )
  }
  sections.forEach((section, i) => {
    const row = cordon[i + offset]
    const values = new Map()
    section = section.replace(/custom_data = <<END\n([\s\S]*?)\nEND/, (_, s) => {
      values.set('custom_data', s)
      return ''
    })
    for (const [, key, value] of section.matchAll(/^([\w:]+) = (.*)$/gm)) values.set(key, value)
    for (const [key, value] of values) {
      total++
      assert(row.fields.has(key), row.id + ' missing ' + key)
      if (!same(value, row.fields.get(key).value)) diffs.push([i, key])
    }
  })
  console.log({ sections: sections.length, offset, total, diffs })
  assert.equal(total, 15137)
  assert.deepEqual(diffs, [
    [137, 'health'],
    ...[169, 357, 358, 359, 360, 361, 362].map((id) => [id, 'custom_data']),
  ])
}
