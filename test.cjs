const fs=require('node:fs'),fflate=require('./fflate.js'),assert=require('node:assert')
const {pack,unpack}=Function('fflate',fs.readFileSync('spawn.js','utf8')+';return {pack,unpack}')(fflate)
const src=new Uint8Array(fs.readFileSync(process.argv[2]))
const data=unpack(src)
console.log(data.objects,data.paths,data.stock,data.groups.size)
assert.deepStrictEqual(pack(data.zip).bytes,src)
const files=fflate.unzipSync(data.zip)
for(const type of ['way','alife']){
 const key=Object.keys(files).find(k=>k.startsWith(type))
 files[key]=fflate.strToU8(fflate.strFromU8(files[key]).replace(/position = .*/, 'position = 12, 34, 56'))
}
const changed=pack(fflate.zipSync(files))
assert.equal(changed.edits,2)
const again=fflate.unzipSync(unpack(changed.bytes).zip)
for(const key of Object.keys(files))if(key.endsWith('.ltx'))assert.deepStrictEqual(files[key],again[key])
delete files[Object.keys(files).find(k=>k.endsWith('.ltx'))]
assert.throws(()=>pack(fflate.zipSync(files)))
