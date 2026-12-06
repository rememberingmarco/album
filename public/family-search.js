// Deterministic search over explicit information; no generated labels or guessed dates.
export function searchWords(value){return String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('en').match(/[\p{L}\p{N}]+/gu)||[];}
export function matchesMemory(query,fields){
  const words=searchWords(query);const hay=searchWords(fields.filter(Boolean).join(' '));
  return words.every(word=>hay.some(token=>token.includes(word)));
}
export function discoverCategories(file){
  const text=[file.context?.occasion,file.context?.location,file.context?.description,file.visual?.description,file.recognized_text,...(file.visual?.tags||[])].filter(Boolean).join(' ');
  const words=searchWords(text);const includes=terms=>terms.some(term=>{const tokens=searchWords(term);return tokens.length&&tokens.every(t=>words.includes(t));});
  const result=[];
  if(file.mime.startsWith('video/'))result.push('videos');
  if(file.mime.startsWith('audio/'))result.push('recordings');
  if(includes(['birthday','birthdays','cumpleaños','wedding','weddings','boda','bodas','party','fiesta','celebration','graduation','graduación','anniversary','aniversario']))result.push('celebrations');
  if(includes(['christmas','navidad','thanksgiving','halloween','holiday','holidays','pascua','nochebuena']))result.push('holidays');
  if(includes(['beach','playa','park','parque','hiking','camping','outdoors','mountains','montañas','lake','lago','picnic']))result.push('outdoors');
  if(includes(['vacation','vacaciones','travel','viaje','viajes','road trip','trip']))result.push('travel');
  if(includes(['music','música','concert','concierto','guitar','guitarra','band','banda','singing','cantando']))result.push('music');
  if(includes(['bbq','barbecue','asado','comida','dinner','cena','family reunion','reunión familiar','family gathering']))result.push('gatherings');
  return result;
}
