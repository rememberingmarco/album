// Local perceptual difference hash. Similarity suggestions are not identity or exact duplicate claims.
export function differenceHash(rgba){
 if(rgba.length!==9*8*4)throw Error('Expected 9 by 8 RGBA pixels');
 const lum=i=>{const a=rgba[i+3]/255;return a*(rgba[i]*0.299+rgba[i+1]*0.587+rgba[i+2]*0.114)+(1-a)*255;};
 let hash='';for(let y=0;y<8;y++){let row=0;for(let x=0;x<8;x++){const i=(y*9+x)*4;row=(row<<1)|(lum(i)>lum(i+4)?1:0);}hash+=row.toString(16).padStart(2,'0');}return hash;
}
export function hamming(a,b){if(!/^[0-9a-f]{16}$/.test(a)||!/^[0-9a-f]{16}$/.test(b))throw Error('Invalid hash');let n=0;for(let i=0;i<16;i++){let x=parseInt(a[i],16)^parseInt(b[i],16);while(x){n++;x&=x-1;}}return n;}
export function similarPairs(files,threshold=6){const out=[];for(let i=0;i<files.length;i++)for(let k=i+1;k<files.length;k++){const a=files[i],b=files[k];if(!a.visual_hash||!b.visual_hash)continue;const distance=hamming(a.visual_hash,b.visual_hash);if(distance<=threshold)out.push({a,b,distance});}return out.sort((a,b)=>a.distance-b.distance);}
export async function localPhotoHash(url){
 const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas');canvas.width=9;canvas.height=8;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas unavailable');ctx.drawImage(img,0,0,9,8);return differenceHash(ctx.getImageData(0,0,9,8).data);
}
