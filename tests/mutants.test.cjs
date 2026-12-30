const test = require('node:test')
const assert = require('node:assert/strict')
const {parse,build} = require('../js/mutants.js')
test('LTX preserves repeated keys, inherited sections, comments, BOM and line endings', () => {
  const text = '\uFEFF[dog]:monster_base\r\n Health \t= 100  ; здоровье\r\n; Health=1\n[dog_weak]:dog\nHealth=20\nname="a;b"'
  const doc = parse(text)
  assert.equal(doc.fields.length,3)
  assert.equal(doc.fields[1].parents,'dog')
  assert.equal(doc.fields[2].value,'"a;b"')
  assert.equal(build(doc,new Map([[doc.fields[1].index,'35']])),text.replace('=20','=35'))
  assert.equal(build(doc,new Map()),text)
})
test('LTX edits cannot inject a section or overwrite a comment', () => {
  const doc = parse('[dog]\nHealth=100; test')
  for (const value of ['1\n[x]','1;bad']) assert.throws(()=>build(doc,new Map([[2,value]])))
})
test('a variant override leaves the shared health and other variants unchanged', () => {
  const text = '[base]\r\nHealth = 100 ; shared\r\n[weak]:base\r\nvisual = dog\r\n[strong]:base\r\nvisual = dog2'
  const doc = parse(text)
  const f = {index:'weak|health',after:doc.fields[1].index,key:'Health'}
  doc.overrides = new Map([[f.index,f]])
  assert.equal(build(doc,new Map([[f.index,'80']])),text.replace('dog\r\n','dog\r\nHealth = 80\r\n'))
  assert.equal(build(doc,new Map()),text)
})
test('automatic discovery excludes human factions and phantom placeholders', () => {
  const {isMutant} = require('../js/mutants.js')
  for (const stem of ['army','bandit','fraction','person','phantom','stalker','stalker_monolith','stalker_zombied'])
    assert.equal(isMutant(parse('[npc]:monster_base\nclass=AI_STL_S'),stem,false),false)
  assert.equal(isMutant(parse('[other]\nvisual=actors\\soldier\\soldier'),'other',false),false)
  assert.equal(isMutant(parse('[custom]\nvisual=monsters\\mod\\test'),'custom',false),true)
  assert.equal(isMutant(parse('[custom]:monster_base\nHealth=100'),'custom',false),true)
  assert.equal(isMutant(parse('[custom]\nclass=SM_DOG_S'),'custom',false),true)
})
test('absent loot is only written when edited and can be disabled on a child', () => {
  const text = '[base]\r\nHealth=400\r\n[weak]:base\r\nHealth=150'
  const doc = parse(text)
  const overrides = [
    {index:'part',after:2,key:'Spawn_Inventory_Item_Section'},
    {index:'chance',after:2,key:'Spawn_Inventory_Item_Probability'},
    {index:'off',after:6,key:'Spawn_Inventory_Item_Probability'}
  ]
  doc.overrides = new Map(overrides.map(f=>[f.index,f]))
  assert.equal(build(doc,new Map()),text)
  const saved = build(doc,new Map([['part','mutant_burer_hand'],['chance','0.65'],['off','0']]))
  assert.deepEqual(parse(saved).fields.map(f=>[f.section,f.value]), [
    ['base','400'],['base','mutant_burer_hand'],['base','0.65'],['weak','150'],['weak','0']
  ])
})
test('velocity editing keeps spacing, remaining coefficients and comments', () => {
  const {velocity} = require('../js/mutants.js')
  const doc=parse('[dog]\r\nVelocity_RunFwdNormal = 5.0,  2.5,\t2.50, 0.2, 1 ; run\r\n')
  const f=doc.fields[0]
  const parts=velocity(f.value)
  assert.equal(parts.join(','),f.value)
  parts[0]='6.1'
  assert.equal(build(doc,new Map([[f.index,parts.join(',')]])),doc.lines.join('').replace('5.0','6.1'))
  for (const raw of ['1,2,3','1,2,,4,5','1,2,3,4,foo','1,2,3,4,5,6']) assert.equal(velocity(raw),null)
})
