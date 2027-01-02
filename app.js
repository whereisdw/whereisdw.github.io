const fmtWon = (n) => Number(n).toLocaleString('ko-KR') + '원';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function formatKcLabel(kc) {
  const text = String(kc ?? '').trim();
  if (!text) return '';
  return /\bkc\b|kc/i.test(text) ? text : `KC ${text}`;
}
const PRICE_STALE_DAYS = 14;
const PRICE_EXPIRED_DAYS = 30;
const PRICE_EXPIRED_TEXT = '판매처에서 확인';
const AFFILIATE_REL = 'noopener noreferrer sponsored';

function getPriceFreshness(p, now = new Date()) {
  const rawDate = (p && (p.priceDate || p.priceAsOf)) || (APP_DATA && APP_DATA.meta && APP_DATA.meta.updatedAt) || '';
  const trimmed = String(rawDate).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!m) return { dateStr: '', ageDays: null, isStale: false, isExpired: true };
  const priceUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const ageDays = Math.floor((todayUtc - priceUtc) / 86400000);
  const isExpired = ageDays > PRICE_EXPIRED_DAYS;
  return { dateStr: trimmed, ageDays, isStale: ageDays > PRICE_STALE_DAYS, isExpired };
}

function expiredDateNotice(info) {
  return info && info.dateStr ? `기준일 ${info.dateStr} · 변동 가능` : '변동 가능';
}

function renderExpiredBadge(info, extraClass = '') {
  const cls = extraClass ? `${extraClass} stale-price-badge` : 'stale-price-badge';
  const ageAttr = info && info.ageDays !== null ? ` data-price-age-days="${info.ageDays}"` : '';
  return `<span class="${cls}" data-price-stale="true" data-price-expired="true"${ageAttr}>${esc(expiredDateNotice(info))}</span>`;
}

function sanitizeExpiredText(text, products) {
  let out = String(text ?? '');
  const list = Array.isArray(products) ? products : [products];
  for (const p of list) {
    if (!p || !getPriceFreshness(p).isExpired) continue;
    const nums = [p.price, p.originalPrice]
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0);
    for (const n of nums) {
      const formatted = fmtWon(n);
      if (out.includes(`${formatted} · `)) out = out.split(`${formatted} · `).join('');
      if (out.includes(`${formatted}, `)) out = out.split(`${formatted}, `).join('');
      if (out.includes(formatted)) out = out.split(formatted).join('판매처 확인');
      const raw = `${n}원`;
      if (out.includes(raw)) out = out.split(raw).join('판매처 확인');
    }
    if (Number.isFinite(Number(p.discountPct)) && Number(p.discountPct) > 0) {
      const pct = `-${Number(p.discountPct)}%`;
      if (out.includes(pct)) out = out.split(pct).join('');
    }
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

function summarizeBundlePricing(picked) {
  const valid = [];
  const expired = [];
  for (const p of picked) {
    if (getPriceFreshness(p).isExpired) expired.push(p);
    else valid.push(p);
  }
  const validTotal = valid.reduce((acc, p) => acc + p.price, 0);
  const validOrig = valid.reduce((acc, p) => acc + p.originalPrice, 0);
  const validSaved = Math.max(0, validOrig - validTotal);
  return {
    validCount: valid.length,
    expiredCount: expired.length,
    validTotal,
    validSaved
  };
}

function recallLabel(p) {
  return p.recall ? `${String(p.recall.date).slice(0, 4)}년 리콜 이력` : '';
}

function recallCardLine(p) {
  return p.recall ? `<div class="recall-card-line">${esc(recallLabel(p))}</div>` : '';
}

function withRecallLabel(p, linkHtml) {
  return p.recall ? `<span class="qp-recalled">${recallCardLine(p)}${linkHtml}</span>` : linkHtml;
}

function renderStaleBadge(p) {
  const info = getPriceFreshness(p);
  if (info.isExpired) return renderExpiredBadge(info);
  if (!info.isStale) return '';
  return `<span class="stale-price-badge" data-price-stale="true" data-price-age-days="${info.ageDays}">참고가 · ${info.ageDays}일 경과</span>`;
}

function productCtaLabel(p) {
  const info = getPriceFreshness(p);
  return (info.isStale || info.isExpired) ? '최신가 확인 ↗' : '공식 스토어 특가 ↗';
}

function compareCtaLabel(p) {
  const info = getPriceFreshness(p);
  if (info.isExpired) {
    return `${p.name} (${PRICE_EXPIRED_TEXT}) · 최신가 확인 ↗`;
  }
  return info.isStale
    ? `${p.name} (${fmtWon(p.price)}) · 최신가 확인 ↗`
    : `${p.name} (${fmtWon(p.price)}) ↗`;
}

let roomRenderRafId = null;
let pendingModalProduct = null;
let pendingModalSync = false;
let elecRenderRafId = null;

function flushRoomRender() {
  roomRenderRafId = null;
  const modalProduct = pendingModalProduct;
  const needSync = pendingModalSync;
  pendingModalProduct = null;
  pendingModalSync = false;
  if (needSync) syncControlsFromState();
  renderWinterStrip();
  renderFitCards();
  if (state.tab === 'tab-scale') renderScaleComparator();
  if (state.tab === 'tab-planner') renderPlanner();
  renderReturnResumeBar();
  if (modalProduct) {
    const updated = evaluateFit(modalProduct);
    const badge = document.getElementById('modalFitBadge');
    const reason = document.getElementById('modalFitReason');
    if (badge) { badge.className = `status-pill pill-${updated.level}`; badge.textContent = updated.label; }
    if (reason) reason.textContent = `진단 결과: ${updated.reason}`;
  }
}

function scheduleRoomRender(modalProduct = null, syncControls = false) {
  if (modalProduct) pendingModalProduct = modalProduct;
  if (syncControls) pendingModalSync = true;
  if (roomRenderRafId !== null) return;
  roomRenderRafId = requestAnimationFrame(flushRoomRender);
}

function scheduleElecRender() {
  if (elecRenderRafId !== null) return;
  elecRenderRafId = requestAnimationFrame(() => {
    elecRenderRafId = null;
    renderElecSimulator(state.compareId);
  });
}

const ROOM_PRESETS = {
  free: { cat: 'all', w: 105, d: 95, h: 205, housing: 'renter', plumbing: 'none', budget: 350 },
  'bath-heater': { cat: 'heater', w: 40, d: 25, h: 40, housing: 'renter', plumbing: 'none', budget: 30 },
  'nursery-humidifier': { cat: 'humidifier', w: 35, d: 35, h: 45, housing: 'renter', plumbing: 'none', budget: 50 },
  'narrow-disposer': { cat: 'disposer', w: 25, d: 45, h: 50, housing: 'renter', plumbing: 'none', budget: 60 },
  'sink-dw': { cat: 'dishwasher', w: 60, d: 60, h: 82, housing: 'owner', plumbing: '1.5', budget: 350 },
  'kimchi-slot': { cat: 'kimchi', w: 75, d: 70, h: 185, housing: 'renter', plumbing: 'none', budget: 350 },
  'laundry-window': { cat: 'laundry', w: 80, d: 95, h: 115, housing: 'renter', plumbing: '1.5', budget: 350 },
  'robot-builtin': { cat: 'robot', w: 45, d: 50, h: 31, housing: 'owner', plumbing: '1.5', budget: 350 }
};

let APP_DATA = null;
let explicitViewOverride = false;
const SITUATION_CONFIG = {
  bathroom: { tab: 'tab-scale', cmp: 'w8-bathroom-heater', subMode: 'vs-suffix', suffix: '온풍기' },
  humidifier: { tab: 'tab-scale', cmp: 'w7-heated-humidifier', subMode: 'list-count' },
  disposer: { tab: 'tab-scale', cmp: 'w9-food-waste-disposer', subMode: 'list-count' },
  mat: { tab: 'tab-scale', cmp: 'w10-carbon-mat', subMode: 'price-vs' },
  kitchen: { tab: 'tab-fit', preset: 'sink-dw' },
  moving: { tab: 'tab-planner' }
};

let state = {
  tab: 'tab-fit',
  prevTabBeforePlanner: 'tab-fit',
  lastSituationReturnKey: null,
  cat: 'all',
  preset: 'free',
  search: '',
  favOnly: false,
  sortMode: 'fit',
  favIds: new Set(),
  dailyHours: 8,
  housing: 'renter',
  plumbing: 'none',
  maxWidthCm: 105,
  maxDepthCm: 95,
  maxHeightCm: 205,
  budgetWan: 350,
  hasSavedRoom: false,
  hasRoomDims: false,
  hasUrlDims: false,
  hasInstallConfig: false,
  hasUrlInstall: false,
  compareId: 'w8-bathroom-heater',
  viewMode: 'front',
  overlayRoom: true,
  bundleIds: new Set(),
  visibleCount: 8,
  dockDismissed: false
};

const ELEC_PROFILES = {
  'w8-bathroom-heater': {
    defaultHours: 0.5,
    leftW: 2000,
    leftLabel: '바툼 4.0 (2,000W 고시)',
    rightW: 1800,
    rightLabel: '신일 IPX4 (1,800W)'
  },
  'w7-heated-humidifier': {
    defaultHours: 8,
    leftW: 900,
    leftLabel: '끌리젠 6L (900W 고시)',
    rightW: 462,
    rightLabel: '에어메이드 2.0 (정격 462W / TURBO 418W)'
  },
  'w9-food-waste-disposer': {
    defaultHours: 2,
    leftW: 900,
    leftLabel: '미닉스 MAX 3L (900W 가동 기준)',
    rightW: 650,
    rightLabel: '쿠쿠 에코웨일 2L (650W 가동 기준)'
  }
};

const STORAGE_KEYS = {
  favs: 'picknote_favs_v3',
  room: 'picknote_room_v1',
  bundle: 'picknote_bundle_v1'
};

function loadFavs() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.favs) || '[]');
    if (Array.isArray(raw)) state.favIds = new Set(raw);
  } catch {}
}

function loadBundle() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.bundle) || '[]');
    if (Array.isArray(raw)) state.bundleIds = new Set(raw);
  } catch {}
}

function loadRoom() {
  try {
    const rawText = localStorage.getItem(STORAGE_KEYS.room);
    if (!rawText) return;
    const raw = JSON.parse(rawText);
    if (!raw || typeof raw !== 'object') return;
    state.maxWidthCm = clampInt(raw.maxWidthCm, 20, 150, state.maxWidthCm);
    state.maxDepthCm = clampInt(raw.maxDepthCm, 20, 120, state.maxDepthCm);
    state.maxHeightCm = clampInt(raw.maxHeightCm, 25, 220, state.maxHeightCm);
    state.budgetWan = clampInt(raw.budgetWan, 10, 360, state.budgetWan);
    if (raw.housing && ['renter', 'owner'].includes(raw.housing)) state.housing = raw.housing;
    if (raw.plumbing && ['none', '1.5', '6.0'].includes(raw.plumbing)) state.plumbing = raw.plumbing;
    if (typeof raw.preset === 'string' && (raw.preset === '' || Object.prototype.hasOwnProperty.call(ROOM_PRESETS, raw.preset))) {
      state.preset = raw.preset;
    }
    const base = ROOM_PRESETS.free;
    const isCustomPreset = Boolean(state.preset && state.preset !== 'free');
    state.hasRoomDims = typeof raw.hasRoomDims === 'boolean'
      ? raw.hasRoomDims
      : (isCustomPreset || state.maxWidthCm !== base.w || state.maxDepthCm !== base.d || state.maxHeightCm !== base.h);
    state.hasInstallConfig = typeof raw.hasInstallConfig === 'boolean'
      ? raw.hasInstallConfig
      : (isCustomPreset || state.housing !== base.housing || state.plumbing !== base.plumbing);
    state.hasSavedRoom = true;
  } catch {}
}

let favStorageWarned = false;

function warnStorageFallback() {
  if (!favStorageWarned) {
    favStorageWarned = true;
    showToast('브라우저 개인정보 보호 모드에서는 기록이 임시 저장됩니다.');
  }
}

function saveFavs() {
  try {
    localStorage.setItem(STORAGE_KEYS.favs, JSON.stringify(Array.from(state.favIds)));
    return true;
  } catch {
    warnStorageFallback();
    return false;
  }
}

function saveBundle() {
  try {
    localStorage.setItem(STORAGE_KEYS.bundle, JSON.stringify(Array.from(state.bundleIds)));
    return true;
  } catch {
    warnStorageFallback();
    return false;
  }
}

function saveRoom() {
  state.hasSavedRoom = true;
  try {
    localStorage.setItem(
      STORAGE_KEYS.room,
      JSON.stringify({
        maxWidthCm: state.maxWidthCm,
        maxDepthCm: state.maxDepthCm,
        maxHeightCm: state.maxHeightCm,
        housing: state.housing,
        plumbing: state.plumbing,
        budgetWan: state.budgetWan,
        preset: state.preset,
        hasRoomDims: state.hasRoomDims,
        hasInstallConfig: state.hasInstallConfig
      })
    );
    return true;
  } catch {
    warnStorageFallback();
    return false;
  }
}

function ensureReturnResumeMetaEl(bar, summary) {
  let metaEl = document.getElementById('returnResumeMeta');
  if (metaEl) return metaEl;
  const host = (summary && summary.parentElement) || bar.querySelector('.return-resume-info') || bar;
  metaEl = document.createElement('p');
  metaEl.id = 'returnResumeMeta';
  metaEl.className = 'return-resume-meta';
  metaEl.style.margin = '2px 0 0';
  metaEl.style.fontSize = '12px';
  metaEl.style.color = 'var(--ink-2)';
  metaEl.style.lineHeight = '1.45';
  metaEl.hidden = true;
  host.appendChild(metaEl);
  return metaEl;
}

function buildFavPriceDateNotice() {
  if (state.favIds.size === 0 || !APP_DATA || !Array.isArray(APP_DATA.products)) return '';
  const dated = [];
  state.favIds.forEach((id) => {
    const prod = APP_DATA.products.find((p) => p.id === id);
    if (!prod) return;
    const info = getPriceFreshness(prod);
    if (info.dateStr && Number.isFinite(info.ageDays)) {
      dated.push(info);
    }
  });
  if (dated.length === 0) return '';
  dated.sort((a, b) => b.ageDays - a.ageDays);
  const oldest = dated[0];
  if (oldest.isExpired) {
    return `찜 기준일 ${oldest.dateStr} (${oldest.ageDays}일 경과 · 공식 스토어 최신가 재확인 필요)`;
  }
  if (oldest.isStale) {
    return `찜 기준일 ${oldest.dateStr} (${oldest.ageDays}일 경과 · 공식 스토어 가격 재확인 권장)`;
  }
  return `찜 기준일 ${oldest.dateStr} (${Math.max(0, oldest.ageDays)}일 전 확인 · 구매 전 스토어 최신가 재확인)`;
}

function buildLatestRecentUpdateLine() {
  const updates = APP_DATA && APP_DATA.meta && Array.isArray(APP_DATA.meta.recentUpdates)
    ? APP_DATA.meta.recentUpdates
    : [];
  for (const item of updates) {
    if (!item || typeof item !== 'object') continue;
    const dateStr = String(item.date || '').trim();
    const text = String(item.summary || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr) && text) {
      return `최근 갱신 ${dateStr} · ${text}`;
    }
  }
  return '';
}

function renderReturnResumeBar() {
  const bar = document.getElementById('returnResumeBar');
  const summary = document.getElementById('returnResumeSummary');
  const fitBtn = document.getElementById('resumeFitBtn');
  const favBtn = document.getElementById('resumeFavBtn');
  const bunBtn = document.getElementById('resumeBundleBtn');
  if (!bar || !summary) return;
  const metaEl = ensureReturnResumeMetaEl(bar, summary);
  const hasAny = state.hasSavedRoom || state.favIds.size > 0 || state.bundleIds.size > 0;
  bar.hidden = !hasAny;
  if (!hasAny) {
    metaEl.hidden = true;
    metaEl.textContent = '';
    if (fitBtn) fitBtn.hidden = true;
    if (favBtn) {
      favBtn.hidden = true;
      favBtn.classList.remove('active');
      favBtn.setAttribute('aria-pressed', 'false');
    }
    if (bunBtn) {
      bunBtn.hidden = true;
      bunBtn.classList.remove('active');
      bunBtn.setAttribute('aria-pressed', 'false');
    }
    return;
  }
  const parts = [];
  if (state.hasSavedRoom) {
    const housingLabel = state.housing === 'owner' ? '자가' : '전월세';
    const plumbingLabel = state.plumbing === 'none' ? '수전 없음' : `수전 ${state.plumbing}m 이내`;
    if (hasRoomDimensions()) {
      const fitOkCount = APP_DATA
        ? APP_DATA.products.filter((p) => evaluateFit(p).level === 'ok').length
        : null;
      const fitCountPart = fitOkCount !== null ? ` · 맞는 가전 ${fitOkCount}종` : '';
      parts.push(`치수 ${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm (${housingLabel} · ${plumbingLabel} · 예산 ${state.budgetWan}만 원)${fitCountPart}`);
    } else {
      parts.push(`예시 공간 기준(치수 입력 전 · ${housingLabel} · ${plumbingLabel} · 예산 ${state.budgetWan}만 원)`);
    }
  }
  if (state.favIds.size > 0) parts.push(`찜 ${state.favIds.size}종`);
  if (state.bundleIds.size > 0) parts.push(`패키지 ${state.bundleIds.size}종`);
  summary.textContent = parts.join(' · ');

  const metaLines = [];
  const favNotice = buildFavPriceDateNotice();
  if (favNotice) metaLines.push(favNotice);
  const updateLine = buildLatestRecentUpdateLine();
  if (updateLine) metaLines.push(updateLine);
  if (metaLines.length > 0) {
    metaEl.innerHTML = metaLines
      .map((line) => `<span style="display:block">${esc(line)}</span>`)
      .join('');
    metaEl.hidden = false;
  } else {
    metaEl.textContent = '';
    metaEl.hidden = true;
  }

  if (fitBtn) {
    fitBtn.hidden = !state.hasSavedRoom;
  }
  if (favBtn) {
    const isFavActive = state.favOnly && state.tab === 'tab-fit';
    favBtn.hidden = state.favIds.size === 0;
    favBtn.textContent = `찜만 보기 (${state.favIds.size})`;
    favBtn.classList.toggle('active', isFavActive);
    favBtn.setAttribute('aria-pressed', isFavActive ? 'true' : 'false');
  }
  if (bunBtn) {
    const isBundleActive = state.tab === 'tab-planner';
    bunBtn.hidden = state.bundleIds.size === 0;
    bunBtn.textContent = `패키지 보기 (${state.bundleIds.size})`;
    bunBtn.classList.toggle('active', isBundleActive);
    bunBtn.setAttribute('aria-pressed', isBundleActive ? 'true' : 'false');
  }
}

function hasRoomDimensions() {
  return Boolean(state.hasRoomDims || state.hasUrlDims);
}

function hasInstallConditions() {
  return Boolean(state.hasInstallConfig || state.hasUrlInstall);
}

