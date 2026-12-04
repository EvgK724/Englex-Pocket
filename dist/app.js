import {normalizeText, speechText, selectCards, sanitizeProgress, formatDate} from './core.mjs?v=levels-20261204';
import {levelFor, levelDescription, levelCounts} from './cefr.mjs?v=levels-20261204';
import {EXAMPLES_MANIFEST, EXAMPLES_AUDIO_MANIFEST, exampleForCard, validateExamples, validateExampleAudio} from './examples.mjs?v=examples-20261025';
import {RecordedSpeech} from './recorded-speech.mjs';
import {assetUrl} from './paths.mjs';
import {VOICE_OPTIONS, VOICE_PREFERENCE_VERSION, ENGLEX_AI_VOICE_URI, ENGLEX_AI_MANIFEST, ENGLEX_RYAN_MANIFEST, WORD_AUDIO_CORRECTIONS, migrateVoicePreference, validateEnglexAIManifest, validateEnglexRyanManifest, validateWordAudioCorrections, voiceCardIds, recordingForVoice} from './voice-options.mjs?v=word-corrections-1';

const $ = id => document.getElementById(id);
const icons = {
  settings:'<path d="m9.7 4.3.6-2.3h3.4l.6 2.3 2 .9 2.1-.6 1.7 2.9-1.5 1.7.2 2.2 1.5 1.7-1.7 2.9-2.1-.6-2 .9-.6 2.3h-3.4l-.6-2.3-2-.9-2.1.6-1.7-2.9L5.7 13l-.2-2.2L4 9.1l1.7-2.9 2.1.6z"/><circle cx="12" cy="11" r="3"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  star:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  layers:'<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  volume:'<path class="speaker-cone" d="m11 4-6 5H2v6h3l6 5z"/><path d="M15 8a6 6 0 0 1 0 8"/><path class="speaker-wave" d="M18 5a10 10 0 0 1 0 14"/>',
  rotate:'<path d="M3 10a9 9 0 0 1 15.5-5.5L21 7M21 2v5h-5M21 14A9 9 0 0 1 5.5 19.5L3 17M3 22v-5h5"/>',
  repeat:'<path d="m17 2 4 4-4 4M3 11V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4M21 13v3a2 2 0 0 1-2 2H3"/>',
  shuffle:'<path d="m18 3 3 3-3 3M18 15l3 3-3 3M3 6h3c5 0 7 12 12 12h3M3 18h3c2 0 4-3 6-6M14 8c1-1 2-2 4-2h3"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  left:'<path d="m14 6-6 6 6 6"/>',
  right:'<path d="m10 6 6 6-6 6"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  phone:'<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>'
};
document.querySelectorAll('[data-icon]').forEach(node => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  for (const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
  svg.innerHTML=icons[node.dataset.icon] || '';
  node.replaceWith(svg);
});

