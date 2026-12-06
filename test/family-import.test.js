import test from 'node:test';import assert from 'node:assert/strict';import {manifestBatches,supportedFile,albumPath,droppedFiles,fileIdentity,matchSelection,withImportLock} from '../public/family-import.js';
test('large selections are internally batched without truncation',()=>{const files=Array.from({length:103},(_,i)=>i);const batches=manifestBatches(files,20);assert.deepEqual(batches.flat(),files);assert.equal(batches.length,6);});
test('folder import ignores unsupported and empty files',()=>{assert.ok(supportedFile({name:'photo.HEIC',size:5,type:''}));assert.ok(supportedFile({name:'movie.mov',size:5,type:'video/quicktime'}));assert.equal(supportedFile({name:'.DS_Store',size:5,type:''}),false);assert.equal(supportedFile({name:'empty.jpg',size:0,type:'image/jpeg'}),false);});

test('folder paths preserve nested album names',()=>{assert.deepEqual(albumPath({webkitRelativePath:'Family/2015/photo.jpg'}),['Family','2015']);assert.deepEqual(albumPath({name:'photo.jpg'}),[]);});

test('recursive directory drop reads all pages and retains folders',async()=>{
 const file=(name)=>({name,size:1,type:'image/jpeg'});
 const entry=(f)=>({isFile:true,file(ok){ok(f);}});
 const dir=(name,pages)=>({name,isDirectory:true,createReader(){let i=0;return {readEntries(ok){ok(pages[i++]||[]);}};}});
 const first=file('first.jpg'),second=file('second.jpg'),third=file('third.jpg'),loose=file('loose.jpg');
 const root=dir('Family',[[entry(first),dir('2015',[[entry(second)]])],[entry(third)]]);
 const files=await droppedFiles({items:[{kind:'file',webkitGetAsEntry:()=>root},{kind:'file',webkitGetAsEntry:()=>entry(loose)}]});
 assert.deepEqual(files,[first,second,third,loose]);assert.deepEqual(files.map(albumPath),[['Family'],['Family','2015'],['Family'],[]]);
});
test('drop fallback supports ordinary files without entry API',async()=>{const files=[{name:'a.jpg'}];assert.deepEqual(await droppedFiles({items:[],files}),files);});
test('unreadable folders fail rather than silently importing partial contents',async()=>{const broken={name:'Broken',isDirectory:true,createReader(){return {readEntries(ok,fail){fail(Error('denied'));}};}};await assert.rejects(droppedFiles({items:[{kind:'file',webkitGetAsEntry:()=>broken}]}),/denied/);});

test('reselected files are restored to the saved manifest order without accepting a changed file',()=>{const a={name:'a.jpg',size:3,lastModified:5},b={name:'b.jpg',size:4,lastModified:6};const ids=[fileIdentity(a),fileIdentity(b)];assert.deepEqual(matchSelection(ids,[b,a]),[a,b]);assert.equal(matchSelection(ids,[{...a,lastModified:7},b]),null);assert.equal(matchSelection(ids,[a]),null);});

test('browser import lock excludes competing tabs and allows continuation when released',async()=>{let active=false;const locks={async request(name,options,fn){assert.equal(options.ifAvailable,true);if(active)return fn(null);active=true;try{return await fn({name});}finally{active=false;}}};let release;const first=withImportLock(locks,()=>new Promise(r=>{release=r;}),()=>assert.fail());assert.equal(await withImportLock(locks,()=>assert.fail(),()=> 'busy'),'busy');release('finished');assert.equal(await first,'finished');assert.equal(await withImportLock(locks,()=> 'resumed',()=>assert.fail()),'resumed');});
test('older browsers retain import functionality without Web Locks',async()=>{assert.equal(await withImportLock(undefined,()=>42,()=>assert.fail()),42);});