function clearSavedState() {
  const prevSnapshot = {
    hasSavedRoom: state.hasSavedRoom,
    hasRoomDims: state.hasRoomDims,
    hasUrlDims: state.hasUrlDims,
    hasInstallConfig: state.hasInstallConfig,
    hasUrlInstall: state.hasUrlInstall,
    preset: state.preset,
    cat: state.cat,
    maxWidthCm: state.maxWidthCm,
    maxDepthCm: state.maxDepthCm,
    maxHeightCm: state.maxHeightCm,
    housing: state.housing,
    plumbing: state.plumbing,
    budgetWan: state.budgetWan,
    favIds: Array.from(state.favIds),
    bundleIds: Array.from(state.bundleIds),
    favOnly: state.favOnly
  };
  const base = ROOM_PRESETS.free;
  state.favIds.clear();
  state.bundleIds.clear();
  state.favOnly = false;
  state.sortMode = 'fit';
  state.hasSavedRoom = false;
  state.hasRoomDims = false;
  state.hasUrlDims = false;
  state.hasInstallConfig = false;
  state.hasUrlInstall = false;
  state.preset = 'free';
  state.cat = base.cat;
  state.maxWidthCm = base.w;
  state.maxDepthCm = base.d;
  state.maxHeightCm = base.h;
  state.housing = base.housing;
  state.plumbing = base.plumbing;
  state.budgetWan = base.budget;
  state.visibleCount = 8;
  try {
    localStorage.removeItem(STORAGE_KEYS.favs);
    localStorage.removeItem(STORAGE_KEYS.room);
    localStorage.removeItem(STORAGE_KEYS.bundle);
  } catch {}
  syncControlsFromState();
  updateNavAndDock();
  renderWinterStrip();
  renderFitCards();
  if (state.tab === 'tab-scale') renderScaleComparator();
  if (state.tab === 'tab-planner') renderPlanner();
  renderReturnResumeBar();
  showToast('저장된 내 집 치수·찜·패키지를 비웠습니다.', {
    actionLabel: '되돌리기',
    duration: 7000,
    onAction: () => {
      prevSnapshot.favIds.forEach((id) => state.favIds.add(id));
      prevSnapshot.bundleIds.forEach((id) => state.bundleIds.add(id));
      if (prevSnapshot.hasSavedRoom || prevSnapshot.hasUrlDims || prevSnapshot.hasUrlInstall) {
        state.preset = prevSnapshot.preset;
        state.cat = prevSnapshot.cat;
        state.maxWidthCm = prevSnapshot.maxWidthCm;
        state.maxDepthCm = prevSnapshot.maxDepthCm;
        state.maxHeightCm = prevSnapshot.maxHeightCm;
        state.housing = prevSnapshot.housing;
        state.plumbing = prevSnapshot.plumbing;
        state.budgetWan = prevSnapshot.budgetWan;
        state.hasRoomDims = prevSnapshot.hasRoomDims;
        state.hasUrlDims = prevSnapshot.hasUrlDims;
        state.hasInstallConfig = prevSnapshot.hasInstallConfig;
        state.hasUrlInstall = prevSnapshot.hasUrlInstall;
        if (prevSnapshot.hasSavedRoom) saveRoom();
      }
      if (state.favIds.size > 0) saveFavs();
      if (state.bundleIds.size > 0) {
        state.dockDismissed = false;
        saveBundle();
      }
      if (prevSnapshot.favOnly && state.favIds.size > 0) {
        state.favOnly = true;
      }
      syncControlsFromState();
      updateNavAndDock();
      renderWinterStrip();
      renderFitCards();
      if (state.tab === 'tab-scale') renderScaleComparator();
      if (state.tab === 'tab-planner') renderPlanner();
      renderReturnResumeBar();
      showToast('저장된 비교 기록을 되돌렸습니다.');
      document.getElementById('resetSavedStateBtn')?.focus({ preventScroll: true });
    }
  });
  document.querySelector('#toast .toast-action')?.focus({ preventScroll: true });
}

function toggleFav(id) {
  if (state.favIds.has(id)) {
    const wasLastFav = state.favIds.size === 1;
    state.favIds.delete(id);
    showToast(
      state.favOnly && wasLastFav
        ? '마지막 찜 항목을 해제했습니다. 전체 목록에서 다시 담아 보세요.'
        : '찜 목록에서 제외했습니다.'
    );
  } else {
    state.favIds.add(id);
    const toastEl = document.getElementById('toast');
    if (!(toastEl && toastEl.classList.contains('show') && toastEl.classList.contains('has-action'))) {
      showToast('찜 목록에 저장했습니다. 언제든 다시 비교할 수 있어요.');
    }
  }
  saveFavs();
  updateNavAndDock();
  renderWinterStrip();
  renderFitCards();
  renderReturnResumeBar();
}

function renderFavModeBanner(visibleCount = null) {
  const banner = document.getElementById('favModeBanner');
  if (!banner) return;
  const totalFavs = state.favIds.size;
  const shouldShow = state.favOnly && totalFavs > 0;
  banner.hidden = !shouldShow;
  const batchBtn = document.getElementById('favBatchBundleBtn');
  const clearBtn = document.getElementById('favClearAllBtn');
  if (!shouldShow) {
    if (batchBtn) batchBtn.hidden = true;
    if (clearBtn) clearBtn.hidden = true;
    return;
  }
  const title = document.getElementById('favModeTitle');
  const sub = document.getElementById('favModeSub');
  const shownCount = visibleCount === null
    ? (APP_DATA
        ? APP_DATA.products.filter((p) => (state.cat === 'all' || p.category === state.cat) && state.favIds.has(p.id) && matchesProductQuery(p, state.search)).length
        : totalFavs)
    : visibleCount;
  if (title) title.textContent = `찜 모아보기 · ${totalFavs}종`;
  if (sub) {
    if (shownCount < totalFavs) {
      sub.textContent = `찜한 ${totalFavs}종 중 현재 필터에 맞는 ${shownCount}종을 표시하고 있습니다.`;
    } else {
      sub.textContent = hasRoomDimensions()
        ? `내 집 치수(${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm) 기준으로 찜한 ${totalFavs}종을 비교 중입니다.`
        : `예시 공간(${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm · 우리 집 치수 입력 전) 기준으로 찜한 ${totalFavs}종을 비교 중입니다.`;
    }
  }
  if (batchBtn) {
    const notInBundle = Array.from(state.favIds).filter((id) => !state.bundleIds.has(id)).length;
    batchBtn.hidden = false;
    batchBtn.textContent = notInBundle > 0 ? `패키지 일괄 담기 (${notInBundle})` : '패키지 모두 담김 ✓';
    batchBtn.disabled = notInBundle === 0;
  }
  if (clearBtn) {
    clearBtn.hidden = false;
  }
}

function enterFavMode() {
  state.favOnly = true;
  state.sortMode = 'fit';
  state.cat = 'all';
  state.search = '';
  state.visibleCount = 8;
  const sEl = document.getElementById('globalSearchInput');
  if (sEl) sEl.value = '';
  document.getElementById('clearSearchBtn')?.classList.remove('show');
  closeSearchSuggest();
  clearSearchQueryParam();
  if (state.tab !== 'tab-fit') switchTab('tab-fit');
  syncControlsFromState();
  updateNavAndDock();
  const shown = renderFitCards();
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const banner = document.getElementById('favModeBanner');
  const target = (banner && !banner.hidden)
    ? banner
    : (document.querySelector('#fitResults .fav-empty-card') || document.getElementById('fitResults'));
  target?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  showToast(
    state.favIds.size > 0
      ? `찜한 가전 ${shown}종만 표시합니다.`
      : '찜한 가전이 0건입니다. 카드의 ☆ 버튼으로 담아 보세요.'
  );
}

function exitFavMode(opts = {}) {
  state.favOnly = false;
  state.sortMode = 'fit';
  state.cat = 'all';
  state.search = '';
  state.visibleCount = 8;
  const sEl = document.getElementById('globalSearchInput');
  if (sEl) sEl.value = '';
  document.getElementById('clearSearchBtn')?.classList.remove('show');
  closeSearchSuggest();
  clearSearchQueryParam();
  syncControlsFromState();
  updateNavAndDock();
  const shownTotal = renderFitCards();
  if (!opts.silent) {
    showToast(`전체 ${shownTotal}종으로 돌아왔습니다.`);
  }
}

function updateNavAndDock() {
  const favEl = document.getElementById('navFavCount');
  const bunEl = document.getElementById('navBundleCount');
  const tabBunEl = document.getElementById('tabBundleCount');
  const favBtn = document.getElementById('favFilterBtn');
  const bundleBtn = document.getElementById('navBundleBtn');
  const tabPlannerBtn = document.getElementById('tabBtnPlanner');
  const favCount = state.favIds.size;
  const bundleCount = state.bundleIds.size;
  const isPlanner = state.tab === 'tab-planner';
  if (favEl) favEl.textContent = String(favCount);
  if (bunEl) bunEl.textContent = String(bundleCount);
  if (tabBunEl) {
    tabBunEl.textContent = String(bundleCount);
    tabBunEl.hidden = bundleCount === 0;
  }
  if (tabPlannerBtn) {
    tabPlannerBtn.classList.toggle('has-bundle', bundleCount > 0);
    tabPlannerBtn.setAttribute(
      'aria-label',
      bundleCount > 0 ? `3. 패키지 체크 (${bundleCount}종 선택됨)` : '3. 패키지 체크'
    );
  }
  if (favBtn) {
    favBtn.classList.toggle('active', state.favOnly);
    favBtn.classList.toggle('has-favs', favCount > 0);
    favBtn.setAttribute('aria-pressed', state.favOnly ? 'true' : 'false');
    favBtn.setAttribute(
      'aria-label',
      state.favOnly ? `찜한 가전 ${favCount}종 모아보기 해제` : `찜한 가전 ${favCount}종 모아보기`
    );
  }
  if (bundleBtn) {
    bundleBtn.classList.toggle('active', isPlanner);
    bundleBtn.classList.toggle('has-bundle', bundleCount > 0);
    bundleBtn.setAttribute('aria-pressed', isPlanner ? 'true' : 'false');
    bundleBtn.setAttribute(
      'aria-label',
      isPlanner
        ? `패키지 ${bundleCount}종 보기 닫기 · 이전 화면으로`
        : `패키지 ${bundleCount}종 보기`
    );
  }
  renderFavModeBanner();
  renderReturnResumeBar();
  if (!APP_DATA) return;
  const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
  const pricing = summarizeBundlePricing(picked);
  const dock = document.getElementById('floatingDock');
  const dockTitle = document.getElementById('dockTitle');
  const dockSub = document.getElementById('dockSub');
  if (dock && dockTitle && dockSub) {
    const showDock = picked.length > 0 && state.tab !== 'tab-planner' && !state.dockDismissed;
    dock.classList.toggle('is-visible', showDock);
    document.body.classList.toggle('dock-visible', showDock);
    if (picked.length > 0) {
      if (pricing.expiredCount === 0) {
        dockTitle.textContent = `패키지 ${picked.length}종 · ${fmtWon(pricing.validTotal)}`;
        dockSub.textContent = `정가 대비 ${fmtWon(pricing.validSaved)} 절약 · 찜 ${state.favIds.size}개 저장됨`;
      } else if (pricing.validCount === 0) {
        dockTitle.textContent = `패키지 ${picked.length}종 · ${PRICE_EXPIRED_TEXT}`;
        dockSub.textContent = `가격 만료 ${pricing.expiredCount}종 포함 · 찜 ${state.favIds.size}개 저장됨`;
      } else {
        dockTitle.textContent = `패키지 ${picked.length}종 · ${fmtWon(pricing.validTotal)} 외 ${pricing.expiredCount}종 확인`;
        dockSub.textContent = `유효 ${pricing.validCount}종 정가 대비 ${fmtWon(pricing.validSaved)} 절약 · 만료 ${pricing.expiredCount}종 제외`;
      }
    } else {
      dockTitle.textContent = `${APP_DATA.products.length}종 공식 제공고시 비교`;
      dockSub.textContent = `원하는 모델을 담아 합산 할인가·설치 리스크 확인`;
    }
  }
}

