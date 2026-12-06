// Multilingual semantic retrieval over private captions, not face recognition.
export const EMBEDDING_MODEL='@cf/baai/bge-m3';
export const EMBEDDING_VERSION=1;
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
export function rankVectors(query,rows){
 const scores=new Map();
 for(const row of rows){try{const vector=normalizeVector(JSON.parse(row.vector));const score=similarity(query,vector);if(score>=0.45)scores.set(row.file_id,score);}catch{}}
 return scores;
}
