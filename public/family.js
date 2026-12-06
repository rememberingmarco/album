const $=id=>document.getElementById(id);
let offset=0,loading=false,records=[];
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
async function getPage(start){const r=await fetch('/api/family?offset='+start,{cache:'no-store'});if(!r.ok)throw Error();return r.json();}
function fileCard(f){
  const card=node('div',undefined,'media-item'),url='/api/family/media/'+encodeURIComponent(f.id);
  const name=node('p',f.name+' · '+(f.size/1_000_000).toFixed(1)+' MB','meta');
  const preview=node('button','Preview / Vista previa','small-button');preview.type='button';
  preview.onclick=()=>{
    const tag=f.mime.startsWith('image/')?'img':f.mime.startsWith('video/')?'video':'audio';
    const media=node(tag);media.src=url;
    if(tag==='img'){media.alt=f.name;media.loading='lazy';}
    else{media.controls=true;media.preload='metadata';}
    media.onerror=()=>{media.replaceWith(node('p','Preview unavailable. Download the original. / Vista previa no disponible. Descarga el original.','meta'));};
    preview.replaceWith(media);
  };
  const link=node('a','Download original / Descargar original');link.href=url+'?download=1';link.download=f.name;
  card.append(name,preview);
  const context=node('div',undefined,'archive-context');
  for(const [key,label] of [['approximate_date','Approximate date / Fecha aproximada'],['location','Location / Lugar'],['occasion','Occasion / Ocasión'],['description','Description / Descripción']]){
    const value=f.context?.[key];if(!value)continue;
    const p=node('p');p.append(node('strong',label),document.createTextNode(value));context.append(p);
  }
  if(context.childElementCount)card.append(context);
  card.append(link);return card;
}
function memoryCard(s){
  const card=node('article',undefined,'memory'),title=node('h2',s.name||'Anonymous / Anónimo');
  const when=new Date(s.created).toLocaleString();
  const status=s.status==='submitted'?'Complete / Completo':'Partial upload / Carga parcial';
  const permission=s.consent?'Tribute permission granted / Permiso de homenaje concedido':'Private archive only / Solo archivo privado';
  card.append(title,node('p',when+' · '+status,'meta'),node('p',permission,'meta'));
  if(s.story)card.append(node('p',s.story,'story'));
  const gallery=node('div',undefined,'media-grid');for(const f of s.files)gallery.append(fileCard(f));card.append(gallery);return card;
}
async function load(){
  if(loading)return;loading=true;$('more').disabled=true;
  try{
    const data=await getPage(offset);for(const s of data.submissions)if(!records.some(r=>r.id===s.id))records.push(s);
    offset+=data.submissions.length;$('more').hidden=!data.more;
    renderArchive();
  }catch{$('archiveStatus').textContent='Unable to load. Refresh to try again. / No se pudo cargar. Actualiza la página.';}
  finally{loading=false;$('more').disabled=false;}
}
function renderArchive(){
  const q=$('search').value.trim().toLocaleLowerCase(),kind=$('kind').value,permission=$('permission').value;
  const visible=records.filter(s=>{
    if(permission!=='all'&&Boolean(s.consent)!==(permission==='yes'))return false;
    if(kind==='story'&&!s.story)return false;
    if(!['all','story'].includes(kind)&&!s.files.some(f=>f.mime.startsWith(kind+'/')))return false;
    return !q||[s.name,s.story,...s.files.flatMap(f=>[f.name,...Object.values(f.context||{})])].filter(Boolean).join(' ').toLocaleLowerCase().includes(q);
  });
  $('memories').replaceChildren(...visible.map(s=>memoryCard({...s,files:['all','story'].includes(kind)?s.files:s.files.filter(f=>f.mime.startsWith(kind+'/'))})));
  $('archiveStatus').textContent=visible.length+' matching contributions / contribuciones';
  $('archiveTotals').textContent=records.length+' loaded contributions / contribuciones cargadas · '+records.reduce((n,s)=>n+s.files.length,0)+' files / archivos'+(!$('more').hidden?' · Load more to search additional memories / Carga más para buscar otros recuerdos':'');
}
$('search').addEventListener('input',renderArchive);
$('kind').addEventListener('change',renderArchive);
$('permission').addEventListener('change',renderArchive);
$('more').onclick=load;
$('export').onclick=async()=>{
  const button=$('export');button.disabled=true;
  try{
    let start=0,more=true;const list=[];
    while(more){const page=await getPage(start);list.push(...page.submissions);start+=page.submissions.length;more=page.more&&page.submissions.length>0;}
    const blob=new Blob([JSON.stringify({archive:'Remembering Marco',exported:new Date().toISOString(),submissions:list},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);const a=node('a');a.href=url;a.download='marco-memory-index.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }catch{$('archiveStatus').textContent='Export failed / Error al exportar';}finally{button.disabled=false;}
};
load();