function clampInt(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function applyUrlParams() {
  const qs = new URLSearchParams(window.location.search);
  const tabMap = { fit: 'tab-fit', scale: 'tab-scale', planner: 'tab-planner' };
  const t = tabMap[qs.get('tab')] || (qs.get('tab') && qs.get('tab').startsWith('tab-') ? qs.get('tab') : null);
  if (t && document.getElementById(t)) state.tab = t;

  const cmp = qs.get('cmp');
  if (cmp && APP_DATA.comparisons.some((c) => c.id === cmp)) {
    state.compareId = cmp;
    const found = APP_DATA.comparisons.find((c) => c.id === cmp);
    if (found && found.defaultView) state.viewMode = found.defaultView;
    if (!qs.get('tab')) state.tab = 'tab-scale';
  }

  const vw = qs.get('view');
  if (vw && ['front', 'side', 'top'].includes(vw)) {
    state.viewMode = vw;
    explicitViewOverride = true;
  }

  const cat = qs.get('cat');
  const validCats = new Set(['all', ...APP_DATA.products.map((p) => p.category)]);
  if (cat && validCats.has(cat)) state.cat = cat;
  const h = qs.get('housing');
  if (h && ['renter', 'owner'].includes(h)) { state.housing = h; state.hasUrlInstall = true; }
  const pl = qs.get('plumbing');
  if (pl && ['none', '1.5', '6.0'].includes(pl)) { state.plumbing = pl; state.hasUrlInstall = true; }

  if (qs.has('w')) { state.maxWidthCm = clampInt(qs.get('w'), 20, 150, state.maxWidthCm); state.hasUrlDims = true; }
  if (qs.has('d')) { state.maxDepthCm = clampInt(qs.get('d'), 20, 120, state.maxDepthCm); state.hasUrlDims = true; }
  if (qs.has('h')) { state.maxHeightCm = clampInt(qs.get('h'), 25, 220, state.maxHeightCm); state.hasUrlDims = true; }
  if (qs.has('budget')) { state.budgetWan = clampInt(qs.get('budget'), 10, 360, state.budgetWan); }

  const q = qs.get('q');
  if (q && q.trim()) state.search = q.trim().slice(0, 80);

  if (qs.get('bundle')) {
    const valid = new Set(APP_DATA.products.map((p) => p.id));
    const parsed = qs.get('bundle').split(',').filter((id) => valid.has(id));
    if (parsed.length) {
      state.bundleIds = new Set(parsed);
      if (!qs.get('tab') && !cmp) state.tab = 'tab-planner';
    }
  }
  if (!qs.get('tab') && !cmp && !qs.get('bundle') && state.search) {
    state.tab = 'tab-fit';
  }
}

function scrollToScaleDeepLink() {
  const qs = new URLSearchParams(window.location.search);
  const rawTab = qs.get('tab');
  const isScaleTab = rawTab === 'scale' || rawTab === 'tab-scale';
  const cmp = qs.get('cmp');
  if (!isScaleTab || !cmp || !APP_DATA || !APP_DATA.comparisons.some((c) => c.id === cmp)) {
    return;
  }
  const navEntry =
    window.performance && typeof window.performance.getEntriesByType === 'function'
      ? window.performance.getEntriesByType('navigation')[0]
      : null;
  if ((navEntry && navEntry.type === 'back_forward') || window.location.hash || window.scrollY > 0) {
    return;
  }
  const titleEl = document.getElementById('cmpTitle');
  const svgEl = document.getElementById('scaleSvg');
  if (!titleEl || !svgEl) return;
  const navHeight = syncStickyOffsets();
  const tabsWrap = document.querySelector('.tabs-wrap');
  const tabsStickyH = (tabsWrap && window.getComputedStyle(tabsWrap).position === 'sticky')
    ? Math.ceil(tabsWrap.getBoundingClientRect().height)
    : 0;
  const titleTopDoc = window.scrollY + titleEl.getBoundingClientRect().top;
  const targetTop = Math.max(0, Math.round(titleTopDoc - navHeight - tabsStickyH - (tabsStickyH > 0 ? 2 : 8)));
  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  window.scrollTo({ top: targetTop, behavior: reducedMotion ? 'auto' : 'smooth' });
}

function buildShareUrl(tabOverride) {
  const base = window.location.origin + window.location.pathname;
  const qs = new URLSearchParams();
  const activeTab = tabOverride || state.tab;
  qs.set('tab', activeTab.replace(/^tab-/, ''));
  qs.set('cat', state.cat);
  if (hasRoomDimensions()) {
    qs.set('w', String(state.maxWidthCm));
    qs.set('d', String(state.maxDepthCm));
    qs.set('h', String(state.maxHeightCm));
  }
  if (hasInstallConditions()) {
    qs.set('housing', state.housing);
    qs.set('plumbing', state.plumbing);
  }
  if (state.budgetWan !== ROOM_PRESETS.free.budget) {
    qs.set('budget', String(state.budgetWan));
  }
  if (activeTab === 'tab-scale') {
    qs.set('cmp', state.compareId);
    qs.set('view', state.viewMode);
  }
  if (state.search.trim()) {
    qs.set('q', state.search.trim());
  }
  if (state.bundleIds.size > 0) {
    qs.set('bundle', Array.from(state.bundleIds).join(','));
  }
  return `${base}?${qs.toString()}`;
}

function showToast(msg, opts = null) {
  const el = document.getElementById('toast');
  if (!el) return;
  clearTimeout(window.__toastTimer);
  const hasAction = Boolean(opts && opts.actionLabel && typeof opts.onAction === 'function');
  if (hasAction) {
    el.classList.add('has-action');
    const textSpan = document.createElement('span');
    textSpan.className = 'toast-msg';
    textSpan.textContent = msg;
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'toast-action';
    actionBtn.textContent = opts.actionLabel;
    let handled = false;
    actionBtn.addEventListener('click', () => {
      if (handled) return;
      handled = true;
      clearTimeout(window.__toastTimer);
      opts.onAction();
    });
    el.replaceChildren(textSpan, actionBtn);
  } else {
    el.classList.remove('has-action');
    el.textContent = msg;
  }
  el.classList.add('show');
  const duration = hasAction ? Math.max(6000, Number(opts.duration) || 7000) : 2400;
  window.__toastTimer = setTimeout(() => {
    el.classList.remove('show', 'has-action');
    if (hasAction) el.replaceChildren();
  }, duration);
}

function evaluateFit(p) {
  const reasons = [];
  const checks = [];
  let level = 'ok'; // ok | warn | bad
  const dimsEntered = hasRoomDimensions();
  const installEntered = hasInstallConditions();

  const clearW = state.maxWidthCm * 10 - p.widthMm;
  const clearD = state.maxDepthCm * 10 - p.depthMm;
  const clearH = state.maxHeightCm * 10 - p.heightMm;
  const dimExceeds = clearW < 0 || clearD < 0 || clearH < 0;

  const freshness = getPriceFreshness(p);
  if (!freshness.isExpired && p.price > state.budgetWan * 10000) {
    level = 'bad';
    reasons.push(`예산 ${state.budgetWan}만 원 초과 (현재가 ${fmtWon(p.price)})`);
  }

  if (dimsEntered) {
    if (clearW < 0) {
      level = 'bad';
      reasons.push(`가로 폭 초과 (제품 ${(p.widthMm / 10).toFixed(1)}cm > 허용 ${state.maxWidthCm}cm, ${clearW}mm)`);
    }
    if (clearD < 0) {
      level = 'bad';
      reasons.push(`깊이 초과 (제품 ${(p.depthMm / 10).toFixed(1)}cm > 허용 ${state.maxDepthCm}cm, ${clearD}mm)`);
    }
    if (clearH < 0) {
      level = 'bad';
      reasons.push(`높이 초과 (제품 ${(p.heightMm / 10).toFixed(1)}cm > 허용 ${state.maxHeightCm}cm, ${clearH}mm)`);
    }
  } else if (dimExceeds) {
    if (level === 'ok') level = 'warn';
    checks.push(`우리 집 치수 입력 전 · 규격 ${(p.widthMm / 10).toFixed(1)}×${(p.depthMm / 10).toFixed(1)}×${(p.heightMm / 10).toFixed(1)}cm 설치 공간 확인 필요`);
  }

  if (level !== 'bad' && dimsEntered) {
    if (clearW >= 0 && clearW < 10 && (p.category === 'dishwasher' || p.category === 'kimchi')) {
      level = 'warn';
      checks.push(`좌우 여유 ${clearW}mm로 매우 빡빡함 (걸레받이/몰딩 확인)`);
    }
    if (clearH >= 0 && clearH < 50 && p.category === 'laundry') {
      level = 'warn';
      checks.push(`상단 여유 ${clearH}mm로 빡빡함 (급·배수 호스/진동 여유 권장)`);
    }
    if (clearH >= 0 && clearH < 10 && p.category === 'dishwasher') {
      level = 'warn';
      checks.push(`상판 아래 높이 여유 ${clearH}mm · 다릿발·싱크장 실측 필수`);
    }
  }

  if (p.category === 'robot' && p.requiresDrilling) {
    if (installEntered) {
      if (state.housing === 'renter') {
        level = 'bad';
        reasons.push('전월세·타공 불가 환경에서는 직배수 시공이 어렵습니다');
      } else if (state.plumbing === 'none') {
        level = 'bad';
        reasons.push('수전·배수관이 없는 위치에는 직배수형을 설치할 수 없습니다');
      } else if (state.plumbing === '6.0' && p.plumbingMaxM && p.plumbingMaxM < 6.0) {
        if (level === 'ok') level = 'warn';
        checks.push(`수전 권장 거리(${p.plumbingMaxM}m 이내) 초과 가능 · 호스 위치 확인`);
      }
    } else {
      if (level === 'ok') level = 'warn';
      checks.push('우리 집 주거·수전 조건 입력 전 · 직배수 타공·수전 거리 확인 필요');
    }
  }

  if (p.doorOpenDepthMm && level !== 'bad') {
    checks.push(`문 완전 개방 시 뒷벽 기준 총 약 ${(p.doorOpenDepthMm / 10).toFixed(0)}cm 깊이 필요`);
  }

  if (reasons.length === 0) {
    if (dimExceeds) {
      reasons.push(checks.join(' / '));
    } else {
      const dimMargin = `폭 +${clearW}mm · 깊이 +${clearD}mm · 높이 +${clearH}mm 여유`;
      if (!dimsEntered) {
        const exampleBase = `예시 공간(${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm) 기준 · ${dimMargin} (우리 집 치수 입력 전)`;
        if (checks.length > 0) reasons.push(`${exampleBase} (${checks.join(' / ')})`);
        else reasons.push(exampleBase);
      } else if (checks.length > 0) {
        reasons.push(`${dimMargin} (${checks.join(' / ')})`);
      } else {
        reasons.push(`설치 적합 · ${dimMargin}`);
      }
    }
  }

  const label = level === 'ok'
    ? (dimsEntered ? '설치 적합' : '예시 공간 기준')
    : level === 'warn' ? '조건 확인 필요' : '조건 부적합';
  return { level, label, reason: reasons.join(' · '), clearW, clearD, clearH };
}

function syncOverlayRoomLabel() {
  const dimEl = document.getElementById('overlayRoomDimLabel');
  if (dimEl) dimEl.textContent = `${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm`;
  const prefixEl = document.getElementById('overlayRoomLabelPrefix');
  if (prefixEl) {
    prefixEl.textContent = hasRoomDimensions()
      ? '내 공간 경계선 겹쳐보기'
      : '예시 공간(입력 전) 경계선 겹쳐보기';
  }
}

function syncControlsFromState() {
  document.getElementById('maxWidthRange').value = state.maxWidthCm;
  document.getElementById('maxWidthVal').textContent = `${state.maxWidthCm} cm`;
  document.getElementById('maxDepthRange').value = state.maxDepthCm;
  document.getElementById('maxDepthVal').textContent = `${state.maxDepthCm} cm`;
  document.getElementById('maxHeightRange').value = state.maxHeightCm;
  document.getElementById('maxHeightVal').textContent = `${state.maxHeightCm} cm`;
  document.getElementById('budgetRange').value = state.budgetWan;
  document.getElementById('budgetVal').textContent = `${state.budgetWan}만 원`;
  document.getElementById('housingType').value = state.housing;
  document.getElementById('plumbingDist').value = state.plumbing;
  document.querySelectorAll('#catChips .chip').forEach((x) => x.classList.toggle('active', x.getAttribute('data-cat') === state.cat));
  document.querySelectorAll('#presetChips .chip').forEach((x) => x.classList.toggle('active', x.getAttribute('data-preset') === state.preset));
  syncOverlayRoomLabel();
  const sInputSync = document.getElementById('globalSearchInput');
  if (sInputSync && sInputSync.value !== state.search) sInputSync.value = state.search;
  document.getElementById('clearSearchBtn')?.classList.toggle('show', state.search.trim().length > 0);
}

const SEARCH_QUICK_PICKS = ['바툼', '미닉스', '펫드라이룸', '식기세척기'];

function normalizeSearchCompact(str) {
  return String(str ?? '').toLowerCase().replace(/[\s\-_/·]+/g, '');
}

function matchesProductQuery(p, rawQuery) {
  const trimmed = String(rawQuery ?? '').trim().toLowerCase();
  if (!trimmed) return true;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const hay = `${p.name} ${p.brand} ${p.categoryLabel} ${p.installNote} ${p.bestFor} ${p.kc}`.toLowerCase();
  const compactHay = normalizeSearchCompact(hay);
  return tokens.every((tok) => {
    if (hay.includes(tok)) return true;
    const compactTok = normalizeSearchCompact(tok);
    return compactTok.length > 0 && compactHay.includes(compactTok);
  });
}

function getGlobalSearchMatches(rawQuery) {
  if (!APP_DATA) return [];
  const rank = { ok: 0, warn: 1, bad: 2 };
  return APP_DATA.products
    .filter((p) => matchesProductQuery(p, rawQuery))
    .map((p) => ({ p, fit: evaluateFit(p) }))
    .sort((a, b) => rank[a.fit.level] - rank[b.fit.level] || b.p.reviews - a.p.reviews);
}

function highlightSearchText(text, rawQuery) {
  const src = String(text ?? '');
  const tokens = Array.from(new Set(String(rawQuery ?? '').trim().split(/\s+/).filter(Boolean)))
    .sort((a, b) => b.length - a.length);
  if (!tokens.length) return esc(src);
  const pattern = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return src.split(pattern).map((part, idx) => (idx % 2 === 1 ? `<mark class="nav-search-hl">${esc(part)}</mark>` : esc(part))).join('');
}

let suggestActiveIndex = -1;
let suggestItems = [];
let lastRenderedSuggestQuery = null;
let emptySuggestTimer = null;
let searchDebounce = null;

function closeSearchSuggest() {
  clearTimeout(emptySuggestTimer);
  emptySuggestTimer = null;
  const box = document.getElementById('searchSuggestBox');
  const inp = document.getElementById('globalSearchInput');
  if (box) box.hidden = true;
  if (inp) {
    inp.setAttribute('aria-expanded', 'false');
    inp.removeAttribute('aria-activedescendant');
  }
  suggestActiveIndex = -1;
  lastRenderedSuggestQuery = null;
}

function clearSearchQueryParam() {
  if (!window.location.search) return;
  const qs = new URLSearchParams(window.location.search);
  if (!qs.has('q')) return;
  qs.delete('q');
  const nextSearch = qs.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`;
  try {
    window.history.replaceState(null, '', nextUrl);
  } catch {}
}

function renderFitCards() {
  if (!APP_DATA) return 0;
  const wrap = document.getElementById('fitResults');
  if (wrap) wrap.setAttribute('data-sort-mode', state.sortMode);
  const items = APP_DATA.products
    .filter((p) => state.cat === 'all' || p.category === state.cat)
    .filter((p) => !state.favOnly || state.favIds.has(p.id))
    .filter((p) => matchesProductQuery(p, state.search))
    .map((p) => ({ p, fit: evaluateFit(p) }))
    .sort((a, b) => {
      const rank = { ok: 0, warn: 1, bad: 2 };
      if (state.sortMode === 'reviews') {
        return (Number(b.p.reviews) || 0) - (Number(a.p.reviews) || 0) || rank[a.fit.level] - rank[b.fit.level];
      }
      return rank[a.fit.level] - rank[b.fit.level] || b.p.reviews - a.p.reviews;
    });

  renderFavModeBanner(items.length);

  const cOk = items.filter((x) => x.fit.level === 'ok').length;
  const cWarn = items.filter((x) => x.fit.level === 'warn').length;
  const cBad = items.filter((x) => x.fit.level === 'bad').length;
  document.getElementById('fitSummaryCounts').innerHTML = `
    <span class="status-pill pill-ok">${hasRoomDimensions() ? '설치 적합' : '예시 기준 적합'} ${cOk}</span>
    <span class="status-pill pill-warn">조건 확인 ${cWarn}</span>
    <span class="status-pill pill-bad">부적합 ${cBad}</span>
  `;
  syncOverlayRoomLabel();

  if (items.length === 0) {
    const lmEmpty = document.getElementById('fitLoadMore');
    if (lmEmpty) lmEmpty.innerHTML = '';
    if (state.favOnly && state.favIds.size === 0) {
      wrap.innerHTML = `<div class="card fav-empty-card" data-empty-kind="fav">
        <span class="fav-empty-icon" aria-hidden="true">☆</span>
        <strong class="fav-empty-title">아직 찜한 가전이 없습니다</strong>
        <p class="fav-empty-desc">각 상품 카드의 ☆ 버튼을 눌러 마음에 드는 모델을 담아 두면, 여기에서 치수·반품비를 한눈에 모아 비교할 수 있습니다.</p>
        <div class="fav-empty-actions">
          <button id="favEmptyShowAllBtn" class="btn btn-primary btn-sm" type="button">전체 ${APP_DATA.products.length}종 보기</button>
          <button id="favEmptyHotBtn" class="btn btn-secondary btn-sm" type="button">자주 찾는 대표 비교 보기</button>
        </div>
      </div>`;
      document.getElementById('favEmptyShowAllBtn')?.addEventListener('click', () => exitFavMode());
      document.getElementById('favEmptyHotBtn')?.addEventListener('click', () => {
        exitFavMode({ silent: true });
        const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        document.getElementById('winterHotStrip')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      });
      return 0;
    }
    if (state.favOnly && state.favIds.size > 0) {
      wrap.innerHTML = `<div class="card fav-empty-card" data-empty-kind="fav-filtered">
        <strong class="fav-empty-title">현재 선택한 카테고리에 찜한 가전이 없습니다</strong>
        <p class="fav-empty-desc">다른 카테고리에 찜한 가전 ${state.favIds.size}종이 저장되어 있습니다.</p>
        <div class="fav-empty-actions">
          <button id="favEmptyResetCatBtn" class="btn btn-primary btn-sm" type="button">찜 ${state.favIds.size}종 모두 보기</button>
          <button id="favEmptyShowAllBtn" class="btn btn-secondary btn-sm" type="button">전체 ${APP_DATA.products.length}종 보기</button>
        </div>
      </div>`;
      document.getElementById('favEmptyResetCatBtn')?.addEventListener('click', () => {
        state.cat = 'all';
        state.search = '';
        state.visibleCount = 8;
        syncControlsFromState();
        renderFitCards();
      });
      document.getElementById('favEmptyShowAllBtn')?.addEventListener('click', () => exitFavMode());
      return 0;
    }
    wrap.innerHTML = `<div class="card" style="grid-column:1/-1; text-align:center; padding:36px 20px;">
      <strong style="display:block; font-size:16px; margin-bottom:6px;">조건에 맞는 상품이 없습니다</strong>
      <p style="margin:0 0 14px; color:var(--muted); font-size:13.5px;">검색어나 찜 필터를 초기화하면 대조된 ${APP_DATA.products.length}종 전체를 바로 비교할 수 있습니다.</p>
      <button id="resetEmptyFilterBtn" class="btn btn-secondary btn-sm" type="button">필터 초기화</button>
    </div>`;
    const rb = document.getElementById('resetEmptyFilterBtn');
    if (rb) rb.addEventListener('click', () => {
      state.search = '';
      state.favOnly = false;
      state.sortMode = 'fit';
      state.cat = 'all';
      state.visibleCount = 8;
      const inp = document.getElementById('globalSearchInput');
      if (inp) inp.value = '';
      document.getElementById('clearSearchBtn')?.classList.remove('show');
      clearSearchQueryParam();
      updateNavAndDock();
      syncControlsFromState();
      renderFitCards();
      showToast(`필터를 초기화했습니다 (${APP_DATA.products.length}종).`);
    });
    return 0;
  }

  const shownItems = items.slice(0, state.visibleCount);
  wrap.innerHTML = shownItems.map(({ p, fit }) => {
    const dimText = `${p.widthMm}×${p.depthMm}×${p.heightMm}mm`;
    const revText = p.reviews > 0 ? `리뷰 ${p.reviews.toLocaleString()}건${p.rating ? ` · ★${p.rating}` : ''}` : '신모델 · 리뷰 0건';
    const isFav = state.favIds.has(p.id);
    const cmpMatch = APP_DATA.comparisons.find((c) => c.leftId === p.id || c.rightId === p.id);
    const freshness = getPriceFreshness(p);
    const showFitBadge = hasRoomDimensions() || fit.level !== 'ok';
    const priceRowHtml = freshness.isExpired
      ? `
            <span class="price-now" data-price-expired="true">${PRICE_EXPIRED_TEXT}</span>
            ${renderExpiredBadge(freshness, 'dialog-meta-date')}
          `
      : `
            <span class="price-now">${fmtWon(p.price)}</span>
            <span class="price-orig">${fmtWon(p.originalPrice)}</span>
            <span class="discount-badge">-${p.discountPct}%</span>
            ${freshness.dateStr ? `<span class="dialog-meta-date">기준일 ${esc(freshness.dateStr)}</span>` : ''}
            ${renderStaleBadge(p)}
          `;
    return `
      <article class="product-card status-${fit.level}" data-product-id="${esc(p.id)}">
        <div>
          <div class="card-head">
            <div>
              <div class="cat-tag">${esc(p.categoryLabel)} · ${esc(revText)}</div>
              <h3 class="product-title">${esc(p.name)}</h3>
              ${recallCardLine(p)}
              <div class="product-brand">${esc(p.brand)} · ${esc(formatKcLabel(p.kc))}</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <button class="fav-icon-btn ${isFav ? 'is-fav' : ''}" type="button" data-fav-id="${esc(p.id)}" aria-label="찜하기">${isFav ? '★' : '☆'}</button>
              ${showFitBadge ? `<span class="status-pill pill-${fit.level}">${esc(fit.label)}</span>` : ''}
            </div>
          </div>

          <div class="price-row" style="margin: 12px 0;">${priceRowHtml}</div>

          <div class="spec-pills" style="margin-bottom: 12px;">
            <span class="spec-pill">규격 ${esc(dimText)}</span>
            <span class="spec-pill">${p.requiresDrilling ? '타공·직배수형' : (p.requiresPlumbing ? '급배수 연결' : '무타공 일반형')}</span>
            ${p.suctionPa ? `<span class="spec-pill">${p.suctionPa.toLocaleString()}Pa</span>` : ''}
            ${p.doorOpenDepthMm ? `<span class="spec-pill">문열림 ${(p.doorOpenDepthMm / 10).toFixed(0)}cm</span>` : ''}
            ${p.returnFeeWon ? `<span class="spec-pill">단순반품 ${(p.returnFeeWon / 10000).toFixed(p.returnFeeWon % 10000 === 0 ? 0 : 1)}만 원</span>` : ''}
          </div>

          <div class="fit-box">
            <strong>진단 결과: ${esc(fit.reason)}</strong>
            <p class="fit-note">추천 대상: ${esc(sanitizeExpiredText(p.bestFor, p))}</p>
            <p class="fit-note">트레이드오프: ${esc(sanitizeExpiredText(p.tradeoff, p))}</p>
          </div>
        </div>

        <div class="card-actions">
          <a class="btn btn-primary" data-affiliate="product" data-product-id="${esc(p.id)}" href="${esc(p.url)}" target="_blank" rel="${AFFILIATE_REL}">${esc(productCtaLabel(p))}</a>
          <button class="btn btn-secondary btn-sm" type="button" data-open-detail="${esc(p.id)}">상세·치수</button>
          ${cmpMatch ? `<button class="btn btn-secondary btn-sm" type="button" data-open-cmp="${esc(cmpMatch.id)}">도면 비교</button>` : ''}
          <button class="btn btn-secondary btn-sm" type="button" data-add-bundle="${esc(p.id)}">${state.bundleIds.has(p.id) ? '담김 ✓' : '+ 패키지'}</button>
        </div>
      </article>
    `;
  }).join('');

  wrap.querySelectorAll('[data-fav-id]').forEach((btn) => {
    btn.addEventListener('click', () => toggleFav(btn.getAttribute('data-fav-id')));
  });

  wrap.querySelectorAll('[data-open-detail]').forEach((btn) => {
    btn.addEventListener('click', () => openProductModal(btn.getAttribute('data-open-detail')));
  });

  wrap.querySelectorAll('[data-open-cmp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lastSituationReturnKey = null;
      state.compareId = btn.getAttribute('data-open-cmp');
      explicitViewOverride = false;
      const nextCmp = APP_DATA && APP_DATA.comparisons.find((c) => c.id === state.compareId);
      if (nextCmp && nextCmp.defaultView) state.viewMode = nextCmp.defaultView;
      switchTab('tab-scale');
      scrollToElement(document.getElementById('tab-scale'), 10);
    });
  });

  wrap.querySelectorAll('[data-add-bundle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add-bundle');
      if (state.bundleIds.has(id)) state.bundleIds.delete(id);
      else {
        state.bundleIds.add(id);
        state.dockDismissed = false;
      }
      saveBundle();
      renderFitCards();
      renderWinterStrip();
      if (state.tab === 'tab-planner') renderPlanner();
      updateNavAndDock();
      renderReturnResumeBar();
      showToast(state.bundleIds.has(id) ? '패키지에 담았습니다' : '패키지에서 뺐습니다');
    });
  });

  const loadMoreWrap = document.getElementById('fitLoadMore');
  if (loadMoreWrap) {
    const remaining = items.length - shownItems.length;
    if (remaining > 0) {
      loadMoreWrap.innerHTML = `<button id="loadMoreFitBtn" class="btn btn-secondary" type="button">더 보기 (${remaining}종 남음 · 전체 ${items.length}종)</button>`;
      document.getElementById('loadMoreFitBtn')?.addEventListener('click', () => {
        state.visibleCount += 12;
        renderFitCards();
      });
    } else {
      loadMoreWrap.innerHTML = '';
    }
  }
  return items.length;
}

function getProjectionDims(p, viewMode) {
  if (viewMode === 'front') return { w: p.widthMm, h: p.heightMm, wLabel: '가로 폭', hLabel: '높이' };
  if (viewMode === 'top') return { w: p.widthMm, h: p.depthMm, wLabel: '가로 폭', hLabel: '깊이' };
  return { w: p.depthMm, h: p.heightMm, wLabel: '깊이', hLabel: '높이' };
}

function getRoomProjectionDims(viewMode) {
  if (viewMode === 'front') return { w: state.maxWidthCm * 10, h: state.maxHeightCm * 10 };
  if (viewMode === 'top') return { w: state.maxWidthCm * 10, h: state.maxDepthCm * 10 };
  return { w: state.maxDepthCm * 10, h: state.maxHeightCm * 10 };
}

function renderScaleComparator() {
  if (!APP_DATA) return;
  const cmp = APP_DATA.comparisons.find((c) => c.id === state.compareId) || APP_DATA.comparisons[0];
  const left = APP_DATA.products.find((p) => p.id === cmp.leftId);
  const right = APP_DATA.products.find((p) => p.id === cmp.rightId);

  document.getElementById('compareChips').innerHTML = APP_DATA.comparisons.map((c) =>
    `<button class="chip ${c.id === cmp.id ? 'active' : ''}" type="button" data-cmp="${esc(c.id)}">${esc(c.badge)}</button>`
  ).join('');
  document.querySelectorAll('[data-cmp]').forEach((b) => {
    b.addEventListener('click', () => {
      state.compareId = b.getAttribute('data-cmp');
      const next = APP_DATA.comparisons.find((c) => c.id === state.compareId);
      if (next && next.defaultView && !explicitViewOverride) state.viewMode = next.defaultView;
      renderScaleComparator();
    });
  });

  document.querySelectorAll('#viewChips .chip').forEach((v) => {
    v.classList.toggle('active', v.getAttribute('data-view') === state.viewMode);
  });

  document.getElementById('cmpTitle').textContent = cmp.title;
  document.getElementById('cmpSubtitle').textContent = sanitizeExpiredText(cmp.subtitle, [left, right]);
  document.getElementById('cmpVerdict').textContent = '결정 요약: ' + sanitizeExpiredText(cmp.verdict, [left, right]);
  document.getElementById('cmpColLeft').textContent = left.name;
  document.getElementById('cmpColRight').textContent = right.name;

  document.getElementById('cmpTableBody').innerHTML = cmp.diffRows.map(([k, a, b, isDiff]) =>
    `<tr class="${isDiff ? 'is-diff' : ''}"><td>${esc(k)}</td><td>${esc(sanitizeExpiredText(a, left))}</td><td>${esc(sanitizeExpiredText(b, right))}</td></tr>`
  ).join('');

  // TCO & Hidden risk summary
  let tcoExtra = '';
  if (typeof left.monthlyKwh === 'number' && typeof right.monthlyKwh === 'number') {
    const kwhDiff = Math.abs(left.monthlyKwh - right.monthlyKwh);
    const elec5y = Math.round(kwhDiff * 60 * 215);
    tcoExtra = ` (월 ${kwhDiff.toFixed(1)}kWh 차이 × 60개월 × 215원/kWh 주택용 2단계 추정 참고치 = 약 ${fmtWon(elec5y)})`;
  }
  document.getElementById('cmpTcoBox').innerHTML = `<strong>5년 총비용 · 숨은 리스크 체크</strong>${esc(sanitizeExpiredText(cmp.tcoNote || '', [left, right]))}${esc(tcoExtra)}`;

  const ytBtn = cmp.youtubeLong
    ? `<a class="btn btn-secondary" href="${esc(cmp.youtubeLong)}" target="_blank" rel="noopener noreferrer">유튜브 비교 영상 보기 ▶</a>`
    : '';
  const staticPageBtn = cmp.slug
    ? `<a class="btn btn-secondary" href="compare/${esc(cmp.slug)}/">단독 비교표 페이지 ↗</a>`
    : '';
  document.getElementById('cmpLinks').innerHTML = `
    ${withRecallLabel(left, `<a class="btn btn-primary" data-affiliate="product" data-product-id="${esc(left.id)}" href="${esc(left.url)}" target="_blank" rel="${AFFILIATE_REL}">${esc(compareCtaLabel(left))}</a>`)}
    ${withRecallLabel(right, `<a class="btn btn-deal" data-affiliate="product" data-product-id="${esc(right.id)}" href="${esc(right.url)}" target="_blank" rel="${AFFILIATE_REL}">${esc(compareCtaLabel(right))}</a>`)}
    ${ytBtn}
    ${staticPageBtn}
  `;

  // 3-View Interactive CAD SVG
  const ld = getProjectionDims(left, state.viewMode);
  const rd = getProjectionDims(right, state.viewMode);
  const room = getRoomProjectionDims(state.viewMode);
  const maxRefH = state.overlayRoom ? Math.max(ld.h, rd.h, room.h) : Math.max(ld.h, rd.h);
  const maxRefW = state.overlayRoom ? Math.max(ld.w, rd.w, room.w) : Math.max(ld.w, rd.w);
  const scale = Math.min(185 / maxRefH, 200 / maxRefW);
  const floorY = 250;

  const lW = Math.max(54, Math.round(ld.w * scale));
  const lH = Math.max(44, Math.round(ld.h * scale));
  const rW = Math.max(54, Math.round(rd.w * scale));
  const rH = Math.max(44, Math.round(rd.h * scale));
  const lX = 115;
  const rX = 445;

  const viewTitle = state.viewMode === 'front'
    ? '동일 축척 mm 비례 정면도 (가로 폭 × 높이)'
    : state.viewMode === 'top'
      ? '동일 축척 mm 비례 평면도 (가로 폭 × 깊이)'
      : '동일 축척 mm 비례 측면도 (깊이 × 높이)';

  const primaryDiffMm = state.viewMode === 'front'
    ? Math.abs(left.widthMm - right.widthMm)
    : state.viewMode === 'top'
      ? Math.abs(left.depthMm - right.depthMm)
      : Math.abs(left.heightMm - right.heightMm);
  const primaryDiffLabel = state.viewMode === 'front'
    ? `가로 폭 차: ${(primaryDiffMm / 10).toFixed(1)}cm (${primaryDiffMm}mm)`
    : state.viewMode === 'top'
      ? `깊이 차: ${(primaryDiffMm / 10).toFixed(1)}cm (${primaryDiffMm}mm)`
      : `높이 차: ${(primaryDiffMm / 10).toFixed(1)}cm (${primaryDiffMm}mm)`;

  syncOverlayRoomLabel();
  let roomOverlaySvg = '';
  if (state.overlayRoom) {
    const dimsEntered = hasRoomDimensions();
    const rwPx = Math.round(room.w * scale);
    const rhPx = Math.round(room.h * scale);
    const drawRoomBox = (x, modelW, modelH, wAxisName, hAxisName) => {
      const fits = modelW <= room.w && modelH <= room.h;
      const stroke = dimsEntered ? (fits ? '#059669' : '#dc2626') : '#6b655c';
      const wDiff = room.w - modelW;
      const hDiff = room.h - modelH;
      const rawBadge = fits
        ? `여유 ${wDiff >= 0 ? '+' : ''}${wDiff}×${hDiff >= 0 ? '+' : ''}${hDiff}mm`
        : `초과 ${wDiff < 0 ? `${wAxisName} ${wDiff}mm` : ''} ${hDiff < 0 ? `${hAxisName} ${hDiff}mm` : ''}`.trim();
      const badge = dimsEntered ? rawBadge : `예시 기준 ${rawBadge}`;
      return `
        <rect x="${x - 4}" y="${floorY - rhPx}" width="${rwPx + 8}" height="${rhPx}" fill="none" stroke="${stroke}" stroke-dasharray="6,4" stroke-width="2" rx="4"/>
        <text class="scale-room-badge" data-room-basis="${dimsEntered ? 'user' : 'example'}" x="${x + rwPx / 2}" y="${floorY + 38}" text-anchor="middle" font-size="11.5" font-weight="800" fill="${stroke}">${esc(badge)}</text>
      `;
    };
    roomOverlaySvg = drawRoomBox(lX, ld.w, ld.h, ld.wLabel, ld.hLabel) + drawRoomBox(rX, rd.w, rd.h, rd.wLabel, rd.hLabel);
  }

  const cleanSvgLabel = (name) => name
    .replace(/^삼성 비스포크 AI |^삼성 비스포크 |^삼성 |^LG 트롬 /g, '')
    .replace(/^식기세척기 |^김치냉장고 |^로봇청소기 /g, '')
    .split('(')[0]
    .trim();
  const shortLeft = cleanSvgLabel(left.name);
  const shortRight = cleanSvgLabel(right.name);

  const svg = document.getElementById('scaleSvg');
  svg.innerHTML = `
    <defs>
      <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e5e0d6" stroke-width="0.8"/>
      </pattern>
    </defs>
    <rect x="0" y="0" width="760" height="315" rx="10" fill="url(#grid)" />
    <line x1="36" y1="${floorY}" x2="724" y2="${floorY}" stroke="#6b655c" stroke-width="1.8"/>
    <text x="28" y="28" font-size="12.5" fill="#6b655c" font-weight="700">${esc(viewTitle)}</text>
    <text x="732" y="28" text-anchor="end" font-size="13" fill="#c24124" font-weight="800">${esc(primaryDiffLabel)}</text>

    <!-- Left Model -->
    <rect x="${lX}" y="${floorY - lH}" width="${lW}" height="${lH}" rx="6" fill="#ebf2ee" stroke="#1b3b2f" stroke-width="2.4"/>
    <text x="${lX + lW / 2}" y="${floorY - lH - 10}" text-anchor="middle" font-size="12.5" font-weight="800" fill="#171614">${ld.hLabel} ${ld.h}mm (${(ld.h / 10).toFixed(1)}cm)</text>
    <text x="${lX + lW / 2}" y="${floorY + 19}" text-anchor="middle" font-size="12" font-weight="700" fill="#1b3b2f">${ld.wLabel} ${ld.w}mm (${(ld.w / 10).toFixed(1)}cm)</text>
    <text x="${lX + lW / 2}" y="${floorY - Math.min(lH / 2, 24)}" text-anchor="middle" font-size="11" font-weight="700" fill="#1b3b2f">${esc(shortLeft)}</text>

    <!-- Dashed comparison reference line -->
    <line x1="${lX + lW}" y1="${floorY - lH}" x2="${rX}" y2="${floorY - lH}" stroke="#b8b0a3" stroke-dasharray="5,5" stroke-width="1.4"/>

    <!-- Right Model -->
    <rect x="${rX}" y="${floorY - rH}" width="${rW}" height="${rH}" rx="6" fill="#fdf1ee" stroke="#c24124" stroke-width="2.4"/>
    <text x="${rX + rW / 2}" y="${floorY - rH - 10}" text-anchor="middle" font-size="12.5" font-weight="800" fill="#171614">${rd.hLabel} ${rd.h}mm (${(rd.h / 10).toFixed(1)}cm)</text>
    <text x="${rX + rW / 2}" y="${floorY + 19}" text-anchor="middle" font-size="12" font-weight="700" fill="#c24124">${rd.wLabel} ${rd.w}mm (${(rd.w / 10).toFixed(1)}cm)</text>
    <text x="${rX + rW / 2}" y="${floorY - Math.min(rH / 2, 22)}" text-anchor="middle" font-size="11" font-weight="700" fill="#9a3412">${esc(shortRight)}</text>

    ${roomOverlaySvg}
  `;

  renderElecSimulator(cmp.id);
}

function renderElecSimulator(cmpId) {
  const box = document.getElementById('elecSimBox');
  const grid = document.getElementById('elecSimGrid');
  const rng = document.getElementById('dailyHoursRange');
  const valEl = document.getElementById('dailyHoursVal');
  if (!box || !grid || !rng || !valEl) return;
  const prof = ELEC_PROFILES[cmpId];
  if (!prof) {
    box.style.display = 'none';
    return;
  }
  box.style.display = 'block';
  if (rng.dataset.forCmp !== cmpId) {
    state.dailyHours = prof.defaultHours;
    rng.value = String(prof.defaultHours);
    rng.dataset.forCmp = cmpId;
  }
  const hrs = state.dailyHours;
  valEl.textContent = `${hrs}시간 / 일`;
  const calc = (w) => {
    const kwh = (w * hrs * 30) / 1000;
    const won = Math.round(kwh * 215);
    return { kwh: kwh.toFixed(1), won };
  };
  const l = calc(prof.leftW);
  const r = calc(prof.rightW);
  const diffWon = Math.abs(l.won - r.won);
  grid.innerHTML = `
    <div class="elec-card">
      <span>${esc(prof.leftLabel)}</span>
      <strong>월 약 ${fmtWon(l.won)}</strong>
      <small>월 최대 ${l.kwh} kWh 가정 (30일 기준)</small>
    </div>
    <div class="elec-card">
      <span>${esc(prof.rightLabel)}</span>
      <strong>월 약 ${fmtWon(r.won)}</strong>
      <small>월 최대 ${r.kwh} kWh · 차액 약 ${fmtWon(diffWon)}/월</small>
    </div>
  `;
}

function collectBundleRisks(picked) {
  const risks = [];
  for (const p of picked) {
    const f = evaluateFit(p);
    if (f.level !== 'ok') risks.push(`${p.name}: ${f.reason}`);
    if (p.returnFeeWon) risks.push(`${p.name}: 단순변심 반품 시 왕복 ${(p.returnFeeWon / 10000).toFixed(0)}만 원 고시 · 구매 전 실측 필수`);
    if (p.category === 'laundry' && p.name.includes('워시타워')) risks.push(`${p.name}: 3,500W(16A+ 단독 접지 콘센트) 및 도어 개방 1,410mm 확인`);
  }
  return risks;
}

function renderPlannerSummary() {
  if (!APP_DATA) return;
  const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
  const unpickedCount = APP_DATA.products.length - picked.length;

  const selectedHeading = document.querySelector('#bundleList [data-bundle-group="selected"]');
  if (selectedHeading) {
    selectedHeading.textContent = `먼저 담아 둔 항목 · 현재 선택 ${picked.length}종`;
  }
  const unselectedHeading = document.querySelector('#bundleList [data-bundle-group="unselected"]');
  if (unselectedHeading) {
    unselectedHeading.textContent = `다른 가전 목록 · 미선택 ${unpickedCount}종 (다시 열면 선택 항목 상단 정렬)`;
  }

  const clearBtn = document.getElementById('plannerClearBtn');
  if (clearBtn) {
    clearBtn.hidden = picked.length === 0;
    clearBtn.textContent = `패키지 비우기 (${picked.length})`;
  }

  const pricing = summarizeBundlePricing(picked);
  document.getElementById('bundleCount').textContent = picked.length + '개';
  if (picked.length === 0) {
    document.getElementById('bundleTotal').textContent = fmtWon(0);
    document.getElementById('bundleSaved').textContent = fmtWon(0);
  } else if (pricing.expiredCount === 0) {
    document.getElementById('bundleTotal').textContent = fmtWon(pricing.validTotal);
    document.getElementById('bundleSaved').textContent = fmtWon(pricing.validSaved);
  } else if (pricing.validCount === 0) {
    document.getElementById('bundleTotal').textContent = PRICE_EXPIRED_TEXT;
    document.getElementById('bundleSaved').textContent = '변동 가능';
  } else {
    document.getElementById('bundleTotal').textContent = `${fmtWon(pricing.validTotal)} (+${pricing.expiredCount}종 ${PRICE_EXPIRED_TEXT})`;
    document.getElementById('bundleSaved').textContent = `${fmtWon(pricing.validSaved)} (만료 ${pricing.expiredCount}종 제외)`;
  }

  const priceMetaEl = document.getElementById('bundlePriceMeta');
  if (priceMetaEl) {
    const targetForMeta = picked.length > 0 ? picked : [null];
    const freshList = targetForMeta.map((p) => getPriceFreshness(p));
    const dates = Array.from(new Set(freshList.map((f) => f.dateStr).filter(Boolean))).sort();
    const expiredItems = freshList.filter((f) => f.isExpired);
    const staleItems = freshList.filter((f) => f.isStale);
    const dateLabel = dates.length === 0
      ? ''
      : (dates.length === 1 ? `가격 기준일 ${dates[0]}` : `가격 기준일 ${dates[0]} ~ ${dates[dates.length - 1]}`);
    const maxAge = staleItems.length > 0 ? Math.max(...staleItems.map((f) => f.ageDays)) : null;
    let staleBadgeHtml = '<span class="bundle-ref-note">공식 기준일 참고가</span>';
    if (expiredItems.length > 0) {
      staleBadgeHtml = `<span class="stale-price-badge" data-price-stale="true" data-price-expired="true"${maxAge !== null ? ` data-price-age-days="${maxAge}"` : ''}>만료 ${expiredItems.length}종 포함 · 변동 가능</span>`;
    } else if (staleItems.length > 0) {
      staleBadgeHtml = `<span class="stale-price-badge" data-price-stale="true" data-price-age-days="${maxAge}">참고가 · ${maxAge}일 경과</span>`;
    }
    priceMetaEl.innerHTML = `
      ${dateLabel ? `<span class="dialog-meta-date">${esc(dateLabel)}</span>` : ''}
      ${staleBadgeHtml}
    `;
  }

  const risks = collectBundleRisks(picked);
  const riskBox = document.getElementById('bundleRiskBox');
  if (picked.length === 0) {
    riskBox.className = 'risk-summary-box';
    riskBox.innerHTML = '<strong>품목을 선택하면 현재 집 치수 기준 설치 리스크를 자동 계산합니다.</strong>';
  } else if (risks.length === 0) {
    if (!hasRoomDimensions()) {
      riskBox.className = 'risk-summary-box';
      riskBox.innerHTML = `<strong>예시 공간 기준(우리 집 치수 입력 전)</strong> · 예시 치수(${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm) 기준 리스크 미감지 · 정확한 설치 판정은 우리 집 치수를 입력해 주세요.`;
    } else {
      riskBox.className = 'risk-summary-box clean';
      riskBox.innerHTML = `<strong>감지된 치수·타공 리스크 0건</strong> (${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm 기준)`;
    }
  } else {
    riskBox.className = 'risk-summary-box has-risk';
    riskBox.innerHTML = `<strong>설치 전 반드시 점검할 항목 (${risks.length}건)</strong><ul>${risks.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
  }

  const checks = [];
  if (picked.length === 0) {
    checks.push('왼쪽에서 1개 이상의 가전을 선택해 주세요.');
  } else {
    picked.forEach((p) => checks.push(`[${p.name}] ${p.installNote}`));
  }
  document.getElementById('bundleChecklist').innerHTML = checks.map((c) => `<li style="margin-bottom:6px;">${esc(c)}</li>`).join('');
}

function renderPlanner() {
  if (!APP_DATA) return;
  const listWrap = document.getElementById('bundleList');
  const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
  const unpicked = APP_DATA.products.filter((p) => !state.bundleIds.has(p.id));

  const renderBundleItem = (p, sel) => {
    const freshness = getPriceFreshness(p);
    const staleHtml = renderStaleBadge(p);
    const metaHtml = freshness.isExpired
      ? renderExpiredBadge(freshness, 'dialog-meta-date')
      : `${freshness.dateStr ? `<span class="dialog-meta-date">기준일 ${esc(freshness.dateStr)}</span>` : ''}${staleHtml || '<span class="bundle-ref-note">공식 참고가</span>'}`;
    const priceHtml = freshness.isExpired
      ? `<div class="bundle-price-now" data-price-expired="true">${PRICE_EXPIRED_TEXT}</div>`
      : `<div class="bundle-price-now">${fmtWon(p.price)}</div><div class="bundle-price-save">정가 대비 -${fmtWon(p.originalPrice - p.price)}</div>`;
    return `
      <label class="bundle-item ${sel ? 'checked' : ''}" data-bundle-selected="${sel ? 'true' : 'false'}">
        <div class="bundle-left">
          <input type="checkbox" ${sel ? 'checked' : ''} data-bundle-id="${esc(p.id)}">
          <div class="bundle-item-body">
            <div class="bundle-item-name">${esc(p.name)}</div>
            <div class="bundle-item-spec">${esc(p.categoryLabel)} · 규격 ${p.widthMm}×${p.depthMm}×${p.heightMm}mm</div>
            <div class="bundle-item-meta">${metaHtml}</div>
          </div>
        </div>
        <div class="bundle-price">${priceHtml}</div>
      </label>
    `;
  };

  if (picked.length > 0) {
    listWrap.innerHTML = `
      <div class="bundle-section-label" data-bundle-group="selected">먼저 담아 둔 항목 · 현재 선택 ${picked.length}종</div>
      ${picked.map((p) => renderBundleItem(p, true)).join('')}
      ${unpicked.length > 0 ? `<div class="bundle-section-label bundle-section-label-rest" data-bundle-group="unselected">다른 가전 목록 · 미선택 ${unpicked.length}종 (다시 열면 선택 항목 상단 정렬)</div>` : ''}
      ${unpicked.map((p) => renderBundleItem(p, false)).join('')}
    `;
  } else {
    listWrap.innerHTML = unpicked.map((p) => renderBundleItem(p, false)).join('');
  }

  listWrap.querySelectorAll('[data-bundle-id]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.getAttribute('data-bundle-id');
      const itemEl = cb.closest('.bundle-item');
      const beforeTop = itemEl ? itemEl.getBoundingClientRect().top : null;
      if (cb.checked) state.bundleIds.add(id);
      else state.bundleIds.delete(id);
      saveBundle();
      if (itemEl) {
        itemEl.classList.toggle('checked', cb.checked);
        itemEl.setAttribute('data-bundle-selected', cb.checked ? 'true' : 'false');
      }
      renderPlannerSummary();
      renderWinterStrip();
      renderFitCards();
      updateNavAndDock();
      renderReturnResumeBar();
      if (itemEl && beforeTop !== null) {
        const deltaY = itemEl.getBoundingClientRect().top - beforeTop;
        if (Math.abs(deltaY) > 0.5) {
          window.scrollBy({ top: deltaY, left: 0, behavior: 'instant' });
        }
      }
      if (typeof cb.focus === 'function') {
        cb.focus({ preventScroll: true });
      }
    });
  });

  renderPlannerSummary();
}

