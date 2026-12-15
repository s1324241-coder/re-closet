const DB_NAME = 'recloset-closet-v1';
const DB_VERSION = 2;
const CATEGORY_LABELS = {
  tops: 'トップス', bottoms: 'ボトムス', outerwear: 'アウター', onepiece: 'ワンピース',
  shoes: 'シューズ', bag: 'バッグ', accessories: '小物'
};
const SAMPLE_PHOTOS = {
  flat: 'https://images.pexels.com/photos/3927390/pexels-photo-3927390.jpeg?auto=compress&cs=tinysrgb&w=800',
  clothes: 'https://images.pexels.com/photos/3998646/pexels-photo-3998646.jpeg?auto=compress&cs=tinysrgb&w=800',
  winter: 'https://images.pexels.com/photos/14577586/pexels-photo-14577586.jpeg?auto=compress&cs=tinysrgb&w=800',
  shoe: 'https://images.pexels.com/photos/8408556/pexels-photo-8408556.jpeg?auto=compress&cs=tinysrgb&w=800',
  denim: 'https://images.pexels.com/photos/7752669/pexels-photo-7752669.jpeg?auto=compress&cs=tinysrgb&w=800',
  knit: 'https://images.pexels.com/photos/33742466/pexels-photo-33742466.jpeg?auto=compress&cs=tinysrgb&w=800',
  sneakers: 'https://images.pexels.com/photos/6777913/pexels-photo-6777913.jpeg?auto=compress&cs=tinysrgb&w=800',
  bag: 'https://images.pexels.com/photos/8502477/pexels-photo-8502477.jpeg?auto=compress&cs=tinysrgb&w=800'
};
const SAMPLE_ITEMS = [
  { id: 'sample-shirt', name: 'コットンオーバーシャツ', category: 'tops', colors: ['アイボリー'], pattern: '無地', seasons: ['春', '秋'], styleTags: ['ナチュラル', 'きれいめ'], description: '少しゆとりのあるシルエット。羽織りとしても。', imageUrl: SAMPLE_PHOTOS.flat },
  { id: 'sample-knit', name: 'ライトグレーニット', category: 'tops', colors: ['ライトグレー'], pattern: '無地', seasons: ['秋', '冬', '春'], styleTags: ['ベーシック'], description: '薄手で重ね着しやすいクルーネック。', imageUrl: SAMPLE_PHOTOS.knit },
  { id: 'sample-stripe', name: 'ボーダーカットソー', category: 'tops', colors: ['ネイビー', 'アイボリー'], pattern: 'ボーダー', seasons: ['春', '夏', '秋'], styleTags: ['カジュアル'], description: '細めのボーダーで合わせやすい一枚。', imageUrl: SAMPLE_PHOTOS.denim },
  { id: 'sample-denim', name: 'ストレートデニム', category: 'bottoms', colors: ['ブルー'], pattern: '無地', seasons: ['春', '夏', '秋', '冬'], styleTags: ['カジュアル', 'ベーシック'], description: 'すっきり見えるストレートシルエット。', imageUrl: SAMPLE_PHOTOS.denim },
  { id: 'sample-trousers', name: 'タックワイドパンツ', category: 'bottoms', colors: ['チャコール'], pattern: '無地', seasons: ['春', '秋', '冬'], styleTags: ['きれいめ'], description: '落ち感があり、トップスを選ばない。', imageUrl: SAMPLE_PHOTOS.winter },
  { id: 'sample-jacket', name: 'ベージュテーラードジャケット', category: 'outerwear', colors: ['ベージュ'], pattern: '無地', seasons: ['春', '秋'], styleTags: ['きれいめ', 'トラッド'], description: 'カジュアルな服に一枚重ねても。', imageUrl: SAMPLE_PHOTOS.winter },
  { id: 'sample-sneakers', name: 'レザースニーカー', category: 'shoes', colors: ['オフホワイト'], pattern: '無地', seasons: ['春', '夏', '秋', '冬'], styleTags: ['ベーシック'], description: '歩く日にも頼れるシンプルな一足。', imageUrl: SAMPLE_PHOTOS.sneakers },
  { id: 'sample-bag', name: 'レザートート', category: 'bag', colors: ['ブラウン'], pattern: '無地', seasons: ['春', '夏', '秋', '冬'], styleTags: ['ベーシック', 'きれいめ'], description: '装いを選ばないシンプルなレザーバッグ。', imageUrl: SAMPLE_PHOTOS.bag }
];

