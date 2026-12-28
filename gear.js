// Keep edits local to the selected LTX section. Inherited properties become overrides.
const GearLtx=(()=>{
  const header=/^\s*\[([^\]]+)\]/
  function patch(text,base,id,changes) {
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const lines=text.split(nl)
    let start=-1,end=lines.length
    for (let i=0;i<lines.length;i++) {
      const key=lines[i].match(header)?.[1].trim().toLowerCase()
      if (!key) continue
      if (key===base) {
        if (start!==-1) throw Error('Секция повторяется в файле.')
        start=i
      } else if (key===id) throw Error('Этот код уже занят.')
      else if (start>=0 && end===lines.length) end=i
    }
    if (start<0) throw Error('Исходный предмет не найден.')
    const extra=[]
    for (const [key,value] of Object.entries(changes)) {
      if (/[;\r\n\0]/.test(value)) throw Error('Проверьте значение '+key+'.')
      let found=false
      if (base===id) for (let i=start+1;i<end;i++) {
        const m=lines[i].match(/^(\s*([\w.$-]+)\s*=\s*)([^;]*?)(\s*(?:;.*)?)$/)
        if (m?.[2].toLowerCase()!==key) continue
        if (found) throw Error('В секции несколько значений '+key)
        lines[i]=m[1]+value+m[4]
        found=true
      }
      if (!found) extra.push(key+' = '+value)
    }
    if (base===id) lines.splice(start+1,0,...extra)
    else {
      if (!/^[a-z][a-z0-9_]*$/.test(id)) throw Error('Код должен начинаться с латинской буквы.')
      if (lines.at(-1)!=='') lines.push('')
      lines.push('['+id+']:'+base,...extra,'')
    }
    return lines.join(nl)
  }
  function type(id,cfg) {
    const cls=cfg.class||''
    if (/^(true|1|on|yes)$/i.test(cfg.quest_item)) return 'Квестовые предметы'
    if (/^af_/i.test(id)||/^art_/i.test(cls)||cfg.af_rank!=null) return 'Артефакты'
    if (/outfit/i.test(id)||/^eq_.*(?:stlk|outfit|exo)/i.test(cls)||cfg.bones_koeff_protection||cfg.burn_protection!=null) return 'Броня'
    if (/^ammo_/.test(id)||/^am_/i.test(cls)||cfg.box_size!=null) return 'Боеприпасы'
    if (/^grenade_/.test(id)||/^g_/i.test(cls)) return 'Гранаты'
    if (/^wpn_addon/.test(id)||/^w_(scope|silenc|glaunch)/i.test(cls)) return 'Обвесы'
    if (/^wpn_/.test(id)||/^wp_/i.test(cls)||cfg.ammo_mag_size) return 'Оружие'
    if (/medkit|bandage|antirad/i.test(id)||/medkit|bandage|antirad/i.test(cls)) return 'Медицина'
    if (cfg.eat_satiety!=null||/food|bottle/i.test(cls)) return 'Еда и напитки'
    return 'Другие предметы'
  }
  return {patch,type}
})()
if (typeof module!=='undefined') module.exports=GearLtx
if (typeof document!=='undefined') (()=>{
  const panel=$('gear'), work=$('gearWork'), body=$('gearBody'), list=$('gearList')
  const search=$('gearSearch'), filter=$('gearType'), status=$('gearStatus')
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
    $('gearNew').disabled=busy||!current||!writable()||dirty()
    $('gearSave').disabled=busy||!dirty()||!writable()
    $('gearReset').disabled=busy||!dirty()
  }
  function reset() {
    src=current=draft=strings=xmlPath=null
    files.clear()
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
  for (const id of ['settings','work','npcTool','mutTool','facTool']) $(id).addEventListener('click',()=>{
    panel.hidden=true
    $('gearTool').classList.remove('on')
  },true)
  $('gearTool').onclick=editorLanding('gear',()=>{if (!src&&!busy) load()},editor)
  async function load() {
    busy=true
    controls()
    status.textContent='Чтение снаряжения…'
    try {
      if (!gamedata.root) throw Error('Подключите gamedata в настройках.')
      src=new NpcSource(gamedata.root)
      await src.index({equipment:true})
      const paths=[...src.paths.keys()].filter(p=>/^config\/(?:text\/(?:rus|eng)\/.*\.xml|(?!text\/|scripts\/).*\.ltx)$/.test(p))
      const localized=new Map()
      await src.pool(paths,async path=>{
        try {
          const bytes=new Uint8Array(await src.read(path))
          if (path.endsWith('.xml')) { localized.set(path,bytes);return }
          let encoding='utf-8',text
          try {text=new TextDecoder(encoding,{fatal:true,ignoreBOM:true}).decode(bytes)}
          catch {encoding='windows-1251';text=new TextDecoder(encoding).decode(bytes)}
          if (/^\s*\[[^\]]+\]/m.test(text)) files.set(path,{text,bytes,encoding})
        } catch(e) {if (writable() && e.name!=='NotFoundError') throw e}
      })
      for (const path of [...localized.keys()].sort()) {
        const bytes=localized.get(path)
        readXml(src.cat,path,decodeConfig(bytes))
      }
      for (const path of ['string_table_items','string_table_general'].map(k=>'config/text/rus/'+k+'.xml')) {
        if (!localized.has(path)) continue
        try {strings=NpcXml.open(localized.get(path));xmlPath=path;break} catch {}
      }
      rebuild()
      if (!rows.length) throw Error('В config не найдены предметы с параметрами инвентаря.')
      select(rows[0])
      status.textContent=writable()?'Загружено предметов · '+rows.length:'Только просмотр. Для записи подключите папку gamedata.'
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
    const owners=new Map()
    for (const path of [...files.keys()].sort()) {
      const {text}=files.get(path)
      readLtx(src.cat,text)
      for (const m of text.matchAll(/^\s*\[([^\]]+)\]/gm)) {
        const id=m[1].trim().toLowerCase()
        owners.set(id,owners.has(id)?null:path)
      }
    }
    rows=[]
    for (const [id,path] of owners) {
      if (!path || !/^[\w.-]+$/.test(id) || /_(hud|immunities|bones|protection|animations|sounds|params|particles)$/.test(id)) continue
      const cfg=settingsFor(src.cat,id)
      if (!cfg.inv_name && !(cfg.inv_grid_x!=null && cfg.inv_weight!=null)) continue
      const name=title(cfg.inv_name)||fallbackNames[id]||cfg.inv_name||id
      let category=GearLtx.type(id,cfg)
      if (category==='Другие предметы') {
        for (const base of src.cat.sections.get(id).parents) {
          category=GearLtx.type(base,cfg)
          if (category!=='Другие предметы') break
        }
      }
      rows.push({id,path,cfg,name,category})
    }
    rows.sort((a,b)=>a.name.localeCompare(b.name,'ru'))
    filter.replaceChildren(new Option('Все предметы · '+rows.length,''))
    const counts=new Map()
    for (const row of rows) counts.set(row.category,(counts.get(row.category)||0)+1)
    for (const [key,count] of [...counts].sort()) filter.add(new Option(key+' · '+count,key))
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
      if (filter.value && filter.value!==r.category || !(r.id+' '+r.name).toLowerCase().includes(q)) continue
      const b=button(list,null,async()=>{
        if (r===current && !draft.create) return
        if (dirty()&&!await compassPrompt('Отменить несохранённые изменения предмета?')) return
        select(r)
      })
      b.dataset.id=r.id
      b.classList.toggle('on',r===current)
      icon(b,r.cfg)
      const label=add(b,'span')
      add(label,'strong',r.name)
      add(label,'small',r.id)
    }
    list.scrollTop=offset
    if (!list.childElementCount) add(list,'p','Ничего не найдено','gearEmpty')
  }
  search.oninput=filter.onchange=()=>{list.scrollTop=0;index()}
  function select(r) {
    current=r
    draft={id:r.id,create:false,name:r.name,description:title(r.cfg.description)||r.cfg.description||'',changes:{}}
    initial=JSON.stringify(draft)
    index()
    render()
    controls()
  }
  $('gearReset').onclick=()=>select(current)
  $('gearNew').onclick=()=>{
    draft.create=true
    let id=current.id+'_new',i=2
    id=id.replace(/[^a-z0-9_]/g,'_')
    const prefix=id
    while (src.cat.sections.has(id)) id=prefix+'_'+i++
    draft.id=id
    draft.name=current.name+' · копия'
    render()
    controls()
    body.querySelector('input').select()
  }
  function change(key,value) {
    if (value===current.cfg[key]) delete draft.changes[key]
    else draft.changes[key]=value
    controls()
  }
  function field(parent,label,key,value,kind='text',direct=false) {
    const wrap=add(parent,'label',label)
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
  const sections=[
    ['Оружие и боеприпасы',{ammo_mag_size:'Вместимость магазина',ammo_elapsed:'Патроны при появлении',rpm:'Выстрелов в минуту',bullet_speed:'Скорость пули, м/с',fire_distance:'Дальность, м',fire_dispersion_base:'Разброс',hit_power:'Урон по уровням сложности',hit_impulse:'Импульс попадания',condition_shot_dec:'Износ за выстрел',box_size:'Патронов в пачке',k_hit:'Множитель урона',blast:'Сила взрыва',blast_r:'Радиус взрыва, м'}],
    ['Защита',{burn_protection:'Огонь',shock_protection:'Электричество',strike_protection:'Удары',wound_protection:'Раны',radiation_protection:'Радиация',telepatic_protection:'Пси-воздействие',chemical_burn_protection:'Химический ожог',explosion_protection:'Взрыв',fire_wound_protection:'Пули',additional_inventory_weight:'Дополнительный вес, кг',additional_inventory_weight2:'Предел перегруза, кг'}],
    ['Эффекты',{health_restore_speed:'Восстановление здоровья',radiation_restore_speed:'Изменение радиации',power_restore_speed:'Восстановление сил',bleeding_restore_speed:'Заживление ран',satiety_restore_speed:'Восстановление сытости',eat_health:'Здоровье',eat_satiety:'Сытость',eat_power:'Запас сил',eat_radiation:'Радиация',eat_alcohol:'Опьянение',wounds_heal_perc:'Заживление ран',eat_portions_num:'Количество порций'}]
  ]
  function render() {
    body.replaceChildren()
    body.scrollTop=0
    const cfg={...current.cfg,...draft.changes}
    const head=add(body,'div',null,'gearHeading')
    add(head,'h2',draft.create?'Новый предмет':current.name)
    add(head,'small',draft.create?'Основа · '+current.name:current.path)
    if (draft.create) add(body,'p','Новый предмет наследует модель и свойства основы. Задайте уникальный код и измените нужные параметры.','gearHint')
    const form=add(body,'fieldset')
    form.disabled=!writable()
    const top=add(form,'div',null,'gearTop')
    const picture=add(top,'div',null,'gearCard gearPreview')
    icon(picture,cfg)
    button(picture,'Сменить значок',gallery)
    const base=add(top,'div',null,'gearCard')
    add(base,'h3',current.category)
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
    const desc=add(form,'div',null,'gearCard')
    const description=field(desc,'Описание','description',draft.description,'textarea',true)
    if (!title(current.cfg.description) && /^enc_/.test(current.cfg.description) && draft.description===current.cfg.description) {
      description.value=''
      description.placeholder='Описание не найдено в переводах. Можно написать своё.'
    }
    if (cfg.ammo_class) ammoPicker(form,cfg.ammo_class)
    for (const [heading,labels] of sections) {
      const keys=Object.keys(labels).filter(k=>cfg[k]!=null)
      if (!keys.length) continue
      const card=add(form,'div',null,'gearCard')
      add(card,'h3',heading)
      const grid=add(card,'div',null,'gearFields')
      for (const k of keys) {
        const values=cfg[k].split(',').map(v=>v.trim())
        if (values.length>1) {
          const box=add(grid,'div',null,'gearVector')
          add(box,'strong',labels[k])
          const inputs=values.map((v,i)=>field(box,['Новичок','Сталкер','Ветеран','Мастер'][i]||String(i+1),k,v,'number'))
          for (const input of inputs) input.oninput=()=>change(k,inputs.map(el=>el.value).join(', '))
        } else field(grid,labels[k],k,cfg[k],Number.isFinite(Number(cfg[k]))?'number':'text')
      }
    }
  }
  function ammoPicker(form,raw) {
    const card=add(form,'div',null,'gearCard')
    add(card,'h3','Боеприпасы')
    const selected=new Set(raw.split(',').map(k=>k.trim()).filter(Boolean))
    const available=new Map(rows.filter(r=>r.category==='Боеприпасы').map(r=>[r.id,r]))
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
  function gallery() {
    const d=add(panel,'dialog')
    const head=add(d,'div',null,'gearHeading')
    add(head,'h3','Значок предмета')
    button(head,'Закрыть ×',()=>d.close())
    const find=add(d,'input')
    find.type='search'
    find.placeholder='Найти значок по предмету'
    const grid=add(d,'div',null,'gearTiles')
    find.oninput=()=>{
      grid.replaceChildren()
      const seen=new Set()
      for (const r of rows) {
        if (!(r.id+' '+r.name).toLowerCase().includes(find.value.toLowerCase())) continue
        const s=sprite(r.cfg),key=JSON.stringify(s)
        if (!s||seen.has(key)) continue
        seen.add(key)
        const b=button(grid,null,()=>{
          for (const k of ['inv_grid_x','inv_grid_y','inv_grid_width','inv_grid_height'])
            change(k,r.cfg[k]??'1')
          if (s.name!==(current.cfg.icons_texture||'ui/ui_icon_equipment') || current.cfg.icons_texture)
            change('icons_texture',s.name)
          else delete draft.changes.icons_texture
          d.close()
          render()
          controls()
        })
        icon(b,r.cfg)
        add(b,'span',r.name)
      }
      if (!seen.size) add(grid,'p','Нет подходящих значков')
    }
    add(d,'small','Размер значка определяет, сколько места предмет занимает в рюкзаке.')
    d.onclose=()=>d.remove()
    d.showModal()
    find.oninput()
  }
  async function plan(path,before,after) {
    let dir=src.root
    const parts=path.split('/')
    for (const p of parts.slice(0,-1)) dir=await child(dir,p,true)
    const handle=await child(dir,parts.at(-1))
    await verify(handle,before,'Файл изменился на диске. Запись отменена. '+path)
    return {handle,before,after}
  }
  $('gearSave').onclick=async()=>{
    if (!writable()||busy||!dirty()) return
    const invalid=body.querySelector('input:invalid')
    if (invalid) return invalid.reportValidity()
    busy=true
    controls()
    try {
      const id=draft.id.trim(), name=draft.name.trim()
      if (!name) throw Error('Введите название предмета.')
      if (draft.create && (!/^[a-z][a-z0-9_]*$/.test(id)||src.cat.sections.has(id)))
        throw Error('Нужен свободный код из строчных латинских букв, цифр и подчёркиваний. Начните с буквы.')
      const changes={...draft.changes}, words=Object.create(null)
      if (draft.create && /_(hud|immunities|bones|protection|animations|sounds|params|particles)$/.test(id))
        throw Error('Это окончание кода используется для служебных секций.')
      for (const [key,v] of Object.entries(changes))
        if (!v.trim()||v.split(',').some(n=>!n.trim())) throw Error('Заполните все изменённые поля.')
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
      if (draft.description!==JSON.parse(initial).description)
        changes.description=draft.description.trim()?localize('description',draft.description.trim()):'""'
      const path=current.path,file=files.get(path)
      const text=GearLtx.patch(file.text,current.id,id,changes)
      const bytes=NpcXml.encode(text,file.encoding)
      const next=Object.keys(words).length?NpcXml.translations(strings,null,words).result:strings
      const test=makeCatalog()
      readLtx(test,text)
      const output=test.sections.get(id)?.props
      if (!output || Object.entries(changes).some(([k,v])=>output[k]!==unquote(v)))
        throw Error('Не удалось проверить параметры предмета. Запись отменена.')
      await allow(src.root,'readwrite')
      const config=await plan(path,file.bytes,bytes)
      const table=next!==strings?await plan(xmlPath,strings.bytes,next.bytes):null
      if (table) await writeChecked(table.handle,table.after)
      try {
        if (text!==file.text) {
          await verify(config.handle,file.bytes,'Конфигурация изменилась на диске.')
          await writeChecked(config.handle,bytes)
        }
      } catch(e) {
        if (table) {
          await verify(table.handle,table.after,'Не удалось отменить изменение '+xmlPath)
          await writeChecked(table.handle,table.before)
        }
        throw e
      }
      Object.assign(file,{bytes,text})
      strings=next
      for (const [key,value] of Object.entries(words)) src.cat.strings.set(key,value)
      search.value=''
      rebuild()
      select(rows.find(r=>r.id===id))
      list.querySelector('.on')?.scrollIntoView({block:'nearest'})
      window.dispatchEvent(new CustomEvent('gear-saved',{detail:{root:src.root,text,words,xmlPath,strings}}))
      status.textContent='Сохранено'
    } catch(e) {status.textContent=e.message}
    finally {busy=false;controls()}
  }
})()