const STORAGE_KEY='englex-pocket-v1';
const state={cards:[],filtered:[],stars:new Set(),ratings:Object.create(null),query:'',level:'all',kind:'all',sort:'newest',deck:'all',index:0,flipped:false,rate:.9,voiceURI:ENGLEX_AI_VOICE_URI};
let byId=new Map(),metadata=null, toastTimer,storageWarning=false;
let currentId=null;
let searchBookmark=null;
let mobileResultsOpen=false;
let englexRecordings=new Map(),englexRyanIds=new Set();
state.wordAudioCorrections=null;
let examples=new Map(),exampleRecordings=new Map(),exampleManifestRequest=null,shownExampleKey=null,playingExampleKey=null;
const voiceLoadStatus=new Map(VOICE_OPTIONS.map(voice=>[voice.uri,'loading']));
const COLLECTION_REFRESH_DELAY=60_000;
let collectionRequest=null,lastCollectionAttempt=0,collectionSignature='';
const failedRecordings=new Set();
const recordedSpeech=new RecordedSpeech();
const phoneMedia=matchMedia('(max-width: 820px), (max-width: 1024px) and (pointer: coarse)');
function syncPhoneLayout(){
  const meta=document.querySelector('.entry-meta');
  const tools=document.querySelector('.study-tools');
  const footer=document.querySelector('.app-footer');
  if($('collection-dialog').open)$('collection-dialog').close();
  (phoneMedia.matches?$('collection-dialog-body'):$('collection-home')).append($('collection-panel'));
  (phoneMedia.matches?$('mobile-search-home'):$('collection-search-home')).append($('search-bar'));
  if(phoneMedia.matches){
    $('collection-panel').append(meta,tools,footer);
  }else{
    document.querySelector('.entry-detail').append(meta);
    $('card-stage').append(tools);
    document.querySelector('.app-shell').append(footer);
  }
  document.documentElement.classList.toggle('phone-layout',phoneMedia.matches);
  showSearchResults(false);
}
function openCollection(){if(!$('collection-dialog').open)$('collection-dialog').showModal();}
function closeCollection(){if($('collection-dialog').open)$('collection-dialog').close();}
function syncInstalledState(){
  const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  document.documentElement.classList.toggle('installed-app',installed);
  if(installed)$('install-description').textContent='Englex Pocket уже открыт как отдельное приложение.';
}
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3000);}
function current(){return state.filtered[state.index] || null;}
function progress(){return {version:1,recordedVoiceVersion:VOICE_PREFERENCE_VERSION,stars:[...state.stars],ratings:state.ratings,currentId:searchBookmark?.id || state.pendingCurrentId || current()?.id || currentId,rate:state.rate,voiceURI:state.voiceURI,...(state.level && state.level !== 'all' ? {level:state.level} : {}),kind:state.kind,sort:state.sort,deck:state.deck || 'all'};}
function save(){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(progress()));}catch{if(!storageWarning){toast('Браузер не сохраняет прогресс. Копию можно скачать в настройках.');storageWarning=true;}}}
function loadProgress(){try{const raw=JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');if(raw){const p=sanitizeProgress(raw,new Set(byId.keys()),{preserveUnknown:true});state.stars=new Set(p.stars);state.ratings=p.ratings;state.rate=p.rate;state.voiceURI=migrateVoicePreference(raw);state.level=p.level;state.kind=p.kind;state.sort=p.sort;state.deck=p.deck;currentId=p.currentId;state.pendingCurrentId=p.currentId&&!byId.has(p.currentId)?p.currentId:null;}}catch{toast('Сохранённый прогресс недоступен. Словарь можно использовать.');}}
function updateCounts(){
  const count=n=>n.toLocaleString('ru-RU');
  $('total-count').textContent=count(state.cards.length);$('all-count').textContent=count(state.cards.length);$('star-count').textContent=count([...state.stars].filter(id=>byId.has(id)).length);
  const values=Object.entries(state.ratings).filter(([id])=>byId.has(id)).map(([,value])=>value);
  $('review-count').textContent=count(values.filter(v=>v==='review').length);
  $('footer-progress').textContent=values.length ? `Отмечено карточек: ${count(values.length)}` : '';
}
function renderWord(node,word){
  node.replaceChildren();
  const parts=word.split(/(\{[^}]+\})/g);
  for(const part of parts){if(part.startsWith('{')&&part.endsWith('}')){const span=document.createElement('span');span.className='pattern';span.textContent=part.slice(1,-1);node.append(span);}else node.append(document.createTextNode(part));}
}

function flip(force){
  if(!current())return;
  const userToggle=typeof force!=='boolean';
  state.flipped=userToggle?!state.flipped:force;
  $('card-stage').classList.toggle('animate-disclosure',userToggle);
  if(!state.flipped&&playingExampleKey)recordedSpeech.stop();
  $('flashcard').classList.toggle('flipped',state.flipped);
  for(const panel of [$('card-back'),$('rating-row')]){
    panel.inert=!state.flipped;
    // Cached pages from before the grid disclosure still use the hidden attribute.
    if(!panel.classList.contains('study-reveal'))panel.hidden=!state.flipped;
  }
  $('flip').setAttribute('aria-expanded',String(state.flipped));
  $('progress-note').textContent=state.flipped?'Оцените, насколько легко вспомнили':'Сначала вспомните значение';
}
function renderCard(){
  recordedSpeech.stop();
  const c=current();
  $('card-stage').hidden=!c;$('empty-state').hidden=!!c;
  $('position-label').textContent=c?`${(state.index+1).toLocaleString('ru-RU')} / ${state.filtered.length.toLocaleString('ru-RU')}`:'0';
  const deckLabel=$('deck-label');
  deckLabel.classList.toggle('selected-deck-name',!state.query);
  deckLabel.textContent=state.query?'Результаты поиска':({all:'Вся коллекция',starred:'Избранное',review:'К повторению'}[state.deck]);
  $('shuffle').disabled=state.filtered.length<2;
  if(!c){
    renderExample();
    $('empty-title').textContent=state.level!=='all'?'В этом уровне нет совпадений':state.query?'Ничего не найдено':state.deck==='starred'?'Соберите свою колоду':state.deck==='review'?'Здесь будет повторение':'Нет карточек этого типа';
    $('empty-text').textContent=state.level!=='all'?'Измените запрос или выберите другой уровень в фильтрах.':state.query?'Попробуйте часть английского слова или русский перевод.':state.deck==='starred'?'Нажимайте звёздочку на карточках, к которым хотите вернуться.':state.deck==='review'?'Откройте перевод и отметьте «Повторить», если значение было трудно вспомнить.':'Измените фильтр, чтобы продолжить.';
    return;
  }
  currentId=c.id;flip(false);
  $('card-kind').textContent=({word:'Слово',collocation:'Сочетание',phrasal:'Фразовый глагол'}[c.kind] || 'Выражение');
  renderWord($('card-word'),c.word);$('card-word').classList.toggle('long',c.word.length>26);
  $('card-ipa').textContent=c.ipa?`/${c.ipa.replace(/^\/+|\/+$/g,'')}/`:'';$('card-ipa').hidden=!c.ipa;
  $('card-translation').textContent=c.translation;
  $('card-level').textContent=levelDescription(c.id);
  $('card-date').textContent=formatDate(c.added);$('card-lists').textContent=c.lists || 'Личный словарь';
  $('card-state').textContent=state.ratings[c.id]==='known'?'Отметка: знаю':state.ratings[c.id]==='review'?'К повторению':'';
  $('flashcard').setAttribute('aria-label',`Карточка ${state.index+1}: ${c.word.replace(/[{}]/g,'')}`);
  updateStar();
  showWordAudioState(c,false);
  updateAudioButtons();updateCardVoiceNote();
  renderExample();
  $('previous').disabled=state.index===0;$('next').disabled=state.index===state.filtered.length-1;
  save();
}
function showSearchResults(open){
  mobileResultsOpen=open;
  $('search-results').hidden=!state.query||(phoneMedia.matches&&(!mobileResultsOpen||!state.filtered.length));
}
function chooseResult(card){
  state.pendingCurrentId=null;
  state.index=state.filtered.indexOf(card);
  renderCard();
  if(phoneMedia.matches){
    showSearchResults(false);
    $('card-word').focus();
  }
}
function renderResults(){
  const box=$('search-results');box.replaceChildren();showSearchResults(mobileResultsOpen);
  if(!state.query)return;
  const label=document.createElement('p');label.className='result-label';label.textContent=`Найдено: ${state.filtered.length.toLocaleString('ru-RU')}`;box.append(label);
  state.filtered.slice(0,15).forEach(c=>{const b=document.createElement('button');b.className='search-result';const w=document.createElement('strong');w.lang='en';w.textContent=c.word.replace(/[{}]/g,'');const t=document.createElement('span');t.textContent=c.translation;b.append(w,t);b.addEventListener('click',()=>chooseResult(c));box.append(b);});
  if(state.filtered.length>15){const more=document.createElement('p');more.className='result-label';more.textContent='Первые 15 совпадений. Остальные доступны стрелками у карточки.';box.append(more);}
}
function applyFilters(preferId=null,bookmark=null){
  state.filtered=selectCards(state.cards,state);
  // Searching is a detour: preserve even a shuffled study order on return.
  // New cards remain available; removed/filtered cards are never resurrected.
  if(bookmark&&bookmark.level===state.level&&bookmark.kind===state.kind&&bookmark.sort===state.sort&&bookmark.deck===state.deck){
    const order=new Map(bookmark.order.map((id,index)=>[id,index]));
    state.filtered.sort((a,b)=>(order.get(a.id)??order.size)-(order.get(b.id)??order.size));
  }
  const index=preferId?state.filtered.findIndex(c=>c.id===preferId):-1;
  state.index=index>=0?index:0;renderResults();renderCard();updateCounts();
}
function changeLevel(level){
  const previous=searchBookmark?.id||current()?.id||currentId;
  state.pendingCurrentId=null;
  state.level=level;
  $('level-filter').value=level;
  if(state.query){
    const deck=selectCards(state.cards,{...state,query:''});
    const anchor=deck.find(card=>card.id===previous)||deck[0];
    searchBookmark={id:anchor?.id,order:deck.map(card=>card.id),level,kind:state.kind,sort:state.sort,deck:state.deck,flipped:false};
  }
  applyFilters(previous);
  save();
}
function setSearchQuery(value){
  const query=normalizeText(value)?value.trim():'';
  if(query===state.query)return;
  if(!state.query&&query)searchBookmark={id:current()?.id||currentId,order:state.filtered.map(card=>card.id),level:state.level,kind:state.kind,sort:state.sort,deck:state.deck,flipped:state.flipped};
  const bookmark=query?null:searchBookmark;
  state.query=query;
  if(bookmark)searchBookmark=null;
  applyFilters(bookmark?.id,bookmark);
  if(bookmark?.flipped&&current()?.id===bookmark.id)flip(true);
}
function move(delta){const index=state.index+delta;if(index>=0&&index<state.filtered.length){state.pendingCurrentId=null;state.index=index;renderCard();}}
function mark(value){
  const c=current();if(!c||!state.flipped)return;
  state.ratings[c.id]=value;save();updateCounts();
  if(state.deck==='review'&&value==='known'){const oldIndex=state.index;state.filtered=state.filtered.filter(x=>x.id!==c.id);state.index=Math.min(oldIndex,Math.max(0,state.filtered.length-1));renderResults();renderCard();}
  else if(state.index<state.filtered.length-1)move(1);else{renderCard();toast('Вы дошли до конца выбранной колоды.');}
}
function updateStar(){
  const starred=state.stars.has(current().id);
  $('star-front').setAttribute('aria-pressed',String(starred));
  $('star-front').setAttribute('aria-label',starred?'Убрать из избранного':'Добавить в избранное');
}
function toggleStar(){const c=current();if(!c)return;const was=state.stars.has(c.id);if(was)state.stars.delete(c.id);else state.stars.add(c.id);save();updateCounts();if(state.deck==='starred'&&was){const old=state.index;state.filtered=state.filtered.filter(x=>x.id!==c.id);state.index=Math.min(old,Math.max(0,state.filtered.length-1));renderResults();renderCard();}else updateStar();}

function currentExample(){return exampleForCard(current(),examples);}
function currentExampleRecording(){
  const example=currentExample(),recording=exampleRecordings.get(current()?.id);
  return example&&recording?.textSha256===example.textSha256?recording:null;
}
function renderExample(){
  const example=currentExample();
  const key=example?`${current().id}:${example.textSha256}:${example.ru}:${example.note||''}`:null;
  $('card-example').hidden=!example;
  if(key!==shownExampleKey){
    if(playingExampleKey)recordedSpeech.stop();
    shownExampleKey=key;
    $('example-translation').hidden=true;
    $('example-note').hidden=true;
    $('example-reveal').setAttribute('aria-expanded','false');
    $('example-reveal').textContent='Перевод примера';
    $('example-status').textContent='';
  }
  if(example){
    $('example-text').textContent=example.en;
    $('example-translation').textContent=example.ru;
    $('example-note').textContent=example.note||'';
    const action=$('speak-example').getAttribute('aria-busy')==='true'?'Остановить пример':'Озвучить пример голосом Ryan';
    $('speak-example').setAttribute('aria-label',`${action}: ${example.en}`);
  }
  updateExampleAudio();
}
function updateExampleAudio(){
  const button=$('speak-example'),recording=currentExampleRecording();
  if(button.getAttribute('aria-busy')!=='true')button.disabled=!recording;
  if(!currentExample())return;
  if(!recording)$('example-status').textContent='Озвучка Ryan готовится.';
  else if(failedRecordings.has(recording.key))$('example-status').textContent='Запись не загрузилась. Нажмите динамик ещё раз.';
  else if(button.getAttribute('aria-busy')!=='true')$('example-status').textContent='';
}
function pronounceExample(){
  const example=currentExample(),recording=currentExampleRecording(),button=$('speak-example');
  if(!example||!recording||button.disabled||button.getAttribute('aria-busy')==='true')return;
  recordedSpeech.stop();
  const key=shownExampleKey;
  playingExampleKey=key;
  button.setAttribute('aria-busy','true');
  button.setAttribute('aria-label',`Остановить пример: ${example.en}`);
  $('example-status').textContent='Загружаем запись…';
  const path=failedRecordings.has(recording.key)?`${recording.path}?retry=${Date.now()}`:recording.path;
  recordedSpeech.play(assetUrl(path),{rate:state.rate,
    onStart:()=>{button.dataset.playing='true';failedRecordings.delete(recording.key);if(shownExampleKey===key)$('example-status').textContent='Звучит пример';},
    onFinish:()=>{
      playingExampleKey=null;delete button.dataset.playing;button.removeAttribute('aria-busy');
      button.setAttribute('aria-label',`Озвучить пример голосом Ryan: ${example.en}`);
      updateExampleAudio();
    },
    onError:()=>{failedRecordings.add(recording.key);if(shownExampleKey===key)updateExampleAudio();}
  });
}
async function fetchOptionalJson(path){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15_000);
  try{
    const response=await fetch(`${assetUrl(path)}?sync=${Date.now()}`,{cache:'no-store',signal:controller.signal});
    if(!response.ok)throw new Error('Optional examples unavailable');
    return await response.json();
  }finally{clearTimeout(timeout);}
}
function refreshExamples(){
  if(exampleManifestRequest)return exampleManifestRequest;
  exampleManifestRequest=(async()=>{
    const [text,audio]=await Promise.allSettled([fetchOptionalJson(EXAMPLES_MANIFEST),fetchOptionalJson(EXAMPLES_AUDIO_MANIFEST)]);
    if(text.status==='fulfilled'){
      const next=await validateExamples(text.value,byId);
      if(next)examples=next;
    }
    if(audio.status==='fulfilled'){
      const next=validateExampleAudio(audio.value,examples);
      if(next)exampleRecordings=next;
    }
    // An old index never enables an old sentence after the text has changed.
    renderExample();
  })().catch(()=>{}).finally(()=>{exampleManifestRequest=null;});
  return exampleManifestRequest;
}