const memoryStore = { items: [], outfits: [], meta: [] };
const imageObjectUrls = new Map();
const state = {
  db: null,
  items: [],
  favorites: [],
  view: 'home',
  category: 'all',
  search: '',
  anchorItemId: '',
  selectedPhotoBlob: null,
  selectedPhotoDataUrl: '',
  selectedStyle: '自然体',
  suggestions: [],
  aiAvailable: false,
  toastTimer: null
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

document.addEventListener('DOMContentLoaded', init);

async function init() {
  bindEvents();
  $('#todayLabel').textContent = formatToday();
  $('#homeTitle').textContent = greeting();
  state.db = await openDatabase();
  if (!state.db) showToast('このブラウザでは一時データで表示します。保存にはIndexedDBが必要です。');
  await loadData();
  await refreshAiStatus();
  renderAll();
}

function bindEvents() {
  document.addEventListener('click', handleClick);
  $('#closetSearch').addEventListener('input', (event) => {
    state.search = event.target.value.trim().toLocaleLowerCase('ja');
    renderCloset();
  });
  $('#anchorItemOptions').addEventListener('change', (event) => {
    const input = event.target.closest('input[name="anchorItemId"]');
    if (!input) return;
    state.anchorItemId = input.value;
    $$('.anchor-item', $('#anchorItemOptions')).forEach((option) => {
      option.classList.toggle('is-selected', $('input', option).checked);
    });
  });
  $('#itemPhoto').addEventListener('change', handlePhotoSelect);
  $('#analyzeButton').addEventListener('click', analyzeCurrentItem);
  $('#itemForm').addEventListener('submit', saveNewItem);
  $('#stylistForm').addEventListener('submit', generateOutfits);
  $('#resetDemoButton').addEventListener('click', resetDemoData);
  $$('.mood-chip').forEach((button) => button.addEventListener('click', () => {
    state.selectedStyle = button.dataset.style;
    $$('.mood-chip').forEach((chip) => chip.classList.toggle('is-selected', chip === button));
  }));
  $$('.filter-chip').forEach((button) => button.addEventListener('click', () => {
    state.category = button.dataset.category;
    $$('.filter-chip').forEach((chip) => chip.classList.toggle('is-selected', chip === button));
    renderCloset();
  }));
  $$('.modal').forEach((dialog) => dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  }));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeAllDialogs();
    if (event.key === 'Enter' && event.target.matches('[data-item-id]')) openItemDetail(event.target.dataset.itemId);
  });
}

function handleClick(event) {
  if (openItemDetailEvent(event)) return;
  const viewButton = event.target.closest('[data-view]');
  if (viewButton) {
    navigate(viewButton.dataset.view);
    return;
  }
  const actionButton = event.target.closest('[data-action]');
  if (actionButton) {
    if (actionButton.dataset.action === 'add-item') openItemDialog();
    if (actionButton.dataset.action === 'save-daily') toggleFavorite(makeDailyOutfit());
    return;
  }
  const closeButton = event.target.closest('[data-close]');
  if (closeButton) {
    document.getElementById(closeButton.dataset.close)?.close();
    return;
  }
  const saveButton = event.target.closest('[data-save-outfit]');
  if (saveButton) {
    const outfit = state.suggestions.find((entry) => entry.id === saveButton.dataset.saveOutfit)
      || state.favorites.find((entry) => entry.id === saveButton.dataset.saveOutfit);
    if (outfit) toggleFavorite(outfit);
    return;
  }
  const itemCard = event.target.closest('[data-item-id]');
  if (itemCard) openItemDetail(itemCard.dataset.itemId);
}

