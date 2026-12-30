// Matrix indices follow the communities list, not team IDs.
;(() => {
  const panel=$('fac'), body=$('facBody'), status=$('facStatus')
  const labels=new Map([...communityLabels,['actor_dolg','Долг'],['actor_freedom','Свобода'],
    ['arena_enemy','Противники на арене'],['stranger','Чужаки']])
  const display=g=>communityTitle(g.id,g.name)
  let items
  let data, saved, root, bytes, encoding, text, busy=false, selected=0
  const xmlPath=(typeof gameId !== 'undefined' && gameId !== 'soc' ? 'config/text/rus/ui_st_pda.xml' : 'config/text/rus/string_table_general.xml')
  let xml, names, repair=false, extras={}, originals={}
  const dirty=()=>!!data && (repair || JSON.stringify(data)!==saved || Object.keys(originals).some(k=>originals[k].text!==extras[k]))
  function reset() {
    data=null
    selected=0
    body.replaceChildren()
    status.textContent=''
    $('facIntro').hidden=false
  }
  const editor={name:'Редактор группировок',dirty,reset,busy:()=>busy}
  gamedata.register(editor)
  panel.onkeydown=e=>e.stopPropagation()
  window.addEventListener('beforeunload',e=>{
    if (dirty()) {e.preventDefault();e.returnValue=true}
  })
  for (const id of ['talkTool','questTool','gearTool','settings','work','npcTool','mutTool']) $(id).addEventListener('click',()=>{
    panel.hidden=true
    $('facTool').classList.remove('on')
  },true)
  $('facTool').onclick=editorLanding('fac',load,editor)

  function parse(text,strings=names) {
    const cat=makeCatalog()
    readLtx(cat,text)
    const cfg=settingsFor(cat,'game_relations'), rows=settingsFor(cat,'communities_relations')
    const sympathy=settingsFor(cat,'communities_sympathy')
    const custom=new Map([...text.matchAll(/^; COMPASS name (\w+) = (.+)$/gm)].map(m=>[m[1],m[2]]))
    if (!cfg.communities) throw Error('Нет списка группировок в game_relations.ltx')
    const pairs=cfg.communities.toLowerCase().split(/\s*,\s*/)
    if (!pairs.length || pairs.length%2) throw Error()
    const groups=[], scores=[]
    for (let i=0;i<pairs.length;i+=2) {
      const id=pairs[i], team=Number(pairs[i+1])
      const row=(rows[id]||"").split(',').map(s=>s.trim()?Number(s):NaN)
      if (!Number.isInteger(team) || row.length!==pairs.length/2 || !row.every(Number.isInteger)) throw Error()
      if (!id || groups.some(g=>g.id===id)) throw Error()
      groups.push({id,team,name:strings.get(id)||custom.get(id)||labels.get(id)||id,sympathy:Number(sympathy[id]||0)})
      scores.push(row)
    }
    const neutral=Number(cfg.attitude_neutal_threshold??cfg.attitude_neutral_threshold??-400)
    const friend=Number(cfg.attitude_friend_threshold??500)
    if (!Number.isInteger(neutral)||!Number.isInteger(friend)||neutral>=friend) throw Error()
    const monsters=settingsFor(cat,'monster_communities').communities||''
    const reserved=monsters.split(',').filter((_,i)=>i%2).map(Number)
    return {groups,scores,neutral,friend,reserved}
  }
  async function load() {
    if (busy || data) return
    busy=true
    $('facAdd').disabled=$('facSave').disabled=$('facDelete').disabled=$('facEdit').disabled=true
    status.textContent='Чтение game_relations.ltx…'
    try {
      root=gamedata.root
      if (!root) throw Error('Подключите папку игры в настройках.')
      bytes=new Uint8Array(await new NpcSource(root).read('config/creatures/game_relations.ltx'))
      encoding='utf-8'
      try { text=new TextDecoder(encoding,{fatal:true,ignoreBOM:true}).decode(bytes) }
      catch { encoding='windows-1251'; text=new TextDecoder(encoding).decode(bytes) }
      const source=new NpcSource(root)
      xml=null
      try { xml=NpcXml.open(await source.read(xmlPath)) }
      catch (e) {
        if (e.name!=='NotFoundError' && root.kind==='directory') throw Error(xmlPath+' · '+e.message)
      }
      items=source
      names=xml?NpcXml.stringValues(xml):new Map()
      extras={}
      originals={}
      await Promise.all(Object.entries(FactionFiles.paths).map(async ([type,path])=>{
        try {
          const bytes=new Uint8Array(await source.read(path))
          let encoding='utf-8', text
          try { text=new TextDecoder(encoding,{fatal:true,ignoreBOM:true}).decode(bytes) }
          catch { encoding='windows-1251'; text=new TextDecoder(encoding).decode(bytes) }
          originals[type]={text,encoding,bytes}
          extras[type]=text
        } catch (e) {
          if (root.kind==='directory' && e.name!=='NotFoundError') throw e
        }
      }))
      data=parse(text)
      repair=root.kind==='directory' && cleanTable(data.groups)!==text
      saved=JSON.stringify(data)
      render()
    } catch (e) {
      status.textContent=e.message || 'Проверьте список группировок и таблицу отношений в game_relations.ltx.'
    } finally {
      busy=false
      if (data) controls()
    }
  }
  function controls(message) {
    const writable=root.kind==='directory'
    $('facAdd').disabled=$('facDelete').disabled=$('facEdit').disabled=busy||!writable
    $('facSave').disabled=busy||!writable||!dirty()
    status.textContent=message || (writable?dirty()?'Есть несохранённые изменения':'':'Только просмотр. Для записи подключите папку игры.')
  }

  // Keep the original section order, comments, unrelated rows and line endings.
  function cleanTable(groups,previous=groups) {
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const lines=text.split(nl)
    const retained=new Set(groups.map(g=>g.id))
    const removed=new Set(previous.filter(g=>!retained.has(g.id)).map(g=>g.id))
    let section='', header=false
    const output=[]
    for (let line of lines) {
      const title=line.match(/^\s*\[([^\]]+)\]/)
      if (title) section=title[1].toLowerCase()
      const inside=section==='communities_relations'
      if ((inside || section==='communities_sympathy') && removed.has(line.match(/^\s*(\w+)\s*=/)?.[1]?.toLowerCase())) continue
      if (/^; COMPASS name \w+ = /.test(line)) continue
      if (inside && !header && /^\s*;\s*\|.*\|\s*$/.test(line)) {
        header=true
        const [prefix,...cells]=line.split('|')
        const old=new Map(previous.map((g,i)=>[g.id,cells[i]?.trim()?cells[i]:g.id]))
        line=prefix+'|'+groups.map(g=>old.get(g.id)||g.id).join('|')+'|'
      }
      output.push(line)
    }
    return output.join(nl)
  }
  function build() {
    const before=JSON.parse(saved)
    const {groups,scores}=data
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const lines=cleanTable(groups,before.groups).split(nl)
    const removed=new Set(before.groups.filter(g=>!groups.some(item=>item.id===g.id)).map(g=>g.id))
    const edits=Object.create(null)
    const legacy=new Set([...text.matchAll(/^; COMPASS name (\w+) = /gm)].map(m=>m[1]))
    function put(section,id,value) {
      const start=lines.findIndex(s=>s.trim().toLowerCase().startsWith('['+section+']'))
      if (start<0) throw Error('Нет секции ['+section+']')
      let i=start+1
      for (;i<lines.length && !lines[i].trim().startsWith('[');i++) {
        const parts=lines[i].match(/^(\s*[^;=]+?\s*=\s*)([^;]*?)(\s*(?:;.*)?)$/)
        if (parts && parts[1].split('=')[0].trim().toLowerCase()===id) {
          lines[i]=parts[1]+value+parts[3]
          return
        }
      }
      while (i>start+1 && /^(\s*;|\s*$)/.test(lines[i-1])) i--
      lines.splice(i,0,id+' = '+value)
    }
    if (removed.size || groups.some((g,i)=>g.id!==before.groups[i]?.id || g.team!==before.groups[i]?.team))
      put('game_relations','communities',groups.map(g=>g.id+', '+g.team).join(', '))
    groups.forEach(({id,name,sympathy},i)=>{
      const oldIndex=before.groups.findIndex(g=>g.id===id)
      const prev=before.groups[oldIndex]
      if (scores[i].join()!==before.scores[oldIndex]?.join()) put('communities_relations',id,scores[i].join(', '))
      if (prev?.sympathy!==sympathy) put('communities_sympathy',id,String(sympathy))
      if (prev?.name!==name || (!names.get(id) && legacy.has(id))) edits[id]=name
    })
    let updated=xml
    if (xml && removed.size) {
      const rows=xml.roots.find(n=>['string_table','xml'].includes(n.name))?.children||xml.roots
      let content=xml.text
      for (const row of [...rows].reverse()) {
        if (row.name!=='string' || !removed.has(row.tag.match(/\sid\s*=\s*["']([^"']+)/)?.[1])) continue
        content=content.slice(0,row.start)+content.slice(row.end)
      }
      if (content!==xml.text) updated=NpcXml.open(NpcXml.encode(content,xml.encoding))
    }
    if (Object.keys(edits).length) {
      if (!xml) throw Error('Не найден '+xmlPath)
      updated=NpcXml.translations(updated,null,edits).result
    }
    const result=lines.join(nl)
    const strings=updated===xml?names:NpcXml.stringValues(updated)
    if (JSON.stringify(parse(result,strings))!==JSON.stringify(data)) throw Error('Не удалось проверить новую таблицу. Запись отменена.')
    return {next:result,updated,strings}
  }
  $('facSave').onclick=async()=>{
    if (busy||!dirty()) return
    busy=true
    body.inert=true
    controls('Сохранение группировок…')
    let message
    try {
      const {next,updated,strings}=build(), encoded=NpcXml.encode(next,encoding)
      await allow(root,'readwrite')
      const writes=[]
      async function plan(path,before,after) {
        const parts=path.split('/')
        let dir=root
        for (const part of parts.slice(0,-1)) dir=await child(dir,part,true)
        const handle=await child(dir,parts.at(-1))
        await verify(handle,before,'Файл изменился на диске. Откройте редактор заново. '+path)
        if (after) writes.push({path,dir,handle,before,after})
      }
      if (updated!==xml) await plan(xmlPath,xml.bytes,updated.bytes)
      for (const [type,file] of Object.entries(originals)) {
        if (extras[type]===file.text) continue
        const after=NpcXml.encode(extras[type],file.encoding)
        await plan(FactionFiles.paths[type],file.bytes,after)
      }
      await plan('config/creatures/game_relations.ltx',bytes,next!==text?encoded:null)
      const done=[]
      try {
        for (const w of writes) {
          await verify(w.handle,w.before,'Файл изменился на диске. '+w.path)
          await writeChecked(w.handle,w.after,w.dir,w.before)
          done.push(w)
        }
      } catch(error) {
        const failed=[]
        for (const w of done.reverse()) {
          try {
            await verify(w.handle,w.after,'Файл изменился')
            await writeChecked(w.handle,w.before)
          } catch { failed.push(w.path) }
        }
        if (failed.length) throw Error(error.message+' Не удалось отменить запись в '+failed.join(', '))
        throw error
      }
      for (const [type,file] of Object.entries(originals)) {
        if (file.text===extras[type]) continue
        file.text=extras[type]
        file.bytes=NpcXml.encode(file.text,file.encoding)
      }
      message='Сохранено'
      xml=updated
      names=strings
      repair=false
      bytes=encoded
      text=next
      saved=JSON.stringify(data)
      window.dispatchEvent(new CustomEvent('factions-saved',{detail:{root,text,xml,names}}))
    } catch(e) { message=e.message }
    finally { busy=false; body.inert=false; controls(message) }
  }
  function add(parent,tag,text,cls) {
    const node=document.createElement(tag)
    if (text!=null) node.textContent=text
    if (cls) node.className=cls
    parent.append(node)
    return node
  }
  function button(parent,text,click,cls) {
    const b=add(parent,'button',text,cls)
    b.type='button'
    b.onclick=click
    return b
  }
  function dialog(title,build,action='Применить') {
    const d=add(panel,'dialog'), form=add(d,'form')
    add(form,'h3',title)
    const submit=build(form)
    const actions=add(form,'div',null,'facBtns')
    button(actions,'Отмена',()=>d.close())
    add(actions,'button',action,'primary').type='submit'
    form.onsubmit=e=>{
      e.preventDefault()
      if (submit()===false) return
      d.close()
      render()
    }
    d.onclose=()=>d.remove()
    d.showModal()
  }
  function field(form,title,value,type='text') {
    const input=add(add(form,'label',title),'input')
    input.type=type
    input.value=value
    input.required=true
    input.oninput=()=>input.setCustomValidity('')
    return input
  }
  async function lootCatalog(source) {
    const paths=['config/misc/items.ltx','config/misc/artefacts.ltx','config/misc/outfit.ltx',
      'config/misc/unique_items.ltx','config/text/rus/string_table_items.xml']
    if (source.root.kind==='directory') {
      const config=await child(source.root,'config',true)
      for (const folder of ['misc','weapons','mods','text/rus']) {
        try {
          let dir=config
          for (const part of folder.split('/')) dir=await child(dir,part,true)
          for await (const name of dir.keys())
            if (folder==='text/rus'?/item|weapon|outfit/i.test(name):/\.ltx$/i.test(name))
              paths.push('config/'+folder+'/'+name)
        } catch {}
      }
    }
    const files=[...new Set(paths)], cache=new Map()
    await source.pool(files,async path=>{
      try {cache.set(path,decodeConfig(await source.read(path)))} catch {}
    })
    for (const [path,raw] of cache) {
      if (path.endsWith('.xml')) readXml(source.cat,path,raw)
      else readLtx(source.cat,raw)
    }
  }
  function lootPicture(card,key) {
    const source=items
    const picture=add(card,'span',null,'npObjectIcon')
    picture.innerHTML='<svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m3 9 13-6 13 6v14l-13 6-13-6ZM3 9l13 6 13-6M16 15v14M10 6l13 6v5"/></svg>'
    const title=add(card,'span',fallbackNames[key]||names.get(key)||key,'facItemName')
    source.lootReady??=lootCatalog(source)
    source.lootReady.then(()=>{
      if (!card.isConnected) return
      const cfg=settingsFor(source.cat,key)
      title.textContent=source.cat.strings.get(cfg.inv_name)||title.textContent
      if (cfg.inv_grid_x==null || cfg.inv_grid_y==null) return
      source.drawSprite(picture,{name:cfg.icons_texture||'ui/ui_icon_equipment',
        rect:[Number(cfg.inv_grid_x)*50,Number(cfg.inv_grid_y)*50,(Number(cfg.inv_grid_width)||1)*50,(Number(cfg.inv_grid_height)||1)*50]})
    })
  }
  function gameOptions(form,group) {
    const info=FactionFiles.inspect(extras,group?.id||'')
    form.classList.add('facProfile')
    if (info.errors.length) add(form,'small','Часть настроек недоступна. '+info.errors.join(' · '),'facNotice')
    const readers=[]
    function option(title,exists,setup) {
      const block=add(form,'details',null,'facOption')
      block.name='fac-settings'
      const summary=add(block,'summary',title)
      add(summary,'span',title==='Респавн бойцов'?'Лимиты по рангам':title==='Статистика убийств'?'Очки по рангам':'Предметы и шансы')
      const content=add(block,'div',null,'facContent')
      let enable
      if (group && !exists) {
        const label=add(content,'label',null,'facEnable')
        enable=add(label,'input')
        enable.type='checkbox'
        add(label,'span','Добавить настройки для этой группировки')
      }
      const fields=add(content,'fieldset')
      const read=setup(fields)
      if (enable) {
        fields.disabled=true
        enable.onchange=()=>fields.disabled=!enable.checked
      }
      readers.push(changes=>{
        if (!fields.disabled) read(changes,!!enable||!group)
      })
    }
    for (const type of ['spawn','kills']) {
      const record=info[type]
      if (!record) continue
      const spawn=type==='spawn'
      option(spawn?'Респавн бойцов':'Статистика убийств',record.exists,box=>{
        add(box,'small',spawn?'Сколько бойцов каждого ранга может одновременно появиться в Зоне.':'Сколько очков получает игрок за убийство бойца каждого ранга.')
        const grid=add(box,'div',null,'facRanks')
        const inputs=['Новичок','Опытный','Ветеран','Мастер'].map((title,i)=>{
          const input=field(grid,title,record.values[i],'number')
          if (spawn) input.min=0
          return input
        })
        return (changes,create)=>{
          const values=inputs.map(input=>Number(input.value))
          if (create || values.some((v,i)=>v!==record.values[i])) changes[type]=values
        }
      })
    }
    if (info.death!==undefined || extras.loot!=null) {
      option('Добыча после гибели',info.death && info.loot,box=>{
        const parent=info.loot?.parent??(info.sections.has('stalker')?'stalker':'')
        const title=names.get(parent)||labels.get(parent)||parent
        if (parent) add(box,'small','Базовый набор — «'+title+'». Шанс 0 % исключает предмет.')
        if (!extras.loot) return changes=>{changes.death=true}
        const grid=add(box,'div',null,'facLoot')
        const inputs=new Map()
        const itemName=k=>fallbackNames[k]||names.get(k)||k
        function item(k,value) {
          const card=add(grid,'label',null,'facDrop')
          lootPicture(card,k)
          const amount=add(card,'span',null,'facPercent')
          const input=add(amount,'input')
          input.type='number'
          input.min=0
          input.max=100
          input.step='any'
          input.required=true
          input.defaultValue=Number((value*100).toFixed(8))
          input.setAttribute('aria-label','Шанс выпадения · '+itemName(k))
          add(amount,'span','%')
          const show=()=>card.style.setProperty('--chance',Math.min(100,Math.max(0,Number(input.value)))+'%')
          input.oninput=show
          show()
          inputs.set(k,input)
        }
        const initial=info.loot?new Map([...info.loot.items].map(([k,v])=>[k,v.value])):
          new Map([['bread',0],['kolbasa',0],['vodka',0],['energy_drink',0.3]])
        for (const [k,v] of initial) item(k,v)
        const options=new Set([...info.sections.values()].flatMap(s=>[...s.items.keys()]))
        button(box,'＋ Добавить предмет',()=>{
          const picker=add(panel,'dialog',null,'facItems')
          const top=add(picker,'div',null,'facBtns')
          const search=add(top,'input')
          search.type='search'
          search.placeholder='Название или код предмета'
          button(top,'Закрыть ×',()=>picker.close())
          const cards=add(picker,'div',null,'facLoot')
          for (const key of [...options].sort((a,b)=>itemName(a).localeCompare(itemName(b),'ru'))) {
            if (inputs.has(key)) continue
            const b=button(cards,null,()=>{
              item(key,info.sections.get(parent)?.items.get(key)?.value??0)
              picker.close()
              inputs.get(key).focus()
              inputs.get(key).select()
            },'facDrop')
            b.dataset.key=key
            lootPicture(b,key)
          }
          const empty=add(picker,'p','Нет доступных предметов')
          search.oninput=()=>{
            const q=search.value.trim().toLowerCase()
            for (const b of cards.children) b.hidden=!(b.dataset.key+' '+b.textContent).toLowerCase().includes(q)
            empty.hidden=!!cards.querySelector('button:not([hidden])')
          }
          search.oninput()
          picker.onclose=()=>picker.remove()
          picker.showModal()
        })
        return (changes,create)=>{
          if (create && info.death===false) changes.death=true
          const items=new Map()
          for (const [k,input] of inputs) {
            const value=Number((Number(input.value)/100).toFixed(10))
            if (!info.loot || !initial.has(k) || input.value!==input.defaultValue && value!==initial.get(k)) items.set(k,value)
          }
          if (items.size || !info.loot) changes.loot=items
        }
      })
    }
    return id=>{
      const changes={}
      for (const read of readers) read(changes)
      return FactionFiles.apply(extras,id,changes)
    }
  }
  function edit(index) {
    const {groups,scores}=data, group=groups[index]
    const used=new Set([...data.reserved,...groups.map(g=>g.team)])
    let team=group?.team??0
    if (!group) while (used.has(team)) team++
    if (!group && team>=255) return controls('Нет свободных номеров команд.')
    dialog(group?'Изменить группировку':'Новая группировка',form=>{
      const fields=add(form,'div',null,'facFields')
      const name=field(fields,'Название',group?.name||'')
      name.maxLength=48
      name.placeholder='Следопыты'
      name.pattern='.*\\S.*'
      const id=field(fields,'Код в игре',group?.id||'')
      id.readOnly=!!group
      id.placeholder='rangers'
      id.pattern='[a-z][a-z0-9_]*'
      if (!group) add(form,'small','Код начинается с латинской буквы. Допустимы строчные буквы, цифры и подчёркивание.')
      const actor=groups.findIndex(g=>g.id==='actor')
      const playerScore=actor<0?null:scoreSlider(form,group?scores[index][actor]:0,'Отношение к игроку')
      const readOptions=gameOptions(form,group)
      if (!group) add(form,'small','Начальные отношения с другими группировками — нейтральные.')
      return ()=>{
        if (groups.some((g,i)=>i!==index && g.id===id.value)) {
          id.setCustomValidity('Этот код уже занят')
          return id.reportValidity()
        }
        try { extras=readOptions(id.value) }
        catch(e) {
          let warning=form.querySelector('.facError')
          if (!warning) warning=add(form,'small',null,'facError')
          warning.textContent=e.message
          warning.scrollIntoView({block:'nearest'})
          return false
        }
        selected=group?index:groups.length
        if (!group) {
          const middle=Math.min(data.friend-1,Math.max(0,data.neutral))
          scores.forEach(row=>row.push(middle))
          scores.push([...groups.map(()=>middle),Math.max(1000,data.friend)])
        }
        groups[selected]={id:id.value,team,name:name.value.trim(),sympathy:group?.sympathy??0}
        if (playerScore && (playerScore.changed || !group))
          scores[selected][actor]=scores[actor][selected]=playerScore.value
      }
    },group?'Применить':'Создать')
  }
  async function removeGroup(index) {
    const group=data.groups[index]
    if (data.groups.length===1) return compassPrompt('В таблице должна остаться хотя бы одна группировка.',null)
    let next
    try { next=FactionFiles.remove(extras,group.id) }
    catch(e) { return compassPrompt(e.message,null) }
    const missing=Object.keys(FactionFiles.paths).filter(k=>!extras[k]).map(k=>FactionFiles.paths[k])
    const note=missing.length?' Недоступны для очистки: '+missing.join(', ')+'.':''
    const accepted=await compassPrompt('Удалить «'+display(group)+'» ('+group.id+')? При сохранении будут удалены её отношения, название, добыча, лимиты респавна и статистика. Ссылки у НПС и в других скриптах останутся и могут вызвать ошибки в игре.'+note,'Удалить группировку')
    if (!accepted || data?.groups[index]!==group) return
    extras=next
    data.groups.splice(index,1)
    data.scores.splice(index,1)
    for (const row of data.scores) row.splice(index,1)
    selected=Math.min(index,data.groups.length-1)
    render()
    controls('Группировка удалена из таблицы. Для записи нажмите «Сохранить».')
  }
  $('facEdit').onclick=()=>pickGroup(false)
  $('facDelete').onclick=()=>pickGroup(true)
  function pickGroup(deleting) {
    const d=add(panel,'dialog')
    add(d,'h3',deleting?'Удалить группировку':'Изменить группировку')
    const list=add(d,'div',null,'facPicker')
    data.groups.forEach((g,i)=>button(list,display(g),()=>{d.close();deleting?removeGroup(i):edit(i)}))
    button(d,'Отмена',()=>d.close())
    d.onclose=()=>d.remove()
    d.showModal()
  }
  $('facAdd').onclick=()=>edit()
  const kind=n=>n<data.neutral?'enemy':n>=data.friend?'friend':'neutral'
  const titles={enemy:'Враг',neutral:'Нейтрал',friend:'Друг'}
  const stops=[-5000,-1500,-1000,-600,-500,-100,0,100,500,600,1000,1500,5000]
  const signed=n=>n>0?'+'+n:String(n)
  function scoreSlider(form,current,label,bar) {
    const box=add(form,'div',null,'facInset')
    const heading=add(box,'div',null,'facScoreHeading')
    if (label) add(heading,'b',label)
    const output=add(heading,'strong')
    const slider=add(box,'input')
    slider.type='range'
    slider.min=0
    slider.max=stops.length-1
    slider.step=1
    slider.setAttribute('aria-label',label||'Очки отношения')
    const ticks=add(box,'div',null,'facTicks')
    for (const n of [-5000,-1000,0,1000,5000]) {
      const tick=add(ticks,'span',signed(n))
      tick.style.left=100*stops.indexOf(n)/(stops.length-1)+'%'
    }
    const nearest=n=>stops.reduce((a,b)=>Math.abs(b-n)<Math.abs(a-n)?b:a)
    slider.value=stops.indexOf(nearest(current))
    const state={value:label?current:nearest(current),changed:false}
    const show=()=>{
      const n=state.value
      output.textContent=titles[kind(n)]+' · '+signed(n)
      slider.setAttribute('aria-valuetext',output.textContent)
      for (const b of bar?.children||[]) b.setAttribute('aria-pressed',b.classList.contains(kind(n)))
    }
    slider.oninput=()=>{
      state.changed=true
      state.value=stops[slider.value]
      show()
    }
    if (bar) for (const n of [-1000,0,1000])
      button(bar,titles[kind(n)],()=>{slider.value=stops.indexOf(n);slider.oninput()},kind(n))
    show()
    return state
  }
  function relation(i,j) {
    const {groups,scores}=data
    dialog(display(groups[i])+' ↔ '+display(groups[j]),form=>{
      const bar=add(form,'div',null,'facBtns')
      const current=scores[i][j]
      const score=scoreSlider(form,current,null,bar)
      if (!stops.includes(current)||scores[j][i]!==current)
        add(form,'small','Сейчас '+signed(current)+' / '+signed(scores[j][i])+'. Выбранное значение применится в обе стороны.')
      return ()=>{scores[i][j]=scores[j][i]=score.value}
    })
  }
  function render() {
    const prior=body.querySelector('tr.current')?.sectionRowIndex
    const old=body.querySelector('.facScroll')
    const left=old?.scrollLeft, top=old?.scrollTop
    const {groups,scores}=data
    controls()
    body.replaceChildren()
    add(body,'h3','Отношения между группировками')
    const scroll=add(body,'div',null,'facScroll')
    const table=add(scroll,'table'), head=add(add(table,'thead'),'tr')
    table.className='facCompact'
    table.style.minWidth=(176+groups.length*58)+'px'
    const corner=add(head,'th','Группировки · '+groups.length)
    corner.scope='col'
    function header(row,g,i) {
      const th=add(row,'th')
      th.scope=row===head?'col':'row'
      const b=button(th,null,()=>edit(i))
      add(b,'span',display(g))
      b.disabled=root.kind!=='directory'
      b.setAttribute('aria-label','Изменить · '+display(g))
      return th
    }
    const columns=groups.map((g,i)=>header(head,g,i))
    let active=[]
    function highlight(...nodes) {
      active.forEach(n=>n.classList.remove('facHot'))
      active=nodes
      active.forEach(n=>n.classList.add('facHot'))
    }
    const rows=add(table,'tbody')
    groups.forEach((g,i)=>{
      const tr=add(rows,'tr',null,i===selected?'current':'')
      const label=header(tr,g,i)
      scores[i].forEach((n,j)=>{
        const b=button(add(tr,'td'),n>0?'+'+n:n,()=>relation(i,j),kind(n))
        b.disabled=root.kind!=='directory'
        b.onpointerenter=b.onfocus=()=>highlight(label,columns[j])
        b.onpointerleave=b.onblur=()=>highlight()
        b.setAttribute('aria-label',display(g)+' → '+display(groups[j])+' · '+titles[kind(n)]+' '+n)
      })
    })
    function jump(i) {
      const cell=rows.rows[i].cells[i+1]
      const box=cell.getBoundingClientRect(), frame=scroll.getBoundingClientRect()
      scroll.scrollBy(box.left-frame.left-(scroll.clientWidth+corner.offsetWidth-box.width)/2,
        box.top-frame.top-(scroll.clientHeight+head.offsetHeight-box.height)/2)
    }
    if (old) scroll.scrollTo(left,top)
    if (prior!==undefined && prior!==selected) jump(selected)
  }
})()
