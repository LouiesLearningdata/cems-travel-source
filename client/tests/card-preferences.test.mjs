import test from 'node:test'
import assert from 'node:assert/strict'
import { readCardPreferences, saveCardPreference, cardPreferenceKey, validCardCover, prepareCardPhoto } from '../src/travel/cardPreferences.ts'

function storage() { const data=new Map();return {data,getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)} }
const cover={url:'https://upload.wikimedia.org/wikipedia/commons/a/ab/Naples.jpg',title:'Naples',page:'https://en.wikipedia.org/wiki/Naples'}

test('card display preferences persist by account and source without modifying the original state',()=>{
  const disk=storage(),original={};let next=saveCardPreference(disk,'first',original,'proposal:20',{hidden:true});next=saveCardPreference(disk,'first',next,'workspace:20',{cover})
  assert.deepEqual(original,{});assert.deepEqual(readCardPreferences(disk,'first').items,next);assert.deepEqual(readCardPreferences(disk,'second').items,{})
  assert.equal(next['proposal:20'].hidden,true);assert.equal(next['workspace:20'].cover.title,'Naples')
  next=saveCardPreference(disk,'first',next,'proposal:20',{hidden:false});assert.ok(!next['proposal:20']);assert.equal(next['workspace:20'].cover.title,'Naples')
})

test('restoring automatic cover preserves a removed card, and restoring the card preserves its chosen cover',()=>{
  const disk=storage();let next=saveCardPreference(disk,'me',{},'proposal:3',{hidden:true,cover});next=saveCardPreference(disk,'me',next,'proposal:3',{cover:null});assert.deepEqual(next['proposal:3'],{hidden:true})
  next=saveCardPreference(disk,'me',next,'proposal:3',{cover});next=saveCardPreference(disk,'me',next,'proposal:3',{hidden:false});assert.deepEqual(next['proposal:3'],{cover})
})

test('storage failure never publishes a half-saved removal or cover',()=>{
  const current={'proposal:3':{cover}},disk={getItem(){return null},setItem(){throw Error('Quota exceeded')}}
  assert.throws(()=>saveCardPreference(disk,'me',current,'proposal:3',{hidden:true}));assert.deepEqual(current,{'proposal:3':{cover}})
  const read=readCardPreferences({getItem(){throw Error('Blocked')}},'me');assert.ok(read.error);assert.deepEqual(read.items,{})
})

test('stored covers reject unsafe URLs, scriptable uploads and unrelated source links',()=>{
  assert.ok(validCardCover(cover));assert.ok(validCardCover({url:'data:image/jpeg;base64,AAAA',page:'',title:'My photo'}))
  for(const url of ['javascript:alert(1)','data:image/svg+xml;base64,AAAA','https://upload.wikimedia.org.attacker.test/a.jpg','https://example.com/a.jpg'])assert.equal(validCardCover({...cover,url}),false)
  assert.equal(validCardCover({...cover,page:'https://example.com/'}),false)
  assert.equal(validCardCover({url:'data:image/jpeg;base64,'+'A'.repeat(700001),page:'',title:'Big'}),false)
  const disk=storage();disk.data.set(cardPreferenceKey('me'),JSON.stringify({'proposal:1':{hidden:true},'workspace:1':{cover:{...cover,url:'javascript:bad'}},'__proto__':{hidden:true}}));assert.deepEqual(readCardPreferences(disk,'me').items,{'proposal:1':{hidden:true}})
})

test('personal uploads are resized and prepared locally, with temporary image URLs released',async()=>{
  const oldImage=globalThis.Image,oldDocument=globalThis.document,oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;let revoked='',drawn=false
  const canvas={width:0,height:0,getContext:()=>({fillRect(){},drawImage(){drawn=true}}),toDataURL:()=> 'data:image/jpeg;base64,AAAA'}
  globalThis.Image=class{naturalWidth=2400;naturalHeight=1600;async decode(){}}
  globalThis.document={createElement:name=>{assert.equal(name,'canvas');return canvas}};URL.createObjectURL=()=> 'blob:photo';URL.revokeObjectURL=url=>revoked=url
  try {const result=await prepareCardPhoto({type:'image/jpeg',size:1_000_000,name:'My trip.jpg'});assert.deepEqual([canvas.width,canvas.height],[1200,800]);assert.ok(drawn);assert.equal(revoked,'blob:photo');assert.ok(validCardCover(result));assert.equal(result.page,'');await assert.rejects(prepareCardPhoto({type:'image/svg+xml',size:100}));await assert.rejects(prepareCardPhoto({type:'image/jpeg',size:11*1024*1024}))}
  finally{globalThis.Image=oldImage;globalThis.document=oldDocument;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke}
})
