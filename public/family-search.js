// Deterministic search over explicit information; no generated labels or guessed dates.
export function searchWords(value){return String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];}
export function matchesMemory(query,fields){
  const words=searchWords(query);const hay=searchWords(fields.filter(Boolean).join(' '));
  return words.every(word=>hay.some(token=>token.includes(word)));
}
const categoryTerms = Object.entries({
  celebrations:['birthday','birthdays','cumpleaños','wedding','weddings','boda','bodas','party','fiesta','celebration','graduation','graduación','anniversary','aniversario'],
  holidays:['christmas','navidad','thanksgiving','halloween','holiday','holidays','pascua','nochebuena'],
  outdoors:['beach','playa','park','parque','hiking','camping','outdoors','mountains','montañas','lake','lago','picnic'],
  travel:['vacation','vacaciones','travel','viaje','viajes','road trip','trip'],
  music:['music','música','concert','concierto','guitar','guitarra','band','banda','singing','cantando'],
  gatherings:['bbq','barbecue','asado','comida','dinner','cena','family reunion','reunión familiar','family gathering']
}).map(([category,terms])=>[category,terms.map(searchWords)]);

export function discoverCategories(file){
  const text=[file.context?.occasion,file.context?.location,file.context?.description,file.visual?.description,file.recognized_text,...(file.visual?.tags||[])].filter(Boolean).join(' ');
  const words=new Set(searchWords(text));
  const result=[];
  if(file.mime.startsWith('video/'))result.push('videos');
  if(file.mime.startsWith('audio/'))result.push('recordings');
  for(const [category,terms] of categoryTerms){
    if(terms.some(term=>term.every(word=>words.has(word))))result.push(category);
  }
  return result;
}
