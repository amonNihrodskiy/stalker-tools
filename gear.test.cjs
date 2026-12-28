const test=require('node:test')
const assert=require('node:assert/strict')
const {patch,type}=require('./gear')
const original='[base]\r\ncost = 50 ; цена\r\n[child]:base\r\nweight = 1\r\n[next]\r\ncost = 300\r\n'
test('Gear overrides stay in the chosen section and preserve line endings',()=>{
  assert.equal(patch(original,'child','child',{cost:'5'}),original.replace(':base\r\n',':base\r\ncost = 5\r\n'))
  assert.equal(patch(original,'base','base',{cost:'7'}),original.replace('50 ;','7 ;'))
})
test('New gear inherits the selected item without altering its template',()=>{
  const result=patch(original,'child','gift',{quest_item:'true',inv_name:'gift_name'})
  assert.equal(result,original+'\r\n[gift]:child\r\nquest_item = true\r\ninv_name = gift_name\r\n')
})
test('Gear rejects duplicate IDs, duplicate keys and extra configuration lines',()=>{
  assert.throws(()=>patch(original,'child','next',{}))
  assert.throws(()=>patch(original,'base','copy',{description:'x\n[other]'}))
  assert.throws(()=>patch('[a]\ncost=1\ncost=2','a','a',{cost:'4'}))
})
test('Quest status takes priority, including items with nonstandard names',()=>{
  assert.equal(type('wpn_special',{quest_item:'1'}),'Квестовые предметы')
  assert.equal(type('custom',{class:'WP_AK74'}),'Оружие')
  assert.equal(type('custom',{burn_protection:'0.2'}),'Броня')
  assert.equal(type('af_spark',{}),'Артефакты')
  assert.equal(type('ammo_9x18',{}),'Боеприпасы')
})