function renderPrintReport() {
  if (!APP_DATA) return;
  const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
  const targetItems = picked.length > 0 ? picked : APP_DATA.products.filter((p) => evaluateFit(p).level !== 'bad').slice(0, 6);
  const rows = targetItems.map((p) => {
    const f = evaluateFit(p);
    const priceCell = getPriceFreshness(p).isExpired ? PRICE_EXPIRED_TEXT : fmtWon(p.price);
    return `
      <tr>
        <td><strong>${esc(p.name)}</strong><br><small>${esc(p.brand)} · ${esc(formatKcLabel(p.kc))}</small></td>
        <td>${p.widthMm}×${p.depthMm}×${p.heightMm} mm</td>
        <td>${priceCell}</td>
        <td><strong>${esc(f.label)}</strong><br><small>${esc(f.reason)}</small></td>
        <td>${recallCardLine(p)}<small>${esc(p.url)}</small></td>
      </tr>
    `;
  }).join('');

  document.getElementById('printReport').innerHTML = `
    <div class="print-head">
      <h2>사기 전 노트 (Picknote) A4 가전 실측 체크 리포트</h2>
      <div>기준일: ${esc(APP_DATA.meta.updatedAt)} | 크리에이터 샵: ${esc(APP_DATA.meta.creatorShopUrl)}</div>
    </div>
    <div class="print-box">
      <strong>${hasRoomDimensions() ? '우리 집 입력 조건:' : '예시 공간(입력 전):'}</strong>
      가로 ${state.maxWidthCm}cm × 깊이 ${state.maxDepthCm}cm × 높이 ${state.maxHeightCm}cm |
      주거: ${state.housing === 'owner' ? '자가(타공 검토 가능)' : '전월세(타공 불가)'} |
      수전 거리: ${state.plumbing === 'none' ? '없음' : state.plumbing + 'm 이내'} |
      최대 예산: ${state.budgetWan}만 원
    </div>
    <table class="print-table">
      <thead>
        <tr><th>제품명 · KC</th><th>가로×깊이×높이</th><th>현재가</th><th>공간 적합 판정</th><th>공식 스토어 링크</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <p style="font-size:9pt; color:#475569;">${esc(APP_DATA.meta.disclosure)}</p>
    <p style="font-size:8.5pt; color:#64748b;">${esc(APP_DATA.meta.honestyNote)}</p>
  `;
}

