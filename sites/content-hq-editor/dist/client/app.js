import {database,readEdits} from './decks.js';
import {createHub} from './hub.js';
let hub;
import { loadCatalog } from './templates.js';
import { openEditor, getCurrentDeck } from './editor.js';
import { initStudio } from './studio.js';

const el = id => document.getElementById(id);
const exampleId = 'editorial-example';
const recentKey = 'content-hq:last-edited';
let catalog, current, operation = 0, saveNumber = 0, timer;

function notice(message) {
  clearTimeout(timer);
  el('toast').textContent = message;
  el('toast').hidden = false;
  timer = setTimeout(() => el('toast').hidden = true, 4600);
}

async function save(deck) {
  const n = ++saveNumber;
  if (current?.id === deck.id) current = deck;
  el('save-status').textContent = '저장 중';
  const snapshot = structuredClone(deck);
  snapshot.updated = Date.now();
  try {
    await database('readwrite', records => records.put(snapshot));
    if (n === saveNumber) el('save-status').textContent = '이 기기에 저장됨';
  } catch (error) {
    el('save-status').textContent = '저장 실패';
    notice('기기의 저장 공간이나 브라우저 저장 권한을 확인하세요.');
    throw error;
  }
}

function sample() {
  return {id:exampleId,title:'한 장에 담는 하나의 이야기',style:'clean',account:'content.hq',accent:'#79ac46',hideAccount:false,overlay:true,opacity:.36,slides:[
    {type:'cover',headline:'한 장에 담는\n하나의 이야기',subtext:'콘텐츠 HQ 편집 노트',image_url:new URL('./media/editorial.webp',import.meta.url).href},
    {type:'content',headline:'먼저, 한 사람을 떠올려요',body:'이 카드를 읽을 사람은 지금 무엇이 궁금할까요?\n독자의 질문을 한 줄로 적으면 첫 장이 보입니다.'},
    {type:'content-list',headline:'보내기 전에 읽어볼 세 줄',body:'문구를 소리 내어 읽어 보세요.',item1:'첫 줄에서 주제가 보이나요?',item2:'한 장에 한 가지 이야기가 담겼나요?',item3:'마지막 문장이 다음 장으로 이어지나요?'},
    {type:'content-quote',headline:'좋은 문장은\n한 번 더 읽게 해요',body:'남기고 싶은 한 줄을 직접 써 보세요.'},
    {type:'cta',headline:'당신이 전하고 싶은\n이야기는 무엇인가요?',subtext:'완성한 카드를 PNG 또는 ZIP으로 받아보세요.'}
  ]};
}

function selectView(editing) {
  el('editor').hidden = !editing;
  el('studio').hidden = editing;
  for (const [id,active] of [['nav-edit',editing],['nav-home',!editing]]) {
    if (active) el(id).setAttribute('aria-current','page'); else el(id).removeAttribute('aria-current');
  }
  if (!editing) el('save-status').textContent = '';
}

async function listDecks() {
  const decks = await database('readonly', records => records.getAll());
  hub.setDecks(decks.map(deck=>({id:deck.id,channel:'cards',title:deck.title,
    brand:deck.brand || (/^mypet_/.test(deck.style)?'마이펫닥터':undefined),
    amount:deck.slides.length+'장',updated:Math.max(deck.updated||0,readEdits(deck.id)?.updated||0),open:()=>goDeck(deck)})));

}

async function goDeck(input) {
  const id = input.id || crypto.randomUUID();
  const previous = await database('readonly', records => records.get(id));
  current = previous || {...input,id};
  if (!previous) await save(current);
  localStorage.setItem(recentKey,id);
  if(/^mypet_0[123]$/.test(current.style)){location.assign('./edit.html?deck='+encodeURIComponent(id));return;}
  if (location.hash !== '#editor') location.hash = 'editor';
  else await route();
}

