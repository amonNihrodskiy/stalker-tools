const test=require('node:test')
const assert=require('node:assert/strict')
const {patch,type,create,definitions,ranks,remove}=require('../js/gear')
const original='[base]\r\ncost = 50 ; цена\r\n[child]:base\r\nweight = 1\r\n[next]\r\ncost = 300\r\n'
test('Gear overrides stay in the chosen section and preserve line endings',()=>{
  assert.equal(patch(original,'child',{cost:'5'}),original.replace(':base\r\n',':base\r\ncost = 5\r\n'))
  assert.equal(patch(original,'base',{cost:'7'}),original.replace('50 ;','7 ;'))
})
test('New gear expands inherited fields and does not depend on its template',()=>{
  const result=create(original,'child','gift',{quest_item:'true',inv_name:'gift_name'},definitions(original))
  assert.equal(result,original+'\r\n[gift]\r\ncost = 50\r\nweight = 1\r\nquest_item = true\r\ninv_name = gift_name\r\n')
})
test('Gear rejects duplicate IDs, duplicate keys and extra configuration lines',()=>{
  assert.throws(()=>create(original,'child','next',{},definitions(original)))
  assert.throws(()=>patch(original,'base',{description:'x\n[other]'}))
  assert.throws(()=>patch('[a]\ncost=1\ncost=2','a',{cost:'4'}))
})
test('Quest status takes priority, including items with nonstandard names',()=>{
  assert.equal(type('wpn_special',{quest_item:'1'}),'Квестовые предметы')
  assert.equal(type('custom',{class:'WP_AK74'}),'Оружие')
  assert.equal(type('custom',{burn_protection:'0.2'}),'Броня')
  assert.equal(type('af_spark',{}),'Артефакты')
  assert.equal(type('ammo_9x18',{}),'Боеприпасы')
})
test('mp_ belongs to multiplayer even for a quest weapon',()=>{
  assert.equal(type('mp_wpn_ak74',{quest_item:'true'}),'Мультиплеер')
})
test('Weapon gets its own HUD with the same assets, original stays intact',()=>{
  const raw='[wpn_one]\nhud = one_hud\nvisual = model.ogf\n[one_hud]\nvisual = hands.ogf\n'
  const copy=create(raw,'wpn_one','wpn_new',{},definitions(raw))
  assert.ok(copy.startsWith(raw))
  assert.match(copy,/\[wpn_new\]\nhud = wpn_new_hud\nvisual = model.ogf/)
  assert.match(copy,/\[wpn_new_hud\]\nvisual = hands.ogf/)
  assert.equal(remove(copy,new Set(['wpn_new','wpn_new_hud'])).trim(),raw.trim())
})
test('Rank registration updates highest rank and correct group exactly once, before comments',()=>{
  const raw='[mp_item_groups]\r\nwpn_auto = mp_wpn_one\r\n[rank_0]\r\navailable_items = a\r\n[rank_4]\r\navailable_items = b, c ; other\r\n'
  const out=ranks(raw,'wpn_new',true,'wpn_one')
  assert.equal(out,raw.replace('mp_wpn_one','mp_wpn_one, wpn_new').replace('b, c','b, c, wpn_new'))
  assert.equal(ranks(out,'wpn_new',true,'wpn_one'),out)
  assert.equal(ranks(out,'wpn_new',false),raw)
  assert.throws(()=>ranks('[rank_base]','wpn_new',true,'wpn_one'))
})
test('Artefact copies have independent protection coefficients',()=>{
  const raw='[af_one]\nhit_absorbation_sect = guard\n[guard]\nburn_immunity = 1'
  const out=create(raw,'af_one','af_two',{},definitions(raw),{hit_absorbation_sect:{burn_immunity:'0.5'}})
  assert.match(out,/\[af_two_absorbation\]\nburn_immunity = 0.5/)
  assert.ok(out.startsWith(raw))
})
test('Artefact zone mapping is copied and removed without touching other sections',()=>{
  const raw='[artefact_spawn_zones]\naf_old = zone, 2, 30\n[trade]\naf_old = 1\n'
  const out=require('../js/gear').spawnZone(raw,'af_new','af_old')
  assert.equal(out,raw.replace('[trade]','af_new = zone, 2, 30\n[trade]'))
  assert.equal(require('../js/gear').spawnZone(out,'af_new',null),raw)
})
test('Mutant parts are distinct from supplies and multiplayer',()=>{
  assert.equal(type('mutant_boar_leg',{}),'Части мутантов')
  assert.equal(type('mp_mutant_boar_leg',{}),'Мультиплеер')
})
test('Generic inherited immunities do not give ordinary items outfit wear',()=>{
  const {damageSection}=require('../js/gear')
  for(const id of ['mutant_boar_leg','bread','wpn_ak74','ammo_9x18'])
    assert.equal(damageSection(id,{immunities_sect:'sect_identity_immunities'}),null)
  const raw='[identity_immunities]\nimmunities_sect = common\n[common]\nburn_immunity = 1\n[mutant_boar_leg]:identity_immunities\ninv_name = hoof'
  const out=create(raw,'mutant_boar_leg','new_hoof',{},definitions(raw))
  assert.doesNotMatch(out,/new_hoof_immunities/)
})
test('Outfit wear and artefact protection use different sections',()=>{
  const {damageSection}=require('../js/gear')
  assert.equal(damageSection('novice_outfit',{immunities_sect:'wear'}),'immunities_sect')
  assert.equal(damageSection('mp_novice_outfit',{quest_item:'true'}),'immunities_sect')
  assert.equal(damageSection('af_test',{immunities_sect:'common',hit_absorbation_sect:'protect'}),'hit_absorbation_sect')
  const raw='[novice_outfit]\nimmunities_sect = wear\n[wear]\nburn_immunity = 0.04'
  const out=create(raw,'novice_outfit','new_suit',{},definitions(raw),{immunities_sect:{burn_immunity:'0.01'}})
  assert.match(out,/\[new_suit_immunities\]\nburn_immunity = 0.01/)
  assert.ok(out.startsWith(raw))
})
test('New item and subsequent model changes leave the original visual and HUD intact',()=>{
  const raw='[wpn_ak74]\nvisual = weapons\\ak74\nhud = ak_hud\n[ak_hud]\nvisual = weapons\\hands'
  const text=create(raw,'wpn_ak74','wpn_new',{visual:'weapons\\new.ogf'},definitions(raw))
  const result=definitions(patch(text,'wpn_new',{visual:'weapons\\updated.ogf'}))
  const visual=id=>result.get(id).values.get('visual').value
  assert.equal(visual('wpn_new'),'weapons\\updated.ogf')
  assert.equal(visual('wpn_ak74'),'weapons\\ak74')
  assert.equal(visual('wpn_new_hud'),'weapons\\hands')
})
test('Gear picker includes item folders and mod visuals, excludes actors and HUD',()=>{
  const {itemMesh}=require('../js/gear')
  const known=new Set(['custom/box','actors/dolg/man'])
  for(const key of ['custom/box','weapons/bred/bred','equipments/leg','food/apple','artefacts/stone'])
    assert.ok(itemMesh(key,known),key)
  for(const key of ['actors/dolg/man','actor/player','monsters/boar','physics/vehicles/car','weapons/ak/ak_hud','scenery/tree'])
    assert.ok(!itemMesh(key,known),key)
})
test('Outfit night vision can be added and removed without changing neighbours',()=>{
  const raw='[novice_outfit]\r\nfull_scale_icon = 2,11\r\n[next]\r\nnightvision_sect = other\r\n'
  const added=patch(raw,'novice_outfit',{nightvision_sect:'effector_nightvision_bad'})
  assert.match(added,/nightvision_sect = effector_nightvision_bad\r\nfull_scale_icon/)
  assert.equal(patch(added,'novice_outfit',{nightvision_sect:null}),raw)
  const copy=create(added,'novice_outfit','new_outfit',{nightvision_sect:null},definitions(added))
  assert.equal(definitions(copy).get('new_outfit').values.has('nightvision_sect'),false)
})
test('Attachment choices distinguish scopes, silencers and launchers',()=>{
  const {addonKind}=require('../js/gear')
  assert.equal(addonKind('custom',{class:'W_SCOPE'}),'scope')
  assert.equal(addonKind('wpn_addon_silencer',{}),'silencer')
  assert.equal(addonKind('custom',{class:'W_GLAUNC'}),'grenade_launcher')
  assert.equal(addonKind('wpn_ak74',{scope_status:'2'}),undefined)
})
test('Full-height outfit tiles skip portrait rows, deduplicate and bound custom cells',()=>{
  const {figureCells}=require('../js/gear')
  const standard=figureCells(2048,1024,['2,11','14,11','invalid','0,12'])
  assert.equal(standard.length,16)
  assert.equal(standard[0],'0,6')
  assert.equal(standard.at(-1),'14,11')
  assert.deepEqual(figureCells(128,704,[]),['0,6'])
  assert.ok(figureCells(2048,1024,['18,6']).includes('18,6'))
})
test('Gear percentage conversion preserves fractional wear and artefact vulnerability',()=>{
  const {coefficient}=require('../js/gear')
  assert.deepEqual([0,0.5,10,50,100,110].map(coefficient),['0.0','0.005','0.1','0.5','1.0','1.1'])
})
test('A missing artefact section gets independent neutral defaults without overwriting other sections',()=>{
  const {addDamageSection}=require('../js/gear')
  const raw='[af_one]\r\ninv_name = first\r\n[af_one_absorbation]\r\nburn_immunity = 0.1\r\n'
  const {ref,text}=addDamageSection(raw,'af_one','hit_absorbation_sect',{shock_immunity:'0.5'},definitions(raw))
  const saved=definitions(text)
  assert.equal(saved.get('af_one').values.get('hit_absorbation_sect').value,ref)
  assert.equal(saved.get(ref).values.size,9)
  assert.equal(saved.get(ref).values.get('burn_immunity').value,'1.0')
  assert.equal(saved.get(ref).values.get('shock_immunity').value,'0.5')
  assert.equal(saved.get('af_one_absorbation').values.get('burn_immunity').value,'0.1')
})
test('Artefact protection reverses incoming damage without changing outfit percentages',()=>{
  const {displayedPercent,coefficient}=require('../js/gear')
  for (const [raw,percent] of [['1.0',0],['0.7',30],['0.0',100],['1.1',-10],['0.975',2.5]]) {
    assert.equal(displayedPercent(+raw,true),percent)
    assert.equal(coefficient(percent,true),raw)
  }
  assert.equal(displayedPercent(0.7),70)
  assert.equal(coefficient(30),'0.3')
})
test('Positive and negative effects round-trip small rates and consumable percentages',()=>{
  const {coefficient,displayedPercent,effectDirection}=require('../js/gear')
  for (const [key,raw,percent] of [
    ['radiation_restore_speed',-0.002,0.2],['power_restore_speed',-0.001,-0.1],
    ['health_restore_speed',0.0006,0.06],['bleeding_restore_speed',0.004,0.4],
    ['eat_alcohol',0.1,-10],['eat_radiation',-0.3,30],['eat_health',-0.3,-30],
    ['eat_max_power',0.2,20],['wounds_heal_perc',0.5,50]
  ]) {
    const direction=effectDirection(key)
    assert.equal(displayedPercent(raw)*direction,percent)
    assert.equal(Number(coefficient(percent*direction)),raw)
  }
})
test('Arena items share a category while retaining their item settings',()=>{
  const {damageSection,itemType}=require('../js/gear')
  assert.equal(type('wpn_ak74_arena',{}),'Арена')
  assert.equal(type('ammo_9x18_arena',{}),'Арена')
  assert.equal(itemType('ammo_9x18_arena',{}),'Боеприпасы')
  assert.equal(damageSection('novice_outfit_arena',{}),'immunities_sect')
  assert.equal(type('mp_wpn_ak74_arena',{}),'Мультиплеер')
  assert.equal(type('wpn_arena_test',{}),'Оружие')
})

