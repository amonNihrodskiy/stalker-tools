// Keep edits local to the selected LTX section. Inherited properties become overrides.
const GearLtx=(()=>{
  const header=/^\s*\[([^\]]+)\]/
  function patch(text,base,changes) {
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const lines=text.split(nl)
    let start=-1,end=lines.length
    for (let i=0;i<lines.length;i++) {
      const key=lines[i].match(header)?.[1].trim().toLowerCase()
      if (!key) continue
      if (key===base) {
        if (start!==-1) throw Error('Секция повторяется в файле.')
        start=i
      } else if (start>=0 && end===lines.length) end=i
    }
    if (start<0) throw Error('Исходный предмет не найден.')
    const extra=[]
    for (const [key,value] of Object.entries(changes)) {
      if (/[;\r\n\0]/.test(value)) throw Error('Проверьте значение '+key+'.')
      let found=false
      for (let i=start+1;i<end;i++) {
        const m=lines[i].match(/^(\s*([\w.$-]+)\s*=\s*)([^;]*?)(\s*(?:;.*)?)$/)
        if (m?.[2].toLowerCase()!==key) continue
        if (found) throw Error('В секции несколько значений '+key)
        if (value===null) {
          if (m[4].trim()) lines[i]=m[4].trimStart()
          else {lines.splice(i--,1);end--}
        } else lines[i]=m[1]+value+m[4]
        found=true
      }
      if (!found && value!==null) extra.push(key+' = '+value)
    }
    lines.splice(start+1,0,...extra)
    return lines.join(nl)
  }
  const companions={hud:'hud',hit_absorbation_sect:'absorbation',immunities_sect:'immunities'}
  function definitions(text) {
    const result=new Map()
    let row
    for (const line of text.split(/\r*\n/)) {
      const clean=line.split(';')[0].trim()
      if (!clean || clean.startsWith('//') || clean.startsWith('#')) continue
      const section=clean.match(/^\[([^\]]+)\]\s*(?::(.*))?/)
      if (section) {
        row={parents:(section[2]||'').toLowerCase().split(',').map(k=>k.trim()).filter(Boolean),values:new Map()}
        result.set(section[1].toLowerCase().trim(),row)
      } else if (row) {
        const pair=clean.match(/^([^=]+?)\s*=\s*(.*)$/)
        if (pair) row.values.set(pair[1].toLowerCase(),{key:pair[1],value:pair[2]})
        else if (row.last?.value.endsWith(',')) row.last.value+=' '+clean
        if (pair) row.last=row.values.get(pair[1].toLowerCase())
      }
    }
    return result
  }
  function create(text,base,id,changes,defs,special={}) {
    if (!/^[a-z][a-z0-9_.-]*$/.test(id)||defs.has(id)) throw Error('Проверьте код нового предмета.')
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const blocks=[]
    function copy(origin,target,edits,main) {
      const values=new Map(),parents=new Set(),visiting=new Set()
      function visit(key) {
        if (visiting.has(key)) throw Error('Циклическое наследование секции '+key)
        const row=defs.get(key)
        if (!row) throw Error('Нет секции '+key)
        visiting.add(key)
        for (const parent of row.parents) {
          if (defs.get(parent)?.values.size) visit(parent)
          else parents.add(parent)
        }
        for (const [k,v] of row.values) values.set(k,v)
        visiting.delete(key)
      }
      visit(origin)
      if (main) {
        const spawn=values.get('$spawn')?.value
        if (spawn) edits.$spawn='"'+spawn.replaceAll('"','').replace(/[^\\/]+$/,target)+'"'
        const damage=damageSection(origin,Object.fromEntries([...values].map(([k,v])=>[k,v.value])))
        for (const [field,suffix] of Object.entries(companions)) {
          if (field!=='hud' && field!==damage) continue
          const ref=values.get(field)?.value.replaceAll('"','').toLowerCase()
          if (!ref || !defs.has(ref)) continue
          const next=target+'_'+suffix
          if (defs.has(next)) throw Error('Уже есть секция '+next)
          copy(ref,next,special[field]||{},false)
          edits[field]=next
        }
      }
      for (const [key,value] of Object.entries(edits)) {
        if (/[;\r\n\0]/.test(value)) throw Error('Недопустимое значение '+key)
        if (value===null) values.delete(key)
        else values.set(key,{key:values.get(key)?.key||key,value})
      }
      const title='['+target+']'+(parents.size?':'+[...parents].join(', '):'')
      blocks.unshift([title,...[...values.values()].map(v=>v.key+' = '+v.value)].join(nl))
    }
    copy(base,id,{...changes},true)
    return text+(text.endsWith('\n')?'':nl)+nl+blocks.join(nl+nl)+nl
  }
  function remove(text,ids) {
    let skip=false
    return text.split(/(?<=\n)/).filter(line=>{
      const name=line.match(header)?.[1]
      if (name) skip=ids.has(name.trim().toLowerCase())
      return !skip || /^\s*(?:#|;|\/\/)/.test(line) || !line.trim()
    }).join('')
  }
  function spawnZone(text,id,base) {
    let inside=false
    const lines=text.split(/(?<=\n)/), nl=text.includes('\r\n')?'\r\n':'\n'
    let copy=-1
    for (const [i,line] of lines.entries()) {
      const name=line.match(header)?.[1]
      if (name) inside=name.toLowerCase()==='artefact_spawn_zones'
      if (!inside) continue
      const key=line.match(/^\s*([\w.-]+)\s*=/)?.[1].toLowerCase()
      if (key===id) {
        if (base) return text
        lines[i]=''
      }
      if (base && key===base) copy=i
    }
    if (copy>=0) {
      const value=lines[copy].split('=')[1].split(';')[0].trim()
      if (!lines[copy].endsWith('\n')) lines[copy]+=nl
      lines.splice(copy+1,0,id+' = '+value+nl)
    }
    return lines.join('')
  }
  function ranks(text,id,adding,base) {
    let section='',last=-1,rank=-1,found=false
    const lines=text.split('\n')
    const records=[]
    for (const [i,line] of lines.entries()) {
      const name=line.match(header)?.[1]
      if (name) {section=name.toLowerCase();continue}
      const m=line.match(/^([ \t]*([\w.-]+)[ \t]*=[ \t]*)([^;\r]*?)([ \t]*(?:;[^\r]*)?\r*)$/)
      if (!m) continue
      const level=section.match(/^rank_(\d+)$/)
      const pool=level && m[2].toLowerCase()==='available_items'
      if (!pool && section!=='mp_item_groups') continue
      const list=m[3].split(',').map(v=>v.trim()).filter(Boolean)
      if (pool && Number(level[1])>=rank) {last=i;rank=Number(level[1])}
      if (pool && list.includes(id)) found=true
      records.push({i,m,list,pool})
    }
    if (adding && last<0) throw Error('В mp_ranks.ltx нет списка available_items для ранга.')
    for (const {i,m,list,pool} of records) {
      if (adding) {
        if (list.includes(id)) continue
        if (pool ? found || i!==last : !list.includes(base) && !list.includes('mp_'+base)) continue
        lines[i]=m[1]+m[3].replace(/,\s*$/,'')+(list.length?', ':'')+id+m[4]
      } else if (list.includes(id)) lines[i]=m[1]+list.filter(k=>k!==id).join(', ')+m[4]
    }
    return lines.join('\n')
  }
  function type(id,cfg,game='soc') {
    if (/^(?:mp_)?wpn_fake_/i.test(id)) return null
    if (game==='cs' && /^(?:flesh_up_|flash_up_|dev_flash_|\w+_flash_card_)/i.test(id)) return 'Флешки'
    if (id.startsWith('mp_')) return 'Мультиплеер'
    if (id.endsWith('_arena')) return 'Арена'
    return itemType(id,cfg)
  }
  function itemType(id,cfg) {
    const cls=cfg.class||''
    if (/^mutant_|^monster_part_/i.test(id)) return 'Части мутантов'
    if (/^(true|1|on|yes)$/i.test(cfg.quest_item)) return 'Квестовые предметы'
    if (/^af_/i.test(id)||/^art(?:_|efact)/i.test(cls)||cfg.af_rank!=null) return 'Артефакты'
    if (/^E_(STLK|HLMET)$/i.test(cls)) return 'Броня'
    if (/outfit/i.test(id)||/^eq_.*(?:stlk|outfit|exo)/i.test(cls)||cfg.bones_koeff_protection||cfg.burn_protection!=null) return 'Броня'
    if (/^ammo_/.test(id)||/^am_/i.test(cls)||cfg.box_size!=null) return 'Боеприпасы'
    if (/^grenade_/.test(id)||/^g_/i.test(cls)) return 'Гранаты'
    if (/^wpn_addon/.test(id)||/^w_(scope|silenc|glaunc)/i.test(cls)) return 'Обвесы'
    if (/^wpn_/.test(id)||/^wp_/i.test(cls)||cfg.ammo_mag_size) return 'Оружие'
    if (/medkit|bandage|antirad/i.test(id)||/medkit|bandage|antirad/i.test(cls)) return 'Медицина'
    if (cfg.eat_satiety!=null||cfg.eat_alcohol!=null||/food|bottl/i.test(cls)) return 'Еда и напитки'
    return 'Другие предметы'
  }
  function damageSection(id,cfg) {
    const base=id.replace(/^mp_/,'')
    const kind=itemType(base,{...cfg,quest_item:false})
    if (kind==='Артефакты'||cfg.hit_absorbation_sect) return 'hit_absorbation_sect'
    if (kind==='Броня') return 'immunities_sect'
    return null
  }
  function itemMesh(path,known) {
    if (/(^|\/)(actors?|npcs?|monsters?|mutants?|vehicles?|characters?|hands|hud)(\/|$)|_hud(?:_|$)/i.test(path)) return false
    return known.has(path) || /^(?:weapons?|equipments?|items?|devices?|food|artefacts?|artifacts?|outfits?|ammo|medicines?|physics\/(?:equipments?|items?|weapons?|food|devices?))\//i.test(path)
  }
  const addons={scope:'Прицел',silencer:'Глушитель',grenade_launcher:'Подствольный гранатомёт'}
  function addonKind(id,cfg) {
    const cls=(cfg.class||'').toUpperCase()
    if (cls==='W_SCOPE'||/^(mp_)?wpn_addon_scope/.test(id)) return 'scope'
    if (cls==='W_SILENC'||/^(mp_)?wpn_addon_silencer/.test(id)) return 'silencer'
    if (cls==='W_GLAUNC'||/^(mp_)?wpn_addon_grenade_launcher/.test(id)) return 'grenade_launcher'
  }
  function figureCells(width,height,known) {
    // SoC character atlas: eight columns of two by five 64px cells, below the portraits.
    const cells=new Set()
    for (const y of [6,11]) for (let x=0;x<16;x+=2) cells.add(x+','+y)
    for (const xy of known) if (/^\d+,\d+$/.test(xy)) cells.add(xy)
    return [...cells].filter(xy=>{
      const [x,y]=xy.split(',').map(Number)
      return (x+2)*64<=width && (y+5)*64<=height
    })
  }
  const damageNames={
    burn:'Ожог',strike:'Удар',shock:'Электрошок',wound:'Разрыв',radiation:'Радиозащита',
    telepatic:'Телепатия',chemical_burn:'Химический ожог',explosion:'Взрыв',fire_wound:'Пулестойкость'
  }
  function addDamageSection(text,id,key,edits,defs,game='soc') {
    const base=id+'_'+companions[key]
    let ref=base,n=2
    while (defs.has(ref)) ref=base+'_'+n++
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const lines=Object.keys(damageNames).map(type=>{
      const k=type+'_immunity'
      const value=edits[k]??(key==='hit_absorbation_sect'?coefficient(0,true,game):'1.0')
      if (!Number.isFinite(Number(value))) throw Error('Проверьте значение '+k)
      return k+' = '+value
    })
    return {ref,text:patch(text,id,{[key]:ref})+nl+'['+ref+']'+nl+lines.join(nl)+nl}
  }
  // SoC stores the incoming damage multiplier. CS and CoP store absorption directly.
  // CS uses a scaled editor readout: 0.002 in the file is 20 on the slider.
  function percentScale(artifact,game) {
    return artifact===true && game==='cs'?10000:100
  }
  function displayedPercent(value,artifact=false,game='soc') {
    return Number(((artifact===true && game==='soc'?1-value:value)*percentScale(artifact,game)).toFixed(8))
  }
  function coefficient(percent,artifact=false,game='soc') {
    if (artifact===true && game==='soc') percent=100-percent
    const n=Number((percent/percentScale(artifact,game)).toFixed(10))
    return Number.isInteger(n)?n.toFixed(1):String(n)
  }
  function effectDirection(key) {
    // Positive in the UI always means beneficial to the player.
    return ['radiation_restore_speed','eat_radiation','eat_alcohol'].includes(key)?-1:1
  }
  // OpenXRay CWeaponKnife defaults. Never replace tuned values or expand this to other weapons.
  function knifeDefaults(cfg) {
    const defaults={splash1_hits_count:'3',splash1_pervictim_hcount:'1',splash2_hits_count:'2',splash_hit_divide_factor:'0.75'}
    return Object.fromEntries(Object.entries(defaults).filter(([key])=>cfg[key]==null))
  }
  function supportsNV(game,id,cfg,lookup) {
    if (game!=='cop'||armorType(cfg)==='helmet'||id==='exo_outfit'||cfg.nightvision_sect) return true
    const seen=new Set()
    function provides(names) {
      return (names||'').split(',').some(raw=>{
        const name=raw.trim()
        if (!name||seen.has(name)) return false
        seen.add(name)
        const entry=lookup(name)||{}
        return !!entry.nightvision_sect||provides(entry.elements)||provides(entry.section)||provides(entry.effects)
      })
    }
    return provides(cfg.upgrades)
  }
  function armorType(cfg) {
    return /^e_hlmet$/i.test(cfg.class)||(!cfg.class && cfg.slot==='11')?'helmet':'suit'
  }
  function armorFields(cfg,type) {
    if (type===armorType(cfg)) return {}
    if (type==='helmet') return {class:'E_HLMET',slot:'11'}
    const fields={class:'E_STLK',slot:'6'}
    const defaults={ef_equipment_type:'3',additional_inventory_weight:'0',additional_inventory_weight2:'0',
      full_icon_name:'npc_icon_without_outfit',power_loss:'1.0',artefact_count:'0'}
    for (const [key,value] of Object.entries(defaults)) if (cfg[key]==null) fields[key]=value
    return fields
  }
  return {supportsNV,knifeDefaults,armorType,armorFields,itemType,effectDirection,damageNames,addDamageSection,displayedPercent,coefficient,figureCells,addons,addonKind,itemMesh,patch,damageSection,type,create,definitions,remove,ranks,companions,spawnZone}
})()
if (typeof module!=='undefined') module.exports=GearLtx
if (typeof document!=='undefined') (()=>{
  const panel=$('gear'), work=$('gearWork'), body=$('gearBody'), list=$('gearList')
  const search=$('gearSearch'), filter=$('gearType'), status=$('gearStatus')
  const owners=new Map(),defs=new Map(),tables=new Map()
  let src, current, draft, initial, busy=false, rows=[], files=new Map(), strings, xmlPath
  const dirty=()=>!!draft && JSON.stringify(draft)!==initial
  const writable=()=>src?.root.kind==='directory'
  function add(parent,tag,text,cls) {
    const node=document.createElement(tag)
    if (text!=null) node.textContent=text
    if (cls) node.className=cls
    parent.append(node)
    return node
  }
  function button(parent,text,fn,cls) {
    const b=add(parent,'button',text,cls)
    b.onclick=fn
    return b
  }
  function controls() {
    work.inert=busy
    $('gearDelete').disabled=busy||!current||!writable()||dirty()
    $('gearNew').disabled=busy||!current||!writable()||dirty()
    $('gearSave').disabled=busy||!dirty()||!writable()
    $('gearReset').disabled=busy||!dirty()
  }
  function reset() {
    src=current=draft=strings=xmlPath=null
    files.clear()
    tables.clear()
    filter.value=''
    rows=[]
    search.value=''
    for (const node of [body,list,filter,status]) node.replaceChildren()
    $('gearIntro').hidden=false
    controls()
  }
  const editor={name:'Снаряжение и предметы',reset,dirty,busy:()=>busy}
  gamedata.register(editor)
  panel.onkeydown=e=>e.stopPropagation()
  window.addEventListener('beforeunload',e=>{if (dirty()) {e.preventDefault();e.returnValue=true}})
  for (const id of ['talkTool','questTool','settings','work','npcTool','mutTool','facTool']) $(id).addEventListener('click',()=>{
    panel.hidden=true
    $('gearTool').classList.remove('on')
  },true)
  $('gearTool').onclick=editorLanding('gear',()=>{if (!src&&!busy) load()},editor)
  async function load() {
    busy=true
    controls()
    status.textContent='Чтение снаряжения…'
    try {
      if (!gamedata.root) throw Error('Выберите папку игры в настройках.')
      src=new NpcSource(gamedata.root)
      await src.index({equipment:true})
      const uiFiles=[...src.paths.keys()].filter(path=>/^config\/ui\/.*\.xml$/.test(path))
      await src.pool(uiFiles,async path=>{
        try {
          const xml=decodeConfig(await src.read(path))
          if (/npc_icon_|ui_icons_npc/i.test(xml) || (/ui_inv_icon_|ui_icon_(radioactivity|endurance|blood)\b/i.test(xml) && /<file_name>/i.test(xml)))
            readXml(src.cat,path,xml)
        } catch { /* Optional UI atlases may be missing in unpacked mods. */ }
      })
      const paths=[...src.paths.keys()].filter(p=>/^config\/(?:text\/(?:rus|eng)\/.*\.xml|(?!text\/|scripts\/).*\.ltx)$/.test(p))
      const localized=new Map()
      await src.pool(paths,async path=>{
        try {
          const bytes=new Uint8Array(await src.read(path))
          if (path.endsWith('.xml')) { localized.set(path,bytes);return }
          let encoding='utf-8',text
          try {text=new TextDecoder(encoding,{fatal:true,ignoreBOM:true}).decode(bytes)}
          catch {encoding='windows-1251';text=new TextDecoder(encoding).decode(bytes)}
          if (/^\s*\[[^\]]+\]/m.test(text) || text.startsWith('; '+EditorFiles.marker)) files.set(path,{text,bytes,encoding})
        } catch(e) {if (writable() && e.name!=='NotFoundError') throw e}
      })
      for (const path of [...localized.keys()].sort()) {
        const bytes=localized.get(path)
        readXml(src.cat,path,decodeConfig(bytes))
        if (/^config\/text\/rus\/(?:st_items_\w+|string_table_(?:items|general|enc_zone|outfits|weapons|enc_weapons\d*))\.xml$/.test(path)) {
          try {
            const doc=NpcXml.open(bytes)
            tables.set(path,{doc,keys:new Set(NpcXml.stringValues(doc).keys())})
          } catch {}
        }
      }
      rebuild()
      if (!rows.length) throw Error('В config не найдены предметы с параметрами инвентаря.')
      select(rows.find(r=>r.category==='Оружие')||rows[0])
      status.textContent=writable()?'Загружено предметов · '+rows.length:'Только просмотр. Для записи подключите папку игры.'
    } catch(e) {
      reset()
      $('gearIntro').hidden=true
      status.textContent=e.message
      add(body,'p',e.message,'gearEmpty')
      button(body,'Повторить',()=>{body.replaceChildren();load()})
    } finally {busy=false;controls()}
  }
  function title(key) {return src.cat.strings.get(key?.toLowerCase())}
  function rebuild() {
    src.cat.sections.clear()
    owners.clear()
    defs.clear()
    for (const path of [...files.keys()].sort()) {
      const {text}=files.get(path)
      readLtx(src.cat,text)
      for (const [id,definition] of GearLtx.definitions(text)) {
        defs.set(id,definition)
        owners.set(id,owners.has(id)?null:path)
      }
    }
    rows=[]
    for (const [id,path] of owners) {
      if (!path || !/^[\w.-]+$/.test(id) || /_(hud|immunities|bones|protection|animations|sounds|params|particles)$/.test(id)) continue
      const cfg=settingsFor(src.cat,id)
      if (!cfg.inv_name && !(cfg.inv_grid_x!=null && cfg.inv_weight!=null)) continue
      const name=title(cfg.inv_name)||fallbackNames[id]||cfg.inv_name||id
      let category=GearLtx.type(id,cfg,gameId)
      if (!category) continue
      if (category!=='Арена' && !id.startsWith('mp_') && /\/monster_(parts|items)\.ltx$/i.test(path)) category='Части мутантов'
      if (category==='Другие предметы') {
        for (const base of src.cat.sections.get(id).parents) {
          category=GearLtx.itemType(base,cfg)
          if (category!=='Другие предметы') break
        }
      }
      rows.push({id,path,cfg,name,category})
    }
    rows.sort((a,b)=>a.name.localeCompare(b.name,'ru'))
    filterLabel()
  }
  function filterLabel() {
    const count=rows.filter(r=>filter.value===r.category).length
    filter.textContent=filter.value?filter.value+' · '+count:'Категории'
  }
  function categories(create) {
    const d=add(panel,'dialog',null,'gearChooser')
    const head=add(d,'div',null,'gearHeading')
    add(head,'h3',create?'Новый предмет · выберите категорию':'Категории предметов')
    button(head,'Закрыть ×',()=>d.close())
    const grid=add(d,'div',null,'gearGroups')
    const groups=new Map()
    for (const r of rows) {
      if (!groups.has(r.category)) groups.set(r.category,[])
      groups.get(r.category).push(r)
    }
    function group(key,options) {
      const b=button(grid,null,()=>{
        if (create) {
          d.close()
          begin(key,options)
          return
        }
        filter.value=key
        search.value=''
        list.scrollTop=0
        if (!dirty()) select(options.includes(current)?current:options[0])
        else {filterLabel();index()}
        d.close()
      })
      b.setAttribute('aria-pressed',filter.value===key)
      icon(b,(options.find(r=>sprite(r.cfg))||options[0]).cfg)
      add(b,'strong',key)
      add(b,'small',options.length)
    }
    function show() {
      grid.replaceChildren()
      for (const [key,options] of [...groups].sort(([a],[b])=>a.localeCompare(b,'ru'))) group(key,options)
      if (create && !groups.has('Квестовые предметы') && rows.some(r=>!r.id.startsWith('mp_'))) group('Квестовые предметы',rows.filter(r=>!r.id.startsWith('mp_')))
    }
    show()
    d.onclose=()=>d.remove()
    d.showModal()
  }
  function sprite(cfg) {
    if (cfg.inv_grid_x==null || cfg.inv_grid_y==null) return null
    return {name:cfg.icons_texture||'ui/ui_icon_equipment',rect:[+cfg.inv_grid_x*50,+cfg.inv_grid_y*50,(+cfg.inv_grid_width||1)*50,(+cfg.inv_grid_height||1)*50]}
  }
  function icon(parent,cfg) {
    const box=add(parent,'span','◇','npObjectIcon')
    src.drawSprite(box,sprite(cfg))
    return box
  }
  function index() {
    const offset=list.scrollTop
    const q=search.value.trim().toLowerCase()
    list.replaceChildren()
    for (const r of rows) {
      if (!q && filter.value!==r.category || !(r.id+' '+r.name).toLowerCase().includes(q)) continue
      const b=button(list,null,async()=>{
        if (r===current && !draft.create) return
        if (dirty()&&!await compassPrompt('Отменить несохранённые изменения предмета?')) return
        select(r)
      })
      b.dataset.id=r.id
      b.classList.toggle('on',r===current && !draft.create)
      icon(b,r.cfg)
      const label=add(b,'span')
      add(label,'strong',r.name)
      add(label,'small',r.id)
    }
    list.scrollTop=offset
    if (!list.childElementCount) add(list,'p','Ничего не найдено','gearEmpty')
  }
  filter.onclick=()=>categories(false)
  search.oninput=()=>{list.scrollTop=0;index()}
  function chooseStrings(r) {
    const preferred=({'Артефакты':'enc_zone','Броня':'outfits','Оружие':'weapons','Боеприпасы':'weapons'})[r.category]
    const candidates=[...tables.keys()]
    xmlPath=candidates.find(p=>tables.get(p).keys.has(r.cfg.inv_name) && r.cfg.inv_name?.startsWith('compass_')) ||
      [preferred,'items','general'].filter(Boolean).map(k=>'config/text/rus/string_table_'+k+'.xml').find(p=>tables.has(p)) ||
      candidates.find(p=>tables.get(p).keys.has(r.cfg.inv_name)) || candidates[0]
    strings=tables.get(xmlPath)?.doc
  }
  function select(r) {
    chooseStrings(r)
    filter.value=r.category
    filterLabel()
    current=r
    draft={id:r.id,create:false,name:r.name,description:title(r.cfg.description)||r.cfg.description||'',changes:{},special:{}}
    initial=JSON.stringify(draft)
    index()
    render()
    controls()
  }
  $('gearReset').onclick=()=>select(current)
  $('gearNew').onclick=()=>categories(true)
  function begin(category,options) {
    // Keep engine-specific class, sounds, HUD and registration in sync with the installed game.
    const defaults={'Оружие':'wpn_ak74','Артефакты':'af_medusa','Броня':'novice_outfit',
      'Еда и напитки':'bread','Медицина':'medkit','Части мутантов':'mutant_boar_leg',
      'Боеприпасы':'ammo_9x18_fmj','Гранаты':'grenade_rgd5','Обвесы':'wpn_addon_scope',
      'Квестовые предметы':'item_doc','Мультиплеер':'mp_wpn_ak74','Другие предметы':'device_pda'}
    current=options.find(r=>r.id===defaults[category]) ||
      options.find(r=>r.cfg.class && !r.cfg.script_binding && !r.path.includes('unique_items')) || options[0]
    chooseStrings(current)
    filter.value=category
    filterLabel()
    search.value=''
    const changes={cost:'',inv_weight:'',visual:'',inv_grid_x:'',inv_grid_y:'',inv_grid_width:'1',inv_grid_height:'1'}
    changes.quest_item=String(category==='Квестовые предметы')
    for (const key of Object.keys(sections.find(([label])=>label==='Эффекты')[1])) {
      if (current.cfg[key]!=null) changes[key]=key==='eat_portions_num'?'1':'0'
    }
    draft={id:'',name:'',description:'',category,create:true,changes,special:{}}
    index()
    render()
    controls()
    body.querySelector('[data-key=id]').focus()
  }
  function change(key,value) {
    if (!draft.create && (value===current.cfg[key] || (value===null && !current.cfg[key]))) delete draft.changes[key]
    else draft.changes[key]=value
    controls()
  }
  function field(parent,label,key,value,kind='text',direct=false) {
    const wrap=add(parent,'label')
    const heading=add(wrap,'span',label,'gearCaption')
    if (!parent.classList.contains('gearVector')) help(heading,label,key)
    const input=add(wrap,kind==='textarea'?'textarea':'input')
    if (kind!=='textarea') input.type=kind
    if (kind==='number') input.step='any'
    input.value=value
    input.dataset.key=key
    input.oninput=()=>{
      if (direct) {draft[key]=input.value;controls()}
      else change(key,input.value)
    }
    return input
  }
  const hints={
    fire_modes:'Порядок переключения режимов стрельбы. Число задаёт длину очереди, −1 означает непрерывный огонь.',
    zoom_enabled:'Разрешает переход в режим прицеливания. Для оптических прицелов также нужны настройки оптики.',
    nightvision_sect:'Эффект при включении ПНВ. Список берётся из конфигурации игры. Для костюма без ПНВ выбор эффекта добавит строку nightvision_sect.',
    full_scale_icon:'Координаты изображения сталкера в костюме. Выберите изображение из ui_icons_npc.dds. Значок предмета в рюкзаке останется прежним.',
    power_loss:'Множитель расхода сил при движении. При 1 расход обычный, при 0,8 он уменьшается на 20 %.',
    hit_fraction_actor:'Доля урона, проходящего к персонажу при непробитии брони.',
    min_radius:'Ближняя граница дистанции применения оружия для ИИ.',
    max_radius:'Дальняя граница дистанции применения оружия для ИИ.',
    launch_speed:'Начальная скорость гранаты при выстреле из гранатомёта.',
    scope_status:'Съёмный прицел задаётся секцией предмета. Встроенная оптика требует настроек самого оружия.',
    silencer_status:'Выберите съёмный глушитель для этого оружия. Для него также нужны настройки звука и стрельбы.',
    grenade_launcher_status:'Для подствольника нужны совместимые гранаты, модель и анимации оружия.',
    cam_relax_speed:'Скорость возврата прицела после выстрела. Чем больше значение, тем быстрее прицел возвращается.',
    cam_dispersion:'На сколько градусов подбрасывает прицел при выстреле.',
    cam_dispersion_inc:'Прибавка к подбросу с каждым следующим выстрелом в очереди.',
    cam_dispertion_frac:'Доля предсказуемого подброса. При 1 вертикальный шаг постоянный, при меньших значениях он сильнее меняется от выстрела к выстрелу.',
    cam_max_angle:'Предельный угол подъёма прицела при непрерывной стрельбе.',
    cam_max_angle_horz:'Предельное отклонение прицела влево или вправо.',
    cam_step_angle_horz:'Максимальный горизонтальный сдвиг прицела за один выстрел в градусах.',
    misfire_probability:'Базовая вероятность осечки. Значение 0,003 соответствует 0,3 % до поправки на состояние оружия.',
    misfire_condition_k:'Чем выше коэффициент, тем сильнее растёт вероятность осечки при износе.',
    fire_dispersion_condition_factor:'Насколько увеличивается разброс по мере износа оружия. При 0 износ не влияет на кучность.',
    silencer_hit_power:'Сила попадания при стрельбе с установленным глушителем по уровням сложности.',
    silencer_hit_impulse:'Сила физического толчка при попадании с глушителем.',
    silencer_fire_distance:'Максимальная дальность полёта пули с глушителем в метрах.',
    silencer_bullet_speed:'Начальная скорость пули с глушителем в метрах в секунду.',
    time_to_aim:'Время подготовки точного выстрела в секундах при включённом режиме use_aim_bullet.',
    scope_zoom_factor:'Угол обзора при прицеливании в Тени Чернобыля. Меньший угол даёт большее приближение.',
    k_disp:'Во сколько раз патрон меняет разброс. При 0,8 разброс уменьшается на 20 %.',
    k_impulse:'Множитель физического импульса пули. При 1 импульс не меняется.',
    k_dist:'Множитель дальности полёта пули. При 1 дальность не меняется.',
    k_pierce:'Коэффициент пробивного действия патрона. Чем больше значение, тем легче пуля проходит препятствия.',
    ammo_mag_size:'Сколько патронов помещается в полный магазин. Для двустволки обычно указывают 2.',
    ammo_elapsed:'Сколько патронов уже заряжено при появлении оружия. Для пустого магазина укажите 0. Это число не должно превышать вместимость магазина.',
    rpm:'Темп стрельбы. При 600 выстрелах в минуту между выстрелами проходит 0,1 секунды без учёта перезарядки.',
    bullet_speed:'Начальная скорость пули в метрах в секунду. Чем она выше, тем быстрее пуля долетает до цели.',
    fire_distance:'Максимальное расстояние полёта пули в метрах. Точность на этой дистанции зависит от разброса.',
    fire_dispersion_base:'Базовый угол разброса пуль в градусах. Чем меньше число, тем кучнее ложатся выстрелы. Движение и состояние оружия тоже влияют на точность.',
    hit_power:'Базовая сила попадания. Чем выше число, тем больше урон. Итог зависит от боеприпаса, защиты и места попадания.',
    hit_impulse:'Сила толчка при попадании. Чем выше число, тем сильнее пуля сдвигает физические объекты.',
    condition_shot_dec:'Какую долю состояния оружие теряет за один выстрел. При 0,0002 за 100 выстрелов износ составит 2 %.',
    box_size:'Сколько патронов содержит полная упаковка.',
    k_hit:'Множитель урона боеприпаса. При 1 урон не меняется, при 1,5 он увеличивается на 50 %.',
    blast:'Сила поражения взрывной волной. Урон от осколков рассчитывается отдельно.',
    blast_r:'Радиус действия взрывной волны в метрах. Осколки могут улететь дальше.',
    additional_inventory_weight:'Сколько килограммов костюм добавляет к обычной грузоподъёмности.',
    additional_inventory_weight2:'На сколько килограммов костюм повышает предельный вес, при котором ещё можно двигаться.',
    health_restore_speed:'Как быстро меняется здоровье, пока предмет надет. Положительное значение ускоряет восстановление.',
    radiation_restore_speed:'Изменение уровня радиации при ношении. Положительное значение накапливает радиацию, отрицательное выводит её.',
    power_restore_speed:'Изменение скорости восстановления выносливости при ношении предмета.',
    bleeding_restore_speed:'Чем больше положительное значение, тем быстрее прекращается кровотечение.',
    satiety_restore_speed:'Как ношение предмета влияет на сытость. Отрицательное значение ускоряет появление голода.',
    eat_health:'Изменение здоровья после использования одной порции. Отрицательное значение наносит урон.',
    eat_satiety:'Насколько одна порция утоляет голод. Чем больше число, тем сытнее еда.',
    eat_max_power:'Изменение максимального запаса сил после использования предмета.',
    eat_power:'Изменение запаса выносливости после использования предмета.',
    eat_radiation:'Как меняется радиация после использования. Отрицательное число снижает заражение.',
    eat_alcohol:'Изменение опьянения после употребления одной порции.',
    wounds_heal_perc:'Какая доля ран заживает при использовании. Значение 0,5 соответствует половине.',
    eat_portions_num:'Количество использований предмета. В стандартных одноразовых предметах ТЧ часто стоит −1.'
  }
  function help(parent,label,key) {
    let text=hints[key]
    if (key.endsWith('_protection')) text='Защита от этого типа урона. Чем выше коэффициент, тем меньше урона получает персонаж.'
    if (key.endsWith('_immunity')) text=parent.closest('.gearCard').querySelector('small')?.textContent
    if (!text) return
    const b=button(parent,'?',()=>{
      const d=add(panel,'dialog',null,'gearHelpBox')
      const head=add(d,'div',null,'gearHeading')
      add(head,'h3',label)
      button(head,'Закрыть ×',()=>d.close())
      add(d,'p',text)
      d.onclose=()=>d.remove()
      d.showModal()
    },'gearHelp')
    b.type='button'
    b.setAttribute('aria-label','Справка · '+label)
  }
  const sections=[
    ['Оружие и боеприпасы',{ammo_mag_size:'Вместимость магазина',ammo_elapsed:'Патроны при появлении',rpm:'Выстрелов в минуту',bullet_speed:'Скорость пули, м/с',fire_distance:'Дальность, м',fire_dispersion_base:'Разброс',hit_power:'Урон по уровням сложности',hit_impulse:'Импульс попадания',box_size:'Патронов в пачке',k_hit:'Множитель урона',blast:'Сила взрыва',blast_r:'Радиус взрыва, м'}],
    ['Дистанция боя и гранатомёт',{min_radius:'Мин. дистанция ИИ, м',max_radius:'Макс. дистанция ИИ, м',launch_speed:'Скорость гранаты, м/с'}],
    ['Отдача',{cam_dispersion:'Подброс, °',cam_dispersion_inc:'Прирост в очереди, °',cam_dispertion_frac:'Постоянная доля',cam_relax_speed:'Скорость возврата',cam_max_angle:'Предел по вертикали, °',cam_max_angle_horz:'Предел по горизонтали, °',cam_step_angle_horz:'Шаг по горизонтали, °'}],
    ['Надёжность',{condition_shot_dec:'Износ за выстрел',misfire_probability:'Вероятность осечки',misfire_condition_k:'Влияние износа на осечки',fire_dispersion_condition_factor:'Влияние износа на разброс'}],
    ['Прицеливание',{time_to_aim:'Время прицеливания, с',scope_zoom_factor:'Угол обзора, °'}],
    ['С глушителем',{silencer_hit_power:'Урон с глушителем',silencer_hit_impulse:'Импульс попадания',silencer_fire_distance:'Дальность, м',silencer_bullet_speed:'Скорость пули, м/с'}],
    ['Свойства патрона',{k_disp:'Разброс',k_impulse:'Импульс',k_dist:'Дальность',k_pierce:'Пробивное действие'}],
    ['Защита владельца',{power_loss:'Расход сил',hit_fraction_actor:'Доля проходящего урона',
      ...Object.fromEntries(Object.entries(GearLtx.damageNames).map(([type,label])=>[type+'_protection',label])),
      additional_inventory_weight:'Дополнительный вес, кг',additional_inventory_weight2:'Предел перегруза, кг'}],
    ['Эффекты',{health_restore_speed:'Здоровье',radiation_restore_speed:'Радиация',satiety_restore_speed:'Сытость',power_restore_speed:'Выносливость',bleeding_restore_speed:'Кровотечение',eat_health:'Здоровье',eat_satiety:'Сытость',eat_power:'Запас сил',eat_max_power:'Максимум сил',eat_radiation:'Радиация',eat_alcohol:'Опьянение',wounds_heal_perc:'Заживление ран',eat_portions_num:'Количество порций'}]
  ]
  function sharedSection(key) {
    const ref=current.cfg[key].toLowerCase()
    if (/^(sect_)?identity_immunities$/.test(ref)) return true
    if (!defs.get(current.id).values.has(key)) return true
    for (const [id,row] of defs) {
      if (id!==current.id && row.values.get(key)?.value.replaceAll('"','').toLowerCase()===ref) return true
    }
    return false
  }
  const statIcons={
    burn:'M12 2c1 6-7 8-7 13a7 7 0 0 0 14 0c0-3-1-5-3-7l-1 4c-3-2 0-6-3-10ZM12 14c-4 4-3 7 0 7s4-3 0-7Z',
    strike:'M3 15V9h4v5-9h4v8-10h4v10-8h4v8l2-3 1 2-5 9H8Z',
    shock:'M14 2 4 14h7l-1 8 10-13h-7Z',
    wound:'M12 2C10 7 5 11 5 15a7 7 0 0 0 14 0c0-4-5-8-7-13ZM8 15q0 3 3 4',
    radiation:'M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0ZM8 12H2a10 10 0 0 1 5-9l3 5ZM16 12h6a10 10 0 0 0-5-9l-3 5ZM10 16l-3 5a11 11 0 0 0 10 0l-3-5Z',
    telepatic:'M2 5h3v5a7 7 0 0 0 14 0V5h3M12 3v18M9 3h6M9 21h6',
    chemical_burn:'M8 3h8M10 3v6L3 20q0 1 2 1h14q2 0 2-1L14 9V3M7 14h10M10 17h1m3 1h1',
    explosion:'M12 2l2 6 7-3-4 6 5 3-7 1 1 7-5-5-6 4 2-7-5-4 7-1Z',
    fire_wound:'M4 15 14 5l7-2-2 7L9 20ZM12 7l5 5M3 18l3 3',
    alcohol:'M9 2h6v6l3 4v10H6V12l3-4ZM9 5h6M6 14h12M6 19h12',
    health:'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
    power:'M3 7h16v10H3ZM21 10v4M6 10v4m4-4v4m4-4v4',
    bleeding:'M3 14 14 3q2-2 4 0l3 3q2 2 0 4L10 21q-2 2-4 0l-3-3q-2-2 0-4ZM8 9l7 7M12 5l7 7',
    satiety:'M4 3v6q3 4 6 0V3M7 3v18M18 21V3q-5 2-4 11h4'
  }
  function statSlider(grid,label,key,raw,commit,artifact=false) {
    const rate=key.endsWith('_restore_speed')
    const effect=rate || key.startsWith('eat_') || key==='wounds_heal_perc'
    const signed=effect||artifact
    const kind=key.replace(/_(protection|immunity|restore_speed)$/,'').replace(/^eat_(max_)?/,'').replace('wounds_heal_perc','bleeding')
    const words=artifact?['Защита','Урон']:{
      health:['Лечение','Урон'],radiation:['Очищение','Облучение'],power:['Прилив сил','Упадок сил'],
      bleeding:['Заживление','Кровотечение'],satiety:['Насыщение','Голод'],alcohol:['Отрезвление','Опьянение']
    }[kind]
    const direction=GearLtx.effectDirection(key)
    const wrap=add(grid,'div',null,'gearMeter')
    const heading=add(wrap,'div',null,'gearCaption')
    const glyph=add(heading,'span',null,'statIcon')
    glyph.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+statIcons[kind]+'"/></svg>'
    const iconKey=key.replace(/_protection$/,'_immunity')
    const fallback={radiation_restore_speed:'ui_icon_radioactivity',power_restore_speed:'ui_icon_endurance',bleeding_restore_speed:'ui_icon_blood'}
    const sprite=src.cat.sprites.get('ui_inv_icon_'+iconKey)||src.cat.sprites.get(fallback[iconKey])
    if (sprite) src.drawSprite(glyph,sprite)
    if (rate || key.endsWith('_immunity')) glyph.classList.add(rate?'effectIcon':'impactIcon')
    add(heading,'span',label)
    help(heading,label,key)
    const bar=add(wrap,'div',null,'meterBar')
    const slider=add(bar,'input')
    slider.type='range'
    slider.dataset.key=key
    slider.setAttribute('aria-label',label)
    const exact=add(bar,'input')
    exact.type='number'
    exact.step='any'
    exact.required=true
    exact.setAttribute('aria-label',label+' · точное значение')
    add(bar,'span','%')
    const initial=Number(raw)
    const percent=GearLtx.displayedPercent(initial,artifact,gameId)*direction
    let negative=signed && percent<0
    let amount
    if (signed) {
      const group=add(wrap,'div',null,'gearPolarity')
      group.setAttribute('role','group')
      group.setAttribute('aria-label','Тип воздействия · '+label)
      for (const sign of [false,true]) {
        const name=sign?'Отрицательное':'Положительное'
        const option=button(group,sign?'−':'+',()=>{
          if (sign===negative) return
          negative=sign
          for (const node of group.querySelectorAll('button')) node.setAttribute('aria-pressed',node===option)
          if (artifact) exact.max=negative?Math.max(100,Math.abs(percent)):100
          exact.oninput()
        })
        option.title=name
        option.setAttribute('aria-label',name+' воздействие · '+label)
        option.setAttribute('aria-pressed',sign===negative)
      }
      amount=add(group,'output')
    }
    // Continuous rates use smaller ranges than single-use items. Exact input can extend the scale.
    const bound=rate?{health:0.1,radiation:0.5,bleeding:2,power:1,satiety:0.5}[kind]:100
    slider.min=0
    slider.step='any'
    exact.min=signed?0:Math.min(0,percent)
    if (!effect) exact.max=Math.max(100,artifact?Math.abs(percent):percent)
    function paint(n) {
      slider.max=Math.max(bound,n,Math.abs(percent))
      slider.value=n
      slider.setAttribute('aria-valuetext',n+' %')
      wrap.classList.toggle('vulnerable',negative)
      if (amount) {
        amount.textContent=artifact && n===0?'Нет эффекта':words[negative?1:0]
        slider.setAttribute('aria-valuetext',amount.textContent+' '+n+' %')
      }
    }
    exact.value=String(signed?Math.abs(percent):percent)
    paint(+exact.value)
    exact.oninput=()=>{
      if (!exact.validity.valid) return
      const n=+exact.value
      paint(n)
      commit(GearLtx.coefficient(direction*(negative?-n:n),artifact,gameId))
    }
    const step=rate?0.01:effect?1:artifact && gameId!=='soc'?0.1:10
    slider.oninput=()=>{
      exact.value=Number((Math.round(+slider.value/step)*step).toFixed(8))
      exact.oninput()
    }
    slider.onkeydown=e=>{
      if (!['ArrowLeft','ArrowDown','ArrowUp','ArrowRight'].includes(e.key)) return
      e.preventDefault()
      slider.value=+slider.value+(['ArrowUp','ArrowRight'].includes(e.key)?step:-step)
      slider.oninput()
    }
  }
  function render() {
    body.replaceChildren()
    body.scrollTop=0
    const cfg={...current.cfg,...draft.changes}
    const head=add(body,'div',null,'gearHeading')
    add(head,'h2',draft.create?'Новый предмет':current.name)
    if (!draft.create) add(head,'small',current.path)
    else button(head,'Файл · '+(draft.target||current.path).split('/').pop(),()=>{
      const d=logicPopup('Файл предмета')
      d.classList.add('qPicker')
      function choose(path) {
        draft.target=path
        d.close()
        render()
        controls()
      }
      lvButton(d,'＋ Новый файл',()=>EditorFiles.ask(src,'item',({path,text,bytes,manifest,next,updated})=>{
        files.set(path,{text,bytes,encoding:'windows-1251'})
        if(files.has(manifest)) Object.assign(files.get(manifest),{text:updated,bytes:next})
        choose(path)
      }))
      const grid=lv(d,'div','','qTiles')
      const targets=new Set([current.path])
      for(const [p,file] of files)
        if(/^config\/misc\/items_\w+\.ltx$/.test(p) && file.text.startsWith('; '+EditorFiles.marker)) targets.add(p)
      for(const p of targets) lvButton(grid,p.split('/').pop(),()=>choose(p))
    })
    const form=add(body,'fieldset')

    const top=add(form,'div',null,'gearTop')
    const picture=add(top,'div',null,'gearCard gearPreview')
    const emptyIcon=cfg.inv_grid_x===''
    if (emptyIcon) add(picture,'strong','Значок не выбран')
    else icon(picture,cfg)
    add(picture,'span',(cfg.inv_grid_width||1)+' × '+(cfg.inv_grid_height||1)+' · Размер в рюкзаке','gearSize')
    button(picture,emptyIcon?'Выбрать значок':'Сменить значок',gallery)
    const base=add(top,'div',null,'gearCard')
    add(base,'h3',draft.category||current.category)
    const fields=add(base,'div',null,'gearFields')
    field(fields,'Код предмета','id',draft.id,'text',true).readOnly=!draft.create
    field(fields,'Название','name',draft.name,'text',true)
    field(fields,'Цена, ₽','cost',cfg.cost??'0','number').min=0
    field(fields,'Вес, кг','inv_weight',cfg.inv_weight??'0','number').min=0
    const quest=add(base,'label',null,'gearQuest')
    const check=add(quest,'input')
    check.type='checkbox'
    check.checked=/^(true|1|yes|on)$/i.test(cfg.quest_item)
    const originalQuest=/^(true|1|yes|on)$/i.test(current.cfg.quest_item)
    check.onchange=()=>{
      if (check.checked===originalQuest) delete draft.changes.quest_item
      else change('quest_item',String(check.checked))
      controls()
    }
    add(quest,'span','Квестовый предмет')
    const bar=add(base,'div',null,'gearModelBar')
    const model=button(bar,null,()=>modelPicker(cfg.visual||''),'gearModel')
    const thumb=add(model,'span','3D')
    add(model,'strong',cfg.visual?modelKey(cfg.visual).split('/').pop():'Выбрать 3D-модель')
    if (cfg.visual) {
      model.title=cfg.visual
      add(model,'span','Выбрать модель')

      npcModelParts(src,cfg.visual).then(parts=>{
        if (thumb.isConnected) thumb.replaceChildren(modelThumbnail(parts))
      }).catch(()=>{thumb.textContent='OGF'})
    }
    if (GearLtx.damageSection(current.id,cfg)==='immunities_sect') {
      const xy=figurePosition(cfg)
      const pick=button(bar,null,()=>fullGallery(xy),'gearFigure')
      const sprite=figureSprite(cfg)
      if (sprite||/^\d+,\d+$/.test(xy)) src.drawSprite(add(pick,'span'),sprite||fullSprite(xy))
      add(pick,'strong','Иконка в полный рост')
    }
    const desc=add(form,'div',null,'gearCard')
    const description=field(desc,'Описание','description',draft.description,'textarea',true)
    if (!title(current.cfg.description) && /^enc_/.test(current.cfg.description) && draft.description===current.cfg.description) {
      description.value=''
      description.placeholder='Описание не найдено в переводах. Можно написать своё.'
    }
    const fit=()=>{description.style.height='auto';description.style.height=description.scrollHeight+4+'px'}
    description.addEventListener('input',fit)
    fit()
    if (draft.create && (weapon(current)||current.id.startsWith('mp_'))) {
      const line=add(form,'small',files.has(rankPath)?'Регистрация оружия · config/mp/mp_ranks.ltx':'Для сохранения оружия подключите config/mp/mp_ranks.ltx.')
      line.className='gearHint'
    }
    if (gameId==='cop' && current.id==='wpn_knife' && !draft.create) {
      const missing=GearLtx.knifeDefaults(current.cfg)
      if (Object.keys(missing).length) {
        const card=add(form,'div',null,'gearCard')
        add(card,'h3','Совместимость ножа')
        add(card,'p','Некоторые версии движка требуют дополнительные параметры удара. Значения по умолчанию взяты из OpenXRay.')
        for (const [key,value] of Object.entries(missing)) add(card,'div',key+' = '+value)
        const pending=Object.keys(missing).some(k=>cfg[k]==null)
        button(card,pending?'Добавить недостающие параметры':'Параметры добавлены · нажмите «Сохранить»',()=>{
          for (const [k,v] of Object.entries(missing)) change(k,v)
          refreshOptions()
        },'primary').disabled=!pending
      }
    }
    if (cfg.ammo_class) ammoPicker(form,cfg.ammo_class)
    const damage=GearLtx.damageSection(current.id,cfg)
    if (damage==='immunities_sect') outfitOptions(form,cfg)
    if (weapon(current) && !GearLtx.addonKind(current.id,cfg) && (cfg.ammo_mag_size!=null || cfg.scope_status!=null)) attachments(form,cfg)
    for (const [heading,labels] of sections) {
      if (heading==='Защита владельца' && damage!=='immunities_sect') continue
      const keys=Object.keys(labels).filter(k=>cfg[k]!=null ||
        (damage && k.endsWith('_restore_speed')) ||
        (damage==='immunities_sect' && k.endsWith('_protection')))
      if (!keys.length) continue
      const card=add(form,'div',null,'gearCard gearStats')
      add(card,'h3',heading)
      const grid=add(card,'div',null,'gearFields')
      for (const k of keys) {
        if (k.endsWith('_protection') || (heading==='Эффекты' && k!=='eat_portions_num')) {
          statSlider(grid,labels[k],k,cfg[k]??'0',v=>change(k,v))
          continue
        }
        const values=cfg[k].split(',').map(v=>v.trim())
        if (values.length>1) {
          const box=add(grid,'div',null,'gearVector')
          help(add(box,'strong',labels[k],'gearCaption'),labels[k],k)
          const inputs=values.map((v,i)=>field(box,['Новичок','Сталкер','Ветеран','Мастер'][i]||String(i+1),k,v,'number'))
          for (const input of inputs) input.oninput=()=>change(k,inputs.map(el=>el.value).join(', '))
        } else field(grid,labels[k],k,cfg[k],Number.isFinite(Number(cfg[k]))?'number':'text')
      }
    }
    for (const key of damage?[damage]:[]) {
      const ref=cfg[key]?.toLowerCase()
      if (ref && !owners.get(ref)) {
        add(form,'small','Не удалось однозначно найти секцию '+ref+' в gamedata.')
        continue
      }
      const source=ref?settingsFor(src.cat,ref):{}
      const names=GearLtx.damageNames
      const types=Object.keys(names)
      const card=add(form,'div',null,'gearCard gearStats')
      const protect=key==='hit_absorbation_sect'
      add(card,'h3',protect?'Воздействие артефакта':'Износ костюма')
      add(card,'small',protect?'Выберите тип воздействия для каждого параметра. Плюс даёт защиту, минус — уязвимость. При 0 % воздействия нет.':
        'Как быстро повреждается сам костюм. Чем меньше коэффициент, тем меньше износ. При 0 костюм от этого воздействия не портится.')
      if (protect && gameId==='cs') add(card,'small','Шкала ЧН увеличена в 100 раз. 20 % в редакторе соответствуют коэффициенту 0,002 в файле.')
      if (!ref || (!draft.create && sharedSection(key)))
        add(card,'small','При изменении редактор создаст отдельную секцию для этого предмета.')
      if (ref && !draft.create && rows.some(r=>r!==current && r.cfg[key]===cfg[key] && defs.get(r.id).parents.includes(current.id) && !defs.get(r.id).values.has(key)))
        add(card,'small','Изменения также получат варианты, наследующие настройки этого предмета.')
      const grid=add(card,'div',null,'gearFields')
      for (const k of types) {
        const prop=k+'_immunity'
        const neutral=protect?GearLtx.coefficient(0,true,gameId):(!ref?'1':'0')
        const original=source[prop]??neutral
        if (draft.create && protect) (draft.special[key]??={})[prop]??=neutral
        statSlider(grid,names[k],prop,draft.special[key]?.[prop]??original,value=>{
          const edits=draft.special[key]??={}
          if (!draft.create && +value===+original) delete edits[prop]
          else edits[prop]=value
          if (!Object.keys(edits).length) delete draft.special[key]
          controls()
        },protect)
      }
    }
    if (!writable()) for (const node of form.querySelectorAll('input,textarea,button:not(.gearHelp)')) node.disabled=true
  }
  const fullSheet='ui/ui_icons_npc'
  function figureSprite(cfg) {
    return gameId!=='soc' && src.cat.sprites.get(cfg.full_icon_name?.toLowerCase())
  }
  function figurePosition(cfg) {
    const sprite=figureSprite(cfg)
    return sprite ? sprite.rect.slice(0,2).map(v=>v/64).join(',') : (cfg.full_scale_icon||'').replace(/\s/g,'')
  }
  function fullSprite(xy) {
    const [x,y]=xy.split(',').map(Number)
    return {name:fullSheet,rect:[x*64,y*64,128,320]}
  }
  async function fullGallery(currentIcon) {
    const d=add(panel,'dialog',null,'gearFigures')
    const head=add(d,'div',null,'gearHeading')
    add(head,'h3','Иконка в полный рост')
    button(head,'Закрыть ×',()=>d.close())
    const info=add(d,'small','Загрузка ui_icons_npc.dds…')
    d.onclose=()=>d.remove()
    d.showModal()
    const sheet=await src.image(fullSheet)
    if (!d.open) return
    if (!sheet) {
      info.textContent='Не удалось открыть textures/ui/ui_icons_npc.dds в подключённой gamedata.'
      return
    }
    const names=new Map()
    const ids=new Map()
    if(gameId!=='soc') for(const sprite of src.cat.sprites.values()){
      const [x,y,w,h]=sprite.rect
      if(modelKey(sprite.name)===fullSheet&&w===128&&h===320)ids.set([x/64,y/64].join(','),sprite.id)
    }
    for (const r of rows) if (figurePosition(r.cfg)) names.set(figurePosition(r.cfg),r.name)
    for (const xy of ids.keys()) if(!names.has(xy)) names.set(xy,'')
    const grid=add(d,'div',null,'gearFiguresGrid')
    let selected=currentIcon
    const save=button(d,'Применить',()=>{
      if(ids.has(selected))change('full_icon_name',ids.get(selected))
      change('full_scale_icon',selected)
      d.close()
      refreshOptions()
    },'primary')
    save.disabled=true
    for (const xy of GearLtx.figureCells(sheet.width,sheet.height,names.keys())) {
      if(ids.size&&!ids.has(xy)) continue
      const b=button(grid,null,()=>{
        grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed',false)
        b.setAttribute('aria-pressed',true)
        selected=xy
        save.disabled=selected===currentIcon
      })
      b.value=xy
      b.setAttribute('aria-pressed',xy===selected)
      src.drawSprite(add(b,'span'),fullSprite(xy))
      add(b,'small',names.get(xy)||'Фигура '+(grid.children.length))
    }
    info.textContent=grid.children.length?'ui_icons_npc.dds · Выберите изображение костюма':'В текстуре нет полноразмерных фигур.'
  }
  function choice(parent,label,key,value,options,apply) {
    const wrap=add(parent,'div',null,'gearOption')
    const caption=add(wrap,'span',label,'gearCaption')
    help(caption,label,key)
    const strip=add(wrap,'div',null,'gearSegments')
    strip.dataset.key=key
    strip.setAttribute('role','group')
    strip.setAttribute('aria-label',label)
    const all=new Map(options)
    if (!all.has(value)) all.set(value,value)
    for (const [id,name] of all) {
      const b=button(strip,null,()=>{
        for (const node of strip.children) node.setAttribute('aria-pressed',node===b)
        apply(id)
      })
      b.value=id
      b.setAttribute('aria-pressed',id===value)
      if (key==='nightvision_sect') {
        const good=id.endsWith('_good')||/_([23])$/.test(id)
        const lens=id==='effector_nightvision_3'?'<circle cx="12" cy="15" r="5"/><circle cx="22" cy="15" r="5"/><circle cx="32" cy="15" r="5"/>':good?'<circle cx="13" cy="15" r="7"/><circle cx="31" cy="15" r="7"/><path d="M20 15h4M10 15h6m-3-3v6m15-3h6m-3-3v6"/>':'<circle cx="22" cy="15" r="9"/><circle cx="22" cy="15" r="4"/>'
        b.innerHTML='<svg viewBox="0 0 44 30" aria-hidden="true"><path d="M6 12V7l5-4h22l5 4v5M6 17v5l6 4h20l6-4v-5"/>'+lens+(id?'':'<path d="M7 27 37 2" stroke-width="3"/>')+'</svg>'
        b.title=id||name
      } else if (key==='armor_type') {
        const shape=id==='helmet'?'M3 14V11a9 9 0 0 1 18 0v3H3Zm2 0 2 7h3l1-7m3 0 1 4h4l1-4M3 11h18':'M4 3l5-1q3 7 6 0l5 1-1 6 2 3-2 10H5L3 12l2-3ZM8 10h8v6H8Zm0 9h8'
        b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+shape+'"/></svg>'
      }
      add(b,'span',name)
    }
    return strip
  }
  function refreshOptions() {
    const top=body.scrollTop
    render()
    body.scrollTop=top
  }
  function outfitOptions(form,cfg) {
    const card=add(form,'div',null,'gearCard gearStats')
    add(card,'h3','Оснащение')
    const grid=add(card,'div',null,'gearFields')
    grid.classList.add('gearSuit')
    const armor=GearLtx.armorType(cfg)
    const strip=choice(grid,'Тип брони','armor_type',armor,[['suit','Броня'],['helmet','Шлем']],value=>{
      if (gameId!=='cop'||value===armor) return
      const applied=GearLtx.armorFields(current.cfg,armor)
      for (const key of Object.keys(applied)) if (draft.changes[key]===applied[key]) delete draft.changes[key]
      for (const [key,v] of Object.entries(GearLtx.armorFields(current.cfg,value))) change(key,v)
      controls()
      refreshOptions()
    })
    if (gameId!=='cop') {
      strip.title='Отдельные шлемы доступны в «Зове Припяти»'
      for (const b of strip.children) b.disabled=true
    } else if (armor!==GearLtx.armorType(current.cfg)) {
      add(strip.parentNode,'small','Изменятся класс и слот предмета. Модель, защита по костям и улучшения остаются прежними.')
    }
    const effects=new Set([...defs.keys()].filter(k=>/^effector_nightvision/.test(k)))
    for (const r of rows) if (r.cfg.nightvision_sect) effects.add(r.cfg.nightvision_sect)
    const labels={effector_nightvision_1:'I поколение',effector_nightvision_2:'II поколение',effector_nightvision_3:'III поколение',effector_nightvision:'Базовый',effector_nightvision_bad:'Обычный',effector_nightvision_good:'Улучшенный'}
    const inherited=!draft.create && defs.get(current.id).parents.some(p=>settingsFor(src.cat,p).nightvision_sect)
    const nv=choice(grid,'Прибор ночного видения','nightvision_sect',cfg.nightvision_sect||'',
      [['','Без ПНВ'],...[...effects].sort().map((k,i)=>[k,labels[k]||('Эффект '+(i+1))])],value=>{
        change('nightvision_sect',value||null)
      })
    nv.parentNode.classList.add('gearVision')
    if (!GearLtx.supportsNV(gameId,current.id,cfg,k=>settingsFor(src.cat,k))) {
      for (const b of nv.children) b.disabled=true
      add(nv.parentNode,'small','Для этого костюма ПНВ не предусмотрен. Выберите шлем с ПНВ.')
    } else if (inherited) {
      nv.children[0].disabled=true
      add(nv.parentNode,'small','ПНВ наследуется. Удаление строки вернёт настройку родительской секции.')
    } else if (!effects.size) add(nv.parentNode,'small','В gamedata не найдены эффекты ПНВ.')
    if (gameId==='cop'&&armor==='helmet') return
    const toggles=[['sprint_allowed','Спринт']]
    if (gameId==='cop'&&armor==='suit') {
      // Vanilla CoP spells the key "avaliable". Preserve the alternative spelling in mods.
      const key=cfg.helmet_avaliable==null && cfg.helmet_available!=null?'helmet_available':'helmet_avaliable'
      toggles.push([key,'Отдельный шлем'])
    }
    for (const [key,label] of toggles) {
      const enabled=/^(1|on|true|yes)$/i.test(cfg[key]??'true')
      choice(grid,label,key,String(enabled),[['true','Разрешён'],['false','Запрещён']],value=>{
        const implicit=key!=='sprint_allowed' && current.cfg[key]==null && value==='true'
        change(key,implicit?null:value)
      })
    }
  }
  function attachments(form,cfg) {
    const card=add(form,'div',null,'gearCard gearStats')
    add(card,'h3','Режимы стрельбы и обвесы')
    if (cfg.fire_modes!=null || cfg.zoom_enabled!=null) {
      const modes=add(card,'div',null,'gearFields')
      if (cfg.fire_modes!=null) {
        const raw=cfg.fire_modes.replace(/\s/g,'')
        const options=new Map([['1','Одиночные'],['-1','Автоматический'],['1,-1','Одиночные и автоматический'],
          ['1,2,-1','Одиночные, по два и автоматический'],['1,3,-1','Одиночные, по три и автоматический'],['1,3','Одиночные и по три']])
        if (!options.has(raw)) options.set(raw,raw.split(',').map(n=>n==='-1'?'Авто':n==='1'?'Одиночные':'По '+n).join(' · '))
        choice(modes,'Режимы огня','fire_modes',raw,options,v=>change('fire_modes',v===current.cfg.fire_modes.replace(/\s/g,'')?current.cfg.fire_modes:v))
      }
      if (cfg.zoom_enabled!=null) choice(modes,'Прицеливание','zoom_enabled',/^(true|on|1|yes)$/i.test(cfg.zoom_enabled)?'true':'false',
        [['true','Включено'],['false','Выключено']],v=>change('zoom_enabled',v))
    }
    const grid=add(card,'div',null,'gearSockets')
    const symbols={
      scope:'M2 10h6l4-3h14l5-3h5v16h-5l-5-3H12l-4-3H2z M16 7V4h6v3m-9 10v4h12v-4M7 10v4m24-10v16',
      silencer:'M2 9h5V6h28v12H7v-3H2z M11 6v12m4-12v12m12-12v12m4-12v12',
      grenade_launcher:'M2 5h33v4H2z M6 9l-3 12h6l4-12m0 0v7h6V9m1 0v9h15V9m-11 1v7m4-7v7m4-7v7'
    }
    for (const [key,title] of Object.entries(GearLtx.addons)) {
      const box=add(grid,'div',null,'gearSocket')
      const status=key+'_status',name=key+'_name'
      const selected=cfg[name]
      const options=rows.filter(r=>r.id===selected || (GearLtx.addonKind(r.id,r.cfg)===key &&
        (current.id.startsWith('mp_') || !r.id.startsWith('mp_'))))
      const modes=[['0','Нет'],['1','Встроенный'],['2','Съёмный']]
      const mode=choice(box,title,status,cfg[status]||'0',modes,v=>{
        if (v===(cfg[status]||'0')) return
        change(status,v)
        for (const axis of ['x','y']) {
          const prop=key+'_'+axis
          if (current.cfg[prop]==null && cfg[prop]==null && v==='2') change(prop,'0')
          if (current.cfg[prop]==null && v!=='2' && draft.changes[prop]==='0') delete draft.changes[prop]
        }
        refreshOptions()
      })
      const glyph=add(mode.previousElementSibling,'span',null,'socketSymbol')
      glyph.innerHTML='<svg viewBox="0 0 38 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="'+symbols[key]+'"/></svg>'
      if (cfg[status]!=='2') {
        const built=cfg[status]==='1'
        const note=add(box,'div',null,'socketNote')
        add(note,'span',built?'◆':'—')
        add(note,'small',built?'Часть оружия · не снимается':'Обвес не используется')
        continue
      }
      const item=options.find(r=>r.id===selected)
      const pick=button(box,null,()=>{
        const d=add(panel,'dialog',null,'socketDialog')
        const head=add(d,'div',null,'gearHeading')
        add(head,'h3',title)
        button(head,'Закрыть ×',()=>d.close())
        const tiles=add(d,'div',null,'gearTiles')
        let next=selected
        for (const r of options) {
          const tile=button(tiles,null,()=>{
            next=r.id
            for (const node of tiles.children) node.setAttribute('aria-pressed',node===tile)
            apply.disabled=false
          })
          tile.setAttribute('aria-pressed',r.id===selected)
          tile.title=r.id
          icon(tile,r.cfg)
          add(tile,'span',r.name)
        }
        add(d,'small','Положение обвеса на значке оружия в рюкзаке, в пикселях')
        const pos=add(d,'div',null,'gearPosition')
        const inputs=['x','y'].map(axis=>{
          const prop=key+'_'+axis
          const label=add(pos,'label','Смещение '+axis.toUpperCase())
          const input=add(label,'input')
          input.type='number'
          input.required=true
          input.dataset.key=prop
          input.value=cfg[prop]??'0'
          return input
        })
        const apply=button(d,'Применить',()=>{
          if (inputs.some(input=>!input.reportValidity())) return
          change(name,next)
          for (const input of inputs) change(input.dataset.key,input.value)
          d.close()
          refreshOptions()
        },'primary')
        apply.disabled=!next
        d.onclose=()=>d.remove()
        d.showModal()
      },'gearAttachment')
      if (item) icon(pick,item.cfg)
      const label=add(pick,'span',item?.name||selected||(options.length?'Выбрать обвес':'Нет обвесов в gamedata'))
      pick.title=label.textContent
      pick.disabled=!options.length
      if (options.length) add(pick,'strong','›')
    }
    add(card,'small','Совместимость с моделью и анимациями оружия проверьте в игре.')
  }
  function ammoPicker(form,raw) {
    const card=add(form,'div',null,'gearCard')
    add(card,'h3','Боеприпасы')
    const selected=new Set(raw.split(',').map(k=>k.trim()).filter(Boolean))
    const available=new Map(rows.filter(r=>r.category==='Боеприпасы' || (r.category==='Арена' && GearLtx.itemType(r.id,r.cfg)==='Боеприпасы')).map(r=>[r.id,r]))
    const summary=add(card,'div',null,'gearAmmo')
    for (const id of selected) {
      const entry=available.get(id)
      const tile=add(summary,'span')
      if (entry) icon(tile,entry.cfg)
      add(tile,'span',entry?.name||id)
    }
    if (!available.size) return
    button(card,'Выбрать патроны',()=>{
      const d=add(panel,'dialog')
      const head=add(d,'div',null,'gearHeading')
      add(head,'h3','Совместимые патроны')
      button(head,'Отмена',()=>d.close())
      const grid=add(d,'div',null,'gearTiles')
      const save=button(d,'Применить',()=>{
        change('ammo_class',[...selected].join(', '))
        d.close()
        render()
      },'primary')
      for (const id of new Set([...selected,...available.keys()])) {
        const row=available.get(id)
        const b=button(grid,null,()=>{
          if (selected.has(id)) selected.delete(id)
          else selected.add(id)
          b.setAttribute('aria-pressed',selected.has(id))
          save.disabled=!selected.size
        })
        b.setAttribute('aria-pressed',selected.has(id))
        icon(b,row?.cfg||{})
        add(b,'span',row?.name||id)
      }
      d.onclose=()=>d.remove()
      d.showModal()
    })
  }
  async function atlas(d) {
    const box=add(d,'div',null,'gearAtlas')
    const info=add(box,'small','Загрузка текстуры…')
    const cfg={...current.cfg,...draft.changes}
    const sources=new Map()
    for (const path of new Set([cfg.icons_texture,'ui/ui_icon_equipment','ui/ui_icon_equipments'].filter(Boolean))) {
      const image=await src.image(path)
      if (!d.open) return
      if (image && image.width>=50 && image.height>=50) sources.set(path,image)
    }
    if (!sources.size) {
      info.textContent='Нет доступной текстуры в textures/ui. Проверьте ui_icon_equipment.dds или ui_icon_equipments.dds.'
      return
    }
    info.textContent='Нажмите на клетку или выделите прямоугольник мышью. Размер значка задаёт место в рюкзаке.'
    const tools=add(box,'div',null,'atlasTools')
    let texture=sources.keys().next().value,scale=75
    if (sources.size>1) choice(tools,'Текстура','atlasFile',texture,[...sources.keys()].map(k=>[k,k.split('/').pop()]),v=>{texture=v;center()})
    choice(tools,'Масштаб','atlasZoom','75',[50,75,100,150].map(n=>[String(n),n+' %']),v=>{scale=Number(v);center()})
    const view=add(box,'div',null,'atlasView')
    const canvas=add(view,'canvas')
    const ctx=canvas.getContext('2d')
    const footer=add(box,'div',null,'atlasTools')
    const preview=add(footer,'canvas')
    const size=add(footer,'strong')
    let x=+cfg.inv_grid_x||0,y=+cfg.inv_grid_y||0,w=+cfg.inv_grid_width||1,h=+cfg.inv_grid_height||1
    let start,cols,rows
    const clamp=(v,n)=>Math.max(0,Math.min(v,n-1))
    function draw() {
      const image=sources.get(texture)
      cols=Math.floor(image.width/50)
      rows=Math.floor(image.height/50)
      x=clamp(x,cols);y=clamp(y,rows)
      w=Math.max(1,Math.min(w,cols-x));h=Math.max(1,Math.min(h,rows-y))
      if (canvas.width!==cols*50||canvas.height!==rows*50) {
        canvas.width=cols*50
        canvas.height=rows*50
      }
      canvas.style.width=canvas.width*scale/100+'px'
      ctx.clearRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(image,0,0)
      ctx.beginPath()
      for (let i=0;i<=cols;i++) {ctx.moveTo(i*50,0);ctx.lineTo(i*50,canvas.height)}
      for (let j=0;j<=rows;j++) {ctx.moveTo(0,j*50);ctx.lineTo(canvas.width,j*50)}
      ctx.strokeStyle='#ddd9ae66'
      ctx.lineWidth=1
      ctx.stroke()
      ctx.fillStyle='#ffc55c32'
      ctx.fillRect(x*50,y*50,w*50,h*50)
      ctx.strokeStyle='#ffc55c'
      ctx.lineWidth=4
      ctx.strokeRect(x*50+2,y*50+2,w*50-4,h*50-4)
      preview.width=w*50
      preview.height=h*50
      preview.getContext('2d').drawImage(image,-x*50,-y*50)
      size.textContent=w+' × '+h+' · X '+x+' · Y '+y
    }
    function point(e) {
      const r=canvas.getBoundingClientRect()
      return [clamp(Math.floor((e.clientX-r.left)*cols/r.width),cols),clamp(Math.floor((e.clientY-r.top)*rows/r.height),rows)]
    }
    canvas.onpointerdown=e=>{
      if (e.button!==0) return
      canvas.setPointerCapture(e.pointerId)
      start=point(e)
      canvas.onpointermove(e)
    }
    canvas.onpointermove=e=>{
      if (!start) return
      const [a,b]=point(e)
      x=Math.min(a,start[0]);y=Math.min(b,start[1])
      w=Math.abs(start[0]-a)+1;h=Math.abs(start[1]-b)+1
      draw()
    }
    canvas.onlostpointercapture=()=>{start=null}
    button(footer,'Применить',()=>{
      applyIcon(d,{inv_grid_x:String(x),inv_grid_y:String(y),inv_grid_width:String(w),inv_grid_height:String(h)},texture)
    },'primary')
    function center() {
      draw()
      view.scrollTo((x+w/2)*50*scale/100-view.clientWidth/2,(y+h/2)*50*scale/100-view.clientHeight/2)
    }
    center()
  }
  function applyIcon(d,cfg,texture) {
    for (const k of ['inv_grid_x','inv_grid_y','inv_grid_width','inv_grid_height']) change(k,cfg[k]??'1')
    if (texture!==(current.cfg.icons_texture||'ui/ui_icon_equipment') || current.cfg.icons_texture) change('icons_texture',texture)
    else delete draft.changes.icons_texture
    d.close()
    render()
    controls()
  }
  function modelPicker(visual) {
    const source=src, item=draft
    return openModelPicker({
      owner:panel,source,current:visual,items:true,
      valid:()=>src===source && draft===item,
      models:async d=>{
        const known=new Set(rows.filter(r=>r.cfg.visual).map(r=>modelKey(r.cfg.visual)))
        const paths=new Set()
        function include(path) {
          if (GearLtx.itemMesh(path,known)) paths.add(path)
        }
        async function scan(dir,base) {
          for await (const [name,entry] of dir.entries()) {
            if (!d.open) return
            if (entry.kind==='directory' && !/^(actors?|npcs?|monsters?|mutants?|vehicles?|characters?|hands|hud)$/i.test(name)) await scan(entry,base+name+'/')
            else if (/\.ogf$/i.test(name)) include(modelKey(base+name))
          }
        }
        if (source.root.kind==='directory') {
          try {await scan(await child(source.root,'meshes',true),'')}
          catch {status.textContent='Папка meshes недоступна'}
        } else if (source.root instanceof Map) {
          for (const path of source.root.keys()) if (/^meshes\/.*\.ogf$/i.test(path)) include(modelKey(path.slice(7)))
        }
        if (typeof source.root==='string') for (const path of known) include(path)
        return paths
      },
      onSelect:path=>{
        change('visual',path+(/\.ogf$/i.test(visual)?'.ogf':''))
        render()
      }
    })
  }
  function gallery() {
    const d=add(panel,'dialog')
    const head=add(d,'div',null,'gearHeading')
    add(head,'h3','Значок предмета')
    button(head,'Закрыть ×',()=>d.close())
    d.onclose=()=>d.remove()
    d.showModal()
    atlas(d)
  }
  async function plan(path,before,after) {
    let dir=src.root
    const parts=path.split('/')
    for (const p of parts.slice(0,-1)) dir=await child(dir,p,true)
    const handle=await child(dir,parts.at(-1))
    await verify(handle,before,'Файл изменился на диске. Запись отменена. '+path)
    return {dir,handle,before,after}
  }
  const rankPath='config/mp/mp_ranks.ltx'
  function weapon(r) {
    return !!(r.cfg.ammo_mag_size || /^wp_/i.test(r.cfg.class||'') || /^((mp_)?wpn_(?!addon))/.test(r.id))
  }
  async function commit(updates,next) {
    await allow(src.root,'readwrite')
    const writes=[]
    if (next!==strings) writes.push(await plan(xmlPath,strings.bytes,next.bytes))
    const prepared=[]
    for (const [path,text] of updates) {
      const file=files.get(path)
      if (text===file.text) continue
      const bytes=NpcXml.encode(text,file.encoding)
      writes.push(await plan(path,file.bytes,bytes))
      prepared.push({file,text,bytes})
    }
    const done=[]
    try {
      for (const w of writes) {
        await verify(w.handle,w.before,'Файл изменился на диске. '+w.handle.name)
        await writeChecked(w.handle,w.after,w.dir,w.before)
        done.push(w)
      }
    } catch(e) {
      const failed=[]
      for (const w of done.reverse()) {
        try {
          await verify(w.handle,w.after,'Файл изменился.')
          await writeChecked(w.handle,w.before)
        } catch {failed.push(w.handle.name)}
      }
      if (failed.length) throw Error(e.message+' Не удалось отменить запись в '+failed.join(', '))
      throw e
    }
    for (const {file,text,bytes} of prepared) Object.assign(file,{text,bytes})
    if (next && next!==strings) tables.set(xmlPath,{doc:next,keys:new Set(NpcXml.stringValues(next).keys())})
    strings=next
  }
  function registration(updates,id,adding) {
    const zonePath=owners.get('artefact_spawn_zones')
    if (zonePath && defs.get('artefact_spawn_zones').values.has(current.id)) {
      const text=updates.get(zonePath)??files.get(zonePath).text
      updates.set(zonePath,GearLtx.spawnZone(text,id,adding?current.id:null))
    }
    const file=files.get(rankPath)
    if (adding && !weapon(current) && !id.startsWith('mp_') && !/^wpn_(?!addon)/.test(id)) return
    if (!file) {
      if (adding) throw Error('Для регистрации нужен config/mp/mp_ranks.ltx. Файлы не изменены.')
      return
    }
    updates.set(rankPath,GearLtx.ranks(file.text,id,adding,current.id))
  }
  $('gearDelete').onclick=async()=>{
    if (busy||dirty()||!current||!writable()) return
    const {id,path,name,cfg}=current
    const ids=new Set([id])
    for (const [key,suffix] of Object.entries(GearLtx.companions)) {
      const ref=id+'_'+suffix
      if (cfg[key]===ref && owners.get(ref)===path) ids.add(ref)
    }
    const refs=[]
    for (const [key,row] of defs) {
      if (ids.has(key)) continue
      const links=[...row.parents]
      for (const k of ['hud','immunities_sect','hit_absorbation_sect','ammo_class','grenade_class','scope_name','silencer_name','grenade_launcher_name']) {
        const v=row.values.get(k)?.value
        if (v) links.push(...v.toLowerCase().replaceAll('"','').split(/\s*,\s*/))
      }
      if (links.includes(id)) refs.push(key)
      for (const link of links) if (link!==id) ids.delete(link)
    }
    if (refs.length) return compassPrompt('Предмет используется в секциях '+refs.slice(0,6).join(', ')+'. Сначала измените их.',null)
    if (!await compassPrompt('Удалить «'+name+'» ('+id+') из '+path+'? Изменения сразу запишутся в gamedata. Проверьте выдачу у НПС, торговцев, скрипты и спавн — ссылки там останутся.','Удалить предмет')) return
    busy=true
    controls()
    try {
      const text=GearLtx.remove(files.get(path).text,ids)
      const updates=new Map([[path,text]])
      registration(updates,id,false)
      let next=strings
      const keys=new Set([cfg.inv_name,cfg.inv_name_short,cfg.description].filter(k=>k?.startsWith('compass_'+id+'_')))
      for (const r of rows) if (r!==current)
        for (const k of [r.cfg.inv_name,r.cfg.inv_name_short,r.cfg.description]) keys.delete(k)
      if (strings && keys.size) {
        const nodes=strings.roots.find(n=>['string_table','xml'].includes(n.name))?.children||strings.roots
        let content=strings.text
        for (const n of [...nodes].reverse())
          if (n.name==='string'&&keys.has(n.tag.match(/\sid\s*=\s*["']([^"']+)/)?.[1]))
            content=content.slice(0,n.start)+content.slice(n.end)
        if (content!==strings.text) next=NpcXml.open(NpcXml.encode(content,strings.encoding))
      }
      await commit(updates,next)
      for (const k of keys) src.cat.strings.delete(k)
      const removedTable={xmlPath,strings}
      const pos=rows.indexOf(current)
      current=draft=null
      search.value=filter.value=''
      rebuild()
      if (rows.length) select(rows[Math.min(pos,rows.length-1)])
      else {index();body.replaceChildren();add(body,'p','Нет предметов для редактирования.')}
      window.dispatchEvent(new CustomEvent('gear-saved',{detail:{root:src.root,text,words:{},removed:ids,...removedTable}}))
      status.textContent='Сохранено'
    } catch(e) {status.textContent=e.message}
    finally {busy=false;controls()}
  }
  $('gearSave').onclick=async()=>{
    if (!writable()||busy||!dirty()) return
    const invalid=body.querySelector('input:invalid')
    if (invalid) return invalid.reportValidity()
    busy=true
    controls()
    try {
      const id=draft.id.trim(), name=draft.name.trim()
      if (draft.create && (!draft.changes.cost || !draft.changes.inv_weight)) throw Error('Укажите цену и вес предмета.')
      if (draft.create && !draft.changes.visual) throw Error('Выберите 3D-модель предмета.')
      if (draft.create && !draft.changes.inv_grid_x) throw Error('Выберите значок предмета.')
      if (!name) throw Error('Введите название предмета.')
      if (draft.create && (!/^[a-z][a-z0-9_.-]*$/.test(id)||src.cat.sections.has(id)))
        throw Error('Нужен свободный код из строчных латинских букв, цифр и подчёркиваний. Начните с буквы.')
      if (draft.create && /^(?:mp_)?wpn_fake_/.test(id)) throw Error('Префикс wpn_fake_ используется для служебных секций.')
      const changes={...draft.changes}, words=Object.create(null)
      if (draft.create && /_(hud|immunities|bones|protection|animations|sounds|params|particles)$/.test(id))
        throw Error('Это окончание кода используется для служебных секций.')
      if (GearLtx.damageSection(current.id,current.cfg)==='immunities_sect' &&
          current.cfg.sprint_allowed==null && changes.sprint_allowed==null) changes.sprint_allowed='true'
      const config={...current.cfg,...changes}
      for (const [key,label] of Object.entries(GearLtx.addons)) {
        if (changes[key+'_status']==='2' && !config[key+'_name']) throw Error('Выберите обвес «'+label+'».')
      }
      for (const [key,v] of Object.entries(changes))
        if (v!==null && (!v.trim()||v.split(',').some(n=>!n.trim()))) throw Error('Заполните все изменённые поля.')
      function localize(key,value) {
        if (!strings) return value.replace(/\r?\n/g,'\\n')
        let token='compass_'+id+'_'+key
        if (current.cfg[key]!==token) {
          const prefix=token
          let i=2
          while (src.cat.strings.has(token)) token=prefix+'_'+i++
        }
        words[token]=value
        return token
      }
      if (draft.create||name!==current.name)
        changes.inv_name=changes.inv_name_short=localize('inv_name',name)
      if (draft.create || draft.description!==JSON.parse(initial).description)
        changes.description=draft.description.trim()?localize('description',draft.description.trim()):'""'
      const path=(draft.create && draft.target)||current.path,file=files.get(path)
      if (draft.create && (draft.category==='Мультиплеер')!==id.startsWith('mp_'))
        throw Error('Код предмета для мультиплеера должен начинаться с mp_. Для одиночной игры уберите этот префикс.')
      if (draft.create && draft.category==='Арена' && !id.endsWith('_arena'))
        throw Error('Код предмета для арены должен заканчиваться на _arena.')
      let text=draft.create?GearLtx.create(file.text,current.id,id,changes,defs,draft.special):GearLtx.patch(file.text,current.id,changes)
      const updates=new Map()
      for (const [key,edits] of Object.entries(draft.special)) {
        if (!current.cfg[key]) {
          const created=GearLtx.addDamageSection(text,id,key,edits,defs,gameId)
          changes[key]=created.ref
          text=created.text
          continue
        }
        if (draft.create) continue
        const ref=current.cfg[key].toLowerCase(),source=owners.get(ref)
        if (!source) throw Error('Проверьте секцию '+ref)
        if (sharedSection(key)) {
          const base=id+'_'+GearLtx.companions[key]
          let next=base,n=2
          while (defs.has(next)) next=base+'_'+n++
          text=GearLtx.create(text,ref,next,edits,defs)
          changes[key]=next
          text=GearLtx.patch(text,id,{[key]:next})
        } else if (source===path) text=GearLtx.patch(text,ref,edits)
        else updates.set(source,GearLtx.patch(updates.get(source)||files.get(source).text,ref,edits))
      }
      const next=Object.keys(words).length?NpcXml.translations(strings,null,words).result:strings
      const test=makeCatalog()
      readLtx(test,text)
      const output=test.sections.get(id)?.props
      if (!output || Object.entries(changes).some(([k,v])=>v===null ? k in output : output[k]!==unquote(v)))
        throw Error('Не удалось проверить параметры предмета. Запись отменена.')
      updates.set(path,text)
      if (draft.create) registration(updates,id,true)
      await commit(updates,next)
      for (const [key,value] of Object.entries(words)) src.cat.strings.set(key,value)
      const savedTable={xmlPath,strings}
      search.value=filter.value=''
      rebuild()
      select(rows.find(r=>r.id===id))
      list.querySelector('.on')?.scrollIntoView({block:'nearest'})
      window.dispatchEvent(new CustomEvent('gear-saved',{detail:{root:src.root,text,words,...savedTable}}))
      status.textContent='Сохранено'
    } catch(e) {status.textContent=e.message}
    finally {busy=false;controls()}
  }
})()