function voiceData(){return {englexRecordings,englexRyanIds,wordAudioCorrections:state.wordAudioCorrections};}
function selectedVoice(){return VOICE_OPTIONS.find(voice=>voice.uri===state.voiceURI)||VOICE_OPTIONS[0];}
function refreshVoices(){
  const select=$('voice-select');select.replaceChildren(...VOICE_OPTIONS.map(voice=>new Option(voice.label,voice.uri)));select.value=state.voiceURI;
  updateCardVoiceNote();updateVoiceCoverage();
}
// A failed request is retryable; it does not remove a published Ryan recording.
function getRecording(card){return recordingForVoice({cardId:card?.id,word:card?.word,voiceURI:state.voiceURI,...voiceData()});}
function canPlayRecording(card){return !!getRecording(card);}
function updateVoiceCoverage(){
  const count=n=>n.toLocaleString('ru-RU');
  $('voice-coverage').textContent=VOICE_OPTIONS.map(voice=>`${voice.label}: ${count(voiceCardIds(voice.uri,voiceData()).size)} из ${count(state.cards.length)} карточек.`).join(' ');
  const synthesized=[...englexRyanIds].filter(id=>!englexRecordings.has(id)).length;
  $('englex-voice-provenance').textContent=`Ryan: ${count(englexRecordings.size)} оригинальных записей Englex; ${count(synthesized)} дополнительных записей синтезированы голосом Ryan (Microsoft Edge).`;
}
function updateCardVoiceNote(){
  const recording=getRecording(current());
  let status=recording?'Выбран для всей коллекции.':voiceLoadStatus.get(state.voiceURI)==='loading'?'Загружаем доступные записи…':'Запись Ryan для этой карточки пока недоступна.';
  const candidate=getRecording(current());
  if(candidate&&failedRecordings.has(candidate.key))status='Запись не загрузилась. Нажмите на динамик ещё раз.';
  $('card-voice-note').textContent=status;
  $('card-voice-note').hidden=status==='Выбран для всей коллекции.';
}
function voiceTestCard(){
  const card=current();
  if(getRecording(card))return card;
  for(const id of voiceCardIds(state.voiceURI,voiceData())){const candidate=byId.get(id);if(getRecording(candidate))return candidate;}
  return null;
}
function selectVoice(value){
  if(!VOICE_OPTIONS.some(voice=>voice.uri===value))return;
  state.voiceURI=value;resetSpeech();save();
}
function updateAudioButtons(){
  updateExampleAudio();
  if($('speak-front').getAttribute('aria-busy')!=='true')$('speak-front').disabled=!canPlayRecording(current());
  if($('test-voice').getAttribute('aria-busy')!=='true')$('test-voice').disabled=!voiceTestCard();
  const sample=voiceTestCard();
  const sampleRecording=getRecording(sample);
  const sourceNote=sampleRecording?.source==='generated'?' · синтез Ryan (Microsoft Edge)':sampleRecording?.source==='englex-ai'?' · оригинальная запись Englex':'';
  $('voice-test-note').textContent=sample?`Будет звучать: ${speechText(sample.word)}${sourceNote}`:'Записей выбранного голоса пока нет.';
  const recording=getRecording(current());
  if(!recordedSpeech.job){
    $('audio-reset').textContent=recording?'Перезапустить звук':'Обновить озвучку';
    $('audio-reset').hidden=!current()||!!recording&&!failedRecordings.has(recording.key);
  }
  updateCardVoiceNote();
}
function showWordAudioState(card,playing){
  const label=playing?'Остановить озвучку слова':'Озвучить слово голосом Ryan';
  $('speak-front').setAttribute('aria-label',`${label}: ${speechText(card.word)}`);
}
function pronounce(card,button){
  if(!card||button.disabled||button.getAttribute('aria-busy')==='true')return;
  const recording=getRecording(card);
  if(!recording){updateAudioButtons();return;}
  // Begin recorded playback in this click handler to preserve mobile activation.
  recordedSpeech.stop();
  button.setAttribute('aria-busy','true');$('audio-reset').hidden=false;
  if(button===$('speak-front'))showWordAudioState(card,true);
  $('audio-status').textContent=`Загружаем ${recording.label}: ${speechText(card.word)}…`;
  // Bypass a cached failed response on the next user-initiated attempt.
  const path=failedRecordings.has(recording.key)?`${recording.path}${recording.path.includes('?')?'&':'?'}retry=${Date.now()}`:recording.path;
  recordedSpeech.play(assetUrl(path),{rate:state.rate,
    onStart:()=>{
      button.dataset.playing='true';
      failedRecordings.delete(recording.key);updateCardVoiceNote();$('audio-status').textContent=`${recording.label}: ${speechText(card.word)}`;
    },
    onFinish:()=>{
      delete button.dataset.playing;button.removeAttribute('aria-busy');
      if(button===$('speak-front'))showWordAudioState(card,false);
      $('audio-status').textContent='';$('audio-reset').hidden=true;updateAudioButtons();
    },
    onError:()=>{failedRecordings.add(recording.key);updateAudioButtons();
      $('audio-status').textContent='Не удалось загрузить запись Ryan. Проверьте подключение и нажмите на динамик ещё раз.';$('audio-reset').hidden=false;
    }
  });
}
function resetSpeech(){
  recordedSpeech.stop();
  refreshVoices();updateAudioButtons();$('audio-status').textContent='Нажмите на динамик рядом с английским выражением.';
  // New cards may arrive before their audio index, or the index may time out.
  // An explicit retry must refresh it immediately, not wait for the next timer.
  void refreshVoiceManifests();
  void refreshExamples();
}
// A second tap stops the clip owned by this speaker, including a pending load.
function toggleRecording(button,start){
  if(button.getAttribute('aria-busy')==='true')recordedSpeech.stop();
  else start();
}
function bindEvents(){
  $('flip').addEventListener('click',()=>flip());$('flashcard').addEventListener('click',e=>{if(e.target.closest('button,#card-example')||getSelection()?.toString())return;flip();});
  $('speak-example').addEventListener('click',()=>toggleRecording($('speak-example'),pronounceExample));
  $('example-reveal').addEventListener('click',()=>{const show=$('example-translation').hidden;$('example-translation').hidden=!show;$('example-note').hidden=!show||!currentExample()?.note;$('example-reveal').setAttribute('aria-expanded',String(show));$('example-reveal').textContent=show?'Скрыть перевод примера':'Перевод примера';});
  $('previous').addEventListener('click',()=>move(-1));$('next').addEventListener('click',()=>move(1));
  $('mark-review').addEventListener('click',()=>mark('review'));$('mark-known').addEventListener('click',()=>mark('known'));
  $('star-front').addEventListener('click',toggleStar);
  const wordSpeaker=$('speak-front');
  wordSpeaker.addEventListener('click',()=>toggleRecording(wordSpeaker,()=>pronounce(current(),wordSpeaker)));
  $('test-voice').addEventListener('click',()=>pronounce(voiceTestCard(),$('test-voice')));
  $('audio-reset').addEventListener('click',resetSpeech);
  document.querySelectorAll('[data-deck]').forEach(b=>b.addEventListener('click',()=>{state.pendingCurrentId=null;state.deck=b.dataset.deck;document.querySelectorAll('[data-deck]').forEach(t=>{t.classList.toggle('active',t===b);t.setAttribute('aria-pressed',String(t===b));});applyFilters();save();}));
  const search=$('search'),searchBar=$('search-bar');
  search.addEventListener('focus',()=>showSearchResults(true));
  search.addEventListener('click',()=>showSearchResults(true));
  search.addEventListener('input',()=>{setSearchQuery(search.value);showSearchResults(true);});
  search.addEventListener('keydown',e=>{
    if(e.isComposing||!state.query||!state.filtered.length)return;
    if(e.key==='ArrowDown'){
      e.preventDefault();showSearchResults(true);
      $('search-results').querySelector('button')?.focus();
    }else if(e.key==='Enter'){
      e.preventDefault();chooseResult(state.filtered[0]);
    }
  });
  searchBar.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&phoneMedia.matches&&!$('search-results').hidden){
      e.preventDefault();search.focus();showSearchResults(false);
    }
  });
  function dismissResults(e){
    if(mobileResultsOpen&&!searchBar.contains(e.target))showSearchResults(false);
  }
  // The list takes up space on a phone. Let the tapped control receive its
  // click before collapsing the list and moving that control on screen.
  document.addEventListener('click',dismissResults);
  document.addEventListener('keyup',e=>{if(e.key==='Tab')dismissResults(e);});
  $('level-filter').addEventListener('change',event=>changeLevel(event.target.value));
  $('kind-filter').addEventListener('change',()=>{state.pendingCurrentId=null;state.kind=$('kind-filter').value;applyFilters();save();});
  $('sort-order').addEventListener('change',()=>{state.pendingCurrentId=null;state.sort=$('sort-order').value;applyFilters();save();});
  $('clear-filters').addEventListener('click',()=>{state.pendingCurrentId=null;state.kind='all';state.level='all';state.deck='all';$('level-filter').value='all';$('search').value='';$('kind-filter').value='all';document.querySelectorAll('[data-deck]').forEach(button=>{const active=button.dataset.deck==='all';button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});if(state.query)setSearchQuery('');else applyFilters(current()?.id||currentId);});
  $('shuffle').addEventListener('click',()=>{state.pendingCurrentId=null;for(let i=state.filtered.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[state.filtered[i],state.filtered[j]]=[state.filtered[j],state.filtered[i]];}state.index=0;renderResults();renderCard();toast('Карточки перемешаны');});
  $('settings-open').addEventListener('click',()=>{refreshVoices();$('settings-dialog').showModal();});
  $('install-help').addEventListener('click',()=>{$('install-dialog').showModal();});
  $('install-open').addEventListener('click',()=>{$('install-dialog').showModal();});
  $('collection-open').addEventListener('click',openCollection);
  $('collection-apply').addEventListener('click',closeCollection);
  $('voice-select').addEventListener('change',()=>selectVoice($('voice-select').value));
  $('speech-rate').addEventListener('input',()=>{state.rate=Number($('speech-rate').value);$('rate-label').textContent=state.rate.toLocaleString('ru-RU')+'×';save();});
  $('export-progress').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({...progress(),exportedAt:new Date().toISOString()},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='englex-pocket-progress.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('settings-status').textContent='Копия содержит ваши отметки и избранное.';});
  $('import-open').addEventListener('click',()=>$('import-progress').click());
  $('import-progress').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>2*1024*1024)throw new Error('Файл слишком большой. Выберите копию прогресса Englex Pocket.');const raw=JSON.parse(await file.text());const p=sanitizeProgress(raw,new Set(byId.keys()),{preserveUnknown:true});p.stars.forEach(id=>state.stars.add(id));Object.assign(state.ratings,p.ratings);if(['all','L','M','H','U'].includes(raw.level))changeLevel(p.level);else{save();applyFilters(current()?.id);}$('settings-status').textContent='Прогресс добавлен. Остальные ваши отметки сохранены.';}catch(error){$('settings-status').textContent=error.message || 'Не удалось прочитать копию.';}finally{e.target.value='';}});
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||document.querySelector('dialog[open]')||e.target.closest('input,select,textarea'))return;
    if(e.key==='/'){e.preventDefault();search.focus();showSearchResults(true);return;}
    if(e.target.closest('button,a'))return;
    if(e.key===' '){e.preventDefault();flip();}
    if(e.key==='ArrowRight'){e.preventDefault();move(1);}
    if(e.key==='ArrowLeft'){e.preventDefault();move(-1);}
  });
  if(/android/i.test(navigator.userAgent))$('install-steps').replaceChildren(...['В Chrome откройте меню ⋮.','Выберите «Добавить на главный экран» или «Установить приложение».','Подтвердите добавление.'].map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));
}