function navigate(view) {
  if (!['home', 'closet', 'stylist', 'favorites'].includes(view)) return;
  $('#detailDialog').close();
  state.view = view;
  const labels = { home: 'ホーム', closet: 'クローゼット', stylist: 'コーデをつくる', favorites: 'お気に入り' };
  $$('.view').forEach((section) => {
    const active = section.id === `view-${view}`;
    section.classList.toggle('is-visible', active);
    section.hidden = !active;
  });
  $$('[data-view]').forEach((button) => {
    if (!button.matches('.nav-link, .mobile-nav button')) return;
    const active = button.dataset.view === view;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $('#currentSectionName').textContent = labels[view];
  if (view === 'closet') renderCloset();
  if (view === 'favorites') renderFavorites();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openDatabase() {
  return new Promise((resolve) => {
    if (!('indexedDB' in window)) return resolve(null);
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('items')) database.createObjectStore('items', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('outfits')) database.createObjectStore('outfits', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('meta')) database.createObjectStore('meta', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function dbGetAll(storeName) {
  if (!state.db) return Promise.resolve([...memoryStore[storeName]]);
  return new Promise((resolve, reject) => {
    const request = state.db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function dbGet(storeName, id) {
  if (!state.db) return Promise.resolve(memoryStore[storeName].find((entry) => entry.id === id));
  return new Promise((resolve, reject) => {
    const request = state.db.transaction(storeName, 'readonly').objectStore(storeName).get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbPut(storeName, value) {
  if (!state.db) {
    const store = memoryStore[storeName];
    const index = store.findIndex((entry) => entry.id === value.id);
    if (index >= 0) store[index] = value;
    else store.push(value);
    return Promise.resolve(value);
  }
  return new Promise((resolve, reject) => {
    const request = state.db.transaction(storeName, 'readwrite').objectStore(storeName).put(value);
    request.onsuccess = () => resolve(value);
    request.onerror = () => reject(request.error);
  });
}

function dbDelete(storeName, id) {
  if (!state.db) {
    memoryStore[storeName] = memoryStore[storeName].filter((entry) => entry.id !== id);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const request = state.db.transaction(storeName, 'readwrite').objectStore(storeName).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function dbClear(storeName) {
  if (!state.db) {
    memoryStore[storeName] = [];
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const request = state.db.transaction(storeName, 'readwrite').objectStore(storeName).clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function loadData() {
  try {
    state.items = await dbGetAll('items');
    state.favorites = await dbGetAll('outfits');
    const initialized = await dbGet('meta', 'demo-seeded');
    if (!initialized) {
      if (state.items.length === 0) {
        for (const [index, item] of SAMPLE_ITEMS.entries()) {
          await dbPut('items', { ...item, createdAt: Date.now() + SAMPLE_ITEMS.length - index, sample: true });
        }
        state.items = await dbGetAll('items');
      }
      await dbPut('meta', { id: 'demo-seeded', value: true });
    }
    state.items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch (_error) {
    state.items = [...SAMPLE_ITEMS];
    state.favorites = [];
    showToast('このブラウザでは保存できないため、一時データで表示しています。');
  }
}

async function refreshAiStatus() {
  try {
    const response = await fetch('/api/status');
    if (!response.ok) throw new Error('status unavailable');
    const status = await response.json();
    state.aiAvailable = Boolean(status.aiAvailable);
    const element = $('#aiStatus');
    element.classList.toggle('is-ready', state.aiAvailable);
    element.classList.toggle('is-demo', !state.aiAvailable);
    $('span', element).textContent = state.aiAvailable ? 'AI設定済み' : 'サンプルモード';
  } catch (_error) {
    state.aiAvailable = false;
    $('#aiStatus').classList.add('is-demo');
    $('span', $('#aiStatus')).textContent = 'サンプルモード';
  }
}

function renderAll() {
  renderCounters();
  renderHome();
  renderCloset();
  renderAnchorItems();
  renderFavorites();
}

function renderCounters() {
  const count = state.items.length;
  $('#homeItemCount').textContent = String(count).padStart(2, '0');
  $('#sideItemCount').textContent = `${count}着を登録中`;
  $('#closetHeadingCount').textContent = `${count} ITEMS`;
  $('#settingsItemCount').textContent = `${count}着`;
  $('#settingsFavoriteCount').textContent = `${state.favorites.length}件`;
  $('#favoriteCount').textContent = `${String(state.favorites.length).padStart(2, '0')} LOOKS`;
}

function renderHome() {
  const thumbnails = $('#homeThumbnails');
  thumbnails.innerHTML = state.items.slice(0, 4).map((item) => `
    <span class="summary-thumb"><img src="${escapeHtml(imageSource(item))}" alt="${escapeHtml(item.name)}" loading="lazy"></span>`).join('');
  decorateImages(thumbnails);

  if (state.items.length < 3) {
    const cover = state.items[0];
    const remaining = Math.max(0, 3 - state.items.length);
    $('#dailyCard').innerHTML = `
      <div class="daily-image"><img src="${escapeHtml(imageSource(cover))}" alt="クローゼットに登録した服" loading="lazy"></div>
      <div class="daily-copy"><p class="eyebrow">YOUR NEXT STYLE STARTS HERE</p><h3>${state.items.length ? 'あと少しで、コーデを提案できます' : '最初の一着を登録しよう'}</h3><p>${state.items.length ? `あと${remaining}着ほど登録すると、手持ちの服を組み合わせた提案を試せます。` : '写真か商品名から登録。あなたのクローゼットをつくりましょう。'}</p></div>
      <div class="daily-action"><button class="button button-outline" type="button" data-action="add-item">＋ 服を登録する</button></div>`;
    decorateImages($('#dailyCard'));
    return;
  }

  const outfit = makeDailyOutfit();
  const cover = state.items.find((item) => item.category === 'outerwear') || state.items[0];
  const pieces = outfit.itemIds.map((id) => state.items.find((item) => item.id === id)).filter(Boolean);
  const saved = state.favorites.some((favorite) => favorite.id === outfit.id);
  $('#dailyCard').innerHTML = `
    <div class="daily-image"><img src="${escapeHtml(imageSource(cover))}" alt="${escapeHtml(`${itemCategoryLabel(cover)}：${cover?.name || 'クローゼットの服'}`)}" loading="lazy"><span>${escapeHtml(itemCategoryLabel(cover))}</span></div>
    <div class="daily-copy"><p class="eyebrow">A NOTE FOR TODAY</p><h3>${escapeHtml(outfit.title)}</h3><p>${escapeHtml(outfit.reason)}</p><div class="outfit-pieces daily-outfit-pieces" aria-label="今日のコーデに使うアイテム">${outfitPiecesMarkup(pieces)}</div><div class="daily-meta"><span class="meta-pill">${escapeHtml(outfit.occasion)}</span><span class="meta-pill">服 ${outfit.itemIds.length}点</span><span class="meta-pill">${state.aiAvailable ? 'AIスタイリスト' : 'サンプル提案'}</span></div></div>
    <div class="daily-action"><button class="button button-outline" type="button" data-action="save-daily">${saved ? '♡ 保存済み' : '♡ お気に入りに保存'}</button></div>`;
  decorateImages($('#dailyCard'));
}

function makeDailyOutfit() {
  const top = firstCategory('tops', 0);
  const bottom = firstCategory('bottoms', 0);
  const outer = firstCategory('outerwear', 0);
  const shoe = firstCategory('shoes', 0);
  const ids = [top, bottom, outer, shoe].filter(Boolean).map((item) => item.id);
  return {
    id: 'daily-look', title: 'いつもの服に、軽やかな重ね着を', itemIds: ids,
    reason: 'ベーシックな色を軸に、羽織りで温度調節。歩きやすい靴で一日を心地よく。',
    palette: 'ニュートラル', stylingTip: '袖を少しだけまくると、抜け感が生まれます。',
    occasion: '今日のおでかけ', weather: '手動で設定', temperature: 18, demo: true
  };
}

function renderCloset() {
  const filtered = state.items.filter((item) => {
    const matchesCategory = state.category === 'all' || item.category === state.category;
    const haystack = `${item.name} ${(item.colors || []).join(' ')} ${item.pattern || ''}`.toLocaleLowerCase('ja');
    return matchesCategory && (!state.search || haystack.includes(state.search));
  });
  $('#closetGrid').innerHTML = filtered.map(itemCardMarkup).join('');
  $('#closetEmpty').hidden = state.items.length > 0;
  if (state.items.length > 0 && filtered.length === 0) {
    $('#closetGrid').innerHTML = '<div class="search-empty">該当する服が見つかりませんでした。</div>';
    $('.search-empty').style.cssText = 'grid-column:1/-1;padding:48px 10px;color:#838176;text-align:center;font-size:11px';
  }
  decorateImages($('#closetGrid'));
}

function renderAnchorItems() {
  if (!state.items.some((item) => item.id === state.anchorItemId)) {
    state.anchorItemId = '';
  }
  const container = $('#anchorItemOptions');
  const unspecified = `<label class="anchor-item anchor-item-unspecified ${state.anchorItemId ? '' : 'is-selected'}">
      <input type="radio" name="anchorItemId" value="" ${state.anchorItemId ? '' : 'checked'}>
      <span class="anchor-item-visual anchor-item-unspecified-copy"><b>指定しない</b><small>クローゼット全体から提案</small></span>
    </label>`;
  container.innerHTML = unspecified + state.items.map((item) => {
    const selected = item.id === state.anchorItemId;
    return `<label class="anchor-item ${selected ? 'is-selected' : ''}">
      <input type="radio" name="anchorItemId" value="${escapeHtml(item.id)}" ${selected ? 'checked' : ''}>
      <span class="anchor-item-visual"><span class="anchor-item-photo"><img src="${escapeHtml(imageSource(item))}" alt="" loading="lazy"><small>${escapeHtml(itemCategoryLabel(item))}</small></span><b title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</b></span>
    </label>`;
  }).join('');
  decorateImages(container);
}

function itemCardMarkup(item) {
  const colors = Array.isArray(item.colors) ? item.colors.join(' · ') : '';
  return `<article class="item-card" data-item-id="${escapeHtml(item.id)}" tabindex="0" role="button" aria-label="${escapeHtml(item.name)}の詳細">
    <div class="item-image-wrap"><img src="${escapeHtml(imageSource(item))}" alt="${escapeHtml(item.name)}" loading="lazy"><span class="item-category-label">${escapeHtml(CATEGORY_LABELS[item.category] || item.category || '服')}</span></div>
    <div class="item-meta"><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(colors || '色を追加できます')}</p></div>
  </article>`;
}

function renderFavorites() {
  const sorted = [...state.favorites].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  $('#favoriteGrid').innerHTML = sorted.map((outfit, index) => outfitCardMarkup(outfit, true, index + 1)).join('');
  $('#favoritesEmpty').hidden = sorted.length > 0;
  decorateImages($('#favoriteGrid'));
  renderCounters();
}

function outfitCardMarkup(outfit, favoriteView = false, sequence = 1) {
  const parts = (outfit.itemIds || []).map((id) => state.items.find((item) => item.id === id)).filter(Boolean);
  const saved = state.favorites.some((favorite) => favorite.id === outfit.id);
  const outfitSequence = Number(outfit.sequence) || sequence;
  const context = [outfit.occasion, outfit.weather, outfit.temperature ? `${outfit.temperature}℃` : ''].filter(Boolean).join(' · ');
  return `<article class="outfit-card">
    <div class="outfit-content"><div class="outfit-card-heading"><p class="outfit-sequence">${escapeHtml(String(outfitSequence))}コーデ目</p><button class="outfit-save ${saved ? 'is-saved' : ''}" type="button" data-save-outfit="${escapeHtml(outfit.id)}" aria-label="${saved ? 'お気に入りを解除' : 'お気に入りに保存'}">${saved ? '♥' : '♡'}</button></div><p class="eyebrow">${escapeHtml(context || 'YOUR WARDROBE')}</p><h3>${escapeHtml(outfit.title)}</h3><p>${escapeHtml(outfit.reason)}</p><div class="outfit-pieces" aria-label="コーデに使うアイテム">${outfitPiecesMarkup(parts)}</div><div class="outfit-tip"><b>STYLING NOTE</b> · ${escapeHtml(outfit.stylingTip || outfit.palette || '手持ちの服で楽しんで。')}</div>${favoriteView ? `<span class="outfit-generated-label"><i></i>${outfit.demo ? 'サンプル提案' : 'お気に入りに保存済み'}</span>` : ''}</div>
  </article>`;
}

function outfitPiecesMarkup(parts) {
  const categoryOrder = { tops: 0, onepiece: 1, bottoms: 2, outerwear: 3, shoes: 4, bag: 5, accessories: 6 };
  return [...parts].sort((a, b) => (categoryOrder[a.category] ?? 7) - (categoryOrder[b.category] ?? 7)).map((item) => {
    const category = itemCategoryLabel(item);
    return `<figure class="outfit-piece">
      <div class="outfit-piece-image"><img src="${escapeHtml(imageSource(item))}" alt="${escapeHtml(category)}：${escapeHtml(item.name)}" loading="lazy"></div>
      <figcaption><span>${escapeHtml(category)}</span><b title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</b></figcaption>
    </figure>`;
  }).join('');
}

function itemCategoryLabel(item) {
  return item?.category === 'shoes' ? '靴' : CATEGORY_LABELS[item?.category] || item?.category || '服';
}

function decorateImages(root) {
  $$('img', root).forEach((image) => image.addEventListener('error', () => {
    image.hidden = true;
    image.closest('.item-image-wrap, .outfit-piece-image, .daily-image, .summary-thumb, .hero-photo, .stylist-note-image, .detail-photo')?.classList.add('image-failed');
  }, { once: true }));
}

function imageSource(item) {
  if (!item) return SAMPLE_PHOTOS.flat;
  if (item.photoBlob instanceof Blob) {
    const existing = imageObjectUrls.get(item.id);
    if (existing?.blob === item.photoBlob) return existing.url;
    if (existing) URL.revokeObjectURL(existing.url);
    const url = URL.createObjectURL(item.photoBlob);
    imageObjectUrls.set(item.id, { blob: item.photoBlob, url });
    return url;
  }
  return item.imageUrl || SAMPLE_PHOTOS.flat;
}

function firstCategory(category, offset = 0) {
  const matches = state.items.filter((item) => item.category === category);
  return matches.length ? matches[offset % matches.length] : null;
}

function openItemDialog() {
  resetItemForm();
  $('#itemDialog').showModal();
  setTimeout(() => $('#itemName').focus(), 40);
}

function resetItemForm() {
  $('#itemForm').reset();
  $('#photoPreview').hidden = true;
  $('#photoPreview').removeAttribute('src');
  $('.upload-drop').classList.remove('has-photo');
  $('#analysisMessage').textContent = 'AIが種類・色・柄を読み取ります。';
  state.selectedPhotoBlob = null;
  state.selectedPhotoDataUrl = '';
}

async function handlePhotoSelect(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    event.target.value = '';
    showToast('JPG・PNG・WebP形式の8MB以下の写真を選んでください。');
    return;
  }
  try {
    const compressed = await compressPhoto(file);
    state.selectedPhotoBlob = compressed.blob;
    state.selectedPhotoDataUrl = compressed.dataUrl;
    $('#photoPreview').src = compressed.dataUrl;
    $('#photoPreview').hidden = false;
    $('.upload-drop').classList.add('has-photo');
    $('#analysisMessage').textContent = '写真を選びました。AI分析するか、項目を手入力してください。';
    if (!$('#itemName').value.trim()) $('#itemName').value = stripExtension(file.name).replace(/[_-]/g, ' ');
  } catch (_error) {
    showToast('この写真を読み込めませんでした。別の画像をお試しください。');
  }
}

async function compressPhoto(file) {
  if (!('createImageBitmap' in window)) {
    const dataUrl = await readAsDataUrl(file);
    return { blob: file, dataUrl };
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .8));
  if (!blob) throw new Error('Unable to process image');
  return { blob, dataUrl: await readAsDataUrl(blob) };
}

function readAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function analyzeCurrentItem() {
  const name = $('#itemName').value.trim();
  if (!state.selectedPhotoDataUrl && !name) {
    $('#analysisMessage').textContent = '写真か商品名を先に入力してください。';
    $('#itemName').focus();
    return;
  }
  const button = $('#analyzeButton');
  button.disabled = true;
  $('span', button).textContent = '分析しています…';
  $('#analysisMessage').textContent = '服の色や種類を見ています。';
  try {
    const response = await fetch('/api/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'closet-analyze', imageDataUrl: state.selectedPhotoDataUrl || undefined, productName: name })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || '分析できませんでした。');
    applyAnalysis(payload.data);
    $('#analysisMessage').textContent = '分析できました。必要に応じて修正してください。';
    showToast('服の分析ができました。内容を確認してください。');
  } catch (error) {
    $('#analysisMessage').textContent = `${error.message} 項目を手入力して登録できます。`;
  } finally {
    button.disabled = false;
    $('span', button).textContent = 'AIで服を分析';
  }
}

function applyAnalysis(item) {
  if (!item || typeof item !== 'object') return;
  $('#itemName').value = String(item.name || $('#itemName').value).slice(0, 80);
  $('#itemCategory').value = CATEGORY_LABELS[item.category] ? item.category : 'tops';
  $('#itemColors').value = Array.isArray(item.colors) ? item.colors.join('、') : '';
  $('#itemPattern').value = String(item.pattern || '').slice(0, 40);
  $('#itemStyleTags').value = Array.isArray(item.styleTags) ? item.styleTags.join('、') : '';
  $('#itemDescription').value = String(item.description || '').slice(0, 180);
  const seasons = new Set(Array.isArray(item.seasons) ? item.seasons : []);
  $$('input[name="season"]').forEach((input) => { input.checked = seasons.has(input.value); });
}

async function saveNewItem(event) {
  event.preventDefault();
  const name = $('#itemName').value.trim();
  if (!name) return;
  const seasons = $$('input[name="season"]:checked').map((input) => input.value);
  const item = {
    id: `item-${crypto.randomUUID()}`,
    name,
    category: $('#itemCategory').value,
    colors: $('#itemColors').value.split(/[、,，]/).map((value) => value.trim()).filter(Boolean).slice(0, 5),
    pattern: $('#itemPattern').value.trim() || '無地',
    seasons,
    styleTags: $('#itemStyleTags').value.split(/[、,，]/).map((value) => value.trim()).filter(Boolean).slice(0, 5),
    description: $('#itemDescription').value.trim(),
    photoBlob: state.selectedPhotoBlob || undefined,
    createdAt: Date.now()
  };
  const submit = $('#saveItemButton');
  submit.disabled = true;
  submit.textContent = '保存しています…';
  try {
    await dbPut('items', item);
    state.items.unshift(item);
    $('#itemDialog').close();
    renderAll();
    showToast(`${item.name}をクローゼットに登録しました。`);
  } catch (_error) {
    showToast('保存できませんでした。写真の容量を小さくしてお試しください。');
  } finally {
    submit.disabled = false;
    submit.textContent = 'クローゼットに登録';
  }
}

function openItemDetail(itemId) {
  const item = state.items.find((entry) => entry.id === itemId);
  if (!item) return;
  const image = escapeHtml(imageSource(item));
  const tags = [...(item.colors || []), item.pattern, ...(item.seasons || [])].filter(Boolean);
  $('#itemDetail').innerHTML = `<div class="detail-photo"><img src="${image}" alt="${escapeHtml(item.name)}"></div><div class="detail-content"><button class="icon-button close-modal detail-close" type="button" data-close="detailDialog" aria-label="閉じる">×</button><p class="eyebrow">${escapeHtml(CATEGORY_LABELS[item.category] || 'MY CLOSET')}</p><h2 id="detailTitle">${escapeHtml(item.name)}</h2><p>${escapeHtml(item.description || 'クローゼットに登録した服です。')}</p><div class="detail-tags">${tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join('')}</div><div class="detail-actions"><button class="button button-dark" type="button" data-view="stylist">コーデをつくる</button><button class="button button-outline" type="button" data-delete-item="${escapeHtml(item.id)}">この服を削除</button></div></div>`;
  decorateImages($('#itemDetail'));
  $('#detailDialog').showModal();
}

async function generateOutfits(event) {
  event.preventDefault();
  const results = $('#resultsSection');
  const empty = $('#stylistEmpty');
  if (state.items.length < 3) {
    results.hidden = true;
    empty.hidden = false;
    return;
  }
  const daysCount = Number($('#daysCount').value);
  const anchorItemId = state.anchorItemId;
  if (!Number.isInteger(daysCount) || daysCount < 1 || daysCount > 7 || (anchorItemId && !state.items.some((item) => item.id === anchorItemId))) {
    showToast('日数または基準にするアイテムを選び直してください。');
    return;
  }
  empty.hidden = true;
  results.hidden = true;
  const button = $('.generate-button');
  button.disabled = true;
  $('span', button).textContent = 'コーデを考えています…';
  const context = {
    occasion: $('#occasionSelect').value,
    weather: $('#weatherSelect').value,
    temperature: Number.isFinite(Number($('#temperatureInput').value)) && $('#temperatureInput').value !== ''
      ? Math.max(-10, Math.min(45, Number($('#temperatureInput').value)))
      : 18,
    style: state.selectedStyle
  };
  let outfits;
  let demo = false;
  try {
    if (!state.aiAvailable) throw new Error('demo');
    const response = await fetch('/api/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'outfits-generate', context, days: daysCount, baseItemId: anchorItemId, items: state.items.map(toAiItem) })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || '提案を作れませんでした。');
    outfits = payload.data.outfits.map((outfit, index) => ({
      ...outfit,
      id: `look-${Date.now()}-${index}`,
      sequence: index + 1,
      baseItemId: anchorItemId,
      occasion: context.occasion,
      weather: context.weather,
      temperature: context.temperature,
      demo: false
    }));
  } catch (error) {
    if (error.message !== 'demo') {
      showToast(error.message || 'AI提案を取得できませんでした。サンプル提案を表示します。');
    }
    outfits = makeSampleOutfits(context, daysCount, anchorItemId);
    demo = true;
  } finally {
    button.disabled = false;
    $('span', button).textContent = 'クローゼットから提案してもらう';
  }
  state.suggestions = outfits;
  $('#resultContext').textContent = `${context.occasion} · ${context.weather} · ${context.temperature}℃`;
  $('#resultsTitle').textContent = `${daysCount}日分のコーデ提案`;
  $('#outfitResults').innerHTML = outfits.map((outfit, index) => outfitCardMarkup(outfit, false, index + 1)).join('');
  decorateImages($('#outfitResults'));
  results.hidden = false;
  results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (demo) showToast('AI提案を取得できなかったため、サンプル提案を表示しました。');
}

function toAiItem(item) {
  return {
    id: item.id, name: item.name, category: item.category,
    colors: item.colors || [], pattern: item.pattern || '', seasons: item.seasons || [], styleTags: item.styleTags || []
  };
}

function makeSampleOutfits(context, daysCount, baseItemId) {
  const outfits = [];
  const anchor = baseItemId ? state.items.find((item) => item.id === baseItemId) : null;
  const minimumPieces = Math.min(3, state.items.length);
  for (let index = 0; index < daysCount; index += 1) {
    const itemIds = anchor ? [anchor.id] : [];
    const addCategory = (category) => {
      if (category === anchor?.category) return;
      const item = firstCategory(category, index);
      if (item && !itemIds.includes(item.id)) itemIds.push(item.id);
    };
    if (anchor?.category !== 'onepiece') {
      addCategory('tops');
      addCategory('bottoms');
    }
    if (context.temperature < 24 || index % 3 === 2) addCategory('outerwear');
    addCategory('shoes');
    if (index % 2 === 1) addCategory('bag');
    for (let offset = 0; itemIds.length < minimumPieces && offset < state.items.length; offset += 1) {
      const item = state.items[(index + offset) % state.items.length];
      if (anchor?.category === 'onepiece' && ['tops', 'bottoms'].includes(item.category)) continue;
      if (!itemIds.includes(item.id)) itemIds.push(item.id);
    }
    const titles = ['やわらかな色で、気負わずに', '少しだけきちんと、街へ', '軽やかなレイヤードで'];
    const reasons = [
      `${context.occasion}に合わせて、着慣れた服を心地よく。${context.temperature < 17 ? 'アウターを重ねて温度調節。' : ''}`,
      `色数をおさえた組み合わせで、${context.occasion}にもなじむバランスに。`,
      `${context.weather}の${context.temperature}℃に合わせて、重ね方を調整しやすいスタイルです.`
    ];
    const variation = index % titles.length;
    outfits.push({
      id: `sample-look-${Date.now()}-${index}`, sequence: index + 1, baseItemId: anchor?.id, title: titles[variation], itemIds,
      reason: reasons[variation].replace('.', '。'), palette: variation === 1 ? 'ニュートラル' : 'アースカラー',
      stylingTip: ['袖をまくって手首を見せると軽やかに。', 'バッグか靴を同系色にするとまとまります。', 'インナーの裾を少し見せて奥行きを。'][variation],
      occasion: context.occasion, weather: context.weather, temperature: context.temperature, demo: true
    });
  }
  return outfits;
}

async function toggleFavorite(outfit) {
  const existing = state.favorites.find((entry) => entry.id === outfit.id);
  try {
    if (existing) {
      await dbDelete('outfits', outfit.id);
      state.favorites = state.favorites.filter((entry) => entry.id !== outfit.id);
      showToast('お気に入りから外しました。');
    } else {
      const saved = { ...outfit, savedAt: Date.now() };
      await dbPut('outfits', saved);
      state.favorites.unshift(saved);
      showToast('お気に入りに保存しました。');
    }
    renderCounters();
    renderFavorites();
    renderHome();
    if (!$('#resultsSection').hidden) {
      $('#outfitResults').innerHTML = state.suggestions.map((entry) => outfitCardMarkup(entry)).join('');
      decorateImages($('#outfitResults'));
    }
  } catch (_error) {
    showToast('お気に入りを保存できませんでした。');
  }
}

async function resetDemoData() {
  const okay = window.confirm('登録した服とお気に入りを削除して、サンプルデータに戻しますか？');
  if (!okay) return;
  await dbClear('items');
  await dbClear('outfits');
  for (const entry of imageObjectUrls.values()) URL.revokeObjectURL(entry.url);
  imageObjectUrls.clear();
  state.items = [];
  state.favorites = [];
  for (const [index, item] of SAMPLE_ITEMS.entries()) {
    await dbPut('items', { ...item, createdAt: Date.now() + SAMPLE_ITEMS.length - index, sample: true });
  }
  state.items = await dbGetAll('items');
  state.items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  state.suggestions = [];
  $('#settingsDialog').close();
  renderAll();
  showToast('サンプルデータに戻しました。');
}

function openItemDetailEvent(event) {
  const deleteButton = event.target.closest('[data-delete-item]');
  if (!deleteButton) return false;
  const id = deleteButton.dataset.deleteItem;
  const item = state.items.find((entry) => entry.id === id);
  if (!item || !window.confirm(`${item.name}をクローゼットから削除しますか？`)) return true;
  dbDelete('items', id).then(() => {
    state.items = state.items.filter((entry) => entry.id !== id);
    const image = imageObjectUrls.get(id);
    if (image) URL.revokeObjectURL(image.url);
    imageObjectUrls.delete(id);
    $('#detailDialog').close();
    renderAll();
    showToast('服を削除しました。');
  }).catch(() => showToast('削除できませんでした。'));
  return true;
}

$('#topSettingsButton').addEventListener('click', openSettings);
$('#dataSettingsButton').addEventListener('click', openSettings);

function openSettings() {
  renderCounters();
  $('#settingsDialog').showModal();
}

function closeAllDialogs() {
  $$('.modal[open]').forEach((dialog) => dialog.close());
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 3000);
}

function formatToday() {
  return new Intl.DateTimeFormat('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date());
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 11 ? 'おはようございます。' : hour < 17 ? 'こんにちは。' : 'こんばんは。';
}

function stripExtension(name) {
  return name.replace(/\.[^.]+$/, '').slice(0, 70);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}
