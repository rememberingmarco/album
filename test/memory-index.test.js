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

test('production never inherits the temporary test cap',async()=>{
 const {productionBudget,productionIndexingEnabled,SYNTHETIC_TEST_CALL_LIMIT}=await import('../src/memory-index.js');
 const env={AI:{run(){}},MEMORY_AI_ENABLED:'true',MEMORY_AI_LICENSE_ACCEPTED:'true',MEMORY_AI_PRIVACY_VERIFIED:'true',MEMORY_AI_BUDGET_VERIFIED:'true',MEMORY_AI_ACCEPTANCE_PASSED:'true'};
 assert.equal(SYNTHETIC_TEST_CALL_LIMIT,20);
 assert.equal(productionBudget(env),null);
 assert.equal(productionIndexingEnabled(env),false);
 const accepted={...env,MEMORY_AI_DAILY_NEURONS:'125'};
 assert.equal(productionBudget(accepted),125);assert.equal(productionIndexingEnabled(accepted),true);
 for(const value of ['0','-1','NaN','20.5','Infinity',''])assert.equal(productionBudget({...accepted,MEMORY_AI_DAILY_NEURONS:value}),null);
 assert.equal(productionIndexingEnabled({...accepted,MEMORY_AI_ACCEPTANCE_PASSED:'false'}),false);
 assert.equal(productionIndexingEnabled({...accepted,MEMORY_AI_BUDGET_VERIFIED:'false'}),false);
});

test('actual provider neuron receipts are captured even if generated JSON is invalid',async()=>{
 const {describeImage,reportedNeurons}=await import('../src/memory-index.js');
 const env={AI:{async run(){return {response:'',usage:{neurons:8.071761889125}};}},MEMORY_AI_ENABLED:'true',MEMORY_AI_LICENSE_ACCEPTED:'true',MEMORY_AI_PRIVACY_VERIFIED:'true',MEMORY_AI_BUDGET_VERIFIED:'true'};
 let receipt;
 await assert.rejects(describeImage(env,new Uint8Array([1]),async n=>{receipt=n;}));
 assert.equal(receipt,8.071761889125);
 assert.equal(reportedNeurons({}),null);
 assert.equal(reportedNeurons({usage:{neurons:-1}}),null);
});

test('vision parser accepts structured and fenced provider output without retaining extraneous fields',async()=>{
 const {parseVisualResponse}=await import('../src/memory-index.js');
 const expected={description:'Beach',tags:['water']};
 const raw={...expected,date:'1990',people:['name']};
 assert.deepEqual(parseVisualResponse(raw),expected);
 assert.deepEqual(parseVisualResponse('Here is the JSON:\n```json\n'+JSON.stringify(raw)+'\n```'),expected);
 assert.deepEqual(parseVisualResponse(JSON.stringify(raw)),expected);
 assert.throws(()=>parseVisualResponse('not valid'));
});

test('plain captions are usable without JSON and structured legacy responses remain compatible',async()=>{
 const {parseCaption}=await import('../src/memory-index.js');
 assert.deepEqual(parseCaption('A bicycle beside a tree.'),{description:'A bicycle beside a tree.',tags:['bicycle']});
 assert.deepEqual(parseCaption({description:'Beach',tags:['water']}),{description:'Beach',tags:['water']});
 assert.deepEqual(parseCaption('CAPTION: People on a beach.\nTAGS: beach | sand | water'),{description:'People on a beach.',tags:['beach','sand','water']});
 assert.throws(()=>parseCaption(''));
});

test('date suggestion accepts only supported approximate years and abstains otherwise',async()=>{
 const {parseDateSuggestion}=await import('../src/memory-index.js');
 assert.deepEqual(parseDateSuggestion('ESTIMATE: 2005-2010\nEVIDENCE: Visible dated event signage, approximate.'),{estimate:'2005-2010',evidence:'Visible dated event signage, approximate.'});
 for(const raw of ['ESTIMATE: unknown','ESTIMATE: 9999\nEVIDENCE: guess','ESTIMATE: 2010-2005\nEVIDENCE: guess','ESTIMATE: 2005','ESTIMATE: 2005-01-01\nEVIDENCE: guess'])assert.equal(parseDateSuggestion(raw).estimate,'');
});
