import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_PART_SIZE,uploadSizing} from '../src/upload-sizing.js';

test('large originals use at most 10,000 parts and existing sessions retain their part size',()=>{
  assert.deepEqual(uploadSizing(1),{partSize:DEFAULT_PART_SIZE,parts:1});
  for(const bytes of [8_388_609,80_000_000_000])assert.equal(uploadSizing(bytes).partSize,DEFAULT_PART_SIZE);
  for(const bytes of [90_000_000_000,170_000_000_000,250_000_000_000]){
    const sizing=uploadSizing(bytes);
    assert.ok(sizing.partSize>DEFAULT_PART_SIZE);
    assert.ok(sizing.parts<=10000);
    assert.ok((sizing.parts-1)*sizing.partSize<bytes);
    assert.ok(sizing.parts*sizing.partSize>=bytes);
  }
});