test('CS and CoP artefact absorption uses direct percentages and neutral defaults',()=>{
  const {displayedPercent,coefficient,addDamageSection}=require('../js/gear')
  for (const game of ['cs','cop']) {
    const samples=game==='cs'
      ? [['0.0',0],['0.002',20],['0.0005',5],['0.005',50],['-0.001',-10],['0.01',100]]
      : [['0.0',0],['0.002',0.2],['0.05',5],['-0.1',-10],['1.0',100]]
    for (const [raw,percent] of samples) {
      assert.equal(displayedPercent(+raw,true,game),percent)
      assert.equal(coefficient(percent,true,game),raw)
    }
    const raw='[af_one]\ninv_name = first\n'
    const {ref,text}=addDamageSection(raw,'af_one','hit_absorbation_sect',
      {shock_immunity:coefficient(3.5,true,game)},definitions(raw),game)
    const section=definitions(text).get(ref)
    assert.equal(section.values.size,9)
    for (const [key,entry] of section.values)
      assert.equal(entry.value,key==='shock_immunity'?(game==='cs'?'0.00035':'0.035'):'0.0')
    assert.equal(displayedPercent(0.7,false,game),70)
    assert.equal(coefficient(30,false,game),'0.3')
  }
})
test('fake projectiles are hidden and CS flash drives take precedence over quest and outfit names',()=>{
  for(const game of ['soc','cs','cop']){
    assert.equal(type('wpn_fake_missile2',{class:'G_FAKE'},game),null)
    assert.equal(type('ammo_m209',{},game),'Боеприпасы')
  }
  for(const id of ['dev_flash_2','flesh_up_a_novice_outfit','esc_mechanic_flash_card_3'])
    assert.equal(type(id,{quest_item:'true'},'cs'),'Флешки')
  assert.equal(type('af_electra_flash',{},'cs'),'Артефакты')
})
test('CoP armor switches engine class and slot together and supplies required outfit fields',()=>{
  const {armorFields,armorType}=require('../js/gear')
  const helmet={class:'E_HLMET',slot:'11',additional_inventory_weight:'8'}
  assert.equal(armorType(helmet),'helmet')
  const suit=armorFields(helmet,'suit')
  assert.equal(suit.class,'E_STLK')
  assert.equal(suit.slot,'6')
  assert.equal(suit.additional_inventory_weight,undefined)
  assert.equal(suit.additional_inventory_weight2,'0')
  assert.equal(suit.ef_equipment_type,'3')
  assert.deepEqual(armorFields(suit,'helmet'),{class:'E_HLMET',slot:'11'})
  assert.deepEqual(armorFields(helmet,'helmet'),{})
})
test('knife repair preserves custom values, existing comments and HUD',()=>{
  const {knifeDefaults}=require('../js/gear')
  const raw='[wpn_knife]:base\r\nsplash1_hits_count = 7 ; custom\r\n[wpn_knife_hud]\r\nhands_position = 0,0,0\r\n'
  const fixed=patch(raw,'wpn_knife',knifeDefaults({splash1_hits_count:'7'}))
  assert.ok(fixed.endsWith(raw.slice(raw.indexOf('splash1_hits_count'))))
  assert.equal((fixed.match(/splash1_hits_count/g)||[]).length,1)
  assert.ok(fixed.includes('splash1_pervictim_hcount = 1\r\n'))
  assert.deepEqual(knifeDefaults(knifeDefaults({})),{})
})

test('night vision follows outfit upgrades and game version',()=>{
  const {supportsNV}=require('../js/gear')
  const entries={group:{elements:'a, b'},a:{effects:'group'},b:{section:'upgrade'},upgrade:{nightvision_sect:'effector_nightvision_2'}}
  const check=(cfg,game='cop')=>supportsNV(game,'custom',cfg,key=>entries[key])
  assert.equal(check({}),false)
  assert.equal(check({class:'E_HLMET'}),true)
  assert.equal(check({nightvision_sect:'custom_fx'}),true)
  assert.equal(check({upgrades:'group'}),true)
  assert.equal(check({},'cs'),true)
  assert.equal(check({},'soc'),true)
})