async function route() {
  const serial = ++operation;
  if (location.hash !== '#editor') {
    selectView(false);
    await listDecks();
    return;
  }
  if (!current) {
    const id = localStorage.getItem(recentKey) || exampleId;
    current = await database('readonly', records => records.get(id)) || sample();
    if (current.id === exampleId) await save(current);
  }
  if (serial !== operation) return;
  if(/^mypet_0[123]$/.test(current.style) && !new URLSearchParams(location.search).has('classic')){
    location.replace('./edit.html?deck='+encodeURIComponent(current.id));return;
  }
  selectView(true);
  await openEditor(current,{save,onError:notice});
}

async function importFile(file) {
  if (!file) return;
  if (file.size > 32*1024*1024) throw new Error('32MB 이하의 시안 JSON을 선택해 주세요.');
  const raw = JSON.parse((await file.text()).replace(/^\uFEFF/,''));
  const data = raw.deck || raw;
  const slides = Array.isArray(data) ? data : data.slides;
  if (!Array.isArray(slides) || !slides.length || slides.length>60 || slides.some(s=>!s || typeof s!=='object' || Array.isArray(s))) throw new Error('slides 배열이 있는 카드뉴스 JSON이 필요합니다.');
  let candidates = Object.keys(catalog).filter(style => slides.every(slide => !slide.type || Object.hasOwn(catalog[style].layouts,slide.type)));
  let style = data.style;
  if (!candidates.includes(style)) {
    if (!candidates.length) throw new Error('이 시안과 호환되는 속지 세트를 찾지 못했습니다.');
    style = candidates.length === 1 ? candidates[0] : await chooseStyle(candidates);
    if (!style) return;
  }
  const middle = Object.keys(catalog[style].layouts).find(k=>k!=='cover' && k!=='cta');
  const normalized = slides.map((slide,i) => {
    const result = {...slide,type:slide.type || (i===0?'cover':middle)};
    for (const key of ['image_url','second','image2_url','image3_url']) {
      if (result[key] && !/^data:image\/(png|jpeg|webp|gif|avif);base64,/i.test(result[key])) delete result[key];
    }
    return result;
  });
  await goDeck({...(!Array.isArray(data) ? data : {}),id:crypto.randomUUID(),style,slides:normalized,title:String(data.title || file.name.replace(/\.json$/i,''))});
  notice('시안을 불러왔습니다. 파일 경로로 지정된 사진은 편집기에서 다시 선택해 주세요.');
}

function chooseStyle(styles) {
  const dialog = document.createElement('dialog'), form = document.createElement('form'), label = document.createElement('label'), select = document.createElement('select'), create = document.createElement('button'), cancel = document.createElement('button');
  form.method='dialog'; label.textContent='시안에 사용할 템플릿 세트'; select.required=true;
  for (const style of styles) select.add(new Option(style+' · '+catalog[style].label,style));
  create.textContent='불러오기'; create.value='apply'; create.className='primary';
  cancel.textContent='취소'; cancel.value='cancel'; cancel.className='secondary';
  label.append(select); form.append(label,create,cancel); dialog.append(form); document.body.append(dialog);
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close',()=>{const choice=dialog.returnValue==='apply'?select.value:null;dialog.remove();resolve(choice);},{once:true}));
}

async function start() {
  catalog = await loadCatalog();
  hub=createHub(notice);
  await initStudio({catalog,openDeck:goDeck,notice,hub});
  el('open-feature').onclick = async () => {try{const res=await fetch('./media/mypet-example.json');if(!res.ok)throw Error('예시를 열 수 없습니다.');await goDeck(await res.json());}catch(e){notice(e.message)}};
  el('back-studio').onclick = () => {current=getCurrentDeck()||current; location.assign('./');};
  el('import-btn').onclick = () => el('import-file').click();
  el('import-file').onchange = async event => {try{await importFile(event.target.files[0]);}catch(error){notice(error.message);}finally{event.target.value='';}};
  for (const button of document.querySelectorAll('[data-close]')) button.onclick=()=>el(button.dataset.close).close();
  window.addEventListener('hashchange',()=>route().catch(error=>notice(error.message)));
  await route();
}
start().catch(error=>notice(error.message));
