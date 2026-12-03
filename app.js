const fmtWon = (n) => Number(n).toLocaleString('ko-KR') + '원';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let APP_DATA = null;
let state = {
  tab: 'tab-fit',
  cat: 'all',
  housing: 'renter',
  plumbing: 'none',
  maxHeightCm: 120,
  budgetWan: 350,
  compareId: 'w5-samsung-kimchi',
  bundleIds: new Set(['dreame-x60-ultra', 'samsung-kimchi-lid'])
};

function applyUrlParams() {
  const qs = new URLSearchParams(window.location.search);
  const tabMap = { fit: 'tab-fit', scale: 'tab-scale', planner: 'tab-planner' };
  const t = tabMap[qs.get('tab')] || (qs.get('tab') && qs.get('tab').startsWith('tab-') ? qs.get('tab') : null);
  if (t && document.getElementById(t)) state.tab = t;
  const cmp = qs.get('cmp');
  if (cmp && APP_DATA.comparisons.some((c) => c.id === cmp)) {
    state.compareId = cmp;
    if (!qs.get('tab')) state.tab = 'tab-scale';
  }
  const cat = qs.get('cat');
  if (cat && ['all', 'robot', 'laundry', 'kimchi', 'stick'].includes(cat)) state.cat = cat;
  const h = qs.get('housing');
  if (h && ['renter', 'owner'].includes(h)) state.housing = h;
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
  let level = 'ok'; // ok | warn | bad
  const heightCm = Math.round((p.heightMm / 10) * 10) / 10;
  const maxMm = state.maxHeightCm * 10;
  const clearanceMm = maxMm - p.heightMm;

  if (p.price > state.budgetWan * 10000) {
    level = 'bad';
    reasons.push(`예산 ${state.budgetWan}만 원 초과 (현재가 ${fmtWon(p.price)})`);
  }

  if (clearanceMm < 0) {
    level = 'bad';
    reasons.push(`설치 높이 초과 (제품 ${heightCm}cm > 허용 ${state.maxHeightCm}cm)`);
  } else if (clearanceMm < 50 && p.category === 'laundry') {
    if (level === 'ok') level = 'warn';
    reasons.push(`상단 여유 ${clearanceMm}mm로 매우 빡빡함 (급·배수 호스/진동 여유 권장)`);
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
      reasons.push(`수전 권장 거리(${p.plumbingMaxM}m 이내) 초과 가능 — 호스 연장/위치 확인 필요`);
    }
  }

  if (reasons.length === 0) {
    reasons.push(`설치 적합 — 높이 여유 +${Math.round(clearanceMm / 10)}cm (${clearanceMm}mm)`);
  }

  const label = level === 'ok' ? '설치 적합' : level === 'warn' ? '조건 확인 필요' : '조건 부적합';
  return { level, label, reason: reasons.join(' · ') };
}

