const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const xml = require('./npc-xml')
const raw = `<xml>
<!----- <specific_character id="ignored"/> ----->
<specific_character id='wolf' custom="123">
 <name>Волк &amp; Ко</name>
 <rank> 434 </rank>
 <money  min = '10' max="500" infinitive="0"/>
 <supplies>
   [spawn] \\n
   wpn_ak74 = 1 \\n
 </supplies>
 <actor_dialog>a</actor_dialog>
 #include "extra.xml"
 <actor_dialog>b</actor_dialog>
 <extra><rank>1</rank></extra>
</specific_character>
<specific_character id="other"><rank>434</rank></specific_character>
</xml>`.replaceAll('\n', '\r\n')
for (const encoding of ['windows-1251', 'utf-8']) {
  test('byte-preserving XML edits · ' + encoding, () => {
    const text =
      (encoding === 'utf-8' ? '\uFEFF' : '') + '<?xml version="1.0" encoding="' + encoding + '"?>\r\n' + raw
    const bytes = xml.encode(text, encoding)
    const d = xml.open(bytes),
      p = d.people[0]
    assert.equal(d.people.length, 2)
    assert.equal(p.values.name, 'Волк & Ко')
    assert.deepEqual(xml.build(d, p, p.values).bytes, bytes)
    const edited = xml.build(d, p, { ...p.values, rank: '762', min: '11' })
    assert.deepEqual(edited.bytes, xml.encode(text.replace('434', '762').replace("'10'", "'11'"), encoding))
    assert.deepEqual(d.bytes, bytes)
    const clone = xml.build(
      d,
      p,
      { ...p.values, actor_dialog: ['d', 'b', 'c'], community: 'stalker' },
      'wolf_copy',
    )
    assert.equal(clone.people[1].id, 'wolf_copy')
    assert.deepEqual(clone.people[1].values.actor_dialog, ['d', 'b', 'c'])
    assert.equal(clone.people[1].values.community, 'stalker')
    assert.equal(clone.people[2].id, 'other')
    assert.throws(() => xml.build(d, p, p.values, 'other'))
  })
}
test('refuse unsupported edits and broken files', () => {
  const d = xml.open(xml.encode(raw, 'windows-1251')),
    p = d.people[0]
  assert.throws(() => xml.build(d, p, { ...p.values, name: '🪐' }))
  assert.throws(() => xml.build(d, p, { ...p.values, min: '600' }))
  assert.throws(() => xml.open(Buffer.from('<xml><rank></xml>')))
  const complex = xml.open(
    Buffer.from('<xml><specific_character id="x"><name>X<!-- ? -->Y</name></specific_character></xml>'),
  )
  const person = complex.people[0]
  assert.throws(() => xml.build(complex, person, { ...person.values, name: 'test' }))
})
test('reading opens no writer, save checks external changes and writes one existing XML without backups', async () => {
  const Source = Function(
    'window',
    'check',
    'makeCatalog',
    'defaultUrl',
    'NpcXml',
    fs.readFileSync('storage.js', 'utf8') +
      ';' +
      fs.readFileSync('npc-source.js', 'utf8') +
      ';return NpcSource',
  )({}, assert.ok, () => ({}), '', xml)
  let data = xml.encode(raw, 'utf-8'),
    writes = 0
  const handle = {
    kind: 'file',
    getFile: async () => new Blob([data]),
    createWritable: async () => {
      writes++
      return { write: async (v) => (data = v), close: async () => {} }
    },
  }
  const dir = {
    kind: 'directory',
    queryPermission: async () => 'granted',
    getDirectoryHandle: async () => dir,
    getFileHandle: async (name) => {
      assert.equal(name, 'character_desc_test.xml')
      return handle
    },
  }
  const path = 'config/gameplay/character_desc_test.xml',
    source = new Source(dir)
  source.paths.set(path, path)
  const d = xml.open(await source.read(path)),
    p = d.people[0]
  source.docs.set(path, d)
  const result = xml.build(d, p, { ...p.values, rank: '321' })
  assert.equal(writes, 0)
  data = data.slice()
  data[1]++
  await assert.rejects(source.save(path, result), /изменён/)
  assert.equal(writes, 0)
  data = d.bytes
  await source.save(path, result)
  assert.deepEqual(data, result.bytes)
  assert.equal(writes, 1)
})
test('new profile leaves the original body byte-identical and inherits no NPC quests', () => {
  const doc = xml.open(xml.encode(raw, 'windows-1251'))
  const p = xml.blank(doc)
  const result = xml.create(
    doc,
    p,
    { ...p.values, visual: 'actors\\test', name: 'Сталкер', supplies: '[spawn] \\n\nwpn_ak74 \\n' },
    'new_wolf',
  )
  assert.ok(result.text.startsWith(raw.split('</xml>')[0]))
  assert.equal(result.people.at(-1).values.name, 'Сталкер')
  assert.deepEqual(result.people.at(-1).values.actor_dialog, [])
  assert.equal(result.people.at(-1).id, 'new_wolf')
})

test('append a start dialog without replacing other dialogs or comments', () => {
  const doc = xml.open(xml.encode(raw.replace('<rank> 434', '<start_dialog>welcome</start_dialog><!-- hint --><start_dialog>hello</start_dialog><rank> 434'), 'windows-1251'))
  const p = doc.people[0]
  assert.deepEqual(p.values.start_dialog, ['welcome','hello'])
  const saved = xml.build(doc,p,{...p.values,start_dialog:[...p.values.start_dialog,'good_day']})
  assert.deepEqual(saved.people[0].values.start_dialog,['welcome','hello','good_day'])
  assert.deepEqual(saved.people[0].values.actor_dialog,['a','b'])
  assert.ok(saved.text.includes('<!-- hint -->'))
})
