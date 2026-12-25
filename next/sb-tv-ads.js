/* L39 + L42 (24 Dec 2026): on a TV an ad network lays a big card over the film ("Confirm you're not a robot", a code to scan;
   measured in the LG simulator: a frame without an address, over the whole picture, z-index at the top, put there by a script
   from an ever-changing host; closing it proves nothing, the film plays on behind it). The PC and the phone never get it. It is
   an advert, so it is taken away - only frames WITHOUT an address, over most of the player, and never one that holds a video.
   Runs in the player's frames on an LG TV (src/web/tv-reach-scripts.js). */
(function () {
  if (window.top === window || window.__sbTvAds) return;
  window.__sbTvAds = 1;
  function isAdLayer(f, w, h) {
    var src = f.getAttribute("src") || "";
    if (src && !/^(about:|javascript:|data:|blob:)/i.test(src)) return false;
    var r = f.getBoundingClientRect();
    if (!(r.width * r.height > w * h * 0.25)) return false;
    var at = window.getComputedStyle(f);
    if (!/^(fixed|absolute)$/.test(at.position) || at.display === "none") return false;
    try {
      if (f.contentDocument && f.contentDocument.querySelector("video")) return false;
    } catch (e) {}
    return true;
  }
  function sweep() {
    var all = document.getElementsByTagName("iframe");
    for (var i = all.length - 1; i >= 0; i--) {
      try {
        if (isAdLayer(all[i], window.innerWidth, window.innerHeight)) {
          window.__sbTvAdsGone = (window.__sbTvAdsGone || 0) + 1;
          all[i].parentNode.removeChild(all[i]);
        }
      } catch (e) {}
    }
  }
  setInterval(sweep, 700);
})();