function renderFitCards() {
  if (!APP_DATA) return;
  const wrap = document.getElementById('fitResults');
  const items = APP_DATA.products
    .filter((p) => state.cat === 'all' || p.category === state.cat)
    .map((p) => ({ p, fit: evaluateFit(p) }))
    .sort((a, b) => {
      const rank = { ok: 0, warn: 1, bad: 2 };
      return rank[a.fit.level] - rank[b.fit.level] || b.p.reviews - a.p.reviews;
    });

  wrap.innerHTML = items.map(({ p, fit }) => {
    const dimText = `${p.widthMm}×${p.depthMm}×${p.heightMm}mm`;
    const revText = p.reviews > 0 ? `리뷰 ${p.reviews.toLocaleString()}건${p.rating ? ` · ★${p.rating}` : ''}` : '신모델 · 리뷰 0건';
    return `
      <article class="product-card status-${fit.level}">
        <div>
          <div class="card-head">
            <div>
              <div class="cat-tag">${esc(p.categoryLabel)} · ${esc(revText)}</div>
              <h3 class="product-title">${esc(p.name)}</h3>
              <div class="product-brand">${esc(p.brand)} · KC ${esc(p.kc)}</div>
            </div>
            <span class="status-pill pill-${fit.level}">${esc(fit.label)}</span>
          </div>

          <div class="price-row" style="margin: 12px 0;">
            <span class="price-now">${fmtWon(p.price)}</span>
            <span class="price-orig">${fmtWon(p.originalPrice)}</span>
            <span class="discount-badge">-${p.discountPct}%</span>
          </div>

          <div class="spec-pills" style="margin-bottom: 12px;">
            <span class="spec-pill">규격 ${esc(dimText)}</span>
            <span class="spec-pill">${p.requiresDrilling ? '타공·직배수형' : '무타공 일반형'}</span>
            ${p.suctionPa ? `<span class="spec-pill">${p.suctionPa.toLocaleString()}Pa</span>` : ''}
            ${p.robotHeightMm ? `<span class="spec-pill">본체 ${(p.robotHeightMm / 10).toFixed(2)}cm</span>` : ''}
          </div>

          <div class="fit-box">
            <strong>진단 결과: ${esc(fit.reason)}</strong>
            <p class="fit-note">추천 대상: ${esc(p.bestFor)}</p>
            <p class="fit-note">트레이드오프: ${esc(p.tradeoff)}</p>
          </div>
        </div>

        <div class="card-actions">
          <a class="btn btn-primary" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">공식 스토어 할인가 확인 ↗</a>
          <button class="btn btn-secondary" type="button" data-add-bundle="${esc(p.id)}">${state.bundleIds.has(p.id) ? '담김 ✓' : '패키지 담기'}</button>
        </div>
      </article>
    `;
  }).join('');

  wrap.querySelectorAll('[data-add-bundle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add-bundle');
      if (state.bundleIds.has(id)) state.bundleIds.delete(id);
      else state.bundleIds.add(id);
      renderFitCards();
      renderPlanner();
      showToast(state.bundleIds.has(id) ? '패키지에 담았습니다' : '패키지에서 뺐습니다');
    });
  });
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
      renderScaleComparator();
    });
  });

  document.getElementById('cmpTitle').textContent = cmp.title;
  document.getElementById('cmpSubtitle').textContent = cmp.subtitle;
  document.getElementById('cmpVerdict').textContent = '결정 요약: ' + cmp.verdict;
  document.getElementById('cmpColLeft').textContent = left.name;
  document.getElementById('cmpColRight').textContent = right.name;

  document.getElementById('cmpTableBody').innerHTML = cmp.diffRows.map(([k, a, b, isDiff]) =>
    `<tr class="${isDiff ? 'is-diff' : ''}"><td>${esc(k)}</td><td>${esc(a)}</td><td>${esc(b)}</td></tr>`
  ).join('');

  document.getElementById('cmpLinks').innerHTML = `
    <a class="btn btn-primary" href="${esc(left.url)}" target="_blank" rel="noopener noreferrer">${esc(left.name)} (${fmtWon(left.price)}) ↗</a>
    <a class="btn btn-primary" style="background:#0f172a;" href="${esc(right.url)}" target="_blank" rel="noopener noreferrer">${esc(right.name)} (${fmtWon(right.price)}) ↗</a>
    <a class="btn btn-secondary" href="${esc(cmp.youtubeLong)}" target="_blank" rel="noopener noreferrer">유튜브 비교 영상 보기 ▶</a>
  `;

  // True-to-scale side/front silhouette SVG
  const maxH = Math.max(left.heightMm, right.heightMm);
  const scale = 175 / maxH;
  const floorY = 235;
  const lW = Math.max(66, Math.round(left.depthMm * scale));
  const lH = Math.round(left.heightMm * scale);
  const rW = Math.max(66, Math.round(right.depthMm * scale));
  const rH = Math.round(right.heightMm * scale);
  const lX = 145;
  const rX = 465;

  const hDiff = Math.abs(left.heightMm - right.heightMm);
  const svg = document.getElementById('scaleSvg');
  svg.innerHTML = `
    <defs>
      <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e2e8f0" stroke-width="0.8"/>
      </pattern>
    </defs>
    <rect x="0" y="0" width="760" height="290" rx="12" fill="url(#grid)" />
    <line x1="40" y1="${floorY}" x2="720" y2="${floorY}" stroke="#475569" stroke-width="2"/>
    <text x="32" y="30" font-size="12.5" fill="#475569" font-weight="700">동일 축척 mm 비례 측면도 (바닥선 기준)</text>
    <text x="728" y="30" text-anchor="end" font-size="13" fill="#1d4ed8" font-weight="800">높이 차: ${(hDiff / 10).toFixed(1)} cm (${hDiff}mm)</text>

    <!-- Left Model -->
    <rect x="${lX}" y="${floorY - lH}" width="${lW}" height="${lH}" rx="6" fill="#eff6ff" stroke="#1d4ed8" stroke-width="2.5"/>
    <text x="${lX + lW / 2}" y="${floorY - lH - 12}" text-anchor="middle" font-size="13" font-weight="800" fill="#0f172a">높이 ${left.heightMm}mm (${(left.heightMm / 10).toFixed(1)}cm)</text>
    <text x="${lX + lW / 2}" y="${floorY + 20}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#1d4ed8">깊이 ${left.depthMm}mm · 폭 ${left.widthMm}mm</text>
    <text x="${lX + lW / 2}" y="${floorY - Math.min(lH / 2, 26)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1e3a8a">${esc(left.name.replace(/^삼성 비스포크 |^삼성 |^LG 트롬 /g, '').split('(')[0].trim())}</text>

    <!-- Dashed comparison height line -->
    <line x1="${lX + lW}" y1="${floorY - lH}" x2="${rX}" y2="${floorY - lH}" stroke="#94a3b8" stroke-dasharray="5,5" stroke-width="1.5"/>

    <!-- Right Model -->
    <rect x="${rX}" y="${floorY - rH}" width="${rW}" height="${rH}" rx="6" fill="#ecfdf5" stroke="#059669" stroke-width="2.5"/>
    <text x="${rX + rW / 2}" y="${floorY - rH - 12}" text-anchor="middle" font-size="13" font-weight="800" fill="#0f172a">높이 ${right.heightMm}mm (${(right.heightMm / 10).toFixed(1)}cm)</text>
    <text x="${rX + rW / 2}" y="${floorY + 20}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#059669">깊이 ${right.depthMm}mm · 폭 ${right.widthMm}mm</text>
    <text x="${rX + rW / 2}" y="${floorY - Math.min(rH / 2, 22)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#065f46">${esc(right.name.replace(/^삼성 비스포크 |^삼성 |^LG 트롬 /g, '').split('(')[0].trim())}</text>
  `;
}

