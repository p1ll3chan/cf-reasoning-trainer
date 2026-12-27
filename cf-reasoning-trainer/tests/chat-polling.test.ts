import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

// React Query only polls when it thinks it runs in a browser, which it decides at import.
Object.assign(globalThis, { window: globalThis });

test("polling stops while the tab is hidden and resumes when it is shown", async () => {
  const { focusManager, QueryObserver } = await import("@tanstack/react-query");
  const { queryClient } = await import("../client/src/lib/queryClient");
  let calls = 0;
  const wait = () => new Promise(resolve => setTimeout(resolve, 120));
  const stop = new QueryObserver(queryClient, { queryKey: ["poll"], refetchInterval: 20, queryFn: async () => ++calls }).subscribe(() => {});
  try {
    await wait(); assert.ok(calls > 1, "polls while visible");
    focusManager.setFocused(false); await wait(); const hidden = calls;
    await wait(); assert.equal(calls, hidden, "no requests while hidden");
    focusManager.setFocused(true); await wait(); assert.ok(calls > hidden, "resumes when shown");
  } finally { stop(); focusManager.setFocused(undefined); queryClient.clear(); }
});

test("no page opts out of pausing its polling", async () => {
  const root = path.resolve(import.meta.dirname, "../client/src");
  for (const file of await readdir(root, { recursive: true })) if (/\.tsx?$/.test(file)) assert.doesNotMatch(await readFile(path.join(root, file), "utf8"), /refetchIntervalInBackground/, file);
});
