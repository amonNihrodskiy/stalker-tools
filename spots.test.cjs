const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { parseSpots, buildSpots, storyIndex, encoding } = Function(
  fs.readFileSync('spawn.js', 'utf8') +
    '\n' +
    fs.readFileSync('spots.js', 'utf8') +
    '; const drafts=new Map();return {parseSpots,buildSpots,storyIndex,encoding}',
)()
const script = [
  'function add_lchanger_location()',
  ' -- obj = sim:story_object(100)',
  ' -- if obj then level.map_add_object_spot(obj.id, "red_location", "unused") end',
  ' local obj = sim:story_object(91)',
  ' if obj then level.map_add_object_spot(obj.id, "level_changer", "to_garbage") end',
  'end',
  'function other()',
  ' add_location(10000,"red_location","other")',
  'end',
].join('\r\n')
function fixture(ids) {
  const rows = ids.map((id, i) => ({ id: i, fields: new Map([['story_id', { value: String(id) }]]) }))
  return [
    { groups: new Map([['alife_test.ltx', rows]]), spotEdits: new Map(), deleted: new Set() },
    { spots: parseSpots(script), sections: new Map([['story_ids', { props: { 10001: 'reserved' } }]]) },
  ]
}
test('PDA edits preserve unrelated Lua, skip comments and round-trip CP1251 captions', () => {
  const [proj, cat] = fixture([91, 10002])
  assert.deepEqual([...cat.spots.marks.keys()], [91])
  assert.equal(buildSpots(proj, cat), undefined)
  const { used } = storyIndex(proj, cat)
  for (const id of [91, 10000, 10001, 10002]) assert(used.has(id))
  proj.spotEdits.set(0, { sid: 91, type: 'blue_location', hint: 'Свалка' })
  proj.spotEdits.set(1, { sid: 10002, type: 'green_location', hint: 'Ферма "Юг"' })
  const code = encoding.decode(buildSpots(proj, cat).bytes)
  assert(code.endsWith(script.slice(script.indexOf('function other'))))
  const parsed = parseSpots(code)
  assert.equal(parsed.marks.get(91).hint, 'Свалка')
  assert.equal(parsed.marks.get(10002).hint, 'Ферма "Юг"')
  proj.spotEdits.set(0, { sid: 91, type: '', hint: '' })
  assert(!parseSpots(encoding.decode(buildSpots(proj, cat).bytes)).marks.has(91))
})
test('PDA build rejects duplicate and stale bindings, missing hook yields only a snippet', () => {
  const [proj, cat] = fixture([91, 91])
  proj.spotEdits.set(0, { sid: 91, type: 'green_location', hint: 'Ферма' })
  assert.throws(() => buildSpots(proj, cat), /Повторяется/)
  proj.deleted.add(1)
  cat.spots = parseSpots('function custom() end')
  assert(buildSpots(proj, cat).manual)
  proj.spotEdits.get(0).sid = 42
  assert.throws(() => buildSpots(proj, cat), /story_id/)
})
