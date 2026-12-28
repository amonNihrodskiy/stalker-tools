// Only edit recognised flat data tables and the stalker-kill dispatch.
const FactionFiles=(()=>{
  const paths={
    death:'scripts/death_manager.script',
    loot:'config/misc/death_items_by_communities.ltx',
    spawn:'scripts/se_respawn.script',
    kills:'scripts/xr_statistic.script'
  }
  const defaults={spawn:[20,20,20,6],kills:[1,2,3,4]}
  const nl=s=>s.includes('\r\n')?'\r\n':'\n'
  const mask=s=>s.replace(/--\[(=*)\[[\s\S]*?\]\1\]|--[^\r\n]*/g,m=>m.replace(/[^\r\n]/g,' '))
  function table(text,type) {
    const candidates=[...mask(text).matchAll(/\b(\w+)\s*=\s*\{([^{}]*)\}/g)]
    const matches=candidates.filter(([,key,body])=>type==='death'?key==='community_list':
      type==='spawn'?key==='simMaxCount'||/\b\w+_regular\s*=/.test(body):
      key==='killCountProps'||/\b\w+_experienced\s*=/.test(body))
    const preferred=matches.find(m=>m[1]===(type==='spawn'?'simMaxCount':'killCountProps'))
    const m=preferred || (matches.length===1 && matches[0])
    if (!m) throw Error('Не найдена таблица в '+paths[type])
    return {body:m[2],at:m.index+m[0].indexOf('{')+1}
  }
  function rankInfo(text,type,id) {
    const {body,at}=table(text,type)
    const kills=type==='kills'
    let base=id
    if (kills) {
      const lua=mask(text)
      const route=[...lua.matchAll(/\b(?:else)?if\s+npc:character_community\(\)\s*==\s*["']([\w]+)["']\s*then\s+community\s*=\s*["']([\w]+)["']/g)].find(m=>m[1]===id)
      if (route) base=route[2]
      else if (id==='stalker' && /local\s+community\s*=\s*["']neutral["']/.test(lua)) base='neutral'
      const long=/\b\w+_stalker_novice\s*=/.test(body)
      if (!body.includes(base+'_novice') && (long || /community\s*\.\.\s*["']_stalker_/.test(lua))) base+='_stalker'
    }
    const keys=['novice',kills?'experienced':'regular','veteran','master'].map(r=>base+'_'+r)
    const slots=keys.map(key=>{
      const matches=[...body.matchAll(new RegExp('\\b'+key+'\\s*=\\s*','g'))]
      if (!matches.length) return null
      const start=matches[0].index+matches[0][0].length
      const raw=body.slice(start).match(/^-?\d+(?=\s*[,;]|\s*$)/)?.[0]
      if (!raw || matches.length>1) throw Error('Проверьте '+key+' в '+paths[type])
      return {start:at+start,end:at+start+raw.length,value:Number(raw)}
    })
    return {keys,slots,at,base}
  }
  function ranks(text,type,id,values) {
    const {keys,slots,at,base}=rankInfo(text,type,id)
    const missing=[]
    const patches=[]
    keys.forEach((key,i)=>{
      const n=values[i],slot=slots[i]
      if (!Number.isSafeInteger(n)) throw Error('Проверьте число для '+key)
      if (!slot) missing.push(key+' = '+n)
      else if (slot.value!==n) patches.push({...slot,n})
    })
    for (const p of patches.sort((a,b)=>b.start-a.start)) text=text.slice(0,p.start)+p.n+text.slice(p.end)
    if (missing.length) text=text.slice(0,at)+nl(text)+'\t'+missing.join(', ')+','+text.slice(at)
    if (type!=='kills'||(id==='stalker' && base==='neutral')) return text
    const code=mask(text)
    const branches=[...code.matchAll(/^([ \t]*)(?:else)?if\s+npc:character_community\(\)\s*==\s*["'](\w+)["']\s*then\s+community\s*=/gm)]
    if (branches.some(m=>m[2]===id)) return text
    const first=branches.find(m=>m[0].trimStart().startsWith('if'))
    if (!first) throw Error('В xr_statistic.script не найдена проверка группировки убитого персонажа.')
    const pad=first[1],line=nl(text)
    return text.slice(0,first.index)+pad+'if npc:character_community() == "'+id+'" then'+line+
      pad+'\tcommunity = "'+id+'"'+line+pad+'else'+text.slice(first.index+pad.length)
  }
  function lootSections(text) {
    const sections=new Map()
    let current
    for (const [index,line] of text.split(/\r?\n/).entries()) {
      const header=line.match(/^\s*\[([^\]]+)\]\s*(?::\s*([^;]*))?/)
      if (header) {
        current={index,parent:header[2]?.trim()||'',items:new Map()}
        sections.set(header[1].trim(),current)
      } else if (current) {
        const m=line.match(/^\s*([\w.-]+)\s*=\s*([\d.]+)\s*(?:;.*)?$/)
        if (m) current.items.set(m[1],{index,value:Number(m[2])})
      }
    }
    return sections
  }
  function loot(text,id,items) {
    const sections=lootSections(text), section=sections.get(id)
    const lines=text.split(/\r?\n/),extra=[]
    for (const [key,n] of items) {
      if (!/^[\w.-]+$/.test(key)||!Number.isFinite(n)||n<0||n>1) throw Error('Проверьте шанс выпадения '+key)
      const old=section?.items.get(key)
      if (!old) extra.push(key+' = '+n)
      else if (old.value!==n) lines[old.index]=lines[old.index].replace(/(=\s*)[\d.]+/,(_,prefix)=>prefix+n)
    }
    if (!section) lines.push('','['+id+']'+(sections.has('stalker')?' : stalker':''),...extra,'')
    else lines.splice(section.index+1,0,...extra)
    return lines.join(nl(text))
  }
  function inspect(files,id) {
    const info={errors:[],sections:new Map()}
    for (const [type,path] of Object.entries(paths)) {
      const text=files[type]
      if (text==null) {info.errors.push('Нет файла '+path);continue}
      try {
        if (type==='loot') {
          info.sections=lootSections(text)
          info.loot=info.sections.get(id)
        } else if (type==='death') {
          info.death=[...table(text,type).body.matchAll(/["'](\w+)["']/g)].some(m=>m[1]===id)
        } else {
          const {slots}=rankInfo(text,type,id)
          info[type]={exists:slots.some(Boolean),values:slots.map((s,i)=>s?.value??defaults[type][i])}
        }
      } catch(e) { info.errors.push(e.message) }
    }
    return info
  }
  function apply(files,id,changes) {
    if (!/^\w+$/.test(id)) throw Error('Проверьте код группировки.')
    const result={...files}
    if (changes.death) {
      const {body,at}=table(files.death,'death')
      if (![...body.matchAll(/["'](\w+)["']/g)].some(m=>m[1]===id))
        result.death=files.death.slice(0,at)+nl(files.death)+'\t"'+id+'",'+files.death.slice(at)
    }
    if (changes.loot) result.loot=loot(files.loot,id,changes.loot)
    for (const type of ['spawn','kills']) if (changes[type]) result[type]=ranks(files[type],type,id,changes[type])
    return result
  }
  function removeBranch(text,id) {
    const code=mask(text)
    const test=new RegExp('^(\\s*)(if|elseif)\\s+npc:character_community\\(\\)\\s*==\\s*["\']'+id+'["\']\\s*then\\b','gm')
    const matches=[...code.matchAll(test)]
    if (!matches.length) return text
    const m=matches[0],start=m.index+m[1].length
    const tail=code.slice(m.index+m[0].length)
    const body=tail.match(/^\s*community\s*=\s*["']\w+["']\s*(elseif|else|end)\b/)
    if (!body || matches.length!==1 || (m[2]==='if' && body[1]==='else'))
      throw Error('Нестандартная проверка группировки в xr_statistic.script. Удаление отменено.')
    let end=m.index+m[0].length+body[0].length
    if (m[2]==='elseif') end-=body[1].length
    else if (body[1]==='elseif') end-=2 // promote the next elseif to if
    return text.slice(0,start)+text.slice(end)
  }
  function remove(files,id) {
    if (!/^\w+$/.test(id)) throw Error('Проверьте код группировки.')
    const out={...files}
    if (files.loot) {
      const sections=lootSections(files.loot)
      for (const [key,s] of sections)
        if (s.parent.split(/\s*,\s*/).includes(id)) throw Error('Группировка «'+key+'» наследует добычу «'+id+'». Сначала смените базовый набор в '+paths.loot+'.')
      const section=sections.get(id)
      if (section) {
        const lines=files.loot.split(/\r?\n/)
        let end=section.index+1
        while (end<lines.length && !/^\s*\[/.test(lines[end])) end++
        lines.splice(section.index,end-section.index)
        out.loot=lines.join(nl(files.loot))
      }
    }
    for (const type of ['death','spawn','kills']) {
      const text=files[type]
      if (!text) continue
      const {body,at}=table(text,type)
      const entry=type==='death'?'["\']'+id+'["\']':
        '\\b'+id+(type==='kills'?'(?:_stalker)?':'')+'_(?:novice|regular|experienced|veteran|master)\\s*=\\s*-?\\d+'
      const pattern=new RegExp(entry+'[ \\t]*(?:[,;]|(?=\\s*$))','g')
      let updated=text
      for (const match of [...body.matchAll(pattern)].reverse()) {
        const start=at+match.index
        updated=updated.slice(0,start)+updated.slice(start+match[0].length)
      }
      if (type==='kills') updated=removeBranch(updated,id)
      out[type]=updated
    }
    return out
  }
  return {paths,inspect,apply,remove}
})()
if (typeof module!=='undefined') module.exports=FactionFiles