function closeOpenDialogs() {
  document.querySelectorAll('dialog.inplace-dialog[open]').forEach((dlg) => {
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
  });
}

function syncStickyOffsets() {
  const nav = document.querySelector('nav.topnav');
  if (!nav) return 0;
  const navHeight = Math.ceil(nav.getBoundingClientRect().height);
  if (navHeight > 0) {
    document.documentElement.style.setProperty('--topnav-h', `${navHeight}px`);
  }
  return navHeight;
}

function scrollToElement(el, offsetExtra = 10) {
  if (!el) return;
  const navHeight = syncStickyOffsets();
  const tabsWrap = document.querySelector('.tabs-wrap');
  const tabsStickyH = (tabsWrap && window.getComputedStyle(tabsWrap).position === 'sticky')
    ? Math.ceil(tabsWrap.getBoundingClientRect().height)
    : 0;
  const targetEl = (el === tabsWrap && tabsStickyH > 0)
    ? (document.querySelector('.panel.active') || el)
    : el;
  const topDoc = window.scrollY + targetEl.getBoundingClientRect().top;
  const targetTop = Math.max(0, Math.round(topDoc - navHeight - tabsStickyH - offsetExtra));
  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  window.scrollTo({ top: targetTop, behavior: reducedMotion ? 'auto' : 'smooth' });
}

function resolveTabFromSearch(searchStr) {
  const qs = new URLSearchParams(searchStr || '');
  const tabMap = { fit: 'tab-fit', scale: 'tab-scale', planner: 'tab-planner' };
  const raw = qs.get('tab');
  const mapped = tabMap[raw] || (raw && raw.startsWith('tab-') ? raw : null);
  if (mapped && document.getElementById(mapped)) return mapped;
  const cmp = qs.get('cmp');
  if (cmp && APP_DATA && APP_DATA.comparisons.some((c) => c.id === cmp)) return 'tab-scale';
  if (qs.get('bundle') && APP_DATA) {
    const valid = new Set(APP_DATA.products.map((p) => p.id));
    if (qs.get('bundle').split(',').some((id) => valid.has(id))) return 'tab-planner';
  }
  return 'tab-fit';
}