bindEvents();
syncPhoneLayout();syncInstalledState();
phoneMedia.addEventListener('change',syncPhoneLayout);
matchMedia('(display-mode: standalone)').addEventListener('change',syncInstalledState);
refreshVoices();updateAudioButtons();
async function fetchCollection(){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15_000);
  const options={cache:'no-store',signal:controller.signal};
  // A unique query also avoids stale shared/CDN caches after Pages deploys.
  const freshAsset=path=>`${assetUrl(path)}?sync=${Date.now()}`;
  try{
    const response=await fetch(freshAsset('dictionary.json'),options);
    if(!response.ok)throw new Error('Не удалось загрузить словарь.');
    return await response.json();
  }finally{clearTimeout(timeout);controller.abort();}
}
function installCollection(data,initial){
  const info=data?.metadata,cards=data?.cards;
  if(!info||!Number.isInteger(info.count)||!Array.isArray(cards)||cards.length!==info.count||
    typeof info.from!=='string'||typeof info.through!=='string'||cards.some(c=>!c||
      typeof c.id!=='string'||!/^[a-f0-9]{20}$/.test(c.id)||!['word','collocation','phrasal'].includes(c.kind)||
      !['word','translation','ipa','added','lists'].every(key=>typeof c[key]==='string')||!c.word.trim()))
    throw new Error('Словарь загружен не полностью.');
  const nextIds=new Set(cards.map(c=>c.id));
  if(nextIds.size!==cards.length)throw new Error('В словаре повторяются идентификаторы.');
  // A delayed older deployment must never remove cards or their saved progress.
  if(!initial&&state.cards.some(c=>!nextIds.has(c.id)))throw new Error('Получена устаревшая версия словаря.');
  const signature=JSON.stringify(data),changed=signature!==collectionSignature;
  const returningId=state.pendingCurrentId&&nextIds.has(state.pendingCurrentId)?state.pendingCurrentId:null;
  const preferredId=returningId||current()?.id||currentId,wasFlipped=state.flipped&&!returningId;
  if(returningId)state.pendingCurrentId=null;
  const added=cards.reduce((n,c)=>n+Number(!byId.has(c.id)),0);
  if(changed){
    state.cards=cards.map((c,order)=>({...c,order,level:levelFor(c.id),search:normalizeText(`${c.word} ${c.translation} ${c.lists}`)}));
    byId=new Map(state.cards.map(c=>[c.id,c]));metadata=info;
    const levels=levelCounts(cards);
    for(const option of $('level-filter').options){
      option.dataset.name??=option.textContent;
      option.textContent=option.dataset.name+' · '+levels[option.value].toLocaleString('ru-RU');
    }
    collectionSignature=signature;
  }
  if(initial)loadProgress();
  refreshVoices();updateAudioButtons();
  $('source-info').textContent=`Все ${metadata.count.toLocaleString('ru-RU')} записи из вашего Englex за ${formatDate(metadata.from)}–${formatDate(metadata.through)}. Переводы сохранены из исходного словаря; транскрипция показана там, где она была в экспорте.`;
  $('collection-note').textContent=`Englex · ${formatDate(metadata.from)}–${formatDate(metadata.through)}`;
  if(initial){
    document.querySelectorAll('[data-deck]').forEach(button=>{const active=button.dataset.deck===state.deck;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
    $('level-filter').value=state.level;$('kind-filter').value=state.kind;$('sort-order').value=state.sort;$('speech-rate').value=state.rate;$('rate-label').textContent=state.rate.toLocaleString('ru-RU')+'×';
    $('load-state').hidden=true;applyFilters(currentId);
  }else if(changed){
    applyFilters(preferredId);
    if(wasFlipped&&current()?.id===preferredId)flip(true);
    if(added)toast(`Новых карточек: ${added.toLocaleString('ru-RU')}`);
  }
}
// Optional voice metadata never delays opening or refreshing the dictionary.
let voiceManifestRequest=null;
function refreshVoiceManifests(){
  if(voiceManifestRequest)return voiceManifestRequest;
  const manifests=[
    {uri:ENGLEX_AI_VOICE_URI,path:ENGLEX_AI_MANIFEST,validate:validateEnglexAIManifest,previous:()=>new Set(englexRecordings.keys()),install:next=>{englexRecordings=next;}},
    {uri:ENGLEX_AI_VOICE_URI,path:ENGLEX_RYAN_MANIFEST,validate:validateEnglexRyanManifest,previous:()=>englexRyanIds,install:next=>{englexRyanIds=next;}},
    {uri:ENGLEX_AI_VOICE_URI,path:WORD_AUDIO_CORRECTIONS,validate:validateWordAudioCorrections,previous:()=>new Set(state.wordAudioCorrections?.keys()),install:next=>{state.wordAudioCorrections=next;}}
  ];
  const sourceStates=new Map(manifests.map(manifest=>[manifest.path,'loading']));
  voiceManifestRequest=Promise.allSettled(manifests.map(async manifest=>{
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15_000);
    try{
      const response=await fetch(`${assetUrl(manifest.path)}?sync=${Date.now()}`,{cache:'no-store',signal:controller.signal});
      if(!response.ok)throw new Error('Audio index unavailable');
      const next=manifest.validate(await response.json(),new Set(byId.keys()));
      if(next===null)throw new Error('Invalid audio index');
      // A delayed older deployment must not discard already available recordings.
      const previous=manifest.previous();
      const nextIds=next instanceof Map?new Set(next.keys()):next;
      if([...previous].some(id=>!nextIds.has(id)))throw new Error('Stale audio index');
      manifest.install(next);sourceStates.set(manifest.path,'ready');
    }catch{
      sourceStates.set(manifest.path,'unavailable');
    }finally{
      clearTimeout(timeout);
      const states=manifests.filter(item=>item.uri===manifest.uri).map(item=>sourceStates.get(item.path));
      voiceLoadStatus.set(manifest.uri,voiceCardIds(manifest.uri,voiceData()).size?'ready':states.includes('loading')?'loading':states.includes('ready')?'ready':'unavailable');
      refreshVoices();updateAudioButtons();
    }
  })).finally(()=>{voiceManifestRequest=null;});
  return voiceManifestRequest;
}
function refreshCollection(initial=false){
  if(collectionRequest)return collectionRequest;
  if(!initial&&(!metadata||document.visibilityState==='hidden'||navigator.onLine===false||
    Date.now()-lastCollectionAttempt<COLLECTION_REFRESH_DELAY))return Promise.resolve();
  lastCollectionAttempt=Date.now();
  collectionRequest=fetchCollection().then(data=>{installCollection(data,initial);void refreshVoiceManifests();void refreshExamples();}).finally(()=>{collectionRequest=null;});
  return collectionRequest;
}
function refreshWhenActive(){
  // Connectivity or deployment errors leave the currently open collection usable.
  void refreshCollection().catch(()=>{});
  // Audio recovery is independent of the dictionary refresh throttle.
  if(metadata&&document.visibilityState!=='hidden'&&navigator.onLine!==false)void refreshVoiceManifests();
  if(metadata&&document.visibilityState!=='hidden'&&navigator.onLine!==false)void refreshExamples();
}
async function init(){
  try{await refreshCollection(true);}
  catch(error){$('load-state').replaceChildren();const h=document.createElement('h2');h.textContent='Не удалось открыть коллекцию';const p=document.createElement('p');p.textContent='Проверьте соединение с интернетом и повторите.';const b=document.createElement('button');b.className='secondary-button';b.textContent='Попробовать ещё раз';b.addEventListener('click',()=>location.reload());$('load-state').append(h,p,b);}
}
document.addEventListener('visibilitychange',refreshWhenActive);
window.addEventListener('pageshow',refreshWhenActive);
window.addEventListener('online',refreshWhenActive);
setInterval(refreshWhenActive,5*60_000);
setInterval(()=>{if(metadata&&document.visibilityState!=='hidden'&&navigator.onLine!==false)void refreshVoiceManifests();},COLLECTION_REFRESH_DELAY);
init();
if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(metadata){lastCollectionAttempt=0;refreshWhenActive();}
  });
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(registration=>{
    let lastCheck=Date.now();
    const checkForUpdate=()=>{
      if(navigator.onLine===false || document.visibilityState==='hidden' || Date.now()-lastCheck<300000)return;
      lastCheck=Date.now();
      void registration.update().catch(()=>{});
    };
    setInterval(checkForUpdate,300000);
    window.addEventListener('online',checkForUpdate);
    document.addEventListener('visibilitychange',checkForUpdate);
    if(navigator.serviceWorker.controller)$('offline-note').textContent='Словарь и уровни доступны без сети. Прослушанные записи Ryan сохраняются на устройстве.';
    return navigator.serviceWorker.ready;
  }).then(()=>{$('offline-note').textContent='Словарь и уровни доступны без сети. Прослушанные записи Ryan сохраняются на устройстве.';}).catch(()=>{});
}

