const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const xml = require('../js/npc-xml')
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
test('reading opens no writer, save checks external changes and backs up the original XML before overwriting it', async () => {
  const Source = Function(
    'window',
    'check',
    'makeCatalog',
    'defaultUrl',
    'NpcXml',
    fs.readFileSync(__dirname + '/../js/storage.js', 'utf8') +
      ';' +
      fs.readFileSync(__dirname + '/../js/npc-source.js', 'utf8') +
      ';return NpcSource',
  )({}, assert.ok, () => ({}), '', xml)
  let data = xml.encode(raw, 'utf-8'),
    writes = 0
  let backup
  const handle = {
    name: 'character_desc_test.xml',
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
      if (name === handle.name + '.bak') return {
        name, getFile: async () => new Blob([backup]),
        createWritable: async () => ({ write: async bytes => { backup = bytes.slice() }, close: async () => {} }),
      }
      assert.equal(name, handle.name)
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
  assert.equal(backup, undefined)
  data = d.bytes
  await source.save(path, result)
  assert.deepEqual(backup, d.bytes)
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

test('new NPC follows game order and preserves include syntax and CRLF', () => {
  const d = xml.open(Buffer.from('<xml>\r\n</xml>'))
  const p = xml.blank(d)
  const result = xml.create(d,p,{...p.values,name:'esc_test_name',icon:'portrait',bio:'esc_test_bio',
    visual:'actors\\wolf',snd_config:'voice',supplies:'[spawn] \\n\n#include "gameplay\\character_food.xml"',
    start_dialog:['hello'],actor_dialog:['task']},'esc_test',true)
  assert.deepEqual(result.people[0].children.map(n=>n.name),
    'name icon bio class community terrain_sect rank reputation money snd_config crouch_type visual supplies start_dialog actor_dialog'.split(' '))
  assert.match(result.text,/<supplies>\r\n\s+\[spawn\]/)
  assert.ok(result.text.includes('\r\n#include "gameplay\\character_food.xml"\r\n'))
  assert.ok(result.text.includes('\r\n#include "gameplay\\character_criticals_4.xml"'))
  assert.doesNotMatch(result.text,/(?<!\r)\n/)
})

test('save repairs late voice and portrait tags without modifying adjacent NPCs', () => {
  const block='<specific_character id="old"><name>x</name><class>a</class><icon>pic</icon><visual>v</visual><start_dialog>a</start_dialog><snd_config>s</snd_config></specific_character>'
  const d=xml.open(Buffer.from('<xml>'+block+block.replace('old','next')+'</xml>'))
  const saved=xml.build(d,d.people[0],{...d.people[0].values,bio:'old_bio',snd_config:'voice'})
  assert.deepEqual(saved.people[0].children.map(n=>n.name),['name','icon','bio','class','snd_config','visual','start_dialog'])
  const removed=xml.remove(saved,saved.people[0])
  assert.equal(removed.text,'<xml>'+block.replace('old','next')+'</xml>')
})

test('Russian string fragments and tables use stable personal keys on repeat edits', () => {
  for (const wrapper of [false,true]) {
    const entry='<string id="other"><text>Крот</text></string>'
    const doc=xml.open(xml.encode(wrapper?'<string_table>'+entry+'</string_table>':entry,'windows-1251'))
    const first=xml.translations(doc,'esc_test_npc',{name:'Волк',bio:'Раз\nДва'})
    assert.deepEqual(first.keys,{name:'esc_test_npc_name',bio:'esc_test_npc_bio'})
    const second=xml.translations(first.result,'esc_test_npc',{bio:'Лес & поле'}).result
    assert.equal(second.encoding,'windows-1251')
    assert.ok(second.text.includes(entry))
    assert.equal(second.text.split('esc_test_npc_bio').length,2)
    assert.ok(second.text.includes('Лес &amp; поле'))
  }
})

test('failed NPC write rolls back separate Russian name and biography files', async () => {
  const Source = new Function('window','check','makeCatalog','defaultUrl','NpcXml','decodeConfig',
    fs.readFileSync(__dirname + '/../js/storage.js','utf8')+';'+fs.readFileSync(__dirname + '/../js/npc-source.js','utf8')+';return NpcSource')(
    {},assert.ok,()=>({strings:new Map()}),'',xml,bytes=>new TextDecoder().decode(bytes))
  const profile='character_desc_test.xml'
  const initial={[profile]:raw,'stable_name.xml':'<string_table></string_table>','stable_bio.xml':'<!-- bio -->'}
  const files=new Map(Object.entries(initial).map(([k,v])=>[k,Buffer.from(v)]))
  const dir={kind:'directory',queryPermission:async()=>'granted',getDirectoryHandle:async()=>dir,
    getFileHandle:async name=>({
      name, getFile:async()=>new Blob([files.get(name)]),
      createWritable:async()=>{
        if(name===profile) throw Error('write failed')
        return {write:async bytes=>files.set(name,Buffer.from(bytes)),close:async()=>{}}
      }
    })}
  const src=new Source(dir), path='config/gameplay/'+profile
  const d=xml.open(files.get(profile)),p=d.people[0]
  src.docs.set(path,d)
  src.paths.set(path,path)
  for(const k of ['stable_name.xml','stable_bio.xml']){
    const key='config/text/rus/'+k
    src.paths.set(key,key)
    src.russian.set(key,{text:initial[k],ids:new Set()})
  }
  const result=await src.localize(path,'wolf',{name:'Волк',bio:'История'},keys=>xml.build(d,p,{...p.values,...keys}))
  assert.equal(result.translations.length,2)
  await assert.rejects(src.save(path,result),/write failed/)
  for(const [k,v] of Object.entries(initial)) {
    assert.equal(files.get(k).toString(),v)
    assert.equal(files.get(k+'.bak').toString(),v)
  }
  assert.equal(src.cat.strings.size,0)
})

test('Faction names use bare IDs, preserve CP1251 and escape XML', () => {
  const original='<?xml version="1.0" encoding="windows-1251"?>\r\n<string_table>\r\n<string id="dolg"><text>Долг</text></string>\r\n</string_table>'
  const doc=xml.open(xml.encode(original,'windows-1251'))
  const updated=xml.translations(doc,null,{dolg:'Долг & мир',osoznanie:'О-Сознание'}).result
  assert.equal(updated.encoding,'windows-1251')
  assert.equal(xml.stringValues(updated).get('dolg'),'Долг & мир')
  assert.equal(xml.stringValues(updated).get('osoznanie'),'О-Сознание')
  assert.ok(updated.text.includes('Долг &amp; мир'))
  assert.equal(updated.text.match(/<string id=/g).length,2)
})

test('specific NPC uses a direct profile in the configured registry without duplicating IDs', async () => {
  const Source = Function('check', 'NpcXml', 'project', 'local', 'defaultSource',
    ['catalog', 'logic-docs', 'npc-source'].map(k => fs.readFileSync(__dirname + '/../js/' + k + '.js', 'utf8')).join('\n') +
    '\nreturn NpcSource')((ok, msg) => { if (!ok) throw Error(msg) }, xml, null, true)
  const path = 'config/gameplay/mod_profiles.xml'
  const src = new Source(new Map())
  src.paths.set(path, path)
  src.root.set('config/system.ltx', new Blob(['[profiles]\r\nfiles = mod_profiles']))
  const original = '<xml>\r\n<!-- Профили --><character id="random"><class>stalker</class></character>\r\n</xml>'
  src.root.set(path, new Blob([xml.encode(original, 'windows-1251')]))
  const change = await src.profileWrite('esc_mark')
  assert.equal(change.path, path)
  const updated = xml.open(change.after)
  assert.ok(updated.text.includes('<!-- Профили -->'))
  assert.ok(updated.text.includes('<character id="esc_mark">\r\n\t\t<specific_character>esc_mark</specific_character>'))
  src.root.set(path, new Blob([change.after]))
  assert.equal(await src.profileWrite('esc_mark'), null)
  await assert.rejects(src.profileWrite('random'), /занят/)
})