function switchTab(tabId, opts = {}) {
  const validTab = tabId && document.getElementById(tabId) ? tabId : 'tab-fit';
  if (validTab === 'tab-planner' && state.tab && state.tab !== 'tab-planner') {
    state.prevTabBeforePlanner = state.tab;
  }
  state.tab = validTab;
  let activeBtn = null;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    const isCur = b.getAttribute('data-tab') === validTab;
    b.classList.toggle('active', isCur);
    b.setAttribute('aria-selected', isCur ? 'true' : 'false');
    b.setAttribute('tabindex', isCur ? '0' : '-1');
    if (isCur) activeBtn = b;
  });
  document.querySelectorAll('.panel').forEach((p) => {
    const isCur = p.id === validTab;
    p.classList.toggle('active', isCur);
    p.hidden = !isCur;
  });
  if (validTab === 'tab-scale') renderScaleComparator();
  if (validTab === 'tab-planner') renderPlanner();
  updateNavAndDock();
  if (opts.focusTab && activeBtn && typeof activeBtn.focus === 'function') {
    activeBtn.focus({ preventScroll: true });
  }
  if (opts.syncUrl !== false) {
    try {
      const qs = new URLSearchParams(window.location.search);
      qs.set('tab', validTab.replace(/^tab-/, ''));
      const nextSearch = qs.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash || ''}`;
      if (nextUrl !== currentUrl) {
        window.history.pushState({ tab: validTab }, '', nextUrl);
      }
    } catch {}
  }
}

function wireEvents() {
  document.querySelector('nav.topnav .brand-lockup')?.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const hadChanges = Boolean(
      state.search.trim() ||
      state.favOnly ||
      state.sortMode !== 'fit' ||
      state.cat !== 'all' ||
      state.tab !== 'tab-fit' ||
      window.location.search ||
      window.location.hash
    );
    document.querySelectorAll('dialog.inplace-dialog[open]').forEach((dlg) => {
      if (typeof dlg.close === 'function') dlg.close();
      else dlg.removeAttribute('open');
    });
    state.search = '';
    state.favOnly = false;
    state.sortMode = 'fit';
    state.cat = 'all';
    state.visibleCount = 8;
    const searchEl = document.getElementById('globalSearchInput');
    if (searchEl) searchEl.value = '';
    document.getElementById('clearSearchBtn')?.classList.remove('show');
    closeSearchSuggest();
    if (window.location.search || window.location.hash) {
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch {}
    }
    switchTab('tab-fit', { syncUrl: false });
    syncControlsFromState();
    updateNavAndDock();
    renderFitCards();
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    if (hadChanges) {
      showToast('홈 기본 화면으로 돌아왔습니다.');
    }
  });

  const tabButtons = Array.from(document.querySelectorAll('nav.tabs .tab-btn'));
  tabButtons.forEach((b) => b.addEventListener('click', () => {
    state.lastSituationReturnKey = null;
    switchTab(b.getAttribute('data-tab'));
  }));
  document.querySelector('nav.tabs')?.addEventListener('keydown', (e) => {
    if (!tabButtons.length) return;
    const curIdx = tabButtons.indexOf(e.target.closest('.tab-btn'));
    if (curIdx < 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % tabButtons.length;
    else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + tabButtons.length) % tabButtons.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabButtons.length - 1;
    if (nextIdx < 0) return;
    e.preventDefault();
    const nextTab = tabButtons[nextIdx].getAttribute('data-tab');
    if (nextTab) {
      state.lastSituationReturnKey = null;
      switchTab(nextTab, { focusTab: true });
    }
  });
  window.addEventListener('popstate', () => {
    state.lastSituationReturnKey = null;
    const nextTab = resolveTabFromSearch(window.location.search);
    switchTab(nextTab, { syncUrl: false });
  });
  window.addEventListener('resize', syncStickyOffsets);
  document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
    const targetTab = b.getAttribute('data-jump');
    state.lastSituationReturnKey = null;
    closeOpenDialogs();
    closeSearchSuggest();
    switchTab(targetTab);
    scrollToElement(document.getElementById(targetTab), 10);
    if (targetTab === 'tab-scale') {
      document.getElementById('cmpTitle')?.focus({ preventScroll: true });
    }
  }));

  document.querySelectorAll('#catChips .chip').forEach((c) => c.addEventListener('click', () => {
    state.sortMode = 'fit';
    state.cat = c.getAttribute('data-cat');
    state.visibleCount = 8;
    document.querySelectorAll('#catChips .chip').forEach((x) => x.classList.toggle('active', x === c));
    renderFitCards();
  }));

  document.querySelectorAll('#presetChips .chip').forEach((c) => c.addEventListener('click', () => {
    const key = c.getAttribute('data-preset');
    const p = ROOM_PRESETS[key];
    if (!p) return;
    state.sortMode = 'fit';
    state.preset = key;
    state.cat = p.cat;
    state.visibleCount = 8;
    state.maxWidthCm = p.w;
    state.maxDepthCm = p.d;
    state.maxHeightCm = p.h;
    state.housing = p.housing;
    state.plumbing = p.plumbing;
    state.budgetWan = p.budget;
    const isCustomPreset = key !== 'free';
    state.hasRoomDims = isCustomPreset;
    state.hasInstallConfig = isCustomPreset;
    state.hasUrlDims = false;
    state.hasUrlInstall = false;
    saveRoom();
    syncControlsFromState();
    renderWinterStrip();
    renderFitCards();
    if (state.tab === 'tab-scale') renderScaleComparator();
    if (state.tab === 'tab-planner') renderPlanner();
    renderReturnResumeBar();
  }));

  document.querySelectorAll('#viewChips .chip').forEach((v) => v.addEventListener('click', () => {
    explicitViewOverride = true;
    state.viewMode = v.getAttribute('data-view');
    renderScaleComparator();
  }));

  document.getElementById('overlayRoomToggle').addEventListener('change', (e) => {
    state.overlayRoom = e.target.checked;
    renderScaleComparator();
  });

  const onRoomChange = (batched = false) => {
    state.sortMode = 'fit';
    state.preset = '';
    document.querySelectorAll('#presetChips .chip').forEach((x) => x.classList.remove('active'));
    saveRoom();
    if (batched) {
      scheduleRoomRender();
    } else {
      flushRoomRender();
    }
  };

  document.getElementById('housingType').addEventListener('change', (e) => { state.housing = e.target.value; state.hasInstallConfig = true; onRoomChange(false); });
  document.getElementById('plumbingDist').addEventListener('change', (e) => { state.plumbing = e.target.value; state.hasInstallConfig = true; onRoomChange(false); });
  document.getElementById('maxWidthRange').addEventListener('input', (e) => {
    state.maxWidthCm = Number(e.target.value);
    state.hasRoomDims = true;
    document.getElementById('maxWidthVal').textContent = `${state.maxWidthCm} cm`;
    onRoomChange(true);
  });
  document.getElementById('maxDepthRange').addEventListener('input', (e) => {
    state.maxDepthCm = Number(e.target.value);
    state.hasRoomDims = true;
    document.getElementById('maxDepthVal').textContent = `${state.maxDepthCm} cm`;
    onRoomChange(true);
  });
  document.getElementById('maxHeightRange').addEventListener('input', (e) => {
    state.maxHeightCm = Number(e.target.value);
    state.hasRoomDims = true;
    document.getElementById('maxHeightVal').textContent = `${state.maxHeightCm} cm`;
    onRoomChange(true);
  });
  document.getElementById('budgetRange').addEventListener('input', (e) => {
    state.budgetWan = Number(e.target.value);
    document.getElementById('budgetVal').textContent = `${state.budgetWan}만 원`;
    onRoomChange(true);
  });

  document.getElementById('copyShareUrlBtn').addEventListener('click', async () => {
    const shareUrl = buildShareUrl();
    try { await navigator.clipboard.writeText(shareUrl); showToast('우리 집 조건 맞춤 URL을 복사했습니다.'); }
    catch { showToast('링크 복사 권한이 없어 주소창을 이용해 주세요.'); }
  });

  const doPrint = () => {
    renderPrintReport();
    window.print();
  };
  document.getElementById('printReportBtn').addEventListener('click', doPrint);
  document.getElementById('printBundleBtn').addEventListener('click', doPrint);

  document.getElementById('copyChecklistBtn').addEventListener('click', async () => {
    const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
    if (!picked.length) return showToast('먼저 가전을 1개 이상 선택해 주세요.');
    const pricing = summarizeBundlePricing(picked);
    const totalLine = pricing.expiredCount === 0
      ? `합산 공식 스토어가: ${fmtWon(pricing.validTotal)} (${picked.length}종)`
      : (pricing.validCount === 0
        ? `합산 공식 스토어가: ${PRICE_EXPIRED_TEXT} (${picked.length}종)`
        : `합산 공식 스토어가: ${fmtWon(pricing.validTotal)} (+만료 ${pricing.expiredCount}종 ${PRICE_EXPIRED_TEXT}, 총 ${picked.length}종)`);
    const lines = [
      `[사기 전 노트(Picknote) 가전 패키지 실측 체크리스트 · ${APP_DATA.meta.updatedAt}]`,
      `${hasRoomDimensions() ? '입력 공간' : '예시 공간(입력 전)'}: 가로 ${state.maxWidthCm}cm × 깊이 ${state.maxDepthCm}cm × 높이 ${state.maxHeightCm}cm`,
      totalLine,
      ...picked.map((p) => {
        const priceLabel = getPriceFreshness(p).isExpired ? PRICE_EXPIRED_TEXT : fmtWon(p.price);
        return `- ${p.name} (${priceLabel}) | ${p.widthMm}×${p.depthMm}×${p.heightMm}mm | ${sanitizeExpiredText(p.installNote, p)} | ${p.recall ? `${recallLabel(p)} | ` : ''}${p.url}`;
      }),
      `크리에이터 샵 모음: ${APP_DATA.meta.creatorShopUrl}`
    ];
    try { await navigator.clipboard.writeText(lines.join('\n')); showToast('체크리스트와 공식 링크를 복사했습니다.'); }
    catch { showToast('복사 권한이 없어 직접 선택해 주세요.'); }
  });

  switchTab(state.tab, { syncUrl: false });
  syncControlsFromState();

  const sInput = document.getElementById('globalSearchInput');
  const sClear = document.getElementById('clearSearchBtn');
  const sBox = document.getElementById('searchSuggestBox');

  const releaseSearchFilterTrap = () => {
    if (state.cat === 'all' && !state.favOnly) return;
    state.cat = 'all';
    state.favOnly = false;
    syncControlsFromState();
    updateNavAndDock();
  };

  const updateSuggestSelection = (nextIndex) => {
    if (!sBox || !sInput || !suggestItems.length) return;
    suggestActiveIndex = nextIndex;
    const opts = sBox.querySelectorAll('.nav-search-opt');
    opts.forEach((opt, idx) => {
      const isSel = idx === suggestActiveIndex;
      opt.setAttribute('aria-selected', isSel ? 'true' : 'false');
      if (isSel) {
        sInput.setAttribute('aria-activedescendant', opt.id);
        opt.scrollIntoView({ block: 'nearest' });
      }
    });
    if (suggestActiveIndex < 0) {
      sInput.removeAttribute('aria-activedescendant');
    }
  };

  const submitSearchToGrid = () => {
    if (!sInput) return;
    closeSearchSuggest();
    state.sortMode = 'fit';
    state.search = sInput.value;
    state.visibleCount = 8;
    const q = state.search.trim();
    if (q) releaseSearchFilterTrap();
    if (state.tab !== 'tab-fit') switchTab('tab-fit');
    const totalCount = renderFitCards();
    document.getElementById('fitResults')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    sInput.blur();
    if (!q) {
      showToast(`전체 ${APP_DATA.products.length}종을 표시합니다.`);
    } else if (totalCount > state.visibleCount) {
      showToast(`'${q}' 검색 결과 ${totalCount}종 (상위 ${state.visibleCount}종 표시).`);
    } else {
      showToast(`'${q}' 검색 결과 ${totalCount}종을 표시합니다.`);
    }
  };

  const renderSearchSuggest = (rawQuery, opts = {}) => {
    if (!sBox || !sInput || !APP_DATA) return;
    const deferEmpty = Boolean(opts && opts.deferEmpty);
    clearTimeout(emptySuggestTimer);
    emptySuggestTimer = null;
    const q = String(rawQuery ?? '').trim();
    if (!q) {
      closeSearchSuggest();
      return;
    }
    const matches = getGlobalSearchMatches(q);
    if (matches.length === 0 && deferEmpty) {
      emptySuggestTimer = setTimeout(() => {
        emptySuggestTimer = null;
        if (sInput.value.trim() === q) {
          applySearchInput({ allowComposingEmpty: true });
        }
      }, 400);
      return;
    }
    suggestItems = matches.slice(0, 6);
    suggestActiveIndex = -1;
    lastRenderedSuggestQuery = q;
    sInput.removeAttribute('aria-activedescendant');

    if (matches.length === 0) {
      sBox.innerHTML = `
        <div class="nav-search-empty">
          <strong class="nav-search-empty-title">'${esc(q)}'에 맞는 모델이 없습니다</strong>
          <p class="nav-search-empty-sub">이런 검색어로 찾아보세요</p>
          <div class="nav-search-chips">
            ${SEARCH_QUICK_PICKS.map((term) => `<button type="button" class="nav-search-chip" data-suggest-chip="${esc(term)}">${esc(term)}</button>`).join('')}
          </div>
        </div>
      `;
    } else {
      const rows = suggestItems.map(({ p, fit }, idx) => {
        const freshness = getPriceFreshness(p);
        const staleHtml = renderStaleBadge(p);
        const priceMetaHtml = staleHtml || (freshness.dateStr ? `<span class="nav-search-opt-date">기준일 ${esc(freshness.dateStr)}</span>` : '');
        const optPriceText = freshness.isExpired ? PRICE_EXPIRED_TEXT : fmtWon(p.price);
        return `
        <button type="button" class="nav-search-opt" role="option" id="searchSuggestOpt-${idx}" aria-selected="false" data-suggest-id="${esc(p.id)}" data-suggest-idx="${idx}">
          <span class="nav-search-opt-main">
            <span class="nav-search-opt-name">${highlightSearchText(p.name, q)}</span>
            <span class="nav-search-opt-meta">${esc(p.brand)} · ${esc(p.categoryLabel)}</span>
          </span>
          <span class="nav-search-opt-right">
            <span class="nav-search-opt-price"${freshness.isExpired ? ' data-price-expired="true"' : ''}>${optPriceText}</span>
            <span class="nav-search-opt-badges">
              ${priceMetaHtml}
              <span class="nav-search-opt-pill pill-${fit.level}">${esc(fit.label)}</span>
            </span>
          </span>
        </button>
      `;
      }).join('');
      sBox.innerHTML = `
        <div class="nav-search-head">
          <span>검색 결과 ${matches.length}종</span>
          <span class="nav-search-head-hint">↓↑ 이동 · Enter 상세</span>
        </div>
        ${rows}
        <button type="button" class="nav-search-more" data-suggest-all="true">전체 ${matches.length}종 비교 목록으로 보기 →</button>
      `;
    }
    sBox.hidden = false;
    sInput.setAttribute('aria-expanded', 'true');
  };

  let suppressNextFocusSuggest = false;

  if (sBox) {
    sBox.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });
    sBox.addEventListener('click', (e) => {
      const opt = e.target.closest('[data-suggest-id]');
      if (opt) {
        const id = opt.getAttribute('data-suggest-id');
        clearTimeout(searchDebounce);
        closeSearchSuggest();
        suppressNextFocusSuggest = true;
        openProductModal(id);
        return;
      }
      const allBtn = e.target.closest('[data-suggest-all]');
      if (allBtn) {
        clearTimeout(searchDebounce);
        submitSearchToGrid();
        return;
      }
      const chip = e.target.closest('[data-suggest-chip]');
      if (chip && sInput) {
        e.stopPropagation();
        clearTimeout(searchDebounce);
        const term = chip.getAttribute('data-suggest-chip') || '';
        sInput.value = term;
        state.search = term;
        state.visibleCount = 8;
        sClear?.classList.toggle('show', term.length > 0);
        releaseSearchFilterTrap();
        if (state.tab !== 'tab-fit') switchTab('tab-fit');
        renderFitCards();
        renderSearchSuggest(term);
        sInput.focus();
      }
    });
  }

  const syncGridAfterSuggestClose = () => {
    if (!sInput) return;
    state.search = sInput.value;
    state.visibleCount = 8;
    const trimmed = state.search.trim();
    if (trimmed.length > 0) {
      releaseSearchFilterTrap();
      if (state.tab !== 'tab-fit') switchTab('tab-fit');
    } else {
      clearSearchQueryParam();
    }
    renderFitCards();
  };

  let isImeComposing = false;
  const applySearchInput = (opts = {}) => {
    if (!sInput) return;
    const allowComposingEmpty = Boolean(opts && opts.allowComposingEmpty);
    const composing = Boolean(opts && opts.composing !== undefined ? opts.composing : isImeComposing);
    state.sortMode = 'fit';
    state.search = sInput.value;
    state.visibleCount = 8;
    const trimmed = state.search.trim();
    sClear?.classList.toggle('show', state.search.length > 0);
    const deferComposingEmpty =
      !allowComposingEmpty && composing && trimmed.length > 0 && getGlobalSearchMatches(trimmed).length === 0;
    if (deferComposingEmpty) {
      if (!emptySuggestTimer && sBox && document.activeElement === sInput) {
        renderSearchSuggest(state.search, { deferEmpty: true });
      }
      return;
    }
    if (trimmed.length > 0) {
      releaseSearchFilterTrap();
      if (state.tab !== 'tab-fit') switchTab('tab-fit');
    } else {
      clearSearchQueryParam();
    }
    renderFitCards();
    if (!trimmed) {
      closeSearchSuggest();
    } else if (
      sBox &&
      document.activeElement === sInput &&
      (allowComposingEmpty || sBox.hidden || lastRenderedSuggestQuery !== trimmed)
    ) {
      renderSearchSuggest(state.search, { deferEmpty: composing && !allowComposingEmpty });
    }
  };
  if (sInput) {
    sInput.addEventListener('compositionstart', () => {
      isImeComposing = true;
    });
    sInput.addEventListener('input', (e) => {
      state.search = sInput.value;
      const trimmed = sInput.value.trim();
      sClear?.classList.toggle('show', sInput.value.length > 0);
      if (!trimmed) {
        clearSearchQueryParam();
      }
      const composing = Boolean(e.isComposing || isImeComposing);
      renderSearchSuggest(sInput.value, { deferEmpty: composing });
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => applySearchInput({ composing }), 150);
    });
    sInput.addEventListener('compositionend', () => {
      isImeComposing = false;
      clearTimeout(emptySuggestTimer);
      emptySuggestTimer = null;
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => applySearchInput({ composing: false }), 60);
    });
    sInput.addEventListener('focus', () => {
      if (suppressNextFocusSuggest) {
        suppressNextFocusSuggest = false;
        return;
      }
      if (sInput.value.trim() && sBox && sBox.hidden) renderSearchSuggest(sInput.value);
    });
    sInput.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') return;
      }
      if (e.key === 'ArrowDown') {
        if (sBox && sBox.hidden && sInput.value.trim()) renderSearchSuggest(sInput.value);
        if (suggestItems.length > 0) {
          e.preventDefault();
          const nextIdx = (suggestActiveIndex + 1) % suggestItems.length;
          updateSuggestSelection(nextIdx);
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        if (sBox && !sBox.hidden && suggestItems.length > 0) {
          e.preventDefault();
          const nextIdx = suggestActiveIndex <= 0 ? suggestItems.length - 1 : suggestActiveIndex - 1;
          updateSuggestSelection(nextIdx);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        clearTimeout(searchDebounce);
        if (sBox && !sBox.hidden) {
          closeSearchSuggest();
          syncGridAfterSuggestClose();
        } else if (sInput.value) {
          state.search = '';
          state.visibleCount = 8;
          sInput.value = '';
          sClear?.classList.remove('show');
          clearSearchQueryParam();
          renderFitCards();
        }
        return;
      }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      clearTimeout(searchDebounce);
      if (sBox && !sBox.hidden && suggestActiveIndex >= 0 && suggestItems[suggestActiveIndex]) {
        const pickedId = suggestItems[suggestActiveIndex].p.id;
        closeSearchSuggest();
        suppressNextFocusSuggest = true;
        openProductModal(pickedId);
        return;
      }
      submitSearchToGrid();
    });
  }
  const navSearchWrap = sInput?.closest('.nav-search');
  if (navSearchWrap) {
    navSearchWrap.addEventListener('focusout', (e) => {
      const nextFocus = e.relatedTarget;
      if (nextFocus && navSearchWrap.contains(nextFocus)) return;
      closeSearchSuggest();
    });
    navSearchWrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.target === sInput) return;
      if (sBox && !sBox.hidden) {
        e.preventDefault();
        clearTimeout(searchDebounce);
        closeSearchSuggest();
        syncGridAfterSuggestClose();
        suppressNextFocusSuggest = true;
        sInput?.focus();
      }
    });
  }
  document.addEventListener('click', (e) => {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    if (navSearchWrap && (navSearchWrap.contains(e.target) || path.includes(navSearchWrap))) return;
    closeSearchSuggest();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    const tag = active ? active.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || active?.isContentEditable) return;
    if (document.querySelector('dialog.inplace-dialog[open]')) return;
    if (!sInput) return;
    e.preventDefault();
    sInput.focus();
    sInput.select();
    if (sInput.value.trim()) renderSearchSuggest(sInput.value);
  });
  if (sClear) {
    sClear.addEventListener('click', () => {
      clearTimeout(searchDebounce);
      state.sortMode = 'fit';
      state.search = '';
      state.visibleCount = 8;
      if (sInput) sInput.value = '';
      sClear.classList.remove('show');
      closeSearchSuggest();
      clearSearchQueryParam();
      renderFitCards();
      if (sInput) sInput.focus();
      showToast(`검색어를 지웠습니다 (전체 ${APP_DATA.products.length}종).`);
    });
  }
  document.getElementById('favFilterBtn')?.addEventListener('click', () => {
    if (state.favOnly && state.tab === 'tab-fit') exitFavMode();
    else enterFavMode();
  });
  document.getElementById('favShowAllBtn')?.addEventListener('click', () => exitFavMode());
  document.getElementById('favBatchBundleBtn')?.addEventListener('click', () => {
    let added = 0;
    state.favIds.forEach((id) => {
      if (!state.bundleIds.has(id)) {
        state.bundleIds.add(id);
        added += 1;
      }
    });
    if (added > 0) {
      state.dockDismissed = false;
      saveBundle();
      renderWinterStrip();
      renderFitCards();
      if (state.tab === 'tab-planner') renderPlanner();
      updateNavAndDock();
      renderReturnResumeBar();
      showToast(`찜 ${added}종을 패키지에 담았습니다.`);
    } else {
      showToast('찜한 가전이 이미 모두 패키지에 담겨 있습니다.');
    }
  });
  document.getElementById('favClearAllBtn')?.addEventListener('click', () => {
    if (state.favIds.size === 0) return;
    const clearedIds = Array.from(state.favIds);
    const count = clearedIds.length;
    state.favIds.clear();
    saveFavs();
    updateNavAndDock();
    renderWinterStrip();
    renderFitCards();
    renderReturnResumeBar();
    showToast(`찜 목록 ${count}종을 모두 비웠습니다.`, {
      actionLabel: '되돌리기',
      duration: 7000,
      onAction: () => {
        clearedIds.forEach((id) => state.favIds.add(id));
        saveFavs();
        updateNavAndDock();
        renderWinterStrip();
        renderFitCards();
        renderReturnResumeBar();
        showToast(`찜 목록 ${count}종을 되돌렸습니다.`);
      }
    });
  });
  window.addEventListener('storage', (e) => {
    if (!APP_DATA) return;
    if (e.key && e.key !== STORAGE_KEYS.favs && e.key !== STORAGE_KEYS.bundle && e.key !== STORAGE_KEYS.room) return;
    const validIds = new Set(APP_DATA.products.map((p) => p.id));
    if (!e.key || e.key === STORAGE_KEYS.favs) {
      state.favIds.clear();
      loadFavs();
      state.favIds = new Set(Array.from(state.favIds).filter((id) => validIds.has(id)));
    }
    if (!e.key || e.key === STORAGE_KEYS.bundle) {
      state.bundleIds.clear();
      loadBundle();
      state.bundleIds = new Set(Array.from(state.bundleIds).filter((id) => validIds.has(id)));
    }
    if (!e.key || e.key === STORAGE_KEYS.room) {
      const base = ROOM_PRESETS.free;
      state.hasSavedRoom = false;
      state.hasRoomDims = false;
      state.hasInstallConfig = false;
      state.hasUrlDims = false;
      state.hasUrlInstall = false;
      state.preset = 'free';
      state.maxWidthCm = base.w;
      state.maxDepthCm = base.d;
      state.maxHeightCm = base.h;
      state.housing = base.housing;
      state.plumbing = base.plumbing;
      state.budgetWan = base.budget;
      loadRoom();
      syncControlsFromState();
    }
    updateNavAndDock();
    renderWinterStrip();
    renderFitCards();
    if (state.tab === 'tab-scale') renderScaleComparator();
    if (state.tab === 'tab-planner') renderPlanner();
    renderReturnResumeBar();
    const openDlg = document.getElementById('detailModal');
    if (openDlg && openDlg.open && activeModalProductId) {
      const p = APP_DATA.products.find((x) => x.id === activeModalProductId);
      if (p) renderProductModalBody(p);
    }
  });
  const openPlanner = (opts = {}) => {
    if (!opts.fromSituation) {
      state.lastSituationReturnKey = null;
    }
    if (state.tab !== 'tab-planner') {
      state.prevTabBeforePlanner = state.tab || 'tab-fit';
    }
    closeOpenDialogs();
    closeSearchSuggest();
    switchTab('tab-planner');
    scrollToElement(document.querySelector('.tabs-wrap') || document.getElementById('tab-planner'), 10);
    const heading = document.getElementById('plannerHeading');
    if (heading && typeof heading.focus === 'function') {
      heading.focus({ preventScroll: true });
    }
  };
  const closePlannerToPrevious = () => {
    closeOpenDialogs();
    closeSearchSuggest();
    const targetTab = (state.prevTabBeforePlanner && state.prevTabBeforePlanner !== 'tab-planner')
      ? state.prevTabBeforePlanner
      : 'tab-fit';
    switchTab(targetTab);
    const targetEl = targetTab === 'tab-scale'
      ? document.getElementById('tab-scale')
      : document.getElementById('fitDiagCard');
    scrollToElement(targetEl, 10);
    showToast(
      targetTab === 'tab-scale'
        ? '도면·전기요금 비교 화면으로 돌아왔습니다.'
        : '공간 진단 화면으로 돌아왔습니다.'
    );
  };
  const returnToSituationOrFallback = (fallbackScrollEl, fallbackFocusTarget) => {
    closeOpenDialogs();
    closeSearchSuggest();
    switchTab('tab-fit');
    const sitKey = state.lastSituationReturnKey;
    state.lastSituationReturnKey = null;
    const sitBtn = sitKey
      ? document.querySelector(`#situationGrid [data-situation="${sitKey}"]`)
      : null;
    if (sitBtn) {
      scrollToElement(sitBtn, 16);
      sitBtn.focus({ preventScroll: true });
    } else {
      scrollToElement(fallbackScrollEl, 10);
      const target = typeof fallbackFocusTarget === 'function'
        ? fallbackFocusTarget()
        : document.querySelector(fallbackFocusTarget);
      target?.focus({ preventScroll: true });
    }
    showToast('공간 진단 화면으로 돌아왔습니다.');
  };
  document.getElementById('navBundleBtn')?.addEventListener('click', () => {
    if (state.tab === 'tab-planner') closePlannerToPrevious();
    else openPlanner();
  });
  document.getElementById('dockOpenPlannerBtn')?.addEventListener('click', () => openPlanner());
  document.getElementById('resumeBundleBtn')?.addEventListener('click', () => {
    if (state.tab === 'tab-planner') closePlannerToPrevious();
    else openPlanner();
  });
  document.getElementById('plannerBackToFitBtn')?.addEventListener('click', () => {
    returnToSituationOrFallback(
      document.getElementById('fitDiagCard'),
      () => document.querySelector('#fitDiagCard #catChips .chip.active') ||
        document.querySelector('#fitDiagCard button, #fitDiagCard input, #fitDiagCard select')
    );
  });
  document.getElementById('scaleBackToFitBtn')?.addEventListener('click', () => {
    returnToSituationOrFallback(
      document.getElementById('winterHotStrip'),
      () => {
        const moreDetails = document.querySelector('.hot-links details.hot-links-more');
        if (moreDetails && !moreDetails.open) {
          return (
            moreDetails.querySelector('summary') ||
            document.querySelector('.hot-links a, .hot-links button')
          );
        }
        return (
          document.querySelector('.hot-links [data-jump="tab-scale"]') ||
          document.querySelector('.hot-links details.hot-links-more > summary') ||
          document.querySelector('.hot-links a, .hot-links button')
        );
      }
    );
  });
  document.getElementById('plannerClearBtn')?.addEventListener('click', () => {
    if (state.bundleIds.size === 0) return;
    const clearedIds = Array.from(state.bundleIds);
    const count = clearedIds.length;
    state.bundleIds.clear();
    saveBundle();
    renderPlanner();
    renderWinterStrip();
    renderFitCards();
    updateNavAndDock();
    renderReturnResumeBar();
    showToast(`패키지 ${count}종을 모두 비웠습니다.`, {
      actionLabel: '되돌리기',
      duration: 7000,
      onAction: () => {
        clearedIds.forEach((id) => state.bundleIds.add(id));
        saveBundle();
        renderPlanner();
        renderWinterStrip();
        renderFitCards();
        updateNavAndDock();
        renderReturnResumeBar();
        showToast(`패키지 ${count}종을 되돌렸습니다.`);
        const restoreFocusTarget =
          document.getElementById('plannerClearBtn') ||
          document.getElementById('plannerHeading');
        restoreFocusTarget?.focus({ preventScroll: true });
      }
    });
    const clearFocusTarget =
      document.querySelector('#toast .toast-action') ||
      document.getElementById('plannerHeading');
    clearFocusTarget?.focus({ preventScroll: true });
  });
  document.getElementById('resumeFitBtn')?.addEventListener('click', () => {
    closeOpenDialogs();
    closeSearchSuggest();
    state.sortMode = 'fit';
    state.favOnly = false;
    switchTab('tab-fit');
    updateNavAndDock();
    renderFitCards();
    scrollToElement(document.getElementById('fitDiagCard'), 10);
    const fitFocusTarget =
      document.querySelector('#fitDiagCard #catChips .chip.active') ||
      document.querySelector('#fitDiagCard button, #fitDiagCard input, #fitDiagCard select');
    fitFocusTarget?.focus({ preventScroll: true });
    showToast(
      hasRoomDimensions()
        ? `저장된 내 집 조건(${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm)으로 공간 진단을 이어 봅니다.`
        : `예시 공간 기준(우리 집 치수 입력 전 · 예산 ${state.budgetWan}만 원)으로 공간 진단을 이어 봅니다.`
    );
  });
  document.getElementById('resumeFavBtn')?.addEventListener('click', () => {
    closeOpenDialogs();
    closeSearchSuggest();
    if (state.favOnly && state.tab === 'tab-fit') exitFavMode();
    else enterFavMode();
  });
  document.getElementById('resetSavedStateBtn')?.addEventListener('click', clearSavedState);
  document.getElementById('dockCloseBtn')?.addEventListener('click', () => {
    state.dockDismissed = true;
    updateNavAndDock();
  });

  document.getElementById('dailyHoursRange')?.addEventListener('input', (e) => {
    state.dailyHours = Number(e.target.value);
    const valEl = document.getElementById('dailyHoursVal');
    if (valEl) valEl.textContent = `${state.dailyHours}시간 / 일`;
    scheduleElecRender();
  });

  document.querySelectorAll('[data-metric-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!APP_DATA) return;
      const kind = btn.getAttribute('data-metric-jump');
      clearTimeout(searchDebounce);
      searchDebounce = null;
      closeOpenDialogs();
      closeSearchSuggest();
      const resetSearchControls = () => {
        state.search = '';
        const sEl = document.getElementById('globalSearchInput');
        if (sEl) sEl.value = '';
        document.getElementById('clearSearchBtn')?.classList.remove('show');
        clearSearchQueryParam();
      };
      resetSearchControls();
      const focusFitResults = () => {
        const fitWrap = document.getElementById('fitResults');
        const target =
          fitWrap?.querySelector('a, button, [tabindex]:not([tabindex="-1"])') ||
          fitWrap;
        target?.focus({ preventScroll: true });
      };
      if (kind === 'catalog') {
        state.sortMode = 'fit';
        state.cat = 'all';
        state.favOnly = false;
        state.visibleCount = 8;
        switchTab('tab-fit');
        syncControlsFromState();
        updateNavAndDock();
        renderFitCards();
        scrollToElement(document.getElementById('fitResults'), 10);
        focusFitResults();
        showToast(`공식 제공고시 대조 ${APP_DATA.products.length}종 전체를 표시합니다.`);
      } else if (kind === 'comparisons') {
        state.lastSituationReturnKey = null;
        renderFitCards();
        switchTab('tab-scale');
        scrollToElement(document.querySelector('.tabs-wrap') || document.getElementById('tab-scale'), 10);
        document.getElementById('cmpTitle')?.focus({ preventScroll: true });
        showToast(`${APP_DATA.comparisons.length}개 핵심 비교와 3면 규격 CAD 도면을 열었습니다.`);
      } else if (kind === 'reviews') {
        state.sortMode = 'reviews';
        state.cat = 'all';
        state.favOnly = false;
        state.visibleCount = 8;
        switchTab('tab-fit');
        syncControlsFromState();
        updateNavAndDock();
        renderFitCards();
        scrollToElement(document.getElementById('fitResults'), 10);
        focusFitResults();
        const totalReviews = getTotalStoreReviews();
        showToast(`기준일 집계 스토어 리뷰 ${totalReviews.toLocaleString('ko-KR')}건 기준 리뷰 많은 순으로 정렬했습니다.`);
      }
    });
  });

  document.querySelectorAll('#situationGrid [data-situation]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sitKey = btn.getAttribute('data-situation');
      const cfg = SITUATION_CONFIG[sitKey];
      if (!cfg) return;
      clearTimeout(searchDebounce);
      searchDebounce = null;
      closeOpenDialogs();
      closeSearchSuggest();

      if (cfg.tab === 'tab-planner') {
        state.lastSituationReturnKey = sitKey;
        openPlanner({ fromSituation: true });
        return;
      }

      if (cfg.tab === 'tab-scale' && cfg.cmp) {
        state.lastSituationReturnKey = sitKey;
        state.compareId = cfg.cmp;
        explicitViewOverride = false;
        const cmp = APP_DATA && APP_DATA.comparisons.find((c) => c.id === cfg.cmp);
        if (cmp && cmp.defaultView) {
          state.viewMode = cmp.defaultView;
        }
        switchTab('tab-scale');
        scrollToElement(document.querySelector('.tabs-wrap') || document.getElementById('tab-scale'), 10);
        document.getElementById('cmpTitle')?.focus({ preventScroll: true });
        return;
      }

      if (cfg.preset && ROOM_PRESETS[cfg.preset]) {
        const prevSnapshot = {
          hasSavedRoom: state.hasSavedRoom,
          hasRoomDims: state.hasRoomDims,
          hasUrlDims: state.hasUrlDims,
          hasInstallConfig: state.hasInstallConfig,
          hasUrlInstall: state.hasUrlInstall,
          preset: state.preset,
          cat: state.cat,
          search: state.search,
          favOnly: state.favOnly,
          maxWidthCm: state.maxWidthCm,
          maxDepthCm: state.maxDepthCm,
          maxHeightCm: state.maxHeightCm,
          housing: state.housing,
          plumbing: state.plumbing,
          budgetWan: state.budgetWan
        };
        const pr = ROOM_PRESETS[cfg.preset];
        state.sortMode = 'fit';
        state.favOnly = false;
        state.search = '';
        state.visibleCount = 8;
        const sEl = document.getElementById('globalSearchInput');
        if (sEl) sEl.value = '';
        document.getElementById('clearSearchBtn')?.classList.remove('show');
        clearSearchQueryParam();
        state.preset = cfg.preset;
        state.cat = pr.cat;
        state.maxWidthCm = pr.w;
        state.maxDepthCm = pr.d;
        state.maxHeightCm = pr.h;
        state.housing = pr.housing;
        state.plumbing = pr.plumbing;
        state.budgetWan = pr.budget;
        state.hasRoomDims = true;
        state.hasInstallConfig = true;
        saveRoom();
        if (state.tab !== 'tab-fit') switchTab('tab-fit');
        syncControlsFromState();
        updateNavAndDock();
        renderWinterStrip();
        renderFitCards();
        renderReturnResumeBar();
        const fitWrap = document.getElementById('fitResults');
        scrollToElement(fitWrap, 10);
        const fitFocusTarget =
          fitWrap?.querySelector('a, button, [tabindex]:not([tabindex="-1"])') ||
          fitWrap;
        fitFocusTarget?.focus({ preventScroll: true });
        showToast(`주방 식기세척기 기본 치수(${pr.w}×${pr.d}×${pr.h}cm)를 적용했습니다.`, {
          actionLabel: '되돌리기',
          duration: 7000,
          onAction: () => {
            state.preset = prevSnapshot.preset;
            state.cat = prevSnapshot.cat;
            state.search = prevSnapshot.search;
            state.favOnly = prevSnapshot.favOnly;
            state.maxWidthCm = prevSnapshot.maxWidthCm;
            state.maxDepthCm = prevSnapshot.maxDepthCm;
            state.maxHeightCm = prevSnapshot.maxHeightCm;
            state.housing = prevSnapshot.housing;
            state.plumbing = prevSnapshot.plumbing;
            state.budgetWan = prevSnapshot.budgetWan;
            state.hasRoomDims = prevSnapshot.hasRoomDims;
            state.hasUrlDims = prevSnapshot.hasUrlDims;
            state.hasInstallConfig = prevSnapshot.hasInstallConfig;
            state.hasUrlInstall = prevSnapshot.hasUrlInstall;
            state.visibleCount = 8;
            if (prevSnapshot.hasSavedRoom) {
              saveRoom();
            } else {
              state.hasSavedRoom = false;
              try {
                localStorage.removeItem(STORAGE_KEYS.room);
              } catch {}
            }
            syncControlsFromState();
            updateNavAndDock();
            renderWinterStrip();
            renderFitCards();
            renderReturnResumeBar();
            showToast('이전 공간 조건으로 되돌렸습니다.');
            const returnBtn = document.querySelector(`#situationGrid [data-situation="${sitKey}"]`);
            if (returnBtn) {
              scrollToElement(returnBtn, 16);
              returnBtn.focus({ preventScroll: true });
            }
          }
        });
      }
    });
  });
}

