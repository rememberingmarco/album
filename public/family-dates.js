// Only explicit contributor dates; original-media extraction is a future provenance-aware step.
export function memoryYear(value){
  const s=String(value||'').trim();
  const years=s.match(/\b(?:19|20)\d{2}\b/g)||[];
  const decade=s.match(/\b((?:19|20)\d0)s\b/i);
  if(decade)return decade[1]+'s';
  if(years.length===1&&Number(years[0])<=new Date().getFullYear())return years[0];
  return 'Undated memories';
}
