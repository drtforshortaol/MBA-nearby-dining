// Run: node tests/guest-offline-contract.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const app=read('app.js'),sw=read('sw.js'),css=read('style.css');
const data=JSON.parse(read('data/eateries.json'));
const meta=JSON.parse(read('data/metadata.json'));
assert.equal(data.length,meta.eligibleCount,'Restaurant count differs from release metadata');
assert.match(app,/<button type="button" data-action="resetSearch">Show all eateries<\/button>/,'Empty search results must offer a one-tap reset');
for(const method of ['walk','drive'])assert(app.includes('data-action="settravel" data-value="'+method+'" aria-pressed="${travel===\''+method+'\'}"'),'Destination travel toggle must announce selected state: '+method);
assert.match(app,/\$\{travel==='drive'\?'🚗':'🚶'\} \$\{travelLabel\(r,travel\)\}/,'Restaurant cards must reflect selected walking or driving mode');
assert.match(app,/shared=new URL\(location.href\)\.searchParams.has\('share'\)/,'Guest mode must include malformed shared URLs');
assert(app.includes('This shared dining link has no available restaurant suggestions'),'Empty share message missing');
assert.match(app,/mode=shared\?'guest':'explore'/,'Shared URL must open guest view');
for(const id of ['basketTop','navBack','navHome'])assert(app.includes("$('"+id+"').hidden=shared"),id+' must hide in guest mode');
assert.match(app,/if\(shared&&m!=='guest'&&m!=='go'\)return/,'Guest navigation guard missing');
assert.match(app,/if\(shared&&m==='go'&&!idsFromUrl\(\)\.includes\(id\)\)return/,'Guest restaurant access guard missing');
assert.match(css,/\[hidden\]\s*\{\s*display\s*:\s*none\s*!important\s*\}/,'Hidden navigation CSS enforcement missing');

const coreAssets = [];
const cachedPhotos = [];
const fixtures = [
  {photo: 'photos/primary.jpg', photoSecondary: 'photos/secondary.jpg'},
  {photoSecondary: 'photos/secondary-only.jpg'},
  {},
];
const cache = {
  async addAll(requests) {
    for (const request of requests) coreAssets.push(request.url);
  },
  async match(url) {
    assert.equal(url, './data/eateries.json', 'Offline photos must use the precached eatery data');
    return {json: async () => fixtures};
  },
  async add(url) {
    cachedPhotos.push(url);
  },
};

let install;
runInNewContext(sw, {
  Request: class {
    constructor(url) {
      this.url = url;
    }
  },
  self: {
    addEventListener(event, listener) {
      if (event === 'install') install = listener;
    },
  },
  caches: {
    async open(name) {
      assert.equal(name, 'mba-eatery-v' + meta.appVersion, 'Offline cache version mismatch');
      return cache;
    },
  },
});
assert.equal(typeof install, 'function', 'Service worker installation handler missing');
let precache;
install({waitUntil(work) { precache = work; }});
assert(precache, 'Install must wait for offline precaching');
await precache;
for(const asset of ['./index.html','./style.css','./app.js','./qr-local.js','./data/eateries.json','./data/metadata.json','./data/roads.json']) {
  assert(coreAssets.includes(asset), 'Offline core asset missing: ' + asset);
}
assert.deepEqual(cachedPhotos.sort(), [
  './photos/primary.jpg',
  './photos/secondary-only.jpg',
  './photos/secondary.jpg',
], 'Offline cache must include primary and secondary photos');
console.log('PASS: guest navigation guards, ' + data.length + ' records, and offline asset contract');