function renderWinterStrip() {
  const host = document.getElementById('winterHotStrip');
  if (!host || !APP_DATA) return;
  let restoreSelector = null;
  const activeEl = document.activeElement;
  if (activeEl && host.contains(activeEl)) {
    const favId = activeEl.getAttribute('data-hot-fav');
    const bunId = activeEl.getAttribute('data-hot-bun');
    const detailId = activeEl.getAttribute('data-hot-detail');
    if (favId) restoreSelector = `[data-hot-fav="${favId}"]`;
    else if (bunId) restoreSelector = `[data-hot-bun="${bunId}"]`;
    else if (detailId) {
      restoreSelector = activeEl.classList.contains('hot-card-title-btn')
        ? `.hot-card-title-btn[data-hot-detail="${detailId}"]`
        : `.hot-card-actions [data-hot-detail="${detailId}"]`;
    }
  }
  const picks = [
    ['batum-heater-4', '2,000W · 욕실 벽걸이'],
    ['clizen-6l', '6L 대용량 · 900W'],
    ['airmade-amh4502', '리뷰 4,467 · 자동건조 60분'],
    ['zuko-4l', '10만 원대 스텐 가습기'],
    ['minix-max-3l', '리뷰 26,926 · 폭 19.5cm 3L'],
    ['inock-carbon-mat', '70W · 폭 67.5cm 1인용 매트']
  ];
  host.innerHTML = picks.map(([id, tag]) => {
    const p = APP_DATA.products.find((x) => x.id === id);
    if (!p) return '';
    const isFav = state.favIds.has(p.id);
    const inBun = state.bundleIds.has(p.id);
    const freshness = getPriceFreshness(p);
    const fit = evaluateFit(p);
    const showFitBadge = hasRoomDimensions() || fit.level !== 'ok';
    const shortName = p.name.split('(')[0].trim();
    return `
      <div class="hot-card">
        <div>
          <div class="hot-card-top">
            <div class="hot-card-tags">
              <span class="hot-card-tag">${esc(tag)}</span>
              ${showFitBadge ? `<span class="status-pill pill-${fit.level} hot-card-fit" data-hot-fit="${fit.level}">${esc(fit.label)}</span>` : ''}
            </div>
            <button class="fav-icon-btn ${isFav ? 'is-fav' : ''}" type="button" data-hot-fav="${esc(p.id)}" aria-pressed="${isFav ? 'true' : 'false'}" aria-label="${esc(shortName)} ${isFav ? '찜 해제' : '찜하기'}">${isFav ? '★' : '☆'}</button>
          </div>
          <button class="hot-card-title-btn hot-card-title" type="button" data-hot-detail="${esc(p.id)}">${esc(shortName)}</button>
          <div class="hot-card-price-row">${freshness.isExpired ? `
            <span class="hot-card-price" data-price-expired="true">${PRICE_EXPIRED_TEXT}</span>
            ${renderExpiredBadge(freshness, 'dialog-meta-date')}
          ` : `
            <span class="hot-card-price">${fmtWon(p.price)}</span>
            <span class="hot-card-orig">${fmtWon(p.originalPrice)}</span>
            <span class="discount-badge">-${p.discountPct}%</span>
            ${freshness.dateStr ? `<span class="dialog-meta-date">기준일 ${esc(freshness.dateStr)}</span>` : ''}
            ${renderStaleBadge(p)}
          `}</div>
          ${recallCardLine(p)}
          <div class="hot-card-meta">리뷰 ${p.reviews.toLocaleString()}건 · ★${p.rating}</div>
        </div>
        <div class="hot-card-actions">
          <a class="btn btn-primary btn-sm" data-affiliate="product" data-product-id="${esc(p.id)}" href="${esc(p.url)}" target="_blank" rel="${AFFILIATE_REL}">${esc(productCtaLabel(p))}</a>
          <button class="btn btn-secondary btn-sm" type="button" data-hot-detail="${esc(p.id)}">상세</button>
          <button class="btn btn-secondary btn-sm" type="button" data-hot-bun="${esc(p.id)}" aria-pressed="${inBun ? 'true' : 'false'}" aria-label="${esc(shortName)} ${inBun ? '패키지에서 빼기' : '패키지에 담기'}">${inBun ? '담김 ✓' : '+ 담기'}</button>
        </div>
      </div>
    `;
  }).join('');
  host.querySelectorAll('[data-hot-fav]').forEach((b) => {
    b.addEventListener('click', () => toggleFav(b.getAttribute('data-hot-fav')));
  });
  host.querySelectorAll('[data-hot-detail]').forEach((b) => {
    b.addEventListener('click', () => openProductModal(b.getAttribute('data-hot-detail'), b));
  });
  host.querySelectorAll('[data-hot-bun]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.getAttribute('data-hot-bun');
      if (state.bundleIds.has(id)) state.bundleIds.delete(id);
      else {
        state.bundleIds.add(id);
        state.dockDismissed = false;
      }
      saveBundle();
      renderWinterStrip();
      renderFitCards();
      if (state.tab === 'tab-planner') renderPlanner();
      updateNavAndDock();
      renderReturnResumeBar();
      showToast(state.bundleIds.has(id) ? '패키지에 담았습니다' : '패키지에서 뺐습니다');
    });
  });
  if (restoreSelector) {
    const nextFocus = host.querySelector(restoreSelector);
    if (nextFocus && typeof nextFocus.focus === 'function') {
      nextFocus.focus({ preventScroll: true });
    }
  }
}

let activeModalProductId = null;
let lastDetailTrigger = null;
let lastDetailTriggerSelector = null;

function renderProductModalBody(p) {
  const fit = evaluateFit(p);
  const body = document.getElementById('detailModalBody');
  const titleEl = document.getElementById('detailModalTitle');
  const subEl = document.getElementById('detailModalSub');
  if (!body || !titleEl || !subEl) return;
  const isFav = state.favIds.has(p.id);
  const inBun = state.bundleIds.has(p.id);
  const cmpMatch = APP_DATA.comparisons.find((c) => c.leftId === p.id || c.rightId === p.id);
  const freshness = getPriceFreshness(p);
  const icRuler = '<svg class="dialog-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h18v10H3z"/><path d="M7 7v3M11 7v2M15 7v3M19 7v2"/></svg>';
  const icWrench = '<svg class="dialog-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/></svg>';
  const icReturn = '<svg class="dialog-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
  const icStar = '<svg class="dialog-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  titleEl.textContent = p.name;
  subEl.innerHTML = `${esc(p.brand)} · ${esc(p.categoryLabel)} · <span style="white-space:nowrap;">${esc(formatKcLabel(p.kc))}</span>`;
  body.innerHTML = `
    <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;">
      <div class="price-row" style="margin:0; gap:6px;">${freshness.isExpired ? `
        <span class="price-now" data-price-expired="true">${PRICE_EXPIRED_TEXT}</span>
        ${renderExpiredBadge(freshness, 'dialog-meta-date')}
      ` : `
        <span class="price-now">${fmtWon(p.price)}</span>
        <span class="price-orig">${fmtWon(p.originalPrice)}</span>
        <span class="discount-badge">-${p.discountPct}%</span>
        ${freshness.dateStr ? `<span class="dialog-meta-date">기준일 ${esc(freshness.dateStr)}</span>` : ''}
        ${renderStaleBadge(p)}
      `}</div>
      <span class="status-pill pill-${fit.level}" id="modalFitBadge">${esc(fit.label)}</span>
    </div>
    <div class="fit-box" style="margin:0;">
      <strong id="modalFitReason">진단 결과: ${esc(fit.reason)}</strong>
      <p class="fit-note">추천 대상: ${esc(sanitizeExpiredText(p.bestFor, p))}</p>
      <p class="fit-note">주의할 점: ${esc(sanitizeExpiredText(p.tradeoff, p))}</p>
      <p class="fit-note">설치 메모: ${esc(sanitizeExpiredText(p.installNote, p))}</p>
    </div>
    <div class="dialog-spec-grid">
      <div class="dialog-spec-item"><small>${icRuler}공식 외형 치수</small><strong>${p.widthMm}×${p.depthMm}×${p.heightMm}mm</strong></div>
      <div class="dialog-spec-item"><small>${icWrench}타공·급배수</small><strong>${p.requiresDrilling ? '타공·직배수형' : (p.requiresPlumbing ? '급배수 연결' : '무타공 일반형')}</strong></div>
      <div class="dialog-spec-item"><small>${icReturn}단순변심 왕복 반품비</small><strong>${p.returnFeeWon ? fmtWon(p.returnFeeWon) : '판매처 기준 확인'}</strong></div>
      <div class="dialog-spec-item"><small>${icStar}기준일 스토어 리뷰</small><strong>${p.reviews > 0 ? `${p.reviews.toLocaleString()}건 · ★${p.rating}` : '신모델 · 리뷰 0건'}</strong></div>
    </div>
    <div class="dialog-controls">
      <div class="dialog-controls-title">이 창에서 바로 우리 집 공간 설정 바꾸기 (즉시 재계산)</div>
      <div class="field">
        <label for="mWidthRange">가로 폭 <span id="mWidthVal">${state.maxWidthCm} cm</span></label>
        <input id="mWidthRange" type="range" min="20" max="150" step="1" value="${state.maxWidthCm}">
      </div>
      <div class="field">
        <label for="mDepthRange">깊이 <span id="mDepthVal">${state.maxDepthCm} cm</span></label>
        <input id="mDepthRange" type="range" min="20" max="120" step="1" value="${state.maxDepthCm}">
      </div>
      <div class="field">
        <label for="mHeightRange">높이 <span id="mHeightVal">${state.maxHeightCm} cm</span></label>
        <input id="mHeightRange" type="range" min="25" max="220" step="1" value="${state.maxHeightCm}">
      </div>
      <div class="field">
        <label for="mHousingType">주거 조건</label>
        <select id="mHousingType">
          <option value="renter" ${state.housing === 'renter' ? 'selected' : ''}>전월세 · 타공 불가</option>
          <option value="owner" ${state.housing === 'owner' ? 'selected' : ''}>자가 · 타공 검토 가능</option>
        </select>
      </div>
    </div>
    ${p.recall ? `<aside class="recall-notice" aria-label="리콜 이력 안내">
      ${p.recall.summary ? `<p><strong>리콜 이력</strong> ${esc(p.recall.summary)}</p>` : ''}
      ${p.recall.followUp ? `<p><strong>후속 시험</strong> ${esc(p.recall.followUp)}</p>` : ''}
      ${p.recall.askSeller ? `<p><strong>주문 전 확인</strong> ${esc(p.recall.askSeller)}</p>` : ''}
      ${Array.isArray(p.recall.sources) && p.recall.sources.length ? `<div class="recall-notice-sources">${p.recall.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label || s.url)}</a>`).join('')}</div>` : ''}
    </aside>` : ''}
    <div class="dialog-actions">
      <a class="btn btn-primary btn-sm" data-affiliate="product" data-product-id="${esc(p.id)}" href="${esc(p.url)}" target="_blank" rel="${AFFILIATE_REL}">${esc(productCtaLabel(p))}</a>
      <button class="btn btn-secondary btn-sm" type="button" id="modalFavBtn">${isFav ? '★ 찜 해제' : '☆ 찜하기'}</button>
      <button class="btn btn-secondary btn-sm" type="button" id="modalBunBtn">${inBun ? '패키지 담김 ✓' : '+ 패키지 담기'}</button>
      ${cmpMatch ? `<button class="btn btn-secondary btn-sm" type="button" id="modalCmpBtn">3면 도면 비교</button>` : ''}
    </div>
  `;

  const syncFromModal = (batched = false) => {
    state.sortMode = 'fit';
    state.preset = '';
    saveRoom();
    if (batched) {
      scheduleRoomRender(p, true);
    } else {
      pendingModalProduct = p;
      pendingModalSync = true;
      flushRoomRender();
    }
  };
  document.getElementById('mWidthRange')?.addEventListener('input', (e) => {
    state.maxWidthCm = Number(e.target.value);
    state.hasRoomDims = true;
    document.getElementById('mWidthVal').textContent = `${state.maxWidthCm} cm`;
    syncFromModal(true);
  });
  document.getElementById('mDepthRange')?.addEventListener('input', (e) => {
    state.maxDepthCm = Number(e.target.value);
    state.hasRoomDims = true;
    document.getElementById('mDepthVal').textContent = `${state.maxDepthCm} cm`;
    syncFromModal(true);
  });
  document.getElementById('mHeightRange')?.addEventListener('input', (e) => {
    state.maxHeightCm = Number(e.target.value);
    state.hasRoomDims = true;
    document.getElementById('mHeightVal').textContent = `${state.maxHeightCm} cm`;
    syncFromModal(true);
  });
  document.getElementById('mHousingType')?.addEventListener('change', (e) => {
    state.housing = e.target.value;
    state.hasInstallConfig = true;
    syncFromModal(false);
  });
  document.getElementById('modalFavBtn')?.addEventListener('click', () => {
    toggleFav(p.id);
    renderProductModalBody(p);
  });
  document.getElementById('modalBunBtn')?.addEventListener('click', () => {
    if (state.bundleIds.has(p.id)) state.bundleIds.delete(p.id);
    else { state.bundleIds.add(p.id); state.dockDismissed = false; }
    saveBundle();
    renderWinterStrip();
    renderFitCards();
    if (state.tab === 'tab-planner') renderPlanner();
    updateNavAndDock();
    renderReturnResumeBar();
    renderProductModalBody(p);
  });
  document.getElementById('modalCmpBtn')?.addEventListener('click', () => {
    if (!cmpMatch) return;
    lastDetailTrigger = null;
    lastDetailTriggerSelector = null;
    state.lastSituationReturnKey = null;
    document.getElementById('detailModal')?.close();
    state.compareId = cmpMatch.id;
    explicitViewOverride = false;
    if (cmpMatch.defaultView) state.viewMode = cmpMatch.defaultView;
    switchTab('tab-scale');
    scrollToElement(document.getElementById('tab-scale'), 10);
    document.getElementById('cmpTitle')?.focus({ preventScroll: true });
  });
}

function syncDialogScrollLock() {
  const hasOpenDialog = Boolean(document.querySelector('dialog.inplace-dialog[open]'));
  document.documentElement.classList.toggle('modal-open', hasOpenDialog);
  document.body.classList.toggle('modal-open', hasOpenDialog);
}

function openProductModal(id, triggerEl = null) {
  if (!APP_DATA) return;
  const p = APP_DATA.products.find((x) => x.id === id);
  const dlg = document.getElementById('detailModal');
  if (!p || !dlg) return;
  const src = triggerEl || document.activeElement;
  lastDetailTrigger = src && typeof src.focus === 'function' ? src : null;
  lastDetailTriggerSelector = null;
  if (src && src.closest && src.closest('#winterHotStrip') && src.hasAttribute('data-hot-detail')) {
    const did = src.getAttribute('data-hot-detail');
    lastDetailTriggerSelector = src.classList.contains('hot-card-title-btn')
      ? `#winterHotStrip .hot-card-title-btn[data-hot-detail="${did}"]`
      : `#winterHotStrip .hot-card-actions [data-hot-detail="${did}"]`;
  }
  activeModalProductId = id;
  renderProductModalBody(p);
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else dlg.setAttribute('open', '');
  syncDialogScrollLock();
}

