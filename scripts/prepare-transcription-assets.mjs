import {copyFileSync,mkdirSync} from 'node:fs';

const packageRoot=new URL('../node_modules/mediabunny/',import.meta.url);
const assets=new URL('../public/vendor/transcription/',import.meta.url);
mkdirSync(assets,{recursive:true});
copyFileSync(new URL('dist/bundles/mediabunny.min.mjs',packageRoot),new URL('mediabunny.mjs',assets));
copyFileSync(new URL('LICENSE',packageRoot),new URL('MEDIABUNNY-LICENSE.txt',assets));
