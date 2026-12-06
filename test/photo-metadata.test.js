import test from 'node:test';
import assert from 'node:assert/strict';
import {originalPhotoEvidence,quickTimeCaptureEvidence} from '../src/photo-metadata.js';

// Synthetic 16 × 16 images with the same EXIF DateTimeOriginal tag.
const fixtures={'png': 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAQGVYSWZNTQAqAAAACAABh2kABAAAAAEAAAAaAAAAAAABkAMAAgAAABQAAAAsAAAAADIwMDQ6MDI6MjkgMTQ6MDM6MDAAy7NXvwAAABlJREFUeJxj/P//PwMpgIkk1aMaRjUMKQ0AVW0DHT1SIUMAAAAASUVORK5CYII=', 'heic': 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAb1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAADRpbG9jAAAAAERAAAIAAQAAAAAB4QABAAAAAAAAACsAAgAAAAACDAABAAAAAAAAAEoAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAAAAABAABodmMxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAAA5waXRtAAAAAAABAAAA/GlwcnAAAADcaXBjbwAAAHVodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQApQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbqrprm4CGgwIAAAAyAAAADAIRiAAEABkQBwXPBiQAAABNjb2xybmNseAABAA0ABoAAAAAUaXNwZQAAAAAAAABAAAAAQAAAAChjbGFwAAAAEAAAAAEAAAAQAAAAAf///9AAAAAC////0AAAAAIAAAAQcGl4aQAAAAADCAgIAAAAGGlwbWEAAAAAAAAAAQABBYECAwWEAAAAGmlyZWYAAAAAAAAADmNkc2MAAgABAAEAAAB9bWRhdAAAACcoAa8TITGW+E5Qp5b9YwLNDJVMWrlPpXPdClCTcn64/vKHk8ViguAAAAAGRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAAZADAAIAAAAUAAAALAAAAAAyMDA0OjAyOjI5IDE0OjAzOjAwAA=='};
test('read original EXIF tags from HEIC and PNG without using file timestamps',async()=>{
  for(const [format,text] of Object.entries(fixtures)){
    assert.equal(await originalPhotoEvidence(Buffer.from(text,'base64'),'image/'+format),'2004-02-29');
    assert.equal(await originalPhotoEvidence(Buffer.from(text,'base64').subarray(0,32),'image/'+format),'');
  }
});
test('keep the date in QuickTime tag local time and reject ambiguous or invalid strings',()=>{
  assert.equal(quickTimeCaptureEvidence('2018-12-31T23:44:00-08:00'),'2018-12-31');
  assert.equal(quickTimeCaptureEvidence('2018-12-31 23:44:00'),'');
  assert.equal(quickTimeCaptureEvidence('2018-02-29T23:44:00Z'),'');
});
