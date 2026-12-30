import { test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { runInContext } from "node:vm";
import { script, createContext } from "./support.js";

const tick = () => new Promise((r) => setTimeout(r, 0));

function mobileWorker({
  settings = {
    aiApiKey: "",
    supadataApiKey: "",
    translationProvider: "auto",
    translationStyle: "quote",
    storageMode: "auto",
  },
  userAgent = "Mozilla/5.0 (Linux; Android 17; Pixel 10 Pro Fold)",
  hasConnectNative = false,
  hasSidePanel = false,
  rejectOpen = false,
  fetchReply = async () => ({
    ok: true,
    status: 200,
    json: async () => [[["你好世界", "Hello world"], [123]]],
  }),
}: {
  settings?: Record<string, any>;
  userAgent?: string;
  hasConnectNative?: boolean;
  hasSidePanel?: boolean;
  rejectOpen?: boolean;
  fetchReply?: (url: string, init?: any) => Promise<any>;
} = {}) {
  const storage: Record<string, any> = { context_settings: settings };
  let onMessage: any, onClicked: any, onConnect: any;
  const opened: any[] = [];
  const tabMessages: any[] = [];
  const injected: any[] = [];
  const nativeCalls: any[] = [];
  const chrome: any = {
    storage: {
      local: {
        setAccessLevel: async () => {},
        get: async (key: string) => ({ [key]: storage[key] }),
        set: async (data: Record<string, any>) => Object.assign(storage, data),
      },
    },
    runtime: {
      getURL: (p: string) => "chrome-extension://test/" + p,
      onMessage: { addListener: (fn: any) => (onMessage = fn) },
      onConnect: { addListener: (fn: any) => (onConnect = fn) },
      openOptionsPage: async () => {
        if (rejectOpen) throw new Error("options closed");
        opened.push("options");
      },
      ...(hasConnectNative
        ? {
            connectNative: () => ({
              onMessage: { addListener() {} },
              onDisconnect: { addListener() {} },
              postMessage: (m: any) => nativeCalls.push(m),
            }),
          }
        : {}),
    },
    tabs: {
      query: async () => [{ id: 1 }],
      get: async () => ({ id: 1, url: "https://hft.md/learn/bayes/" }),
      create: async (p: any) => {
        if (rejectOpen) throw new Error("tab denied");
        opened.push(p);
      },
      sendMessage: async (...args: any[]) => {
        tabMessages.push(args);
        return { ok: true };
      },
    },
    scripting: {
      executeScript: async (p: any) => injected.push(p),
    },
    action: {
      onClicked: { addListener: (fn: any) => (onClicked = fn) },
    },
    ...(hasSidePanel
      ? {
          sidePanel: {
            setPanelBehavior() {},
            open: async (p: any) => opened.push(p),
          },
        }
      : {}),
  };
  const sandbox: any = {
    console,
    URL,
    URLSearchParams,
    AbortSignal,
    crypto: { randomUUID },
    navigator: { userAgent },
    setTimeout: (fn: () => void) => {
      queueMicrotask(fn);
      return 1;
    },
    clearTimeout() {},
    setInterval() {},
    fetch: fetchReply,
    chrome,
  };
  const ctx = createContext(sandbox);
  sandbox.importScripts = (...names: string[]) => {
    for (const name of names)
      runInContext(script(name.replace(/\.js$/, "")), ctx);
  };
  runInContext(script("worker"), ctx);
  return {
    storage,
    opened,
    tabMessages,
    injected,
    nativeCalls,
    request: (m: any, sender: any = {}) =>
      new Promise<any>((resolve) => onMessage(m, sender, resolve)),
    send: (m: any, sender: any = {}) => onMessage(m, sender, () => {}),
    click: (tab: any) => onClicked(tab),
    connect: (port: any) => onConnect(port),
  };
}

test("mobile worker runs full local store, Google free page/lookup translation and action toggle", async () => {
  const f = mobileWorker();
  await tick();

  // pageConfig & saveStyle
  const cfg = await f.request({ lc: "pageConfig" });
  expect(cfg.result).toEqual({
    translationStyle: "quote",
    translationProvider: "auto",
    hasAiKey: false,
    hasSideOrb: false,
  });
  await f.request({ lc: "saveStyle", style: "blur" });
  expect((await f.request({ lc: "pageConfig" })).result.translationStyle).toBe(
    "blur",
  );

  // translatePage using free Google Translate when no API key is configured
  const tr = await f.request({
    lc: "translatePage",
    title: "HFT",
    segments: [{ id: "b0", text: "Hello world" }],
  });
  expect(tr.ok).toBe(true);
  expect(tr.result.provider).toBe("google");
  expect(tr.result.segments).toEqual([{ id: "b0", text: "你好世界" }]);

  // Mobile action click toggles bilingual directly without sidePanel
  f.click({ id: 9, url: "https://hft.md/learn/bayes/" });
  await tick();
  expect(
    f.tabMessages.some((m) => m[0] === 9 && m[1]?.lc === "toggleBilingual"),
  ).toBe(true);

  // Open menu targets without sidePanel (including rejected promises)
  f.send({ lc: "open", target: "options" });
  f.send({ lc: "open", target: "library" });
  f.send({ lc: "open" }, { tab: { id: 1 } });
  await tick();
  expect(f.opened).toContain("options");
  expect(
    f.opened.filter((x) => x?.url === "chrome-extension://test/library.html"),
  ).toHaveLength(2);
  const fErr = mobileWorker({
    userAgent: "",
    hasConnectNative: true,
    rejectOpen: true,
    settings: { storageMode: "auto" },
  });
  void fErr.request({ lc: "rpc", command: "stats" });
  fErr.send({ lc: "open", target: "options" });
  fErr.send({ lc: "open", target: "library" });
  await tick();

  // Local store RPC + lookup job via Google Translate + lc-view change notification
  const events: any[] = [];
  f.connect({
    name: "lc-view",
    postMessage: (m: any) => events.push(m),
    onDisconnect: { addListener() {} },
  });
  const res = await f.request({
    lc: "rpc",
    command: "resources.upsert",
    params: { url: "https://hft.md/learn/bayes/", title: "Bayes" },
  });
  const anchor = await f.request({
    lc: "rpc",
    command: "anchors.upsert",
    params: { resourceId: res.result.id, quote: "Hello world" },
  });
  const job = await f.request({
    lc: "rpc",
    command: "jobs.submit",
    params: {
      type: "lookup",
      resourceId: res.result.id,
      anchorId: anchor.result.id,
      text: "Hello world",
    },
  });
  for (let i = 0; i < 20; i++) {
    await tick();
    const got = await f.request({
      lc: "rpc",
      command: "jobs.get",
      params: { id: job.result.id },
    });
    if (got.result.status === "done") {
      expect(got.result.result).toBe("你好世界");
      break;
    }
  }
  expect(events.some((e) => e.event === "changed")).toBe(true);
});

test("storageMode routing switches cleanly between Android auto, explicit local, and desktop native", async () => {
  // Android auto with connectNative present still picks local store
  const android = mobileWorker({ hasConnectNative: true });
  await tick();
  expect((await android.request({ lc: "rpc", command: "stats" })).ok).toBe(true);
  expect(android.nativeCalls).toHaveLength(0);

  // Explicit local on desktop UA uses local store
  const desktopLocal = mobileWorker({
    hasConnectNative: true,
    userAgent: "Mozilla/5.0 (Macintosh)",
    settings: { storageMode: "local" },
  });
  await tick();
  expect((await desktopLocal.request({ lc: "rpc", command: "stats" })).ok).toBe(true);
  expect(desktopLocal.nativeCalls).toHaveLength(0);

  // Explicit native and auto on desktop UA route to native port
  for (const mode of ["native", "auto"] as const) {
    const native = mobileWorker({
      hasConnectNative: true,
      hasSidePanel: true,
      userAgent: "Mozilla/5.0 (Macintosh)",
      settings: { storageMode: mode },
    });
    native.connect({
      name: "lc-view",
      postMessage() {},
      onDisconnect: { addListener() {} },
    });
    void native.request({ lc: "rpc", command: "stats" });
    await tick();
    await tick();
    expect(native.nativeCalls.length).toBeGreaterThan(0);
  }
});

test("providers support Gemini Flash, DeepSeek web batch, Google error cases, and empty title", async () => {
  // Gemini web batch
  const calls: any[] = [];
  const gem = mobileWorker({
    settings: { aiApiKey: "gem-key", translationProvider: "gemini" },
    fetchReply: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  segments: [{ id: "b0", text: "条件概率" }],
                }),
              },
            },
          ],
        }),
      };
    },
  });
  const gemRes = await gem.request({
    lc: "translatePage",
    segments: [{ id: "b0", text: "Conditional probability" }],
  });
  expect(gemRes.result).toEqual({
    success: true,
    provider: "gemini",
    segments: [{ id: "b0", text: "条件概率" }],
  });
  expect(calls[0].url).toContain("generativelanguage.googleapis.com");
  expect(calls[0].body.thinking).toBeUndefined();

  // DeepSeek web batch + missing key error for Gemini
  const ds = mobileWorker({
    settings: { aiApiKey: "ds-key", translationProvider: "deepseek" },
    fetchReply: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                segments: [{ id: "b0", text: "贝叶斯" }],
              }),
            },
          },
        ],
      }),
    }),
  });
  expect(
    (
      await ds.request({
        lc: "translatePage",
        title: "Bayes",
        segments: [{ id: "b0", text: "Bayes" }],
      })
    ).result.provider,
  ).toBe("deepseek");

  // Invalid web batch + missing Gemini key + malformed Google Translate payload
  const bad = mobileWorker({
    settings: { aiApiKey: "", translationProvider: "gemini" },
    fetchReply: async () => ({
      ok: true,
      status: 200,
      json: async () => [[["", null], [123]]],
    }),
  });
  expect(
    (await bad.request({ lc: "translatePage", segments: [] })).result.success,
  ).toBe(false);
  expect(
    (
      await bad.request({
        lc: "translatePage",
        segments: [{ id: "b0", text: "Test" }],
      })
    ).result.error,
  ).toContain("Gemini API Key");

  const badGoogle = mobileWorker({
    settings: { aiApiKey: "", translationProvider: "google" },
    fetchReply: async () => ({ ok: true, status: 200, json: async () => ({}) }),
  });
  expect(
    (
      await badGoogle.request({
        lc: "translatePage",
        segments: [{ id: "b0", text: "Test" }],
      })
    ).result.error,
  ).toContain("谷歌翻译未返回有效文本");
});

