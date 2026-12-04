const fmtWon = (n) => Number(n).toLocaleString('ko-KR') + '원';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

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
let state = {
  tab: 'tab-fit',
  cat: 'all',
  preset: 'free',
  search: '',
  favOnly: false,
  favIds: new Set(),
  dailyHours: 8,
  housing: 'renter',
  plumbing: 'none',
  maxWidthCm: 105,
  maxDepthCm: 95,
  maxHeightCm: 205,
  budgetWan: 350,
  compareId: 'w8-bathroom-heater',
  viewMode: 'front',
  overlayRoom: true,
  bundleIds: new Set(['batum-heater-4', 'airmade-amh4502']),
  proMode: 'b2c'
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
    defaultHours: 3,
    leftW: 900,
    leftLabel: '미닉스 MAX 3L (900W 가동 기준)',
    rightW: 650,
    rightLabel: '쿠쿠 에코웨일 2L (650W · 린클 평균 40W)'
  }
};

function loadFavs() {
  try {
    const raw = JSON.parse(localStorage.getItem('picknote_favs_v3') || '[]');
    if (Array.isArray(raw)) state.favIds = new Set(raw);
  } catch {}
}

function saveFavs() {
  try { localStorage.setItem('picknote_favs_v3', JSON.stringify(Array.from(state.favIds))); } catch {}
}

function toggleFav(id) {
  if (state.favIds.has(id)) {
    state.favIds.delete(id);
    showToast('찜 목록에서 제외했습니다.');
  } else {
    state.favIds.add(id);
    showToast('찜 목록에 저장했습니다. 언제든 다시 비교할 수 있어요.');
  }
  saveFavs();
  updateNavAndDock();
  renderWinterStrip();
  renderFitCards();
}

