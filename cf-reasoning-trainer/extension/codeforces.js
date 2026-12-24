// Runs on Codeforces problem pages only. It never clicks, fetches or opens anything: it reads the page
// the student already loaded, and only when the tab came from the workspace (#cpteam, D66) or the
// student presses the Send button. On a workspace tab it says what it is doing from the first moment,
// and waits up to a minute for the statement (a Cloudflare check the student completes, a slow page).
(() => {
  const fromWorkspace = location.hash === "#cpteam";
  let box = null, text = null, button = null;
  const show = () => {
    if (box) return;
    box = document.createElement("div");
    box.setAttribute("role", "status");
    box.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:320px;padding:12px 14px;background:#FFFFFF;color:#111111;"
      + "border:3px solid #111111;box-shadow:4px 4px 0 #111111;font:600 14px/1.4 system-ui,sans-serif";
    const title = document.createElement("p"); title.style.cssText = "margin:0 0 4px;font:800 12px system-ui,sans-serif;text-transform:uppercase";
    title.textContent = "myicpcteam helper";
    text = document.createElement("p"); text.style.margin = "0 0 8px";
    button = document.createElement("button"); button.type = "button";
    button.textContent = "Send to myicpcteam";
    button.style.cssText = "min-height:44px;padding:0 14px;background:#EC4899;color:#111111;border:3px solid #111111;font:800 13px system-ui,sans-serif;text-transform:uppercase;cursor:pointer";
    box.append(title, text, button);
    (document.body || document.documentElement).append(box);
  };
  const say = (message, showButton) => { show(); text.textContent = message; button.style.display = showButton ? "" : "none"; };

  let found = null;
  const send = () => {
    say("Sending to your workspace…", false);
    chrome.runtime.sendMessage({ type: "cpteam:capture", url: location.origin + location.pathname, html: found.html }, reply => {
      if (chrome.runtime.lastError || !reply) { say("The helper couldn't send it. Reload this page and try again.", true); return; }
      if (reply.ok) { say("Sent. The statement is in your workspace now.", false); return; }
      if (!reply.delivered) { say("Open this problem in myicpcteam first, then press Send.", true); return; }
      say(reply.message || "Your workspace couldn't save it. Press Send to try again.", true);
    });
  };
  const ready = result => {
    found = result;
    if (!found.ok) { say("This statement is too large to send. Copy the samples by hand.", false); return; }
    show(); button.onclick = send;
    if (fromWorkspace) send(); else say("Read this problem in your myicpcteam workspace.", true);
  };

  const first = globalThis.cpteamExtract(document);
  if (first.ok || first.reason === "too-large") { ready(first); return; }
  if (!fromWorkspace) return; // another Codeforces page: stay out of the way
  say("Waiting for the problem statement on this page. If Codeforces shows a check, complete it.", false);
  const observer = new MutationObserver(() => {
    const now = globalThis.cpteamExtract(document);
    if (now.ok || now.reason === "too-large") { observer.disconnect(); clearTimeout(timer); ready(now); }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  const timer = setTimeout(() => {
    observer.disconnect();
    say("No problem statement was found on this page. Make sure it shows the problem, then reload it.", false);
  }, 60_000);
})();
