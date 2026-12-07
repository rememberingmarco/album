import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {editorDigest,editorIntegrity} from '../public/editor-library-resource.js';

const vendor=new URL('../public/vendor/',import.meta.url);
const bundleUrl='https://scaleflex.cloudimg.io/v7/plugins/filerobot-image-editor/4.8.1/filerobot-image-editor.min.js';
const licenseUrl='https://raw.githubusercontent.com/scaleflex/filerobot-image-editor/v4.8.1/LICENSE';
const [bundle,license]=await Promise.all([bundleUrl,licenseUrl].map(url=>fetch(url,{signal:AbortSignal.timeout(30000)})));
if(!bundle.ok||!license.ok)throw Error('Pinned photo editor or license unavailable');
const bytes=Buffer.from(await bundle.arrayBuffer());
const source=bytes.toString('utf8');
if(!Buffer.from(source).equals(bytes)||createHash('sha256').update(bytes).digest('hex')!==editorDigest||
   'sha256-'+createHash('sha256').update(bytes).digest('base64')!==editorIntegrity){
  throw Error('Pinned photo editor integrity check failed');
}
mkdirSync(vendor,{recursive:true});
writeFileSync(new URL('filerobot-image-editor.min.js',vendor),bytes);
const licenseText=await license.text();
writeFileSync(new URL('FILEROBOT-LICENSE.txt',vendor),licenseText);
writeFileSync(new URL('../src/editor-vendor.generated.js',import.meta.url),
  'export default '+JSON.stringify({source,license:licenseText})+';\n');