function wireDialogs() {
  let lastAboutTrigger = null;
  const aboutTriggers = Array.from(document.querySelectorAll('a[data-inplace-about]'));
  aboutTriggers.forEach((a) => {
    a.setAttribute('aria-haspopup', 'dialog');
    a.setAttribute('aria-controls', 'aboutModal');
    a.setAttribute('aria-expanded', 'false');
  });
  const aboutDialog = document.getElementById('aboutModal');
  if (aboutDialog) {
    aboutDialog.addEventListener('close', () => {
      aboutTriggers.forEach((a) => a.setAttribute('aria-expanded', 'false'));
      syncDialogScrollLock();
      if (lastAboutTrigger && typeof lastAboutTrigger.focus === 'function' && lastAboutTrigger.isConnected) {
        lastAboutTrigger.focus({ preventScroll: true });
      }
      lastAboutTrigger = null;
    });
  }
  const detailDialog = document.getElementById('detailModal');
  if (detailDialog) {
    detailDialog.addEventListener('close', () => {
      syncDialogScrollLock();
      const target =
        (lastDetailTrigger && lastDetailTrigger.isConnected && lastDetailTrigger) ||
        (lastDetailTriggerSelector ? document.querySelector(lastDetailTriggerSelector) : null);
      lastDetailTrigger = null;
      lastDetailTriggerSelector = null;
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
    });
  }
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dlg = document.getElementById(btn.getAttribute('data-close-dialog'));
      if (dlg) {
        if (typeof dlg.close === 'function') dlg.close();
        else {
          dlg.removeAttribute('open');
          syncDialogScrollLock();
        }
      }
    });
  });
  document.querySelectorAll('dialog.inplace-dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) {
        if (typeof dlg.close === 'function') dlg.close();
        else {
          dlg.removeAttribute('open');
          syncDialogScrollLock();
        }
      }
    });
  });
  aboutTriggers.forEach((a) => {
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const dlg = document.getElementById('aboutModal');
      if (!dlg || typeof dlg.showModal !== 'function') return;
      e.preventDefault();
      closeSearchSuggest();
      lastAboutTrigger = a;
      aboutTriggers.forEach((el) => el.setAttribute('aria-expanded', el === a ? 'true' : 'false'));
      dlg.showModal();
      syncDialogScrollLock();
    });
  });
  document.querySelectorAll('[data-inplace-cat]').forEach((a) => {
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const cat = a.getAttribute('data-inplace-cat');
      if (!cat || !APP_DATA) return;
      const first = APP_DATA.products.find((p) => p.category === cat);
      if (!first) return;
      e.preventDefault();
      state.cat = cat;
      state.visibleCount = 8;
      syncControlsFromState();
      renderFitCards();
      openProductModal(first.id);
    });
  });
}

function formatManFromWon(won) {
  const n = Number(won);
  if (!Number.isFinite(n) || n <= 0) return '';
  const man = Math.round((n / 10000) * 10) / 10;
  return `${Number.isInteger(man) ? String(man) : man.toFixed(1)}만`;
}

function isNaverConnectedUrl(rawUrl) {
  try {
    const host = new URL(String(rawUrl || '')).hostname.toLowerCase();
    return host === 'naver.me' || host.endsWith('.naver.com');
  } catch {
    return false;
  }
}

function renderHeroCtas() {
  if (!APP_DATA) return;
  const prodById = new Map((APP_DATA.products || []).map((p) => [p.id, p]));
  const cmpBySlug = new Map((APP_DATA.comparisons || []).filter((c) => c.slug).map((c) => [c.slug, c]));
  const heroProducts = [];

  document.querySelectorAll('header.hero .hero-cta-box a[data-hero-cta]').forEach((anchor) => {
    const key = anchor.getAttribute('data-hero-cta');
    if (key === 'creator-shop') {
      const products = APP_DATA.products || [];
      const totalCount = products.length;
      const naverCount = products.filter((p) => isNaverConnectedUrl(p.url)).length;
      if (APP_DATA.meta && APP_DATA.meta.creatorShopUrl) {
        anchor.setAttribute('href', APP_DATA.meta.creatorShopUrl);
      }
      anchor.setAttribute('data-naver-count', String(naverCount));
      anchor.setAttribute('data-total-count', String(totalCount));
      anchor.setAttribute(
        'aria-label',
        `네이버 크리에이터 샵 새 창으로 열기 (네이버 연결 ${naverCount}종 모음)`
      );
      anchor.textContent = `네이버 크리에이터 샵 · ${naverCount}종 모음 (새 창)\u00A0↗`;
      return;
    }

    const cmp = cmpBySlug.get(key);
    if (!cmp) return;
    const ids = [cmp.leftId, cmp.rightId, ...(Array.isArray(cmp.altIds) ? cmp.altIds : [])];
    const items = ids.map((id) => prodById.get(id)).filter(Boolean);
    if (!items.length) return;
    heroProducts.push(...items);

    const prices = items
      .filter((p) => !getPriceFreshness(p).isExpired)
      .map((p) => Number(p.price))
      .filter((n) => Number.isFinite(n) && n > 0);
    const minPrice = prices.length ? Math.min(...prices) : null;
    const label = anchor.getAttribute('data-hero-label') || cmp.badge || key;
    const pricePart = minPrice ? ` (${formatManFromWon(minPrice)}~)` : '';
    anchor.setAttribute('data-item-count', String(items.length));
    if (minPrice) anchor.setAttribute('data-min-price', String(minPrice));
    anchor.textContent = `${label} ${items.length}종 비교${pricePart}\u00A0→`;
  });

  const noteEl = document.getElementById('heroCtaNote');
  if (!noteEl) return;
  const targets = heroProducts.length ? heroProducts : [null];
  const freshList = targets.map((p) => getPriceFreshness(p));
  const dates = Array.from(new Set(freshList.map((f) => f.dateStr).filter(Boolean))).sort();
  const dateRange = dates.length > 1
    ? `${dates[0]}~${dates[dates.length - 1]}`
    : (dates[0] || String((APP_DATA.meta && APP_DATA.meta.updatedAt) || ''));
  const staleList = freshList.filter((f) => f.isStale && Number.isFinite(f.ageDays));

  if (staleList.length > 0) {
    const maxAge = Math.max(...staleList.map((f) => f.ageDays));
    noteEl.setAttribute('data-price-stale', 'true');
    noteEl.setAttribute('data-price-age-days', String(maxAge));
    noteEl.classList.add('is-stale');
    noteEl.textContent = `기준일 ${dateRange} 참고가 · ${maxAge}일 경과 (최신가는 공식 스토어에서 확인)`;
  } else {
    noteEl.setAttribute('data-price-stale', 'false');
    noteEl.removeAttribute('data-price-age-days');
    noteEl.classList.remove('is-stale');
    noteEl.textContent = `기준일 ${dateRange} 공식 스토어 참고가 · 판매처별 변동 가능`;
  }
}

function shortBrandName(p) {
  if (!p) return '';
  const rawBrand = String(p.brand || '').trim();
  const firstBrandToken = rawBrand.split(/\s+/)[0] || '';
  const isDistributor = /코퍼레이션|유통|상사|커머스|트레이딩/.test(firstBrandToken);
  const rawNameToken = String(p.name || '').trim().split(/\s+/)[0] || '';
  const token = (!firstBrandToken || isDistributor) ? rawNameToken : firstBrandToken;
  return token.replace(/(전자|전기|코리아|홈|생활가전)$/, '') || token;
}

function syncSituationGridFromData() {
  if (!APP_DATA) return;
  const prodById = new Map((APP_DATA.products || []).map((p) => [p.id, p]));
  const cmpById = new Map((APP_DATA.comparisons || []).map((c) => [c.id, c]));
  document.querySelectorAll('#situationGrid [data-situation]').forEach((btn) => {
    const key = btn.getAttribute('data-situation');
    const cfg = SITUATION_CONFIG[key];
    if (!cfg || !cfg.cmp) return;
    const cmp = cmpById.get(cfg.cmp);
    if (!cmp) return;
    const ids = [cmp.leftId, cmp.rightId, ...(Array.isArray(cmp.altIds) ? cmp.altIds : [])];
    const items = ids
      .map((id) => prodById.get(id))
      .filter((p) => Boolean(p) && !p.recall);
    if (!items.length) return;
    const subEl = btn.querySelector('.sit-sub') || btn.querySelector('span:last-of-type');
    if (!subEl) return;
    if (cfg.subMode === 'price-vs' && items.length >= 2) {
      const pair = items.slice(0, 2);
      if (pair.some((p) => getPriceFreshness(p).isExpired)) {
        subEl.textContent = `${shortBrandName(pair[0])} vs ${shortBrandName(pair[1])}`;
      } else {
        pair.sort((a, b) => Number(a.price) - Number(b.price));
        subEl.textContent = `${shortBrandName(pair[0])} ${formatManFromWon(pair[0].price)} vs ${shortBrandName(pair[1])} ${formatManFromWon(pair[1].price)}`;
      }
    } else if (cfg.subMode === 'vs-suffix' && items.length >= 2) {
      subEl.textContent = `${shortBrandName(items[0])} vs ${shortBrandName(items[1])} ${cfg.suffix || ''}`.trim();
    } else if (cfg.subMode === 'list-count') {
      const names = items.slice(0, 3).map(shortBrandName).filter(Boolean);
      subEl.textContent = `${names.join('·')} ${items.length}종`;
    }
  });
}

function getTotalStoreReviews() {
  if (!APP_DATA || !Array.isArray(APP_DATA.products)) return 0;
  return APP_DATA.products.reduce((acc, p) => acc + Math.max(0, Math.round(Number(p.reviews) || 0)), 0);
}

function formatReviewsCompact(total) {
  const n = Math.max(0, Math.round(Number(total) || 0));
  if (n >= 10000) {
    const manFloor = Math.floor(n / 1000) / 10;
    return `${manFloor.toFixed(1)}만+`;
  }
  return `${n.toLocaleString('ko-KR')}건`;
}

function syncHeroMetricsFromData() {
  if (!APP_DATA) return;
  const products = Array.isArray(APP_DATA.products) ? APP_DATA.products : [];
  const comparisons = Array.isArray(APP_DATA.comparisons) ? APP_DATA.comparisons : [];
  const totalReviews = getTotalStoreReviews();
  const reviewedCount = products.filter((p) => (Number(p.reviews) || 0) > 0).length;
  const compactReviews = formatReviewsCompact(totalReviews);

  document.querySelectorAll('[data-count="products"]').forEach((el) => {
    el.textContent = String(products.length);
  });
  document.querySelectorAll('[data-count="comparisons"]').forEach((el) => {
    el.textContent = String(comparisons.length);
  });
  document.querySelectorAll('[data-count="reviews"]').forEach((el) => {
    el.textContent = compactReviews;
  });

  const catalogBtn = document.querySelector('[data-metric-jump="catalog"]');
  if (catalogBtn) {
    catalogBtn.setAttribute('data-count-value', String(products.length));
    catalogBtn.setAttribute('aria-label', `공식 스토어 고시 대조 ${products.length}종 전체 목록으로 이동`);
  }
  const cmpBtn = document.querySelector('[data-metric-jump="comparisons"]');
  if (cmpBtn) {
    cmpBtn.setAttribute('data-count-value', String(comparisons.length));
    cmpBtn.setAttribute('aria-label', `${comparisons.length}개 핵심 비교와 3면 CAD 도면·차이표로 이동`);
  }
  const revBtn = document.querySelector('[data-metric-jump="reviews"]');
  if (revBtn) {
    const revStrong = revBtn.querySelector('strong');
    if (revStrong) revStrong.textContent = compactReviews;
    revBtn.setAttribute('data-total-reviews', String(totalReviews));
    revBtn.setAttribute('data-reviewed-count', String(reviewedCount));
    revBtn.setAttribute('aria-label', `기준일 집계 스토어 리뷰 ${totalReviews.toLocaleString('ko-KR')}건 기준 리뷰 많은 순으로 보기`);
  }
}

async function init() {
  loadFavs();
  loadBundle();
  loadRoom();
  const res = await fetch('data.json');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  APP_DATA = await res.json();
  const validProductIds = new Set(APP_DATA.products.map((p) => p.id));
  const cleanedFavs = Array.from(state.favIds).filter((id) => validProductIds.has(id));
  if (cleanedFavs.length !== state.favIds.size) {
    state.favIds = new Set(cleanedFavs);
    saveFavs();
  }
  const cleanedBundle = Array.from(state.bundleIds).filter((id) => validProductIds.has(id));
  if (cleanedBundle.length !== state.bundleIds.size) {
    state.bundleIds = new Set(cleanedBundle);
    saveBundle();
  }
  applyUrlParams();
  const baseDisclosure = String(APP_DATA.meta.disclosure || '').trim();
  const disclosureTopText = baseDisclosure.includes('추가 부담')
    ? baseDisclosure
    : `${baseDisclosure} 구매자 추가 부담은 0원입니다.`.trim();
  document.getElementById('disclosureTop').textContent = disclosureTopText;
  document.getElementById('footerBrand').textContent = APP_DATA.meta.brand;
  document.getElementById('footerDate').textContent = APP_DATA.meta.updatedAt;
  document.getElementById('footerHonesty').textContent = APP_DATA.meta.honestyNote;
  document.getElementById('footerDisclosure').textContent = APP_DATA.meta.disclosure;
  document.querySelectorAll('[data-meta="updatedAt"]').forEach((el) => {
    el.textContent = String(APP_DATA.meta.updatedAt || '');
  });
  document.querySelectorAll('[data-count="products"]').forEach((el) => {
    el.textContent = String(APP_DATA.products.length);
  });
  document.querySelectorAll('[data-count="comparisons"]').forEach((el) => {
    el.textContent = String(APP_DATA.comparisons.length);
  });

  if (APP_DATA.meta && typeof APP_DATA.meta.countUrl === 'string') {
    const cu = APP_DATA.meta.countUrl.trim();
    if (cu.startsWith('https://')) {
      window.PICKNOTE_TRACK = { beaconUrl: cu };
    } else if (cu === '') {
      window.PICKNOTE_TRACK = { beaconUrl: '' };
    }
  }
  renderHeroCtas();
  syncSituationGridFromData();
  syncHeroMetricsFromData();
  wireEvents();
  wireDialogs();
  syncStickyOffsets();
  renderWinterStrip();
  updateNavAndDock();
  renderReturnResumeBar();
  requestAnimationFrame(() => {
    syncStickyOffsets();
    renderFitCards();
    scrollToScaleDeepLink();
  });
}

init().catch((err) => {
  console.error(err);
  const wrap = document.getElementById('fitResults');
  if (wrap) {
    wrap.innerHTML = `<div class="card" style="grid-column:1/-1; text-align:center; padding:36px 20px;">
      <strong style="display:block; font-size:16px; margin-bottom:6px;">제품 비교 데이터를 불러오지 못했습니다</strong>
      <p style="margin:0 0 14px; color:var(--muted); font-size:13.5px;">네트워크 상태를 확인한 뒤 다시 불러오거나, 문제가 계속되면 오류 제보 페이지로 알려 주세요.</p>
      <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
        <button id="retryDataLoadBtn" class="btn btn-primary btn-sm" type="button">다시 불러오기</button>
        <a class="btn btn-secondary btn-sm" href="/contact/">오류 제보 안내</a>
      </div>
    </div>`;
    document.getElementById('retryDataLoadBtn')?.addEventListener('click', () => window.location.reload());
  }
  showToast('데이터를 불러오는 중 오류가 발생했습니다.');
});
