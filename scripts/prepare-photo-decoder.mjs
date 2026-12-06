import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';

const packageRoot = new URL('../node_modules/heic-to/', import.meta.url);
const assets = new URL('../public/vendor/', import.meta.url);
const decoder = readFileSync(new URL('dist/csp/heic-to.js', packageRoot));

if (createHash('sha256').update(decoder).digest('hex') !== 'e0a515585872c319c601c33551925c9d5fee31746caf0311291ed7e6364c592c') {
  throw Error('Pinned HEIC decoder integrity check failed');
}

mkdirSync(assets, {recursive: true});
writeFileSync(new URL('heic-to.js', assets), decoder);
writeFileSync(new URL('HEIC-TO-LICENSE.txt', assets), readFileSync(new URL('LICENSE', packageRoot)));
