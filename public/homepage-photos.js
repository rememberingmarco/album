export function homepagePhotoRows(photos){
  const shuffled=[...photos];
  for(let i=shuffled.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
  }
  const select=rows=>{
    const featured=photos.slice(0,rows);
    const featuredIds=new Set(featured.map(photo=>photo.id));
    const remainder=shuffled.filter(photo=>!featuredIds.has(photo.id));
    const rotating=[...remainder.filter(photo=>photo.pin==null),...remainder.filter(photo=>photo.pin!=null)];
    return [...featured,...rotating.slice(0,rows)];
  };
  return {mobile:select(6),desktop:select(8)};
}
