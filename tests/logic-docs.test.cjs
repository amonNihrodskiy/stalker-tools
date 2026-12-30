const test = require('node:test')
const assert = require('node:assert/strict')
const src = require('node:fs').readFileSync(__dirname + '/../js/logic-docs.js', 'utf8')
const api = (env = {}) =>
  Function(
    ...Object.keys(env),
    'check',
    src +
      ';return {jobAssignments,personalSections,logicDocument,logicField,logicPath,logicTree,logicBranches,jobNames,jobSections,logicInfos,stageLogicFiles}',
  )(...Object.values(env), (ok, msg) => {
    if (!ok) throw Error(msg)
  })
const { logicDocument, logicField, logicPath, jobNames, jobSections, logicBranches } = api()
test('inline states preserve unknown properties, inheritance, inventory and comments', () => {
  const text =
    '; hello\r\n[logic]\r\nactive = ph_code\r\n[ph_code]:base\r\n  code  = 1287975   ; digits\r\non_code = nil %+rad_code_door_unlocked%\r\n[spawn]\r\nmedkit'
  const doc = logicDocument(text)
  assert.equal(doc.serialize(), text)
  assert.equal(logicField(doc, 'ph_code', 'code'), '1287975')
  doc.sections[1].fields[0].value = '0014'
  assert.equal(doc.serialize(), text.replace('1287975', '0014'))
})
test('add states and fields without overwriting adjacent sections', () => {
  const doc = logicDocument('[logic]\nactive = old\n[spawn]\nbread')
  doc.sections[0].fields.push({ key: 'on_hit', value: 'hit' })
  doc.add('hit').fields.push({ key: 'on_info', value: '%+alert%' })
  const result = logicDocument(doc.serialize())
  assert.equal(logicField(result, 'hit', 'on_info'), '%+alert%')
  assert.equal(logicField(result, 'logic', 'on_hit'), 'hit')
  assert.ok(result.serialize().includes('[spawn]\nbread'))
})
test('cfg paths and includes resolve relative to config, ignoring cycles', async () => {
  const path = logicPath('config/root.ltx', 'scripts\\door.ltx')
  assert.equal(path, 'config/scripts/door.ltx')
  assert.throws(() => logicPath(path, '../../outside.ltx'))
  const files = {
    [path]: '#include "other.ltx"',
    'config/scripts/other.ltx': '#include "door.ltx"\n[ph_door]\nclosed = true',
  }
  const docs = new Map()
  await api({
    asset: async (p) => Buffer.from(files[p]),
    project: { logicFiles: new Map() },
    decodeConfig: (b) => Buffer.from(b).toString(),
  }).logicTree(path, docs, new Set())
  assert.equal(docs.size, 2)
})
test('camp resolves job names and referenced helper states, excludes unrelated roles', () => {
  const names = jobNames(
    'if type == "esc_lager" then\n t = {section="logic@wolf"}\nif type == "other" then\n section = "logic@other"',
    'esc_lager',
  )
  const doc = logicDocument(
    '[logic@wolf]\nactive = walker@post\n[walker@post]\non_info = {+alert} remark@alert\n[remark@alert]\nanim = wait\n[logic@other]',
  )
  assert.deepEqual(
    [...jobSections([doc], names, ['esc_lager'])].map((s) => s.name),
    ['logic@wolf', 'walker@post', 'remark@alert'],
  )
})
test('condlist branches keep function arguments and effects intact', () => {
  assert.deepEqual(logicBranches('{=test(a,b)} walker %+a =fn(1,2)%, nil'), [
    '{=test(a,b)} walker %+a =fn(1,2)%',
    ' nil',
  ])
})
test('info selector reads registered XML and nested includes, ignores comments', async () => {
  const data = {
    'config/system.ltx': '[info_portions]\nfiles = a,b',
    'config/gameplay/a.xml': '<info_portion id="wolf"/>\n#include "c.xml"',
    'config/gameplay/b.xml': '<!-- <info_portion id="old"/> --><info_portion id="bar"/>',
    'config/gameplay/c.xml': "<info_portion id='third'/><info_portion id='wolf'/>",
  }
  const { ids, byFile } = await api({
    catalog: {},
    asset: async (p) => Buffer.from(data[p]),
    decodeConfig: (b) => Buffer.from(b).toString(),
  }).logicInfos()
  assert.deepEqual([...ids.keys()], ['wolf', 'bar', 'third'])
  assert.deepEqual([...byFile.get('config/gameplay/a.xml')], ['wolf'])
  assert.deepEqual([...byFile.get('config/gameplay/c.xml')], ['third', 'wolf'])
})
test('config staging rejects changed files and preserves camp additions', async () => {
  const path = 'config/misc/gulag_escape.ltx',
    proj = { logicFiles: new Map([[path, { base: 'old', text: 'new' }]]) }
  const { stageLogicFiles } = api({
    LevelImport: { bytes: async (x) => x, encodeLike: (raw, s) => s },
    localFile: async (dir) => dir,
    decodeConfig: (x) => x,
  })
  const writes = new Map([[path, 'old\nmore']])
  await assert.rejects(stageLogicFiles('different', proj, new Map(), writes))
  await stageLogicFiles('old', proj, new Map(), writes)
  assert.equal(writes.get(path), 'new\nmore')
})
test('Camp overview retains shared slots, NPC view only follows matching job roots', () => {
  const { jobAssignments, personalSections } = api()
  const script = `t={section="logic@esc_volk",predicate=function(obj_info) return obj_info.profile_name == "esc_wolf" end}
 table.insert(sj,t)
 t={section="logic@esc_kamp1"}
 table.insert(sj,t)
 t={section="logic@esc_kamp1",predicate=function(info) return info.name=="shustryi" end}
 -- section="logic@esc_other",predicate=function(info) return info.name=="newbie" end`
  const docs = [
    logicDocument(
      '[logic@esc_volk]\nactive=walker@volk\n[walker@volk]\non_info={+flag} remark@radio\n[remark@radio]\n[logic@esc_kamp1]\nactive=kamp@fire\n[kamp@fire]\n[logic@esc_other]',
    ),
  ]
  const all = jobSections(docs, new Set(), ['esc'])
  assert.equal(all.size, 6)
  function resolve(name, profile) {
    const owners = new Map(),
      assigned = new Set()
    jobAssignments(script, name, profile, owners, assigned)
    assert.equal(owners.get('logic@esc_kamp1'), '')
    return [...personalSections(docs, all, assigned)].map((s) => s.name)
  }
  assert.deepEqual(resolve('newbie', 'sim_stalker'), [])
  assert.deepEqual(resolve('wolf', 'esc_wolf'), ['logic@esc_volk', 'walker@volk', 'remark@radio'])
  assert.deepEqual(resolve('shustryi', 'esc_shustryi'), ['logic@esc_kamp1', 'kamp@fire'])
})
test('Mob home aggression flag is enabled by presence, removed when off', () => {
  const text = '[mob_home@pack]\npath_home = home\naggressive_home ; guard\n'
  const doc = logicDocument(text)
  assert.equal(doc.serialize(), text)
  const flag = doc.sections[0].fields.find((f) => f.key === 'aggressive_home')
  assert.equal(flag.value, 'true')
  flag.value = 'false'
  assert.equal(doc.serialize(), '[mob_home@pack]\npath_home = home\n; guard\n')
  const other = logicDocument('[mob_home@quiet]\npath_home = center')
  const toggle = { key: 'aggressive_home', value: 'false' }
  other.sections[0].fields.push(toggle)
  assert.equal(other.serialize(), other.text)
  toggle.value = 'true'
  assert.match(other.serialize(), /\naggressive_home\n$/)
})
