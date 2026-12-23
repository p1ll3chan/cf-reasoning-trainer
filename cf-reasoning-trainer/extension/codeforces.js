// Runs on Codeforces problem pages only. It never clicks, fetches or opens anything: it reads the page
// the student already loaded, and only when the tab came from the workspace (#cpteam, D66) or the
// student presses the Send button.
(() => {
  const found = globalThis.cpteamExtract(document);
  if (!found.ok && found.reason === "no-statement") return; // Cloudflare check or another page: do nothing.

  const box = document.createElement("div");
  box.setAttribute("role", "status");
  box.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:320px;padding:12px 14px;background:#FFFFFF;color:#111111;"
    + "border:3px solid #111111;box-shadow:4px 4px 0 #111111;font:600 14px/1.4 system-ui,sans-serif";
  const text = document.createElement("p"); text.style.margin = "0 0 8px";
  const button = document.createElement("button"); button.type = "button";
  button.textContent = "Send to myicpcteam";
  button.style.cssText = "min-height:44px;padding:0 14px;background:#EC4899;color:#111111;border:3px solid #111111;font:800 13px system-ui,sans-serif;text-transform:uppercase;cursor:pointer";
  box.append(text, button);
  const say = (message, showButton) => { text.textContent = message; button.style.display = showButton ? "" : "none"; };
  document.body.append(box);

  if (!found.ok) { say("This statement is too large to send. Copy the samples by hand.", false); return; }
  const url = location.origin + location.pathname;
  const send = () => {
    say("Sending to your workspace…", false);
    chrome.runtime.sendMessage({ type: "cpteam:capture", url, html: found.html }, reply => {
      if (chrome.runtime.lastError || !reply) { say("The extension couldn't send it. Reload this page and try again.", true); return; }
      if (reply.ok) { say("Sent. The statement is in your workspace now.", false); return; }
      if (!reply.delivered) { say("Open this problem in myicpcteam first, then send it again.", true); return; }
      say(reply.message || "Your workspace couldn't save it. Try again.", true);
    });
  };
  button.addEventListener("click", send);
  if (location.hash === "#cpteam") send(); else say("Read this problem in your myicpcteam workspace.", true);
})();