test("pairing preserves Gemini key ownership and sends subtitles only to the chosen service", async () => {
  const calls: { url: string; auth: string; body: any }[] = [];
  const f = mobileWorker({
    settings: { aiApiKey: "synthetic-gemini", translationProvider: "gemini" },
    fetchReply: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, auth: init.headers.Authorization, body });
      if (url.endsWith("/v1/auth/pair"))
        return { ok: true, json: async () => ({ token: "synthetic-brain" }) };
      const source = body.segments ?? JSON.parse(body.messages[1].content).segments;
      const output = { segments: [{ id: source[0].id, text: "译文" }] };
      return {
        ok: true,
        json: async () => body.segments ? output : {
          choices: [{ message: { content: JSON.stringify(output) } }],
        },
      };
    },
  });
  await tick();
  const rpc = async (command: string, params: any) => {
    const response = await f.request({ lc: "rpc", command, params });
    expect(response.ok).toBe(true);
    return response.result;
  };
  const resource = await rpc("resources.upsert", {
    url: "https://example.com/transcript",
    title: "Reading",
  });
  const resourceId = resource.id;
  async function translate(quote: string) {
    const anchor = await rpc("anchors.upsert", { resourceId, quote, start: 0 });
    const job = await rpc("jobs.submit", { type: "translate", resourceId, anchorIds: [anchor.id] });
    await tick();
    return rpc("jobs.get", { id: job.id });
  }
  expect((await translate("before")).status).toBe("done");
  const paired = await f.request({
    lc: "pairSideOrb", url: "https://brain.example", pairCode: "synthetic-code",
  });
  expect(paired.ok).toBe(true);
  await f.request({ lc: "saveStyle", style: "blur" });
  expect(calls).toHaveLength(2);
  expect(f.storage.context_settings).toMatchObject({
    aiApiKey: "synthetic-gemini", aiKeyProvider: "gemini", translationProvider: "sideorb",
  });
  expect(JSON.stringify(await f.request({ lc: "pageConfig" }))).not.toContain("synthetic-");
  expect((await translate("paired")).status).toBe("done");
  expect(calls[2]!.body).toMatchObject({ mode: "page", segments: [{ text: "paired" }] });
  f.storage.context_settings.translationProvider = "deepseek";
  expect((await translate("mismatch")).error).toContain("不匹配");
  f.storage.context_settings.translationProvider = "auto";
  expect((await translate("back")).status).toBe("done");
  expect(calls.map(({ url, auth }) => [new URL(url).hostname, auth])).toEqual([
    ["generativelanguage.googleapis.com", "Bearer synthetic-gemini"],
    ["brain.example", undefined],
    ["brain.example", "Bearer synthetic-brain"],
    ["generativelanguage.googleapis.com", "Bearer synthetic-gemini"],
  ]);
  expect(JSON.stringify(calls.slice(1, 3))).not.toContain("synthetic-gemini");
});