function updateNavAndDock() {
  const favEl = document.getElementById('navFavCount');
  const bunEl = document.getElementById('navBundleCount');
  const favBtn = document.getElementById('favFilterBtn');
  if (favEl) favEl.textContent = String(state.favIds.size);
  if (bunEl) bunEl.textContent = String(state.bundleIds.size);
  if (favBtn) {
    favBtn.classList.toggle('active', state.favOnly);
    favBtn.setAttribute('aria-pressed', state.favOnly ? 'true' : 'false');
  }
  if (!APP_DATA) return;
  const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
  const total = picked.reduce((a, b) => a + b.price, 0);
  const orig = picked.reduce((a, b) => a + b.originalPrice, 0);
  const saved = Math.max(0, orig - total);
  const dockTitle = document.getElementById('dockTitle');
  const dockSub = document.getElementById('dockSub');
  if (dockTitle && dockSub) {
    if (picked.length > 0) {
      dockTitle.textContent = `패키지 ${picked.length}종 · ${fmtWon(total)}`;
      dockSub.textContent = `정가 대비 ${fmtWon(saved)} 절약 · 찜 ${state.favIds.size}개 저장됨`;
    } else {
      dockTitle.textContent = `25종 공식 제공고시 비교 스튜디오`;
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
  if (cat && ['all', 'heater', 'humidifier', 'disposer', 'mat', 'ricecooker', 'coffee', 'airpurifier', 'baby', 'pet', 'dishwasher', 'kimchi', 'laundry', 'robot', 'stick'].includes(cat)) state.cat = cat;
  const h = qs.get('housing');
  if (h && ['renter', 'owner'].includes(h)) state.housing = h;
  const pl = qs.get('plumbing');
  if (pl && ['none', '1.5', '6.0'].includes(pl)) state.plumbing = pl;

  if (qs.has('w')) state.maxWidthCm = clampInt(qs.get('w'), 30, 150, state.maxWidthCm);
  if (qs.has('d')) state.maxDepthCm = clampInt(qs.get('d'), 30, 120, state.maxDepthCm);
  if (qs.has('h')) state.maxHeightCm = clampInt(qs.get('h'), 25, 220, state.maxHeightCm);
  if (qs.has('budget')) state.budgetWan = clampInt(qs.get('budget'), 30, 360, state.budgetWan);

  if (qs.get('bundle')) {
    const valid = new Set(APP_DATA.products.map((p) => p.id));
    const parsed = qs.get('bundle').split(',').filter((id) => valid.has(id));
    if (parsed.length) state.bundleIds = new Set(parsed);
  }
}

function buildShareUrl(tabOverride) {
  const base = window.location.origin + window.location.pathname;
  const qs = new URLSearchParams();
  const activeTab = tabOverride || state.tab;
  qs.set('tab', activeTab.replace(/^tab-/, ''));
  qs.set('cat', state.cat);
  qs.set('w', String(state.maxWidthCm));
  qs.set('d', String(state.maxDepthCm));
  qs.set('h', String(state.maxHeightCm));
  qs.set('housing', state.housing);
  qs.set('plumbing', state.plumbing);
  qs.set('budget', String(state.budgetWan));
  if (activeTab === 'tab-scale') {
    qs.set('cmp', state.compareId);
    qs.set('view', state.viewMode);
  }
  if (state.bundleIds.size > 0) {
    qs.set('bundle', Array.from(state.bundleIds).join(','));
  }
  return `${base}?${qs.toString()}`;
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

function evaluateFit(p) {
  const reasons = [];
  const checks = [];
  let level = 'ok'; // ok | warn | bad

  const clearW = state.maxWidthCm * 10 - p.widthMm;
  const clearD = state.maxDepthCm * 10 - p.depthMm;
  const clearH = state.maxHeightCm * 10 - p.heightMm;

  if (p.price > state.budgetWan * 10000) {
    level = 'bad';
    reasons.push(`예산 ${state.budgetWan}만 원 초과 (현재가 ${fmtWon(p.price)})`);
  }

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

  if (level !== 'bad') {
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
      checks.push(`상판 아래 높이 여유 ${clearH}mm — 다릿발·싱크장 실측 필수`);
    }
  }

  if (p.category === 'robot' && p.requiresDrilling) {
    if (state.housing === 'renter') {
      level = 'bad';
      reasons.push('전월세·타공 불가 환경에서는 직배수 시공이 어렵습니다');
    } else if (state.plumbing === 'none') {
      level = 'bad';
      reasons.push('수전·배수관이 없는 위치에는 직배수형을 설치할 수 없습니다');
    } else if (state.plumbing === '6.0' && p.plumbingMaxM && p.plumbingMaxM < 6.0) {
      if (level === 'ok') level = 'warn';
      checks.push(`수전 권장 거리(${p.plumbingMaxM}m 이내) 초과 가능 — 호스 위치 확인`);
    }
  }

  if (p.doorOpenDepthMm && level !== 'bad') {
    checks.push(`문 완전 개방 시 뒷벽 기준 총 약 ${(p.doorOpenDepthMm / 10).toFixed(0)}cm 깊이 필요`);
  }

  if (reasons.length === 0) {
    const dimMargin = `폭 +${clearW}mm · 깊이 +${clearD}mm · 높이 +${clearH}mm 여유`;
    if (checks.length > 0) reasons.push(`${dimMargin} (${checks.join(' / ')})`);
    else reasons.push(`설치 적합 — ${dimMargin}`);
  }

  const label = level === 'ok' ? '설치 적합' : level === 'warn' ? '조건 확인 필요' : '조건 부적합';
  return { level, label, reason: reasons.join(' · '), clearW, clearD, clearH };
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
  document.getElementById('overlayRoomDimLabel').textContent = `${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm`;
}

function renderFitCards() {
  if (!APP_DATA) return;
  const wrap = document.getElementById('fitResults');
  const q = state.search.trim().toLowerCase();
  const items = APP_DATA.products
    .filter((p) => state.cat === 'all' || p.category === state.cat)
    .filter((p) => !state.favOnly || state.favIds.has(p.id))
    .filter((p) => {
      if (!q) return true;
      const hay = `${p.name} ${p.brand} ${p.categoryLabel} ${p.installNote} ${p.bestFor} ${p.kc}`.toLowerCase();
      return hay.includes(q);
    })
    .map((p) => ({ p, fit: evaluateFit(p) }))
    .sort((a, b) => {
      const rank = { ok: 0, warn: 1, bad: 2 };
      return rank[a.fit.level] - rank[b.fit.level] || b.p.reviews - a.p.reviews;
    });

  const cOk = items.filter((x) => x.fit.level === 'ok').length;
  const cWarn = items.filter((x) => x.fit.level === 'warn').length;
  const cBad = items.filter((x) => x.fit.level === 'bad').length;
  document.getElementById('fitSummaryCounts').innerHTML = `
    <span class="status-pill pill-ok">설치 적합 ${cOk}</span>
    <span class="status-pill pill-warn">조건 확인 ${cWarn}</span>
    <span class="status-pill pill-bad">부적합 ${cBad}</span>
  `;
  document.getElementById('overlayRoomDimLabel').textContent = `${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm`;

  if (items.length === 0) {
    wrap.innerHTML = `<div class="card" style="grid-column:1/-1; text-align:center; padding:36px 20px;">
      <strong style="display:block; font-size:16px; margin-bottom:6px;">조건에 맞는 상품이 없습니다</strong>
      <p style="margin:0 0 14px; color:var(--muted); font-size:13.5px;">검색어나 찜 필터를 초기화하면 검증된 25종 전체를 바로 비교할 수 있습니다.</p>
      <button id="resetEmptyFilterBtn" class="btn btn-secondary btn-sm" type="button">필터 초기화</button>
    </div>`;
    const rb = document.getElementById('resetEmptyFilterBtn');
    if (rb) rb.addEventListener('click', () => {
      state.search = '';
      state.favOnly = false;
      state.cat = 'all';
      const inp = document.getElementById('globalSearchInput');
      if (inp) inp.value = '';
      document.getElementById('clearSearchBtn')?.classList.remove('show');
      updateNavAndDock();
      syncControlsFromState();
      renderFitCards();
    });
    return;
  }

  wrap.innerHTML = items.map(({ p, fit }) => {
    const dimText = `${p.widthMm}×${p.depthMm}×${p.heightMm}mm`;
    const revText = p.reviews > 0 ? `리뷰 ${p.reviews.toLocaleString()}건${p.rating ? ` · ★${p.rating}` : ''}` : '신모델 · 리뷰 0건';
    const isFav = state.favIds.has(p.id);
    const cmpMatch = APP_DATA.comparisons.find((c) => c.leftId === p.id || c.rightId === p.id);
    return `
      <article class="product-card status-${fit.level}">
        <div>
          <div class="card-head">
            <div>
              <div class="cat-tag">${esc(p.categoryLabel)} · ${esc(revText)}</div>
              <h3 class="product-title">${esc(p.name)}</h3>
              <div class="product-brand">${esc(p.brand)} · KC ${esc(p.kc)}</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <button class="fav-icon-btn ${isFav ? 'is-fav' : ''}" type="button" data-fav-id="${esc(p.id)}" aria-label="찜하기">${isFav ? '★' : '☆'}</button>
              <span class="status-pill pill-${fit.level}">${esc(fit.label)}</span>
            </div>
          </div>

          <div class="price-row" style="margin: 12px 0;">
            <span class="price-now">${fmtWon(p.price)}</span>
            <span class="price-orig">${fmtWon(p.originalPrice)}</span>
            <span class="discount-badge">-${p.discountPct}%</span>
          </div>

          <div class="spec-pills" style="margin-bottom: 12px;">
            <span class="spec-pill">규격 ${esc(dimText)}</span>
            <span class="spec-pill">${p.requiresDrilling ? '타공·직배수형' : (p.requiresPlumbing ? '급배수 연결' : '무타공 일반형')}</span>
            ${p.suctionPa ? `<span class="spec-pill">${p.suctionPa.toLocaleString()}Pa</span>` : ''}
            ${p.doorOpenDepthMm ? `<span class="spec-pill">문열림 ${(p.doorOpenDepthMm / 10).toFixed(0)}cm</span>` : ''}
            ${p.returnFeeWon ? `<span class="spec-pill">단순반품 ${(p.returnFeeWon / 10000).toFixed(p.returnFeeWon % 10000 === 0 ? 0 : 1)}만 원</span>` : ''}
          </div>

          <div class="fit-box">
            <strong>진단 결과: ${esc(fit.reason)}</strong>
            <p class="fit-note">추천 대상: ${esc(p.bestFor)}</p>
            <p class="fit-note">트레이드오프: ${esc(p.tradeoff)}</p>
          </div>
        </div>

        <div class="card-actions">
          <a class="btn btn-primary" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">공식 스토어 특가 ↗</a>
          ${cmpMatch ? `<button class="btn btn-secondary btn-sm" type="button" data-open-cmp="${esc(cmpMatch.id)}">도면 비교</button>` : ''}
          <button class="btn btn-secondary btn-sm" type="button" data-add-bundle="${esc(p.id)}">${state.bundleIds.has(p.id) ? '담김 ✓' : '+ 패키지'}</button>
        </div>
      </article>
    `;
  }).join('');

  wrap.querySelectorAll('[data-fav-id]').forEach((btn) => {
    btn.addEventListener('click', () => toggleFav(btn.getAttribute('data-fav-id')));
  });

  wrap.querySelectorAll('[data-open-cmp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.compareId = btn.getAttribute('data-open-cmp');
      explicitViewOverride = false;
      switchTab('tab-scale');
      renderScaleComparator();
      window.scrollTo({ top: 180, behavior: 'smooth' });
    });
  });

  wrap.querySelectorAll('[data-add-bundle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add-bundle');
      if (state.bundleIds.has(id)) state.bundleIds.delete(id);
      else state.bundleIds.add(id);
      renderFitCards();
      renderPlanner();
      renderPrintReport();
      showToast(state.bundleIds.has(id) ? '패키지에 담았습니다' : '패키지에서 뺐습니다');
    });
  });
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
  document.getElementById('cmpSubtitle').textContent = cmp.subtitle;
  document.getElementById('cmpVerdict').textContent = '결정 요약: ' + cmp.verdict;
  document.getElementById('cmpColLeft').textContent = left.name;
  document.getElementById('cmpColRight').textContent = right.name;

  document.getElementById('cmpTableBody').innerHTML = cmp.diffRows.map(([k, a, b, isDiff]) =>
    `<tr class="${isDiff ? 'is-diff' : ''}"><td>${esc(k)}</td><td>${esc(a)}</td><td>${esc(b)}</td></tr>`
  ).join('');

  // TCO & Hidden risk summary
  let tcoExtra = '';
  if (typeof left.monthlyKwh === 'number' && typeof right.monthlyKwh === 'number') {
    const kwhDiff = Math.abs(left.monthlyKwh - right.monthlyKwh);
    const elec5y = Math.round(kwhDiff * 60 * 215);
    tcoExtra = ` (월 ${kwhDiff.toFixed(1)}kWh 차이 × 60개월 × 215원/kWh 주택용 2단계 추정 참고치 = 약 ${fmtWon(elec5y)})`;
  }
  document.getElementById('cmpTcoBox').innerHTML = `<strong>5년 총비용 · 숨은 리스크 체크</strong>${esc(cmp.tcoNote || '')}${esc(tcoExtra)}`;

  const ytBtn = cmp.youtubeLong
    ? `<a class="btn btn-secondary" href="${esc(cmp.youtubeLong)}" target="_blank" rel="noopener noreferrer">유튜브 비교 영상 보기 ▶</a>`
    : '';
  const staticPageBtn = cmp.slug
    ? `<a class="btn btn-secondary" href="compare/${esc(cmp.slug)}/">단독 비교표 페이지 ↗</a>`
    : '';
  document.getElementById('cmpLinks').innerHTML = `
    <a class="btn btn-primary" href="${esc(left.url)}" target="_blank" rel="noopener noreferrer">${esc(left.name)} (${fmtWon(left.price)}) ↗</a>
    <a class="btn btn-deal" href="${esc(right.url)}" target="_blank" rel="noopener noreferrer">${esc(right.name)} (${fmtWon(right.price)}) ↗</a>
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

  let roomOverlaySvg = '';
  if (state.overlayRoom) {
    const rwPx = Math.round(room.w * scale);
    const rhPx = Math.round(room.h * scale);
    const drawRoomBox = (x, modelW, modelH, wAxisName, hAxisName) => {
      const fits = modelW <= room.w && modelH <= room.h;
      const stroke = fits ? '#059669' : '#dc2626';
      const wDiff = room.w - modelW;
      const hDiff = room.h - modelH;
      const badge = fits
        ? `여유 ${wDiff >= 0 ? '+' : ''}${wDiff}×${hDiff >= 0 ? '+' : ''}${hDiff}mm`
        : `초과 ${wDiff < 0 ? `${wAxisName} ${wDiff}mm` : ''} ${hDiff < 0 ? `${hAxisName} ${hDiff}mm` : ''}`.trim();
      return `
        <rect x="${x - 4}" y="${floorY - rhPx}" width="${rwPx + 8}" height="${rhPx}" fill="none" stroke="${stroke}" stroke-dasharray="6,4" stroke-width="2" rx="4"/>
        <text x="${x + rwPx / 2}" y="${floorY + 38}" text-anchor="middle" font-size="11.5" font-weight="800" fill="${stroke}">${esc(badge)}</text>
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
    if (p.returnFeeWon) risks.push(`${p.name}: 단순변심 반품 시 왕복 ${(p.returnFeeWon / 10000).toFixed(0)}만 원 고시 — 구매 전 실측 필수`);
    if (p.category === 'laundry' && p.name.includes('워시타워')) risks.push(`${p.name}: 3,500W(16A+ 단독 접지 콘센트) 및 도어 개방 1,410mm 확인`);
  }
  return risks;
}

