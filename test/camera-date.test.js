import test from 'node:test';import assert from 'node:assert/strict';import {cameraDate,resolveCaptureDate} from '../src/camera-date.js';
function jpeg(value,tag=0x9003,le=true){
 const bytes=new Uint8Array(80),v=new DataView(bytes.buffer);v.setUint16(0,0xffd8);v.setUint16(2,0xffe1);v.setUint16(4,74);bytes.set([69,120,105,102,0,0],6);
 const b=12;v.setUint16(b,le?0x4949:0x4d4d);v.setUint16(b+2,42,le);v.setUint32(b+4,8,le);v.setUint16(b+8,1,le);v.setUint16(b+10,0x8769,le);v.setUint16(b+12,4,le);v.setUint32(b+14,1,le);v.setUint32(b+18,26,le);
 v.setUint16(b+26,1,le);v.setUint16(b+28,tag,le);v.setUint16(b+30,2,le);v.setUint32(b+32,20,le);v.setUint32(b+36,44,le);bytes.set(new TextEncoder().encode(value+'\0'),b+44);return bytes;
}
test('EXIF original date only, endian support and malformed data abstention',()=>{
 assert.equal(cameraDate(jpeg('2004:02:29 14:03:00')),'2004-02-29');
 assert.equal(cameraDate(jpeg('2004:02:29 14:03:00',0x9003,false)),'2004-02-29');
 assert.equal(cameraDate(jpeg('2003:02:29 14:03:00')),'');
 assert.equal(cameraDate(jpeg('2004:02:29 14:03:00',0x9004)),'');
 assert.equal(cameraDate(jpeg('2004:02:29 14:03:00').slice(0,40)),'');
});
test('family override including deliberate clearing wins, then contributor, then camera',()=>{
 assert.deepEqual(resolveCaptureDate('', '2005','2004-01-01'),{value:'',source:'cleared'});
 assert.equal(resolveCaptureDate('2006','2005','2004-01-01').source,'family');
 assert.equal(resolveCaptureDate(null,'2005','2004-01-01').source,'contributor');
 assert.equal(resolveCaptureDate(null,'','2004-01-01').source,'camera_exif');
 assert.equal(resolveCaptureDate(null,'','').source,'unknown');
});