function renderPlanner() {
  if (!APP_DATA) return;
  const listWrap = document.getElementById('bundleList');
  listWrap.innerHTML = APP_DATA.products.map((p) => {
    const sel = state.bundleIds.has(p.id);
    return `
      <label class="bundle-item ${sel ? 'selected' : ''}">
        <div style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" ${sel ? 'checked' : ''} data-bundle-id="${esc(p.id)}" style="width:18px; height:18px;">
          <div>
            <div style="font-weight:700; font-size:14.5px;">${esc(p.name)}</div>
            <div style="font-size:12.5px; color:var(--muted);">${esc(p.categoryLabel)} · 규격 ${p.widthMm}×${p.depthMm}×${p.heightMm}mm</div>
          </div>
        </div>
        <div style="text-align:right; font-variant-numeric:tabular-nums;">
          <div style="font-weight:800; font-size:15px;">${fmtWon(p.price)}</div>
          <div style="font-size:12px; color:var(--accent);">정가 대비 -${fmtWon(p.originalPrice - p.price)}</div>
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
      renderFitCards();
    });
  });

  const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
  const total = picked.reduce((acc, p) => acc + p.price, 0);
  const origTotal = picked.reduce((acc, p) => acc + p.originalPrice, 0);
  document.getElementById('bundleCount').textContent = picked.length + '개';
  document.getElementById('bundleTotal').textContent = fmtWon(total);
  document.getElementById('bundleSaved').textContent = fmtWon(origTotal - total);

  const checks = [];
  if (picked.length === 0) {
    checks.push('왼쪽에서 1개 이상의 가전을 선택해 주세요.');
  } else {
    picked.forEach((p) => checks.push(`[${p.name}] ${p.installNote}`));
  }
  document.getElementById('bundleChecklist').innerHTML = checks.map((c) => `<li style="margin-bottom:6px;">${esc(c)}</li>`).join('');
}

function wireEvents() {
  const switchTab = (tabId) => {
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
  }));

  document.getElementById('housingType').addEventListener('change', (e) => { state.housing = e.target.value; renderFitCards(); });
  document.getElementById('plumbingDist').addEventListener('change', (e) => { state.plumbing = e.target.value; renderFitCards(); });
  document.getElementById('maxHeightRange').addEventListener('input', (e) => {
    state.maxHeightCm = Number(e.target.value);
    document.getElementById('maxHeightVal').textContent = `${state.maxHeightCm} cm`;
    renderFitCards();
  });
  document.getElementById('budgetRange').addEventListener('input', (e) => {
    state.budgetWan = Number(e.target.value);
    document.getElementById('budgetVal').textContent = `${state.budgetWan}만 원`;
    renderFitCards();
  });

  document.getElementById('copyChecklistBtn').addEventListener('click', async () => {
    const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id));
    if (!picked.length) return showToast('먼저 가전을 1개 이상 선택해 주세요.');
    const total = picked.reduce((a, b) => a + b.price, 0);
    const lines = [
      `[사기 전 노트(Picknote) 가전 패키지 실측 체크리스트 · ${APP_DATA.meta.updatedAt}]`,
      `합산 공식 스토어가: ${fmtWon(total)} (${picked.length}종)`,
      ...picked.map((p) => `- ${p.name} (${fmtWon(p.price)}) | ${p.widthMm}×${p.depthMm}×${p.heightMm}mm | ${p.installNote} | ${p.url}`),
      `크리에이터 샵 모음: ${APP_DATA.meta.creatorShopUrl}`
    ];
    try { await navigator.clipboard.writeText(lines.join('\n')); showToast('체크리스트와 공식 링크를 복사했습니다.'); }
    catch { showToast('복사 권한이 없어 직접 선택해 주세요.'); }
  });

  document.getElementById('copyProBtn').addEventListener('click', async () => {
    const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id)).map((p) => p.name).join(', ') || '미선택';
    const tpl = [
      '[Picknote Pro 1:1 공간·가전 설계 리포트 신청 양식]',
      `- 입주 형태: (자가 / 전월세 / 신축입주)`,
      `- 검토 중 모델: ${picked}`,
      `- 다용도실·싱크대 실측(가로×깊이×높이 mm): `,
      `- 수전/배수 위치 및 타공 가능 여부: `,
      `- 연락처(이메일 또는 오픈채팅 ID): `
    ].join('\n');
    try { await navigator.clipboard.writeText(tpl); showToast('Picknote Pro 신청 양식을 클립보드에 복사했습니다.'); }
    catch { showToast('클립보드 복사에 실패했습니다.'); }
  });
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === state.tab));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === state.tab));
  document.querySelectorAll('#catChips .chip').forEach((x) => x.classList.toggle('active', x.getAttribute('data-cat') === state.cat));
  document.getElementById('housingType').value = state.housing;

  const mailtoEl = document.getElementById('mailtoProBtn');
  if (mailtoEl) {
    mailtoEl.addEventListener('click', () => {
      const picked = APP_DATA.products.filter((p) => state.bundleIds.has(p.id)).map((p) => p.name).join(', ') || '미선택';
      const subj = encodeURIComponent('[Picknote Pro] 1:1 가전 도면 설계 리포트 신청');
      const body = encodeURIComponent(
        `입주 형태(자가/전월세): ${state.housing === 'owner' ? '자가' : '전월세'}\n검토 모델: ${picked}\n설치 공간 실측(가로x깊이x높이 mm): \n수전·배수 거리: \n`
      );
      mailtoEl.href = `mailto:picknote.channel@gmail.com?subject=${subj}&body=${body}`;
    });
  }
}

async function init() {
  const res = await fetch('data.json');
  APP_DATA = await res.json();
  applyUrlParams();
  document.getElementById('disclosureTop').textContent = APP_DATA.meta.disclosure;
  document.getElementById('footerBrand').textContent = APP_DATA.meta.brand;
  document.getElementById('footerDate').textContent = APP_DATA.meta.updatedAt;
  document.getElementById('footerHonesty').textContent = APP_DATA.meta.honestyNote;
  document.getElementById('footerDisclosure').textContent = APP_DATA.meta.disclosure;

  wireEvents();
  renderFitCards();
  renderScaleComparator();
  renderPlanner();
}

init().catch((err) => {
  console.error(err);
  showToast('데이터를 불러오는 중 오류가 발생했습니다.');
});
