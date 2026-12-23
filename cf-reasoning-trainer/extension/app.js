// Runs on myicpcteam pages. It marks the page so the workspace knows the extension is installed, and
// hands a captured statement to the page, which checks it is the open problem and uploads it itself.
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  document.documentElement.setAttribute("data-cpteam-extension", VERSION);
  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type !== "cpteam:statement") return false;
    const id = Math.random().toString(36).slice(2);
    let timer;
    const done = result => { window.removeEventListener("message", listen); clearTimeout(timer); reply(result); };
    const listen = event => {
      if (event.source !== window || event.data?.id !== id) return;
      // The workspace showing this problem claims it at once, then reports the upload.
      if (event.data.type === "cpteam:statement-claim") { clearTimeout(timer); timer = setTimeout(() => done({ accepted: true, ok: false, message: "Your workspace took too long to save it. Try again." }), 30_000); }
      if (event.data.type === "cpteam:statement-result") done({ accepted: true, ok: !!event.data.ok, message: String(event.data.message || "") });
    };
    // No page here shows this problem: not delivered.
    timer = setTimeout(() => done({ accepted: false }), 1500);
    window.addEventListener("message", listen);
    window.postMessage({ type: "cpteam:statement", id, url: message.url, html: message.html, extensionVersion: VERSION }, location.origin);
    return true;
  });
})();
