import test from 'node:test';import assert from 'node:assert/strict';import {manifestBatches,supportedFile,albumPath} from '../public/family-import.js';
test('large selections are internally batched without truncation',()=>{const files=Array.from({length:103},(_,i)=>i);const batches=manifestBatches(files,20);assert.deepEqual(batches.flat(),files);assert.equal(batches.length,6);});
test('folder import ignores unsupported and empty files',()=>{assert.ok(supportedFile({name:'photo.HEIC',size:5,type:''}));assert.ok(supportedFile({name:'movie.mov',size:5,type:'video/quicktime'}));assert.equal(supportedFile({name:'.DS_Store',size:5,type:''}),false);assert.equal(supportedFile({name:'empty.jpg',size:0,type:'image/jpeg'}),false);});

test('folder paths preserve nested album names',()=>{assert.deepEqual(albumPath({webkitRelativePath:'Family/2015/photo.jpg'}),['Family','2015']);assert.deepEqual(albumPath({name:'photo.jpg'}),[]);});
