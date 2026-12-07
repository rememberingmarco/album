import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {editorDigest,editorIntegrity} from '../public/editor-library-resource.js';

const vendor=new URL('../public/vendor/',import.meta.url);
const bundleUrl='https://scaleflex.cloudimg.io/v7/plugins/filerobot-image-editor/4.8.1/filerobot-image-editor.min.js';
const licenseUrl='https://raw.githubusercontent.com/scaleflex/filerobot-image-editor/v4.8.1/LICENSE';
const [bundle,license]=await Promise.all([bundleUrl,licenseUrl].map(url=>fetch(url,{signal:AbortSignal.timeout(30000)})));
if(!bundle.ok||!license.ok)throw Error('Pinned photo editor or license unavailable');
const bytes=Buffer.from(await bundle.arrayBuffer());
const upstream=bytes.toString('utf8');
if(!Buffer.from(upstream).equals(bytes)||
   createHash('sha256').update(bytes).digest('hex')!=='6fcd7c93ecfca5e31f82c1b0f999ca55815af97763028d3fe822479d36bf2b2c'){
  throw Error('Pinned upstream photo editor integrity check failed');
}
// Filerobot caches the on-screen image layer before exporting it. When the
// editor is small, that raster cache can discard fine detail before a native-
// size export. Draw the original directly, or cache native pixels for filters.
const previewCache='E=(S.cache(),{x:x.width()/o.width,y:x.height()/o.height})';
const nativeCache='E=(S.filters()?.length&&S.cache({pixelRatio:Math.max(1,x.width()/o.width,x.height()/o.height)}),{x:x.width()/o.width,y:x.height()/o.height})';
// Use the editor's native rotation action so crop, undo and export share
// the same state. Four left turns cycle back to the original orientation.
const rotationTool='function $T(e){var t=e.selectTool,n=e.isSelected;e=e.t;return se.createElement($S,{className:"FIE_rotate-tool-button",id:Ub.ROTATE,label:e("rotateTool"),Icon:LP,onClick:t,isSelected:n})}';
const leftTurnTool='function $T(e){const editor=bC();return se.createElement($S,{className:"FIE_rotate-tool-button",id:Ub.ROTATE,label:e.t("rotateTool"),Icon:IP,onClick:function(){if(!editor.designLayer)return;const current=editor.adjustments.rotation||0;const rotation=current===-180?90:current-90;editor.dispatch({type:QA,payload:{rotation}})}})}';
const rotationOptions=/Ub\.ROTATE,\{id:Ub\.ROTATE,Item:\$T,ItemOptions:function\(\)\{.*?\}\}\),Ub\.FLIP_X/;
const source=upstream.replace(previewCache,nativeCache)
  .replace(rotationTool,leftTurnTool)
  .replace(rotationOptions,'Ub.ROTATE,{id:Ub.ROTATE,Item:$T}),Ub.FLIP_X')
  .replace('rotateTool:"Rotate"','rotateTool:"Rotate left"');
if(source===upstream||createHash('sha256').update(source).digest('hex')!==editorDigest||
   'sha256-'+createHash('sha256').update(source).digest('base64')!==editorIntegrity){
  throw Error('Full-resolution photo editor integrity check failed');
}
mkdirSync(vendor,{recursive:true});
writeFileSync(new URL('filerobot-image-editor.min.js',vendor),bytes);
const licenseText=await license.text();
writeFileSync(new URL('FILEROBOT-LICENSE.txt',vendor),licenseText);
writeFileSync(new URL('../src/editor-vendor.generated.js',import.meta.url),
  'export default '+JSON.stringify({source,license:licenseText})+';\n');
