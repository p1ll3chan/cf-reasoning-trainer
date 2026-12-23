// Relays one captured statement from a Codeforces tab to the open myicpcteam tabs. The workspace
// showing that problem uploads it with its own sign-in; this worker stores nothing and calls no server.
const APP_TABS = ["https://13-201-24-74.sslip.io/*", "http://127.0.0.1:5000/*"];

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "cpteam:capture" || !sender.tab) return false;
  (async () => {
    const tabs = await chrome.tabs.query({ url: APP_TABS });
    let answer = { delivered: false, ok: false, message: "" };
    for (const tab of tabs) {
      const result = await chrome.tabs.sendMessage(tab.id, { type: "cpteam:statement", url: message.url, html: message.html }).catch(() => null);
      if (!result?.accepted) continue;
      answer = { delivered: true, ok: !!result.ok, message: result.message || "" };
      if (result.ok) { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); }
      break;
    }
    reply(answer);
  })();
  return true; // reply is sent asynchronously
});
