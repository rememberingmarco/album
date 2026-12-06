// Multilingual semantic retrieval over private captions and evidence.
export const EMBEDDING_MODEL='@cf/baai/bge-m3';
export const EMBEDDING_VERSION=2;
export function normalizeVector(v){
 if(!Array.isArray(v)||v.length!==1024||!v.every(x=>typeof x==='number'&&Number.isFinite(x)))throw Error('Invalid embedding');
 const norm=Math.sqrt(v.reduce((s,x)=>s+x*x,0));
 if(!Number.isFinite(norm)||norm===0)throw Error('Empty embedding');
 return v.map(x=>x/norm);
}
export function parseEmbeddings(result,count){
 if(!Array.isArray(result?.data)||result.data.length!==count)throw Error('Invalid embedding response');
 return result.data.map(normalizeVector);
}
export function similarity(a,b){return a.reduce((sum,x,i)=>sum+x*b[i],0);}
export async function embedTexts(ai,texts){return parseEmbeddings(await ai.run(EMBEDDING_MODEL,{text:texts}),texts.length);}
export function serializeVector(vector){
 const floats=new Float32Array(vector);
 const bytes=new Uint8Array(floats.buffer);
 return 'f32:'+btoa(String.fromCharCode(...bytes));
}
function deserializeVector(text){
 if(!text.startsWith('f32:'))return normalizeVector(JSON.parse(text));
 const bytes=Uint8Array.from(atob(text.slice(4)),char=>char.charCodeAt(0));
 if(bytes.byteLength!==4096)throw Error('Invalid stored embedding length');
 const vector=new Float32Array(bytes.buffer);
 if(!vector.every(Number.isFinite))throw Error('Invalid stored embedding');
 return vector;
}
export function rankVectors(query,rows){
 const scores=new Map();
 for(const row of rows){try{const vector=deserializeVector(row.vector);const score=similarity(query,vector);if(score>=0.45)scores.set(row.file_id,score);}catch{}}
 return scores;
}
