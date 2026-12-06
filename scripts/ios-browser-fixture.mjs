// Runs inside a native iOS browser using local synthetic data.
export const iosSubmission = `
const wait=async(predicate)=>{
  for(let i=0;i<180;i++){if(predicate())return;await new Promise(r=>setTimeout(r,250));}
  throw new Error('Expected Safari application state timed out');
};
const request=async(path,auth=false)=>fetch(path,{headers:auth?{Authorization:authorization}:{}});
if(!/iPhone/.test(navigator.userAgent)||!/Safari/.test(navigator.userAgent))throw new Error('Safari is not running on iPhone');
if((await request('/api/family')).status!==401)throw new Error('Anonymous access was not rejected');
const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;
const painter=canvas.getContext('2d');painter.fillStyle='#295272';painter.fillRect(0,0,96,64);
const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
const file=new File([photo],'simulator-photo.png',{type:'image/png'});
const transfer=new DataTransfer();transfer.items.add(file);
const input=document.querySelector('#photos');
input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
await wait(()=>document.querySelectorAll('#files li').length===1);
document.querySelector('.file-context input').value='Summer 2015';
document.querySelector('.file-context input').dispatchEvent(new Event('input',{bubbles:true}));
document.querySelector('#es').click();
if(document.querySelector('.file-context input').value!=='Summer 2015')throw new Error('Spanish toggle lost context');
document.querySelector('#en').click();
await wait(()=>!document.querySelector('#submit').disabled);
document.querySelector('#submit').click();
await wait(()=>!document.querySelector('#thankYou').hidden);
const response=await request('/api/family',true);
if(response.status!==200)throw new Error('Family authentication failed');
const archive=await response.json();
const saved=archive.submissions.flatMap(record=>record.files).find(item=>item.name===file.name);
if(!saved||saved.context.approximate_date!=='Summer 2015')throw new Error('Uploaded metadata was not preserved');
const original=await request('/api/family/media/'+encodeURIComponent(saved.id)+'?download=1',true);
if(!original.ok)throw new Error('Original could not be downloaded');
const expected=new Uint8Array(await file.arrayBuffer()),actual=new Uint8Array(await original.arrayBuffer());
if(expected.length!==actual.length||!expected.every((byte,index)=>byte===actual[index]))throw new Error('Original bytes differ');
return true;
`;
