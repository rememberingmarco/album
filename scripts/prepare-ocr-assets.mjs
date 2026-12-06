import {copyFileSync,mkdirSync} from 'node:fs';

const root=new URL('../node_modules/',import.meta.url);
const target=new URL('../public/vendor/ocr/',import.meta.url);
mkdirSync(target,{recursive:true});
const assets={
  'tesseract.min.js':'tesseract.js/dist/tesseract.min.js',
  'worker.min.js':'tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js':'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'eng.traineddata.gz':'@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'spa.traineddata.gz':'@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz',
  'TESSERACT-LICENSE.txt':'tesseract.js-core/LICENSE'
};
for(const [name,path] of Object.entries(assets))copyFileSync(new URL(path,root),new URL(name,target));
