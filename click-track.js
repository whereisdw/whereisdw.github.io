/* 사기 전 노트 경량 익명 합계 계측 (외부 분석 서비스 0 · 쿠키 0 · 개인정보 0 · 브라우저 저장소 0) */
(function () {
  function getEndpoint() {
    var cfg = window.PICKNOTE_TRACK || {};
    var url = typeof cfg.beaconUrl === "string" ? cfg.beaconUrl.trim() : "";
    return url.indexOf("https://") === 0 ? url : "";
  }

  var SLUG_RE = /^[a-z0-9-]{1,60}$/;
  var TOKEN_RE = /^[A-Za-z0-9_-]{0,60}$/;
  var SOURCE_RE = /^[A-Za-z0-9_-]{0,40}$/;

  function cleanSlug(val) {
    var s = String(val || "").trim().toLowerCase().slice(0, 60);
    return SLUG_RE.test(s) ? s : "";
  }

  function cleanToken(val) {
    var s = String(val || "").trim().slice(0, 60);
    return TOKEN_RE.test(s) ? s : "";
  }

  function cleanSource(val) {
    var s = String(val || "").trim().slice(0, 40);
    return SOURCE_RE.test(s) ? s : "";
  }

  var pathMatch = window.location.pathname.match(/\/(?:compare|product|category)\/([a-z0-9-]{1,60})(?:\/|$)/i);
  var pageSlug = cleanSlug(pathMatch ? pathMatch[1] : "");
  var qs = new URLSearchParams(window.location.search);
  var utmSource = cleanSource(qs.get("utm_source") || "direct") || "direct";

  function send(eventName, slug, prod, slot) {
    var endpoint = getEndpoint();
    if (!endpoint || !navigator.sendBeacon) return;
    var safeSlug = cleanSlug(slug);
    if (!safeSlug) return;
    var payload = JSON.stringify({
      e: eventName,
      slug: safeSlug,
      prod: cleanToken(prod),
      slot: cleanToken(slot),
      utm_source: utmSource
    });
    try {
      navigator.sendBeacon(endpoint, new Blob([payload], { type: "text/plain" }));
    } catch (_) {
      /* non-blocking: never delay navigation */
    }
  }

  if (pageSlug) {
    send("view", pageSlug, "", "");
  }

  document.addEventListener(
    "click",
    function (ev) {
      var target = ev.target;
      var anchor = target && target.closest ? target.closest("a[data-affiliate], a[data-hero-cta][data-aff-slug]") : null;
      if (anchor) {
        var slug = pageSlug || anchor.getAttribute("data-aff-slug") || "";
        var prod = anchor.getAttribute("data-aff-prod") || "";
        var slot = anchor.getAttribute("data-aff-slot") || "";
        send("aff_click", slug, prod, slot);
        return;
      }
      var sitBtn = target && target.closest ? target.closest("button[data-situation]") : null;
      if (sitBtn && (!sitBtn.closest || sitBtn.closest("#situationGrid"))) {
        var sitKey = cleanSlug(sitBtn.getAttribute("data-situation"));
        if (!sitKey) return;
        var sitSlug = sitBtn.getAttribute("data-aff-slug") || ("situation-" + sitKey);
        var sitProd = sitBtn.getAttribute("data-aff-prod") || "situation";
        var sitSlot = sitBtn.getAttribute("data-aff-slot") || "situation_grid";
        send("aff_click", sitSlug, sitProd, sitSlot);
      }
    },
    { passive: true }
  );
})();
