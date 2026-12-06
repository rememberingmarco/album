import test from 'node:test';import assert from 'node:assert/strict';import {normalizeVisualResult,indexingEnabled,eligibleImage} from '../src/memory-index.js';import {discoverCategories,matchesMemory} from '../public/family-search.js';
test('private AI is fail-closed until all approval gates and binding are present',()=>{const env={AI:{run(){throw Error('No provider should be called');}},MEMORY_AI_ENABLED:'true',MEMORY_AI_LICENSE_ACCEPTED:'true',MEMORY_AI_PRIVACY_VERIFIED:'true',MEMORY_AI_BUDGET_VERIFIED:'true'};assert.equal(indexingEnabled(env),true);for(const key of Object.keys(env)){const copy={...env};delete copy[key];assert.equal(indexingEnabled(copy),false);}assert.equal(indexingEnabled({}),false);});
test('visual result is bounded, ignores extra fields and never changes dates',()=>{assert.deepEqual(normalizeVisualResult({description:' People at a beach ',tags:['beach','beach','outdoors'],date:'2001',people:['name']}),{description:'People at a beach',tags:['beach','outdoors']});assert.throws(()=>normalizeVisualResult({}));});
test('search and Discover can consume synthetic visual results',()=>{const file={mime:'image/jpeg',context:{},visual:normalizeVisualResult({description:'People at a beach',tags:['beach','outdoors']})};assert.ok(discoverCategories(file).includes('outdoors'));assert.ok(matchesMemory('beach',[file.visual.description,...file.visual.tags]));});
test('only bounded supported completed images are eligible',()=>{const f={mime:'image/jpeg',size:100,state:'complete',trashed:0};assert.ok(eligibleImage(f));assert.equal(eligibleImage({...f,trashed:1}),false);assert.equal(eligibleImage({...f,size:100000000}),false);assert.equal(eligibleImage({...f,mime:'image/heic'}),false);});

test('vision adapter calls only approved model and ignores extra model fields',async()=>{
 const {describeImage,VISION_MODEL}=await import('../src/memory-index.js');
 let calls=0;
 const env={AI:{async run(model,input){calls++;assert.equal(model,VISION_MODEL);assert.deepEqual(input.image,[1,2,3]);return {response:JSON.stringify({description:'Beach',tags:['outdoors'],date:'1990'})};}},MEMORY_AI_ENABLED:'true',MEMORY_AI_LICENSE_ACCEPTED:'true',MEMORY_AI_PRIVACY_VERIFIED:'true',MEMORY_AI_BUDGET_VERIFIED:'true'};
 assert.deepEqual(await describeImage(env,new Uint8Array([1,2,3])),{description:'Beach',tags:['outdoors']});
 await assert.rejects(describeImage({...env,MEMORY_AI_ENABLED:'false'},new Uint8Array([1,2,3])),/disabled/);assert.equal(calls,1);
});