test("SideOrb local brain pairing, batch translation, lookup, and askSideOrb work end-to-end", async () => {
  // Pair success + default label fallback + URL allowlist normalization
  let pairReply: any = { token: "sorb_tok_1", runtime: { label: "Termux Agy 本机大脑" } };
  let translateReply: any = {
    ok: true,
    segments: [{ id: "b0", text: "条件概率" }],
  };
  let lookupReply: any = { ok: true, text: "先验基准率" };
  let askReply: any = { ok: true, item: { id: "itm_1", body: "贝叶斯定理用于更新后验概率。" } };
  const fetchUrls: string[] = [];
  const f = mobileWorker({
    fetchReply: async (url, init) => {
      fetchUrls.push(url);
      if (url.endsWith("/v1/auth/pair"))
        return { ok: true, status: 200, json: async () => pairReply };
      if (url.endsWith("/v1/translate")) {
        const body = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          json: async () => (body.mode === "lookup" ? lookupReply : translateReply),
        };
      }
      if (url.endsWith("/v1/inputs"))
        return { ok: true, status: 200, json: async () => askReply };
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  await tick();

  // Pair errors: empty code & missing token
  expect((await f.request({ lc: "pairSideOrb", url: "http://127.0.0.1:8787", pairCode: "" })).ok).toBe(false);
  pairReply = { token: "" };
  expect((await f.request({ lc: "pairSideOrb", url: "http://evil.example.com", pairCode: "CODE" })).ok).toBe(false);
  expect(fetchUrls.at(-1)).toBe("http://127.0.0.1:8787/v1/auth/pair");

  // Pair success with fallback label + https & localhost URLs
  pairReply = { token: "sorb_tok_fallback" };
  const p1 = await f.request({ lc: "pairSideOrb", url: "http://localhost:8787/", pairCode: "SIDEORB-LOCAL" });
  expect(p1.result.label).toBe("SideOrb 大脑");
  expect(p1.result.url).toBe("http://localhost:8787");

  pairReply = { token: "sorb_tok_1", runtime: { label: "Termux Agy 本机大脑" } };
  const p2 = await f.request({ lc: "pairSideOrb", url: "https://brain.example.com/v1", pairCode: "SIDEORB-LOCAL" });
  expect(p2.result.label).toBe("Termux Agy 本机大脑");
  expect(p2.result.url).toBe("https://brain.example.com");
  expect((await f.request({ lc: "pageConfig" })).result.hasSideOrb).toBe(true);

  // Invalid URL fallback check via settings
  pairReply = { token: "sorb_tok_2", runtime: { label: "Termux Agy" } };
  const p3 = await f.request({ lc: "pairSideOrb", url: "not-a-url", pairCode: "SIDEORB-LOCAL" });
  expect(p3.result.url).toBe("http://127.0.0.1:8787");

  // Page translate via SideOrb (explicit + auto)
  const tr1 = await f.request({
    lc: "translatePage",
    title: "Bayes",
    segments: [{ id: "b0", text: "Conditional probability" }],
  });
  expect(tr1.result).toEqual({
    success: true,
    provider: "sideorb",
    segments: [{ id: "b0", text: "条件概率" }],
  });

  // Switch to auto with sideorbToken still picks SideOrb on cache miss
  f.storage.context_settings.translationProvider = "auto";
  const tr2 = await f.request({
    lc: "translatePage",
    title: "Bayes",
    segments: [{ id: "b0", text: "Bayes theorem" }],
  });
  expect(tr2.result.provider).toBe("sideorb");

  // Invalid SideOrb translate payload
  translateReply = { ok: true };
  expect(
    (await f.request({ lc: "translatePage", segments: [{ id: "b0", text: "X" }] })).result.error,
  ).toContain("SideOrb 大脑未返回有效译文");

  // SideOrb lookup via jobs.submit (with and without anchor.context)
  const res = await f.request({
    lc: "rpc",
    command: "resources.upsert",
    params: { url: "https://hft.md/learn/bayes/", title: "Bayes" },
  });
  const anc = await f.request({
    lc: "rpc",
    command: "anchors.upsert",
    params: { resourceId: res.result.id, quote: "base rate" },
  });
  f.storage.marginway_local_db.objects[anc.result.id].context = "";
  const job = await f.request({
    lc: "rpc",
    command: "jobs.submit",
    params: { type: "lookup", resourceId: res.result.id, anchorId: anc.result.id, text: "base rate" },
  });
  for (let i = 0; i < 20; i++) {
    await tick();
    const got = await f.request({ lc: "rpc", command: "jobs.get", params: { id: job.result.id } });
    if (got.result.status === "done") {
      expect(got.result.result).toBe("先验基准率");
      break;
    }
  }

  // Empty SideOrb lookup text error
  lookupReply = { ok: true, text: "   " };
  const job2 = await f.request({
    lc: "rpc",
    command: "jobs.submit",
    params: { type: "lookup", resourceId: res.result.id, anchorId: anc.result.id, text: "prior" },
  });
  for (let i = 0; i < 20; i++) {
    await tick();
    const got = await f.request({ lc: "rpc", command: "jobs.get", params: { id: job2.result.id } });
    if (got.result.status === "error") {
      expect(got.result.error).toContain("SideOrb 大脑未返回有效释义");
      break;
    }
  }

  // askSideOrb with body, summary fallback, minimal fields, and empty answer error
  const ask1 = await f.request({
    lc: "askSideOrb",
    question: "解释贝叶斯",
    selected: "Bayes",
    context: "Conditional probability",
    title: "Bayes",
    url: "https://hft.md/learn/bayes/",
  });
  expect(ask1.result).toEqual({ answer: "贝叶斯定理用于更新后验概率。", itemId: "itm_1" });

  askReply = { ok: true, item: { summary: "简明回答" } };
  const ask2 = await f.request({ lc: "askSideOrb" });
  expect(ask2.result).toEqual({ answer: "简明回答", itemId: "" });

  askReply = { ok: true, item: {} };
  expect((await f.request({ lc: "askSideOrb", question: "q" })).error).toContain("SideOrb 大脑未返回回答内容");

  // Missing SideOrb token errors for translate & ask
  const unauth = mobileWorker({ settings: { translationProvider: "sideorb", sideorbToken: "" } });
  expect(
    (await unauth.request({ lc: "translatePage", segments: [{ id: "b0", text: "Hello" }] })).result.error,
  ).toContain("在语境设置中配对 SideOrb 大脑");
  expect((await unauth.request({ lc: "askSideOrb", question: "q" })).error).toContain("在语境设置中配对 SideOrb 大脑");
});

test("persistent page cache, offline capture/export, shelf open, and offline-mirror canonical RPC", async () => {
  let providerHits = 0;
  let capturePayload: any = { snapshot: { id: "abc123", offlineUrl: "/offline/abc123/learn/bayes/", assetCount: 6 } };
  let exportPayload: any = { filename: "bayes.md", writtenToShared: true, downloadPath: "/offline/exports/bayes.md", markdown: "# Bayes" };
  const f = mobileWorker({
    settings: { translationProvider: "sideorb", sideorbToken: "sorb_tok", sideorbUrl: "http://127.0.0.1:8787" },
    fetchReply: async (url, init) => {
      if (url.endsWith("/v1/translate")) {
        providerHits++;
        const body = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            segments: body.segments.map((s: any) => ({ id: s.id, text: s.text === "DROP" ? "" : `译:${s.text}` })),
          }),
        };
      }
      if (url.endsWith("/v1/offline/capture"))
        return { ok: true, status: 200, json: async () => capturePayload };
      if (url.endsWith("/v1/offline/export-studydeck"))
        return { ok: true, status: 200, json: async () => exportPayload };
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  await tick();

  // Persistent cache hit + pruning above 600 entries + missing segment fallback
  const bigCache: Record<string, string> = {};
  for (let i = 0; i < 602; i++) bigCache[`k${i}`] = `v${i}`;
  f.storage.marginway_page_cache = bigCache;
  const first = await f.request({
    lc: "translatePage",
    title: "Bayes",
    segments: [
      { id: "b0", text: "Hello Bayes" },
      { id: "b1", text: "DROP" },
    ],
  });
  expect(first.result.provider).toBe("sideorb");
  expect(first.result.segments[0].text).toBe("译:Hello Bayes");
  expect(first.result.segments[1].text).toBe("");
  expect(providerHits).toBe(1);
  expect(Object.keys(f.storage.marginway_page_cache).length).toBe(600);

  // Second request hits persistent cache -> 0 provider calls
  const cached = await f.request({
    lc: "translatePage",
    segments: [{ id: "b0", text: "Hello Bayes" }],
  });
  expect(cached.result.provider).toBe("cache");
  expect(providerHits).toBe(1);

  // Empty/non-array segments fall through to handleTranslateWebBatch validation error
  expect((await f.request({ lc: "translatePage", segments: null })).result.success).toBe(false);

  // captureOffline & exportStudyDeck success + error branches
  const cap = await f.request({ lc: "captureOffline", url: "https://hft.md/learn/bayes/", title: "Bayes" });
  expect(cap.result.offlineFullUrl).toBe("http://127.0.0.1:8787/offline/abc123/learn/bayes/");
  capturePayload = {};
  expect((await f.request({ lc: "captureOffline" })).error).toContain("离线快照");

  const exp = await f.request({
    lc: "exportStudyDeck",
    url: "https://hft.md/learn/bayes/",
    title: "Bayes",
    blocks: [{ tag: "P", original: "Hello", translated: "你好" }],
  });
  expect(exp.result.writtenToShared).toBe(true);
  exportPayload = { filename: "x.md", downloadPath: "/offline/exports/x.md" };
  expect((await f.request({ lc: "exportStudyDeck" })).result.markdown).toBe("");
  exportPayload = {};
  expect((await f.request({ lc: "exportStudyDeck" })).error).toContain("导出双语文档失败");

  // Open offlineShelf (both success and rejected tabs.create)
  f.send({ lc: "open", target: "offlineShelf" });
  await tick();
  expect(f.opened.some((x) => x?.url === "http://127.0.0.1:8787/offline/")).toBe(true);

  const fRej = mobileWorker({ rejectOpen: true });
  fRej.send({ lc: "open", target: "offlineShelf" });
  await tick();

  // Offline mirror tab canonicalUrl RPC unification
  const fMirror = mobileWorker({
    settings: { storageMode: "local" },
  });
  fMirror.storage.context_settings = { storageMode: "local" };
  // Override tabs.get to simulate offline mirror URL
  const origReq = fMirror.request;
  // Create a custom mirror fixture with tabs.get returning /offline/...
  const mirrorStorage: Record<string, any> = { context_settings: { storageMode: "local" } };
  let mirrorOnMsg: any;
  const mirrorSandbox: any = {
    console,
    URL,
    URLSearchParams,
    AbortSignal,
    crypto: { randomUUID },
    navigator: { userAgent: "Android" },
    setTimeout: (fn: () => void) => {
      queueMicrotask(fn);
      return 1;
    },
    clearTimeout() {},
    setInterval() {},
    chrome: {
      storage: {
        local: {
          setAccessLevel: async () => {},
          get: async (k: string) => ({ [k]: mirrorStorage[k] }),
          set: async (d: any) => Object.assign(mirrorStorage, d),
        },
      },
      runtime: {
        getURL: (p: string) => "chrome-extension://test/" + p,
        onMessage: { addListener: (fn: any) => (mirrorOnMsg = fn) },
        onConnect: { addListener() {} },
      },
      tabs: {
        query: async () => [],
        get: async () => ({ id: 5, url: "http://127.0.0.1:8787/offline/abc123/learn/bayes/" }),
      },
      action: { onClicked: { addListener() {} } },
    },
  };
  const mctx = createContext(mirrorSandbox);
  mirrorSandbox.importScripts = (...names: string[]) => {
    for (const n of names) runInContext(script(n.replace(/\.js$/, "")), mctx);
  };
  runInContext(script("worker"), mctx);
  const mirrorReply = await new Promise<any>((resolve) =>
    mirrorOnMsg(
      {
        lc: "rpc",
        command: "resources.upsert",
        params: {
          url: "https://hft.md/learn/bayes/",
          canonicalUrl: "https://hft.md/learn/bayes/",
          title: "Bayes",
        },
      },
      { tab: { id: 5 }, url: "http://127.0.0.1:8787/offline/abc123/learn/bayes/", frameId: 0 },
      resolve,
    ),
  );
  expect(mirrorReply.ok).toBe(true);
  expect(mirrorReply.result.url).toBe("https://hft.md/learn/bayes/");

  // Also cover translatePage when chrome.storage is absent
  delete mirrorSandbox.chrome.storage;
  mirrorSandbox.handleTranslateWebBatch = async () => ({
    success: true,
    provider: "google",
    segments: [{ id: "b0", text: "你好" }],
  });
  const noStorageReply = await new Promise<any>((resolve) =>
    mirrorOnMsg({ lc: "translatePage", segments: [{ id: "b0", text: "Hi" }] }, {}, resolve),
  );
  expect(noStorageReply.result.segments[0].text).toBe("你好");
  void origReq;
});
