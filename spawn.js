const levels='l01_escape l02_garbage l03_agroprom l03u_agr_underground l04_darkvalley l04u_labx18 l05_bar l06_rostok l08_yantar l08u_brainlab l07_military l10_radar l11_pripyat l12_stancia l12u_sarcofag l12u_control_monolith l12_stancia_2 l10u_bunker'.replace('l07_military_PLACEHOLDER','l08_yantar').split(' ')
const graph=[0,252,416,703,811,1109,1168,1308,1438,1529,1545,1862,2117,2273,2402,2467,2517,2661]
const starts=[0,887,1393,1863,2114,2798,3318,3714,4160,4565,4813,5736,6467,7071,7472,7766,7892,8349]
const prefixes='esc gar agr kat val dar bar ros yan x16 mil rad pri aes sar mon aes2 bun'.split(' ')
function check(ok,msg='Повреждённый файл или неподдерживаемая версия ТЧ'){if(!ok)throw Error(msg)}
function parse(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
 const u=i=>view.getUint32(i,true), short=i=>view.getUint16(i,true)
 function chunks([i,end]){
  const out=new Map()
  while(i<end){
   check(i+8<=end)
   const id=u(i),next=i+8+u(i+4)
   check(next<=end&&!out.has(id))
   out.set(id,[i+8,next]);i=next
  }
  return out
 }
 const root=chunks([0,bytes.length])
 check(root.has(0)&&u(root.get(0)[0])===8)
 function records(c){
  const r=chunks(c.get(1));check(r.size===u(c.get(0)[0]));return r
 }
 const objects=records(chunks(root.get(1))),paths=records(chunks(root.get(3)))
 const decoder=new TextDecoder('windows-1251')
 function str(i,end){
  let j=i;while(j<end&&bytes[j])j++
  check(j<end);return [decoder.decode(bytes.subarray(i,j)).replace(/[\r\n]/g,' '),j+1]
 }
 const groups=new Map()
 function add(type,level,id,title){
  const file=type+'_'+(level||'unknown')+'.ltx'
  if(!groups.has(file))groups.set(file,[])
  const row={header:'['+id+']',title,fields:new Map()}
  groups.get(file).push(row)
  return (key,pos,integer=false)=>{
   const val=integer?[u(pos)]:[0,4,8].map(d=>view.getFloat32(pos+d,true))
   check(val.every(Number.isFinite))
   row.fields.set(key,{pos,integer,value:val.join(', ')})
  }
 }
 // Stock SoC objects are stored in contiguous level blocks.
 const stock=objects.size===8660&&paths.size===4302&&bytes.slice(12,28).join()==='154,128,200,50,145,115,143,66,179,59,53,144,60,234,213,68'
 for(const [id,c] of objects){
  const rec=chunks(c),[p,end]=chunks(rec.get(1)).get(0)
  check(short(p+2)===1&&p+2+short(p)===end)
  const [cls,j]=str(p+4,end),[name,k]=str(j,end),pos=k+2
  check(pos+36<=end&&short(pos+34)===118)
  const level=stock?levels[starts.findLastIndex(v=>id>=v)]:undefined
  const field=add('alife',level,id,cls+' / '+name)
  field('position',pos);field('direction',pos+12)
 }
 for(const [id,c] of paths){
  const rec=chunks(c),[name]=str(...rec.get(0)),points=[]
  let level
  for(const [n,chunk] of records(chunks(rec.get(1)))){
   const [p,end]=chunks(chunk).get(1),[label,pos]=str(p,end)
   check(pos+22===end)
   const g=short(pos+20)
   if(stock&&u(pos+16)!==0xffffffff&&g<2800)level??=levels[graph.findLastIndex(v=>g>=v)]
   points.push({n,label,pos})
  }
  const guess=!level&&stock&&levels[prefixes.findLastIndex(v=>name.startsWith(v))]
  const field=add('way',level||guess,id,name+(guess?' (по имени)':''))
  for(const {n,label,pos} of points){
   field('p'+n+'_position',pos);field('p'+n+'_flags',pos+12,true)
   groups.get('way_'+(level||guess||'unknown')+'.ltx').at(-1).title+=' | p'+n+' '+label
  }
 }
 return {groups,objects:objects.size,paths:paths.size,stock}
}
function unpack(bytes){
 const data=parse(bytes),files={'source.bin':bytes}
 for(const [file,rows] of data.groups){
  files[file]=fflate.strToU8(rows.map(r=>'; '+r.title+'\n'+r.header+'\n'+Array.from(r.fields,([k,f])=>k+' = '+f.value).join('\n')).join('\n\n')+'\n')
 }
 return {...data,zip:fflate.zipSync(files,{level:3})}
}
function pack(zip){
 let total=0
 const files=fflate.unzipSync(zip,{filter:f=>{
  total+=f.originalSize
  check(total<=64000000&&/^(source\.bin|(way|alife)_\w+\.ltx)$/.test(f.name),'Проверьте содержимое ZIP');return true
 }})
 const bytes=files['source.bin'];check(bytes,'Нет source.bin')
 const data=parse(bytes),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
 check(Object.keys(files).length===data.groups.size+1,'Изменился состав файлов')
 let edits=0
 for(const [file,rows] of data.groups){
  check(files[file],'Нет '+file)
  const lines=fflate.strFromU8(files[file]).split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith(';'))
  let i=0
  for(const r of rows){
   const msg=file+' '+r.header
   check(lines[i++]===r.header,msg+' — проверьте секцию')
   for(const [key,f] of r.fields){
    const [k,v,...rest]=(lines[i++]||'').split('=').map(s=>s.trim())
    const err=msg+' — проверьте '+key
    check(k===key&&v&&!rest.length,err)
    if(v===f.value)continue
    const values=v.split(',').map(s=>s.trim())
    check(values.length===(f.integer?1:3),err)
    values.forEach((s,j)=>{
     check(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)&&Number.isFinite(Math.fround(+s)),err)
     if(f.integer){
      check(Number.isInteger(+s)&&+s>=0&&+s<=4294967295,err)
      view.setUint32(f.pos,+s,true)
     }else view.setFloat32(f.pos+j*4,+s,true)
    })
    edits++
   }
  }
  check(i===lines.length,file+' — лишние строки')
 }
 return {...data,bytes,edits}
}
