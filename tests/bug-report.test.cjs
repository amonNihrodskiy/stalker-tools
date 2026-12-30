const test=require('node:test')
const assert=require('node:assert/strict')
const {formatReport}=require('../js/bug-report')
const data={area:'Мини-SDK',frequency:'Иногда',title:'Тест',steps:'Шаг 1\nБАГ №987',expected:'Ожидание',actual:'Факт'}
test('Reports keep multiline text separate from real journal numbers',()=>{
  const first=formatReport('',data)
  assert.equal(first.number,1)
  assert.match(first.text,/Шаг 1\n  БАГ №987/)
  assert.equal(formatReport(first.text,data).number,2)
})
test('Journal continues after existing numbers and skips empty details',()=>{
  const next=formatReport('БАГ №10\r\nБАГ №2\r\n',data)
  assert.equal(next.number,11)
  assert.match(next.text,/Ожидаемый результат\n  Ожидание/)
  assert.match(next.text,/Фактический результат\n  Факт/)
  assert.doesNotMatch(next.text,/Версия игры/)
})
