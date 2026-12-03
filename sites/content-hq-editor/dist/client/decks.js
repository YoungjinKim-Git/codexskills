const store = new Promise((resolve, reject) => {
  const request = indexedDB.open('content-hq-editor', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('decks', {keyPath:'id'});
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(new Error('브라우저에서 편집본 저장소를 열 수 없습니다.'));
});

export async function database(mode, action) {
  const db = await store;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('decks', mode);
    const request = action(transaction.objectStore('decks'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error('편집본을 저장하지 못했습니다.'));
  });
}

export function readEdits(id) {
  try { return JSON.parse(localStorage.getItem('content-hq:edits:'+id)); } catch { return null; }
}
export function editedDeck(deck) {
  const draft=readEdits(deck.id);
  if(!draft || !Array.isArray(draft.cards) || draft.cards.length!==deck.slides.length)return deck;
  return {...deck,caption:draft.caption??deck.caption,slides:deck.slides.map((slide,i)=>{
    const c=draft.cards[i];
    return {...slide,...c.nativeFields,type:c.sheet,headline:c.title,body:c.body,subtext:c.extra,emphasis:c.badge};
  })};
}
