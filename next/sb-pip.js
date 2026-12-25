/* StreamBERT N214 (22 Dec 2026). Android injects this into EVERY frame at document start (MainActivity, phones only).
   A video inside an app's web page cannot float by itself, so a server's own small-window button did nothing.
   Here that button asks the app instead, and the app shrinks into its own floating window (src/android/pip.js).
   No "enterpictureinpicture" event is sent: players answer it by covering the film with a "playing elsewhere" card. */
(function () {
  if (window.top === window || window.__sbPip) return;
  window.__sbPip = 1;
  function ask() {
    var used = navigator.userActivation;
    if (used && !used.isActive) return Promise.reject(new DOMException("A press is needed", "NotAllowedError"));
    try { window.top.postMessage({ __sbSmallWindow: 1 }, "*"); } catch (e) {}
    return Promise.resolve({ width: 320, height: 180, onresize: null, addEventListener: function () {}, removeEventListener: function () {} });
  }
  try {
    Object.defineProperty(HTMLVideoElement.prototype, "requestPictureInPicture", { configurable: true, writable: true, value: ask });
    Object.defineProperty(Document.prototype, "pictureInPictureEnabled", { configurable: true, get: function () { return true; } });
  } catch (e) {}
})();
