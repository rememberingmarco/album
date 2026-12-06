import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';

const vendor=new URL('../public/vendor/',import.meta.url);
const bundleUrl='https://scaleflex.cloudimg.io/v7/plugins/filerobot-image-editor/4.8.1/filerobot-image-editor.min.js';
const licenseUrl='https://raw.githubusercontent.com/scaleflex/filerobot-image-editor/v4.8.1/LICENSE';
const [bundle,license]=await Promise.all([bundleUrl,licenseUrl].map(url=>fetch(url,{signal:AbortSignal.timeout(30000)})));
if(!bundle.ok||!license.ok)throw Error('Pinned photo editor or license unavailable');
const bytes=Buffer.from(await bundle.arrayBuffer());
if(createHash('sha256').update(bytes).digest('hex')!=='6fcd7c93ecfca5e31f82c1b0f999ca55815af97763028d3fe822479d36bf2b2c'){
  throw Error('Pinned photo editor integrity check failed');
}
mkdirSync(vendor,{recursive:true});
writeFileSync(new URL('filerobot-image-editor.min.js',vendor),bytes);
writeFileSync(new URL('FILEROBOT-LICENSE.txt',vendor),await license.text());
