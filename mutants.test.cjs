const test = require('node:test')
const assert = require('node:assert/strict')
const {parse,build} = require('./mutants.js')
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
