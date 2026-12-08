/* 사기 전 노트 경량 익명 클릭 계측 (외부 분석 서비스 0 · 쿠키 0 · 개인정보 0 · 브라우저 저장소 0) */
(function () {
  var cfg = window.PICKNOTE_TRACK || {};
  var endpoint = typeof cfg.beaconUrl === "string" ? cfg.beaconUrl.trim() : "";
  if (!endpoint) return;
  document.addEventListener(
    "click",
    function (ev) {
      var target = ev.target;
      var anchor = target && target.closest ? target.closest("a[data-aff-slug]") : null;
      if (!anchor || !navigator.sendBeacon) return;
      var qs = new URLSearchParams(window.location.search);
      var payload = JSON.stringify({
        e: "aff_click",
        slug: anchor.getAttribute("data-aff-slug") || "",
        prod: anchor.getAttribute("data-aff-prod") || "",
        slot: anchor.getAttribute("data-aff-slot") || "",
        utm_source: qs.get("utm_source") || "direct",
        utm_medium: qs.get("utm_medium") || "",
        utm_content: qs.get("utm_content") || "",
        ts: Math.floor(Date.now() / 1000)
      });
      try {
        navigator.sendBeacon(endpoint, new Blob([payload], { type: "text/plain" }));
      } catch (_) {
        /* non-blocking: never delay navigation */
      }
    },
    { passive: true }
  );
})();