function updateProBox(picked, risks) {
  const isB2b = state.proMode === 'b2b';
  document.querySelectorAll('#proModeChips .chip').forEach((c) => {
    c.classList.toggle('active', c.getAttribute('data-pro-mode') === state.proMode);
  });
  document.getElementById('proRiskBadge').textContent = risks.length > 0
    ? `현재 구성 설치 리스크 ${risks.length}건 감지`
    : '현재 치수 조건 적합 · 사전 검수 권장';

  if (isB2b) {
    document.getElementById('proEyebrow').textContent = 'B2B 파트너 제휴 · 인테리어·싱크대 리폼·직배수 시공·대리점';
    document.getElementById('proHeading').textContent = '우리 집 공간·치수·구매 의향이 검증된 고의도 고객 리드를 제휴 시공·판매점과 연결합니다';
    document.getElementById('proDesc').textContent = 'Picknote에서 3D 치수 검증을 마친 식기세척기(걸레받이 리폼)·직배수 로봇청소기(타공)·빌트인 가전 고객 문의를 파트너사로 라우팅합니다.';
    document.getElementById('proBullets').innerHTML = `
      <li>싱크대 하부장 815/845mm 리폼 · 걸레받이 수평 커팅 의향 고객 연계</li>
      <li>로봇청소기 직배수 타공·수전 연장(1.5m/6m) 실측 검증 고객 매칭</li>
      <li>공식 브랜드 대리점·입주박람회 공동구매 프로모션 슬롯 협의</li>
    `;
    document.getElementById('proField1Label').textContent = '회사명 · 서비스 지역';
    document.getElementById('proField1').placeholder = '예: OO싱크대리폼 · 서울/경기 전지역';
    document.getElementById('proField2Label').textContent = '취급 품목 · 시공 단가/제휴 제안';
    document.getElementById('proField2').placeholder = '예: 식세기 장 리폼 / 직배수 타공 / 입주 공동구매';
  } else {
    document.getElementById('proEyebrow').textContent = 'Picknote Pro 사전 신청 · 이사/신축/혼수 전용';
    document.getElementById('proHeading').textContent = '도면·싱크대·다용도실 사진만 보내면 치수 간섭·반품 위약금 리스크를 24시간 내 리포트로 점검해 드립니다';
    document.getElementById('proDesc').textContent = '걸레받이 리폼 누락·창문 높이 간섭·단독 콘센트 미비로 인한 반품비(최대 20만 원)와 추가 시공비를 막는 1:1 공간·고시 검증 리포트입니다(얼리버드 ₩29,000).';
    document.getElementById('proBullets').innerHTML = `
      <li>세탁실 문짝 회전반경(1,410mm) · 창문/선반 높이(1,110mm vs 1,998mm) 간섭 검증</li>
      <li>싱크대 식기세척기 매립 높이(815mm vs 845mm) · 걸레받이(80mm+) · 직배수 수전 1.5m/6m 진단</li>
      <li>공식 스토어 상품정보제공고시 · KC 인증 · 단순변심 반품 비용 원문 대조 리포트 제공</li>
    `;
    document.getElementById('proField1Label').textContent = '입주/구매 예정일 · 지역';
    document.getElementById('proField1').placeholder = '예: 2026년 12월 말 · 경기 성남 34평';
    document.getElementById('proField2Label').textContent = '특이사항 (싱크장·창문·수전 메모)';
    document.getElementById('proField2').placeholder = '예: 싱크대 걸레받이 9cm, 다용도실 창문 아래 112cm';
  }

  const f1 = document.getElementById('proField1').value.trim() || '(미입력)';
  const f2 = document.getElementById('proField2').value.trim() || '(미입력)';
  const names = picked.map((p) => p.name).join(', ') || '미선택';
  const subj = isB2b
    ? '[Picknote B2B] 시공·브랜드 제휴 파트너 문의'
    : '[Picknote Pro] 1:1 가전 3D 공간 설계 리포트 신청';
  const body = isB2b
    ? `유형: B2B 제휴\n회사·지역: ${f1}\n취급·제안: ${f2}\n현재 검토 기준 모델: ${names}`
    : `유형: B2C Picknote Pro\n입주형태/수전: ${state.housing === 'owner' ? '자가' : '전월세'} / ${state.plumbing}\n입력 공간(W×D×H): ${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm\n검토 모델: ${names}\n감지된 리스크(${risks.length}건): ${risks.join(' | ') || '없음'}\n입주일·지역: ${f1}\n메모: ${f2}`;

  const mailtoEl = document.getElementById('mailtoProBtn');
  if (mailtoEl) {
    mailtoEl.href = `mailto:picknote.channel@gmail.com?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
  }
}

function renderPlanner() {
  if (!APP_DATA) return;
  const listWrap = document.getElementById('bundleList');
  listWrap.innerHTML = APP_DATA.products.map((p) => {
    const sel = state.bundleIds.has(p.id);
    return `
      <label class="bundle-item ${sel ? 'checked' : ''}">
        <div class="bundle-left">
          <input type="checkbox" ${sel ? 'checked' : ''} data-bundle-id="${esc(p.id)}">
          <div>
            <div style="font-weight:700; font-size:14.5px;">${esc(p.name)}</div>
            <div style="font-size:12.5px; color:var(--muted);">${esc(p.categoryLabel)} · 규격 ${p.widthMm}×${p.depthMm}×${p.heightMm}mm</div>
          </div>
        </div>
        <div style="text-align:right; font-variant-numeric:tabular-nums;">
          <div style="font-weight:800; font-size:15px;">${fmtWon(p.price)}</div>
          <div style="font-size:12px; color:var(--deal);">정가 대비 -${fmtWon(p.originalPrice - p.price)}</div>
        </div>
      </label>
    `;
  }).join('');

  listWrap.querySelectorAll('[data-bundle-id]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.getAttribute('data-bundle-id');
      if (cb.checked) state.bundleIds.add(id);
      else state.bundleIds.delete(id);
      renderPlanner();
      renderWinterStrip();
      renderFitCards();
      renderPrintReport();
      updateNavAndDock();
    });
  });

  const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
  const total = picked.reduce((acc, p) => acc + p.price, 0);
  const origTotal = picked.reduce((acc, p) => acc + p.originalPrice, 0);
  document.getElementById('bundleCount').textContent = picked.length + '개';
  document.getElementById('bundleTotal').textContent = fmtWon(total);
  document.getElementById('bundleSaved').textContent = fmtWon(origTotal - total);

  const risks = collectBundleRisks(picked);
  const riskBox = document.getElementById('bundleRiskBox');
  if (picked.length === 0) {
    riskBox.className = 'risk-summary-box';
    riskBox.innerHTML = '<strong>품목을 선택하면 현재 집 치수 기준 설치 리스크를 자동 계산합니다.</strong>';
  } else if (risks.length === 0) {
    riskBox.className = 'risk-summary-box clean';
    riskBox.innerHTML = `<strong>감지된 치수·타공 리스크 0건</strong> (${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm}cm 기준)`;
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

  updateProBox(picked, risks);
}

function renderPrintReport() {
  if (!APP_DATA) return;
  const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
  const targetItems = picked.length > 0 ? picked : APP_DATA.products.filter((p) => evaluateFit(p).level !== 'bad').slice(0, 6);
  const rows = targetItems.map((p) => {
    const f = evaluateFit(p);
    return `
      <tr>
        <td><strong>${esc(p.name)}</strong><br><small>${esc(p.brand)} · KC ${esc(p.kc)}</small></td>
        <td>${p.widthMm}×${p.depthMm}×${p.heightMm} mm</td>
        <td>${fmtWon(p.price)}</td>
        <td><strong>${esc(f.label)}</strong><br><small>${esc(f.reason)}</small></td>
        <td><small>${esc(p.url)}</small></td>
      </tr>
    `;
  }).join('');

  document.getElementById('printReport').innerHTML = `
    <div class="print-head">
      <h2>사기 전 노트 (Picknote) A4 가전 실측 체크 리포트</h2>
      <div>기준일: ${esc(APP_DATA.meta.updatedAt)} | 크리에이터 샵: ${esc(APP_DATA.meta.creatorShopUrl)}</div>
    </div>
    <div class="print-box">
      <strong>우리 집 입력 조건:</strong>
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

function wireEvents() {
  const switchTab = (tabId) => {
    state.tab = tabId;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tabId));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === tabId));
  };
  document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.getAttribute('data-tab'))));
  document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
    switchTab(b.getAttribute('data-jump'));
    document.getElementById(b.getAttribute('data-jump')).scrollIntoView({ behavior: 'smooth' });
  }));

  document.querySelectorAll('#catChips .chip').forEach((c) => c.addEventListener('click', () => {
    state.cat = c.getAttribute('data-cat');
    document.querySelectorAll('#catChips .chip').forEach((x) => x.classList.toggle('active', x === c));
    renderFitCards();
    renderPrintReport();
  }));

  document.querySelectorAll('#presetChips .chip').forEach((c) => c.addEventListener('click', () => {
    const key = c.getAttribute('data-preset');
    const p = ROOM_PRESETS[key];
    if (!p) return;
    state.preset = key;
    state.cat = p.cat;
    state.maxWidthCm = p.w;
    state.maxDepthCm = p.d;
    state.maxHeightCm = p.h;
    state.housing = p.housing;
    state.plumbing = p.plumbing;
    state.budgetWan = p.budget;
    syncControlsFromState();
    renderFitCards();
    renderScaleComparator();
    renderPlanner();
    renderPrintReport();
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

  const onRoomChange = () => {
    state.preset = '';
    document.querySelectorAll('#presetChips .chip').forEach((x) => x.classList.remove('active'));
    renderFitCards();
    renderScaleComparator();
    renderPlanner();
    renderPrintReport();
  };

  document.getElementById('housingType').addEventListener('change', (e) => { state.housing = e.target.value; onRoomChange(); });
  document.getElementById('plumbingDist').addEventListener('change', (e) => { state.plumbing = e.target.value; onRoomChange(); });
  document.getElementById('maxWidthRange').addEventListener('input', (e) => {
    state.maxWidthCm = Number(e.target.value);
    document.getElementById('maxWidthVal').textContent = `${state.maxWidthCm} cm`;
    onRoomChange();
  });
  document.getElementById('maxDepthRange').addEventListener('input', (e) => {
    state.maxDepthCm = Number(e.target.value);
    document.getElementById('maxDepthVal').textContent = `${state.maxDepthCm} cm`;
    onRoomChange();
  });
  document.getElementById('maxHeightRange').addEventListener('input', (e) => {
    state.maxHeightCm = Number(e.target.value);
    document.getElementById('maxHeightVal').textContent = `${state.maxHeightCm} cm`;
    onRoomChange();
  });
  document.getElementById('budgetRange').addEventListener('input', (e) => {
    state.budgetWan = Number(e.target.value);
    document.getElementById('budgetVal').textContent = `${state.budgetWan}만 원`;
    onRoomChange();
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
    const total = picked.reduce((a, b) => a + b.price, 0);
    const lines = [
      `[사기 전 노트(Picknote) 가전 패키지 실측 체크리스트 · ${APP_DATA.meta.updatedAt}]`,
      `입력 공간: 가로 ${state.maxWidthCm}cm × 깊이 ${state.maxDepthCm}cm × 높이 ${state.maxHeightCm}cm`,
      `합산 공식 스토어가: ${fmtWon(total)} (${picked.length}종)`,
      ...picked.map((p) => `- ${p.name} (${fmtWon(p.price)}) | ${p.widthMm}×${p.depthMm}×${p.heightMm}mm | ${p.installNote} | ${p.url}`),
      `크리에이터 샵 모음: ${APP_DATA.meta.creatorShopUrl}`
    ];
    try { await navigator.clipboard.writeText(lines.join('\n')); showToast('체크리스트와 공식 링크를 복사했습니다.'); }
    catch { showToast('복사 권한이 없어 직접 선택해 주세요.'); }
  });

  document.querySelectorAll('#proModeChips .chip').forEach((c) => c.addEventListener('click', () => {
    state.proMode = c.getAttribute('data-pro-mode');
    const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
    updateProBox(picked, collectBundleRisks(picked));
  }));
  ['proField1', 'proField2'].forEach((id) => {
    document.getElementById(id).addEventListener('input', () => {
      const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
      updateProBox(picked, collectBundleRisks(picked));
    });
  });

  document.getElementById('copyProBtn').addEventListener('click', async () => {
    const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
    const risks = collectBundleRisks(picked);
    const f1 = document.getElementById('proField1').value.trim() || '(미입력)';
    const f2 = document.getElementById('proField2').value.trim() || '(미입력)';
    const tpl = state.proMode === 'b2b'
      ? [
          '[Picknote B2B 파트너 제휴 문의]',
          `- 회사명·지역: ${f1}`,
          `- 취급 품목·제안: ${f2}`,
          `- 참고 모델: ${picked.map((p) => p.name).join(', ') || '미선택'}`
        ].join('\n')
      : [
          '[Picknote Pro 1:1 공간·가전 설계 리포트 신청]',
          `- 입주 형태 / 수전: ${state.housing === 'owner' ? '자가' : '전월세'} / ${state.plumbing}`,
          `- 실측 공간(가로×깊이×높이): ${state.maxWidthCm}×${state.maxDepthCm}×${state.maxHeightCm} cm`,
          `- 검토 중 모델: ${picked.map((p) => p.name).join(', ') || '미선택'}`,
          `- 자동 감지 리스크: ${risks.join(' | ') || '없음'}`,
          `- 입주일·지역: ${f1}`,
          `- 특이사항: ${f2}`
        ].join('\n');
    try { await navigator.clipboard.writeText(tpl); showToast('신청 양식을 클립보드에 복사했습니다.'); }
    catch { showToast('클립보드 복사에 실패했습니다.'); }
  });

  switchTab(state.tab);
  syncControlsFromState();

  // v3.0: Global search, Favorites, Situation Finder, Electricity Simulator, Floating Dock
  const sInput = document.getElementById('globalSearchInput');
  const sClear = document.getElementById('clearSearchBtn');
  if (sInput) {
    sInput.addEventListener('input', (e) => {
      state.search = e.target.value;
      sClear?.classList.toggle('show', state.search.length > 0);
      if (state.tab !== 'tab-fit') switchTab('tab-fit');
      renderFitCards();
    });
  }
  if (sClear) {
    sClear.addEventListener('click', () => {
      state.search = '';
      if (sInput) sInput.value = '';
      sClear.classList.remove('show');
      renderFitCards();
    });
  }
  document.getElementById('favFilterBtn')?.addEventListener('click', () => {
    state.favOnly = !state.favOnly;
    if (state.tab !== 'tab-fit') switchTab('tab-fit');
    updateNavAndDock();
    renderFitCards();
  });
  const openPlanner = () => {
    switchTab('tab-planner');
    window.scrollTo({ top: 180, behavior: 'smooth' });
  };
  document.getElementById('navBundleBtn')?.addEventListener('click', openPlanner);
  document.getElementById('dockOpenPlannerBtn')?.addEventListener('click', openPlanner);

  document.getElementById('dailyHoursRange')?.addEventListener('input', (e) => {
    state.dailyHours = Number(e.target.value);
    renderElecSimulator(state.compareId);
  });

  const sitMap = {
    bathroom: { tab: 'tab-scale', cmp: 'w8-bathroom-heater' },
    humidifier: { tab: 'tab-scale', cmp: 'w7-heated-humidifier' },
    disposer: { tab: 'tab-scale', cmp: 'w9-food-waste-disposer' },
    mat: { tab: 'tab-scale', cmp: 'w10-carbon-mat' },
    kitchen: { tab: 'tab-fit', preset: 'sink-dw' },
    moving: { tab: 'tab-planner' }
  };
  document.querySelectorAll('#situationGrid [data-situation]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cfg = sitMap[btn.getAttribute('data-situation')];
      if (!cfg) return;
      if (cfg.cmp) {
        state.compareId = cfg.cmp;
        explicitViewOverride = false;
      }
      if (cfg.preset && ROOM_PRESETS[cfg.preset]) {
        const pr = ROOM_PRESETS[cfg.preset];
        state.preset = cfg.preset;
        state.cat = pr.cat;
        state.maxWidthCm = pr.w;
        state.maxDepthCm = pr.d;
        state.maxHeightCm = pr.h;
        state.housing = pr.housing;
        state.plumbing = pr.plumbing;
        state.budgetWan = pr.budget;
        syncControlsFromState();
        renderFitCards();
      }
      switchTab(cfg.tab);
      if (cfg.tab === 'tab-scale') renderScaleComparator();
      window.scrollTo({ top: 240, behavior: 'smooth' });
    });
  });
}

