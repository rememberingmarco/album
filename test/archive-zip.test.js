import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {zipStream,textEntry,safeSegment} from '../src/zip.js';
test('streamed archive can be opened and original bytes recovered',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'marco-zip-'));
  try{
    const original=Uint8Array.from([0,1,2,3,255,128,0]);
    const entries=[textEntry('folder/story.txt','Recuerdo de Marco ♡'),{name:'folder/originals/file.jpg',size:original.length,open:async()=>new Response(original).body}];
    const file=join(dir,'archive.zip');
    writeFileSync(file,Buffer.from(await new Response(zipStream(entries)).arrayBuffer()));
    execFileSync('unzip',['-t',file]);
    assert.deepEqual(execFileSync('unzip',['-p',file,'folder/originals/file.jpg']),Buffer.from(original));
    assert.equal(execFileSync('unzip',['-p',file,'folder/story.txt']).toString(),'Recuerdo de Marco ♡');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('archive rejects truncated media and sanitizes names',async()=>{
  assert.equal(safeSegment('../file.jpg'),'__file.jpg');
  await assert.rejects(new Response(zipStream([{name:'file',size:4,open:async()=>new Response('x').body}])).arrayBuffer(),/size mismatch/);
});
