const test=require('node:test')
const assert=require('node:assert/strict')
const F=require('../js/faction-files')
const files={
  spawn:'local simMaxCount = {\r\n\tdolg_novice = 0, dolg_regular = 33, dolg_veteran = 36, dolg_master = 17,\r\n}',
  kills:'local killCountProps = {dolg_novice = 1, dolg_experienced = 2, dolg_veteran = 3, dolg_master = 4}\n'+
    'local community = "neutral"\nif npc:character_community() == "dolg" then\n community = "dolg"\nend\nreturn community.."_"..rank',
  death:'-- local community_list = {"anarch"}\nlocal community_list = {"dolg", "stalker"}',
  loot:'[stalker]\nbread = 0.1\n[dolg]:stalker\nvodka = 0.5 ; old\n'
}
const settings={death:true,loot:new Map([['bread',0],['energy_drink',0.3]]),spawn:[20,20,20,6],kills:[1,2,3,4]}
test('Faction registration handles inline Lua, comments and repeated edits',()=>{
  const out=F.apply(files,'anarch',settings)
  const info=F.inspect(out,'anarch')
  assert.equal(info.death,true)
  assert.deepEqual(info.spawn.values,settings.spawn)
  assert.deepEqual(info.kills.values,settings.kills)
  assert.equal(info.loot.parent,'stalker')
  assert.equal(info.loot.items.get('energy_drink').value,0.3)
  assert.match(out.kills,/community = "anarch"\nelseif npc:character_community\(\) == "dolg"/)
  assert.match(out.spawn,/\r\n\tanarch_novice/)
  assert.deepEqual(F.apply(out,'anarch',settings),out)
})
test('Changes stay in the selected section, retain comments and preserve other ranks',()=>{
  const out=F.apply(files,'dolg',{loot:new Map([['vodka',0.2]]),spawn:[0,33,40,17]})
  assert.equal(out.loot,files.loot.replace('0.5','0.2'))
  assert.equal(out.spawn,files.spawn.replace('36','40'))
  assert.equal(out.kills,files.kills)
  assert.equal(out.death,files.death)
})
test('Supports the guide’s longer statistic keys',()=>{
  const long={...files,kills:files.kills.replaceAll('dolg_','dolg_stalker_').replace('.."_".','.."_stalker_".')}
  const out=F.apply(long,'anarhist',{kills:[2,4,6,8]})
  assert.match(out.kills,/anarhist_stalker_experienced = 4/)
  assert.deepEqual(F.inspect(out,'anarhist').kills.values,[2,4,6,8])
})
test('No blind changes to unknown scripts or unsupported values',()=>{
  assert.throws(()=>F.apply({...files,kills:'local killCountProps = {}'},'newcomer',settings))
  assert.throws(()=>F.apply(files,'newcomer',{loot:new Map([['bread',2]])}))
  assert.throws(()=>F.apply(files,'bad-name',settings))
  assert.equal(F.inspect({},'empty').errors.length,4)
  assert.deepEqual(F.apply(files,'dolg',{}),files)
})
test('Delete the first statistics branch, preserving other factions and commented entries',()=>{
  const added=F.apply(files,'anarch',settings)
  const out=F.remove(added,'anarch')
  assert.equal(out.kills.includes('anarch'),false)
  assert.ok(out.kills.includes('if npc:character_community() == "dolg" then'))
  assert.ok(out.death.startsWith('-- local community_list = {"anarch"}'))
  assert.equal(F.inspect(out,'anarch').death,false)
  assert.equal(F.inspect(out,'anarch').spawn.exists,false)
  assert.equal(F.inspect(out,'anarch').loot,undefined)
  assert.deepEqual(F.inspect(out,'dolg').kills.values,[1,2,3,4])
  assert.throws(()=>F.remove(out,'stalker'),/наследует/)
})
test('Deleting a middle entry retains similarly named factions and valid Lua control flow',()=>{
  const list=F.apply(F.apply(files,'new',settings),'new_group',settings)
  const out=F.remove(list,'new')
  assert.deepEqual(F.inspect(out,'new_group').spawn.values,settings.spawn)
  assert.equal(F.inspect(out,'new').kills.exists,false)
  assert.match(out.kills,/community = "new_group"\s+elseif npc:character_community\(\) == "dolg"/)
})
