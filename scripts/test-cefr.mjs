import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assessed,sourced} from '../dist/cefr-data.mjs';
import {levelFor,levelCounts,levelDescription} from '../dist/cefr.mjs';
import {selectCards,sanitizeProgress} from '../dist/core.mjs';
const {cards}=JSON.parse(await readFile(new URL('../dist/dictionary.json',import.meta.url)));
const reviewed=[...Object.values(assessed).flat(),...sourced.map(row=>row[0])];
const ids=new Set(cards.map(c=>c.id));

test('reviewed IDs are unique and have a live meaning; new IDs immediately enter the collection',()=>{
  assert.equal(new Set(reviewed).size,reviewed.length);
  assert.ok(reviewed.every(id=>ids.has(id)));
  const extra={id:'0123456789abcdef0123'};
  const n=levelCounts([...cards,extra]);
  assert.equal(n.all,n.L+n.M+n.H+n.U);
  assert.equal(n.U,levelCounts(cards).U+1);
  assert.equal(levelDescription(extra.id),'Уровень уточняется');
});

test('specific senses have their own levels; source labels and estimates are distinguishable',()=>{
  const sink=cards.filter(c=>c.word.toLowerCase()==='sink');
  assert.equal(levelFor(sink.find(c=>c.translation.includes('раковин')).id),'L');
  assert.equal(levelFor(sink.find(c=>c.translation==='тонуть').id),'M');
  assert.equal(levelDescription('56c82a6fac33ca0bae2a'),'A1 · EnglishCue');
});

test('all preserves order; level intersects search and bookmarks; old backups get all levels',()=>{
  const state={query:'',kind:'all',sort:'newest',deck:'all',stars:new Set(),ratings:{}};
  const enriched=cards.map((c,order)=>({...c,order,level:levelFor(c.id),search:(c.word+' '+c.translation).toLowerCase()}));
  const before=selectCards(enriched,state);
  assert.deepEqual(selectCards(enriched,{...state,level:'all'}).map(c=>c.id),before.map(c=>c.id));
  const card=enriched.find(c=>c.word==='upcoming trip');
  for(const query of ['upcoming trip','предстоящая поездка']){
    const q={...state,query,deck:'starred',stars:new Set([card.id])};
    assert.deepEqual(selectCards(enriched,{...q,level:card.level}).map(c=>c.id),[card.id]);
    assert.deepEqual(selectCards(enriched,{...q,level:'U'}),[]);
  }
  const raw={version:1,stars:[card.id],ratings:{[card.id]:'review'},currentId:card.id};
  const migrated=sanitizeProgress(raw,ids);
  assert.equal(migrated.level,'all');assert.equal(migrated.currentId,card.id);assert.deepEqual(migrated.stars,[card.id]);
  assert.equal(sanitizeProgress({...raw,level:'H'},ids).level,'H');
});

test('turn down keeps its two actual senses and old bookmarks separate',()=>{
  const quieter='3989161e0689003b46d3';
  const decline='9098ea19be3de0c714fb';
  assert.deepEqual([quieter,decline].map(id=>cards.find(card=>card.id===id)?.word),['turn down','turn down']);
  assert.deepEqual([quieter,decline].map(levelFor),['L','M']);
  const old=sanitizeProgress({version:1,stars:[quieter],ratings:{[decline]:'review'},currentId:decline},ids);
  assert.deepEqual(old.stars,[quieter]);
  assert.deepEqual(Object.entries(old.ratings),[[decline,'review']]);
  assert.equal(old.currentId,decline);
});

test('reviewed senses keep publisher labels, estimates and unresolved pairs distinct',()=>{
  assert.equal(levelDescription('8ac8434bea92c6cdb2c1'),'B1 · EnglishCue');
  assert.equal(levelDescription('0a640dd4cd2f755656a9'),'B1 · EnglishCue');
  assert.equal(levelDescription('931a48b6072eb872a0f6'),'B1–B2 · оценка');
  assert.equal(levelDescription('d46a223b5db0d04e4e55'),'B1–B2 · оценка');
  assert.equal(levelDescription('ffffffffffffffffffff'),'Уровень уточняется');
});
