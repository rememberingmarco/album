// Provider-independent private indexing foundation. No provider calls by default.
export const INDEX_VERSION=1;
export function normalizeVisualResult(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid visual result');
  const description=typeof raw.description==='string'?raw.description.trim().slice(0,1600):'';
  const tags=Array.isArray(raw.tags)?[...new Set(raw.tags.filter(x=>typeof x==='string').map(x=>x.trim().slice(0,80)).filter(Boolean))].slice(0,40):[];
  if(!description&&!tags.length)throw Error('Empty visual result');
  return {description,tags};
}
export function indexingEnabled(env){return env.MEMORY_AI_ENABLED==='true'&&env.MEMORY_AI_LICENSE_ACCEPTED==='true'&&env.MEMORY_AI_PRIVACY_VERIFIED==='true'&&env.MEMORY_AI_BUDGET_VERIFIED==='true'&&typeof env.AI?.run==='function';}
export function eligibleImage(file){return file?.state==='complete'&&!file.trashed&&['image/jpeg','image/png','image/webp'].includes(file.mime)&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=8*1024*1024;}