function renderWinterStrip() {
  const host = document.getElementById('winterHotStrip');
  if (!host || !APP_DATA) return;
  const picks = [
    ['batum-heater-4', '오늘출발 · 2,000W 욕실 1위'],
    ['clizen-6l', '6L 대용량 · 내일도착'],
    ['airmade-amh4502', '리뷰 4,467 · 자동건조 60분'],
    ['zuko-4l', '10만 원대 스텐 40% 특가'],
    ['minix-max-3l', '리뷰 26,926 · 폭 19.5cm 3L'],
    ['hanil-carbon-mat', '리뷰 23,222 · 6만 원대 매트']
  ];
  host.innerHTML = picks.map(([id, tag]) => {
    const p = APP_DATA.products.find((x) => x.id === id);
    if (!p) return '';
    const isFav = state.favIds.has(p.id);
    const inBun = state.bundleIds.has(p.id);
    return `
      <div class="hot-card">
        <div>
          <div class="hot-card-top">
            <span class="hot-card-tag">${esc(tag)}</span>
            <button class="fav-icon-btn ${isFav ? 'is-fav' : ''}" type="button" data-hot-fav="${esc(p.id)}" aria-label="찜하기">${isFav ? '★' : '☆'}</button>
          </div>
          <div class="hot-card-title">${esc(p.name.split('(')[0].trim())}</div>
          <div class="hot-card-price-row">
            <span class="hot-card-price">${fmtWon(p.price)}</span>
            <span class="hot-card-orig">${fmtWon(p.originalPrice)}</span>
            <span class="discount-badge">-${p.discountPct}%</span>
          </div>
          <div class="hot-card-meta">리뷰 ${p.reviews.toLocaleString()}건 · ★${p.rating}</div>
        </div>
        <div class="hot-card-actions">
          <a class="btn btn-primary btn-sm" data-product-id="${esc(p.id)}" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">공식 스토어 특가 ↗</a>
          <button class="btn btn-secondary btn-sm" type="button" data-hot-bun="${esc(p.id)}">${inBun ? '담김 ✓' : '+ 담기'}</button>
        </div>
      </div>
    `;
  }).join('');
  host.querySelectorAll('[data-hot-fav]').forEach((b) => {
    b.addEventListener('click', () => toggleFav(b.getAttribute('data-hot-fav')));
  });
  host.querySelectorAll('[data-hot-bun]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.getAttribute('data-hot-bun');
      if (state.bundleIds.has(id)) state.bundleIds.delete(id);
      else state.bundleIds.add(id);
      renderWinterStrip();
      renderFitCards();
      renderPlanner();
      renderPrintReport();
      updateNavAndDock();
    });
  });
}

async function init() {
  loadFavs();
  const res = await fetch('data.json');
  APP_DATA = await res.json();
  applyUrlParams();
  document.getElementById('disclosureTop').textContent = APP_DATA.meta.disclosure;
  document.getElementById('footerBrand').textContent = APP_DATA.meta.brand;
  document.getElementById('footerDate').textContent = APP_DATA.meta.updatedAt;
  document.getElementById('footerHonesty').textContent = APP_DATA.meta.honestyNote;
  document.getElementById('footerDisclosure').textContent = APP_DATA.meta.disclosure;

  wireEvents();
  renderWinterStrip();
  renderFitCards();
  renderScaleComparator();
  renderPlanner();
  renderPrintReport();
  updateNavAndDock();
}

init().catch((err) => {
  console.error(err);
  showToast('데이터를 불러오는 중 오류가 발생했습니다.');
});
