import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WORD_AUDIO_CORRECTIONS, validateWordAudioCorrections} from '../dist/voice-options.mjs';

const marker = '/*__POCKET_OFFLINE_RELEASE__*/null';
const dataFiles = ['dictionary.json','examples.json','englex-ai-index.json','englex-ryan-index.json','englex-examples-ryan-index.json',WORD_AUDIO_CORRECTIONS];
export async function createOfflineManifest(output) {
  const worker = await readFile(new URL('../dist/sw.js', import.meta.url), 'utf8');
  assert.equal(worker.split(marker).length, 2, 'Missing offline release marker');
  const entries = await readdir(output, {withFileTypes:true});
  const names = entries.filter(entry => entry.isFile() && entry.name !== 'sw.js').map(entry => entry.name);
  const required = new Set(['index.html','cefr-attribution.html','manifest.webmanifest','cefr.mjs','cefr-data.mjs',...dataFiles]);
  for (const name of required) assert.ok(names.includes(name), 'Missing offline asset ' + name);
  const targets=validateWordAudioCorrections(JSON.parse(await readFile(join(output, WORD_AUDIO_CORRECTIONS),'utf8')));
  assert.ok(targets,'Invalid corrected word audio targets');
  // Previously cached words with changed wording need their replacement on the first offline launch.
  const selected = names.filter(name => required.has(name) || /\.(?:css|m?js|svg|png)$/.test(name));
  selected.push(...[...targets.values()].map(target=>target.path));
  selected.sort();
  const assets = await Promise.all(selected.map(async name => {
    const bytes = await readFile(join(output, name));
    return [name, 'sha256-' + createHash('sha256').update(bytes).digest('base64')];
  }));
  const id = createHash('sha256').update(worker).update(JSON.stringify(assets)).digest('hex');
  const retiredWordIds=[...targets.keys()];
  await writeFile(join(output, 'sw.js'), worker.replace(marker, () => JSON.stringify({id,assets,retiredWordIds})));
  return {id, count:assets.length};
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv.length === 3, 'Usage: node scripts/create-offline-manifest.mjs STAGING_DIRECTORY');
  console.log(await createOfflineManifest(resolve(process.argv[2])));
}
