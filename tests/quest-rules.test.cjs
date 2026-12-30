const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const make = () => Function(fs.readFileSync(__dirname + '/../js/quest-rules.js', 'utf8') + ';return QuestRules')()
test('invalid identifiers, operators and thresholds cannot be emitted as Lua', () => {
  const api = make()
  for (const rule of [
    { kind: 'camp', value: 'x")' },
    { kind: 'money', amount: 1.5 },
    { kind: 'rank', op: 'or' },
    { kind: 'distance', value: 'x' },
  ])
    assert.throws(() => api.expression(rule))
})
test('rule parameters survive a round trip through the script without evaluating it', async () => {
  const api = make()
  const rule = { kind: 'camp', value: 'esc_lager', label: 'Лагерь · Кордон' }
  const fn = api.add(rule)
  api.emit(fn)
  const data = new TextEncoder().encode([...api.blocks.values()].join('\r\n'))
  await api.load({ read: () => data })
  assert.deepEqual(api.rules.get(fn), rule)
})
test('quest callbacks handle empty camps, departures, reinforcements, deaths, timers and kills', (t) => {
  const api = make()
  function emit(kind, value, amount = 1) {
    const id = api.add({ kind, value, amount })
    api.emit(id)
    return id + '("esc",1)'
  }
  const camp = emit('camp', 'esc_lager')
  const kills = emit('npc', null, 2)
  const monsters = emit('monster', null)
  const elapsed = emit('time', null, 10)
  const cash = emit('money', null, 500)
  const items = emit('absent', 'medkit')
  const equipped = emit('equipped', 'wpn_pm')
  const id = api.add({ kind: 'group', mode: 'any', infos: ['found'], functions: [cash.split('(')[0]] })
  api.emit(id)
  for (const name of [
    'alive',
    'dead',
    'enemy',
    'wounded',
    'inside',
    'distance',
    'hour',
    'health',
    'radiation',
    'power',
    'rank',
    'reputation',
    'goodwill',
    'weather',
    'rain',
    'completed',
    'fail',
    'in_progress',
    'location',
    'missing',
  ])
    emit(name, '1')
  const lua = `
compass_quests = _G
local memory, objs, g = {}, {}, {npc_info={}}
local money, clock, dead = 0, 0, 0
local actor = {id=function()return 0 end,money=function()return money end,
 iterate_inventory=function(self,fn,owner) fn(owner,{section=function()return "bread" end}) end,
 item_in_slot=function(self,n) if n==1 then return {section=function()return "wpn_pm" end} end end}
db = {actor=actor,storage={[0]={}}}
function has_alife_info(key) return false end
function IsStalker(obj,id) return id==1 or (obj and obj.human) end
xr_logic={pstor_retrieve=function(_,k,d) return memory[k] or d end,pstor_store=function(_,k,v) memory[k]=v end}
function alife()return {object=function(_,id)return objs[id] end} end
xr_gulag={get_gulag_by_name=function()return g end}
smart_terrain={on_death=function(id) dead=dead+1 end}
task_manager={task_callback=function()end}
task={in_progress=1}
xr_statistic={addKillCount=function() end}
game={CTime=function() return {set=function()end} end,get_game_time=function()return {diffSec=function()return clock end} end}
${[...api.blocks.values()].join('\n')}
assert(not ${camp})
g.npc_info[3]={class_id=2}
assert(not ${camp})
for i=1,2 do
    g.npc_info[i]={class_id=1}
    objs[i]={alive=function()return true end}
end
assert(not ${camp})
g.npc_info={}
assert(not ${camp})
local old=g
g=nil
assert(not ${camp})
g=old
objs[1]=nil
assert(not ${camp})
smart_terrain.on_death(1)
assert(not ${camp})
g.npc_info[4]={class_id=1}
objs[4]={alive=function()return true end}
objs[2].alive=function()return false end
assert(not ${camp})
smart_terrain.on_death(4)
objs[4]=nil
g.npc_info={}
assert(${camp} and dead==2)
assert(not ${id}("esc",1))
money=500
assert(${id}("esc",1))
xr_statistic.addKillCount({human=true})
task_manager.task_callback("esc",0,1)
xr_statistic.addKillCount({human=true})
assert(not ${kills} and not ${monsters})
xr_statistic.addKillCount({human=true})
xr_statistic.addKillCount({human=false})
assert(${kills} and ${monsters})
clock=540
assert(not ${elapsed})
clock=600
assert(${elapsed})
assert(${items} and ${equipped})
`
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'q-rule-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(dir + '/test.lua', lua)
  for (const command of ['lua5.1', 'lua', 'texlua']) {
    const result = require('node:child_process').spawnSync(command, [dir + '/test.lua'], { encoding: 'utf8' })
    if (result.error?.code === 'ENOENT') continue
    assert.equal(result.status, 0, result.stdout + result.stderr)
    return
  }
  t.skip('Lua not installed')
})
