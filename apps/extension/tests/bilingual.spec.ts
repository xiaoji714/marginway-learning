import { test, expect, onTestFinished } from "vitest";
import { JSDOM } from "jsdom";
import { evaluate } from "./support.js";

const tick = () => new Promise((r) => setTimeout(r, 0));

function makeDom(
  html: string,
  {
    url = "https://hft.md/learn/bayes/",
    bg = "rgb(255, 255, 255)",
    withObserver = true,
    onMessage = async (_m: any): Promise<any> => ({
      ok: true,
      result: { success: true, segments: [] },
    }),
  } = {},
) {
  const dom = new JSDOM(html, { url, runScripts: "outside-only" });
  onTestFinished(() => dom.window.close());
  const w = dom.window as any;
  const origStyle = w.getComputedStyle.bind(w);
  w.getComputedStyle = (el: any) => ({
    ...origStyle(el),
    backgroundColor: bg,
  });
  const observed: Element[] = [];
  let observerCb: ((entries: any[]) => void) | null = null;
  if (withObserver) {
    w.IntersectionObserver = class {
      constructor(cb: (entries: any[]) => void) {
        observerCb = cb;
      }
      observe(el: Element) {
        observed.push(el);
      }
      unobserve() {}
      disconnect() {}
    };
  }
  const sent: any[] = [];
  let msgListener: any;
  w.chrome = {
    runtime: {
      getManifest: () => ({}),
      getURL: (p: string) => "chrome-extension://test/" + p,
      onMessage: { addListener: (fn: any) => (msgListener = fn) },
      sendMessage: async (m: any) => {
        sent.push(m);
        return onMessage(m);
      },
    },
  };
  return {
    w,
    sent,
    observed,
    triggerObserve: (els: Element[], isIntersecting = true) =>
      observerCb?.(els.map((target) => ({ target, isIntersecting }))),
    dispatchRuntime: (m: any) => {
      let res: any;
      msgListener?.(m, {}, (r: any) => (res = r));
      return res;
    },
  };
}

test("extractProtected and buildFragment preserve KaTeX math and inline code safely", () => {
  const { w } = makeDom(
    `<p>For events <span class="katex">A</span> and <code>B</code><!-- comment -->, compute <span class="katex">P(A|B)</span>.<span class="mw-bilingual-block">ignored</span></p>`,
  );
  evaluate(w, "bilingual");
  const p = w.document.querySelector("p")!;
  const { text, tokens } = w.LC_BILINGUAL.extractProtected(p);
  expect(text).toBe("For events [[MW0]] and [[MW1]], compute [[MW2]].");
  expect(tokens).toHaveLength(3);

  const frag = w.LC_BILINGUAL.buildFragment(
    w.document,
    "[[MW0]] 和 [[MW1]]，计算 [[MW2]] 与 [[MW9]]。",
    tokens,
  );
  const wrap = w.document.createElement("div");
  wrap.append(frag);
  expect(wrap.querySelectorAll(".katex")).toHaveLength(2);
  expect(wrap.querySelector("code")?.textContent).toBe("B");
  expect(wrap.textContent).toContain("[[MW9]]");
});

test("collectBlocks selects readable English blocks and skips nav, code, math and Chinese", () => {
  const { w } = makeDom(`
    <header><p>Site header links should never be translated here.</p></header>
    <nav><p>Navigation links should never be translated here.</p></nav>
    <main>
      <header><h1>Bayes Theorem</h1></header>
      <h2>Hi</h2>
      <p>这是一段已经完全是中文的段落，不需要再次翻译成中文。</p>
      <p>Trading is updating a belief under uncertainty, many times a second.</p>
      <blockquote><p>Nested paragraph inside blockquote should be picked instead of wrapper.</p></blockquote>
      <ul><li>Market makers quote bid and ask prices continuously across venues.</li></ul>
      <pre><code>const x = 1;</code></pre>
    </main>
  `);
  evaluate(w, "bilingual");
  const blocks = w.LC_BILINGUAL.collectBlocks(w.document.body);
  expect(blocks.map((b: HTMLElement) => b.tagName)).toEqual([
    "H1",
    "P",
    "P",
    "LI",
  ]);
});

test("bilingual controller translates lazily, caches, supports blur mode, dark theme, errors and menu", async () => {
  let failMode: "none" | "provider" | "error" | "throw" | "missing" = "none";
  const { w, sent, observed, triggerObserve } = makeDom(
    `<main>
      <h1>Conditional probability</h1>
      <p>Trading is updating a belief under uncertainty with <span class="katex">P(A|B)</span>.</p>
      <ul><li>Market makers quote bid and ask prices continuously across venues.</li></ul>
    </main>`,
    {
      bg: "rgb(18, 22, 24)",
      onMessage: async (m) => {
        if (m.lc === "pageConfig")
          return {
            ok: true,
            result: {
              translationStyle: "blur",
              translationProvider: "sideorb",
              hasSideOrb: true,
              hasAiKey: false,
            },
          };
        if (m.lc === "saveStyle") throw new Error("storage full");
        if (m.lc === "open") return { ok: true };
        if (m.lc === "translatePage") {
          if (failMode === "throw") throw new Error("network down");
          if (failMode === "provider")
            return { ok: true, result: { success: false, error: "quota" } };
          if (failMode === "error") return { ok: false, error: "worker err" };
          if (failMode === "missing")
            return { ok: true, result: { success: true, segments: [] } };
          return {
            ok: true,
            result: {
              success: true,
              segments: m.segments.map((s: any) => ({
                id: s.id,
                text: `译:${s.text}`,
              })),
            },
          };
        }
        return { ok: true };
      },
    },
  );
  const timers: (() => void)[] = [];
  w.setTimeout = (fn: () => void) => {
    timers.push(fn);
    return timers.length;
  };
  w.clearTimeout = () => {};
  evaluate(w, "bilingual");
  const ctrl = w.LC_BILINGUAL.init();
  ctrl.mount();
  ctrl.mount(); // idempotent while connected
  await tick();
  expect(w.document.documentElement.dataset.mwStyle).toBe("blur");

  // Toggle ON via FAB button
  const sr = w.document.getElementById("marginway-fab")!.shadowRoot!;
  const mainBtn = sr.querySelector(".main") as HTMLButtonElement;
  mainBtn.click();
  expect(ctrl.isActive()).toBe(true);
  expect(w.document.documentElement.dataset.mwDark).toBe("true");
  expect(observed).toHaveLength(3);

  // Non-intersecting entry is ignored
  triggerObserve([observed[0]!], false);
  expect(w.document.querySelectorAll(".mw-bilingual-block")).toHaveLength(0);

  // Intersect all 3 blocks (including duplicate entry to exercise inflight guard)
  triggerObserve([observed[0]!, ...observed], true);
  await tick();
  await tick();
  const rendered = w.document.querySelectorAll(".mw-bilingual-block");
  expect(rendered).toHaveLength(3);
  expect(rendered[1]!.querySelector(".katex")?.textContent).toBe("P(A|B)");
  expect(w.document.querySelector("li > .mw-bilingual-block")).toBeTruthy();

  // Blur reveal click toggle
  (rendered[0] as HTMLElement).click();
  expect(rendered[0]!.classList.contains("mw-revealed")).toBe(true);

  // Switch style via menu
  (sr.querySelector(".more") as HTMLButtonElement).click();
  const quoteBtn = sr.querySelector('[data-style="quote"]') as HTMLButtonElement;
  quoteBtn.click();
  expect(w.document.documentElement.dataset.mwStyle).toBe("quote");
  (rendered[0] as HTMLElement).click(); // no-op when not blur

  // Toggle OFF and back ON uses cache without calling translatePage again
  const callsBefore = sent.filter((x) => x.lc === "translatePage").length;
  await ctrl.toggle();
  expect(w.document.querySelectorAll(".mw-bilingual-block")).toHaveLength(0);
  await ctrl.toggle();
  triggerObserve(observed.slice(3), true);
  await tick();
  expect(sent.filter((x) => x.lc === "translatePage").length).toBe(callsBefore);

  // Menu actions (library, options) + lookup action
  let lookedUp = 0;
  ctrl.setSelectionAction(() => lookedUp++);
  (sr.querySelector(".lookup") as HTMLButtonElement).click();
  expect(lookedUp).toBe(1);
  const menuBtns = Array.from(sr.querySelectorAll(".menu button")) as HTMLButtonElement[];
  menuBtns.find((b) => b.textContent === "语境")!.click();
  menuBtns.find((b) => b.textContent === "语境设置")!.click();
  expect(sent.some((m) => m.lc === "open" && m.target === "library")).toBe(true);
  expect(sent.some((m) => m.lc === "open" && m.target === "options")).toBe(true);

  // Hide FAB action
  menuBtns.find((b) => b.textContent === "在本页隐藏")!.click();
  expect(w.document.getElementById("marginway-fab")).toBeNull();
  ctrl.mount(); // stays hidden

  // Error branches & toast timer + fallback without IntersectionObserver + empty page
  for (const mode of ["provider", "error", "throw", "missing"] as const) {
    failMode = mode;
    const f2 = makeDom(
      `<p>Trading is updating a belief under uncertainty many times a second.</p>`,
      {
        bg: "transparent",
        withObserver: false,
        onMessage: async (m) => {
          if (m.lc === "pageConfig") throw new Error("offline");
          if (m.lc === "translatePage") {
            if (mode === "throw") throw {};
            if (mode === "provider")
              return { ok: true, result: { success: false, error: "" } };
            if (mode === "error") return { ok: false, error: "" };
            return { ok: true, result: { success: true, segments: [] } };
          }
          return { ok: true };
        },
      },
    );
    const t2: (() => void)[] = [];
    f2.w.setTimeout = (fn: () => void) => {
      t2.push(fn);
      return t2.length;
    };
    f2.w.clearTimeout = () => {};
    evaluate(f2.w, "bilingual");
    const c2 = f2.w.LC_BILINGUAL.init();
    c2.mount();
    await c2.toggle();
    await tick();
    await tick();
    t2.forEach((fn) => fn());
    c2.destroy();
  }

  // Empty page & abort mid-flight + non-mounted toast/style guards
  const f3 = makeDom(`<p>短</p>`, {
    withObserver: false,
    onMessage: async (m) => {
      if (m.lc === "pageConfig")
        return {
          ok: true,
          result: {
            translationProvider: "auto",
            hasSideOrb: true,
            hasAiKey: false,
          },
        };
      return { ok: true };
    },
  });
  evaluate(f3.w, "bilingual");
  const c3 = f3.w.LC_BILINGUAL.init();
  const t3: (() => void)[] = [];
  f3.w.setTimeout = (fn: () => void) => {
    t3.push(fn);
    return t3.length;
  };
  f3.w.clearTimeout = () => {};
  c3.setStyle("dim");
  c3.setSelectionAction(() => {});
  await c3.toggle(); // no blocks -> resets active without mounted fab
  expect(c3.isActive()).toBe(false);
  c3.mount();
  await c3.toggle(); // first toast
  await c3.toggle(); // second toast clears previous toastTimer
  c3.destroy();
  t3.forEach((fn) => fn()); // timer fires after destroy (toastEl is null)

  // Abort mid-flight while translatePage resolves
  let resolveSlow!: (v: any) => void;
  const f4 = makeDom(
    `<p>First long English sentence for testing abort mid flight behavior.</p><p>Second long English sentence for duplicate enqueue guard.</p>`,
    {
      bg: "rgb(250, 250, 250)",
      withObserver: false,
      onMessage: async (m) => {
        if (m.lc === "translatePage")
          return new Promise((r) => (resolveSlow = r));
        return { ok: true };
      },
    },
  );
  evaluate(f4.w, "bilingual");
  const c4 = f4.w.LC_BILINGUAL.init();
  c4.mount();
  await c4.toggle();
  expect(f4.w.document.documentElement.dataset.mwDark).toBe("false");
  await c4.toggle(); // turn off before translatePage resolves
  resolveSlow({ ok: true, result: { success: true, segments: [] } });
  await tick();
  c4.destroy();
});

test("page.ts integrates bilingual pill, toggleBilingual message, and touch selectionchange", async () => {
  let interval: any;
  const { w, dispatchRuntime } = makeDom(
    `<p>Trading is updating a belief under uncertainty many times a second.</p>`,
    {
      withObserver: false,
      onMessage: async (m) => {
        if (m.lc === "translatePage")
          return {
            ok: true,
            result: {
              success: true,
              segments: m.segments.map((s: any) => ({
                id: s.id,
                text: "中文译文",
              })),
            },
          };
        if (m.command === "resources.upsert")
          return { ok: true, result: { id: "r1", url: "https://hft.md/learn/bayes/", title: "HFT" } };
        if (m.command === "anchors.upsert")
          return { ok: true, result: { id: "a1", resourceId: "r1", quote: "Trading", start: null } };
        if (m.command?.endsWith(".list"))
          return { ok: true, result: { items: [], next: null } };
        if (m.command === "jobs.submit") return { ok: true, result: { id: "j1" } };
        if (m.command === "jobs.get")
          return { ok: true, result: { status: "done", result: "交易" } };
        return { ok: true, result: {} };
      },
    },
  );
  w.setInterval = (fn: any) => {
    interval = fn;
    return 1;
  };
  w.clearInterval = () => {};
  const timeouts: (() => void)[] = [];
  const realTimeout = w.setTimeout.bind(w);
  w.setTimeout = (fn: any, ms?: number) => {
    if (ms === 250) {
      timeouts.push(fn);
      return timeouts.length;
    }
    return realTimeout(fn, 0);
  };
  w.clearTimeout = () => {};
  evaluate(w, "common");
  evaluate(w, "bilingual");
  evaluate(w, "page");
  interval();
  expect(w.document.getElementById("marginway-fab")).toBeTruthy();

  // Toggle bilingual via runtime message
  expect(dispatchRuntime({ lc: "toggleBilingual" })).toEqual({ ok: true });
  await tick();
  await tick();
  expect(w.document.querySelectorAll(".mw-bilingual-block")).toHaveLength(1);

  // selectionchange triggers mobile lookup pill and clears on collapsed selection
  const p = w.document.querySelector("p")!;
  const range = w.document.createRange();
  range.setStart(p.firstChild!, 0);
  range.setEnd(p.firstChild!, 7);
  range.getBoundingClientRect = () => ({ left: 20, bottom: 80 });
  w.getSelection = () => ({
    isCollapsed: false,
    toString: () => "Trading",
    getRangeAt: () => range,
    removeAllRanges() {},
  });
  w.document.dispatchEvent(new w.Event("selectionchange"));
  w.document.dispatchEvent(new w.Event("selectionchange")); // clears previous timer
  timeouts.pop()!();
  const fabSr = w.document.getElementById("marginway-fab")!.shadowRoot!;
  const lookupBtn = fabSr.querySelector(".lookup") as HTMLButtonElement;
  expect(lookupBtn.hidden).toBe(false);
  lookupBtn.click();
  await tick();
  await tick();

  // selectionchange ignored while activeCard is open
  w.document.dispatchEvent(new w.Event("selectionchange"));

  // Close card and test collapsed selection clearing pill
  const cards = Array.from(w.document.documentElement.children).filter(
    (n: any) => n.shadowRoot?.querySelector(".lc-card"),
  ) as HTMLElement[];
  expect(cards.length).toBe(1);
  (cards[0]!.shadowRoot!.querySelector(".lc-head button") as HTMLButtonElement).click();
  w.getSelection = () => ({ isCollapsed: true, toString: () => "" });
  w.document.dispatchEvent(new w.Event("selectionchange"));
  timeouts.pop()!();
  expect(lookupBtn.hidden).toBe(true);

  // Invalidating manifest cleans up bilingual FAB
  w.chrome.runtime.getManifest = () => {
    throw new Error("unloaded");
  };
  interval();
  expect(w.document.getElementById("marginway-fab")).toBeNull();
});

test("discussionCard shows Ask SideOrb when paired and saves reply into notes", async () => {
  const savedNotes: any[] = [];
  const { w } = makeDom(`<body></body>`, {
    onMessage: async (m) => {
      if (m.lc === "askSideOrb")
        return { ok: true, result: { answer: "这是 SideOrb 本机大脑的解释。", itemId: "itm_1" } };
      if (m.command === "notes.append") {
        savedNotes.push(m.params);
        return { ok: true, result: { id: "n1" } };
      }
      if (m.command === "occurrences.list")
        return { ok: true, result: { items: [], next: null } };
      if (m.command === "jobs.submit") return { ok: true, result: { id: "j1" } };
      if (m.command === "jobs.get") return { ok: true, result: { status: "done", result: "基准率" } };
      return { ok: true, result: {} };
    },
  });
  evaluate(w, "common");

  const card1 = w.LC.discussionCard({
    container: w.document.body,
    resource: { id: "r1", title: "Bayes", url: "https://hft.md/learn/bayes/" },
    anchor: { id: "a1", quote: "rare base rate", context: "" },
    selected: "",
    sideorb: true,
  });
  const askBtn = Array.from(card1.querySelectorAll("button")).find(
    (b: any) => b.textContent === "问 SideOrb",
  ) as HTMLButtonElement;
  expect(askBtn.hidden).toBe(false);
  askBtn.click();
  await tick();
  await tick();
  expect(card1.textContent).toContain("这是 SideOrb 本机大脑的解释。");
  const saveReplyBtn = Array.from(card1.querySelectorAll("button")).find(
    (b: any) => b.textContent === "存入笔记",
  ) as HTMLButtonElement;
  saveReplyBtn.click();
  await tick();
  expect(savedNotes[0].text).toContain("问 SideOrb：");
  expect(savedNotes[0].text).toContain("这是 SideOrb 本机大脑的解释。");

  // Also test with user-typed note + selected text + unpaired sideorb=false
  (card1.querySelector("textarea") as HTMLTextAreaElement).value = "举个交易例子";
  askBtn.click();
  await tick();
  const card2 = w.LC.discussionCard({
    container: w.document.body,
    resource: { id: "r1", title: "Bayes", url: "https://hft.md/learn/bayes/" },
    anchor: { id: "a1", quote: "rare base rate", context: "Full context" },
    selected: "base rate",
    sideorb: false,
  });
  expect(
    (
      Array.from(card2.querySelectorAll("button")).find(
        (b: any) => b.textContent === "问 SideOrb",
      ) as HTMLButtonElement
    ).hidden,
  ).toBe(true);
});

test("bilingual offline capture, StudyDeck Markdown export with KaTeX restoration, and canonical URL", async () => {
  let captureOk = true;
  let pretranslateOk = true;
  let exportMode: "shared" | "download" | "fail" | "throw" = "shared";
  let includeSegment = true;
  const openedUrls: string[] = [];
  const exportedPayloads: any[] = [];
  const { w, sent } = makeDom(
    `<head><meta name="marginway-canonical" content="https://hft.md/learn/bayes/"></head>
     <body><main>
       <h1>Bayes Theorem</h1>
       <p>For events <span class="katex"><annotation encoding="application/x-tex">A</annotation></span> and <span class="katex">B</span> with <code>prior</code>.</p>
       <div class="katex-display"><annotation encoding="application/x-tex">P(A \\mid B)</annotation></div>
       <div class="katex-display">no-annotation</div>
       <p>短</p>
     </main></body>`,
    {
      url: "http://127.0.0.1:8787/offline/abc123/learn/bayes/",
      withObserver: false,
      onMessage: async (m) => {
        if (m.lc === "pageConfig")
          return { ok: true, result: { translationStyle: "quote", hasSideOrb: true } };
        if (m.lc === "captureOffline") {
          if (!captureOk) return { ok: false, error: "" };
          return { ok: true, result: { snapshot: { assetCount: 6 } } };
        }
        if (m.lc === "translatePage") {
          if (!pretranslateOk) return { ok: true, result: { success: false, error: "" } };
          return {
            ok: true,
            result: {
              success: true,
              segments: includeSegment
                ? m.segments.map((s: any) => ({ id: s.id, text: `译:${s.text}` }))
                : [],
            },
          };
        }
        if (m.lc === "exportStudyDeck") {
          exportedPayloads.push(m);
          if (exportMode === "throw") throw {};
          if (exportMode === "fail") return { ok: false, error: "" };
          return {
            ok: true,
            result: {
              filename: "bayes.md",
              writtenToShared: exportMode === "shared",
              downloadUrl: "http://127.0.0.1:8787/offline/exports/bayes.md",
            },
          };
        }
        return { ok: true, result: {} };
      },
    },
  );
  w.open = (u: string) => openedUrls.push(u);
  evaluate(w, "common");
  evaluate(w, "bilingual");
  evaluate(w, "page");

  // Verify Markdown & KaTeX LaTeX restoration
  const p = w.document.querySelector("p")!;
  expect(w.LC_BILINGUAL.toMarkdownText(p)).toBe("For events $A$ and $B$ with `prior`.".replace("$B$", "B"));
  expect(w.LC_BILINGUAL.restoreTokensMarkdown("[[MW0]] [[MW9]]", [])).toBe("[[MW0]] [[MW9]]");

  // Verify common.ts api() attaches canonicalUrl on offline mirror pages
  await w.LC.api("resources.upsert", { url: "https://hft.md/learn/bayes/" });
  expect(sent.find((m) => m.command === "resources.upsert")?.params.canonicalUrl).toBe(
    "https://hft.md/learn/bayes/",
  );

  // Verify page.ts uses marginway-canonical when selecting text on offline mirror page
  const pNode = w.document.querySelector("p")!;
  const selRange = w.document.createRange();
  selRange.setStart(pNode.firstChild!, 0);
  selRange.setEnd(pNode.firstChild!, 10);
  selRange.getBoundingClientRect = () => ({ left: 10, bottom: 50 });
  w.getSelection = () => ({
    isCollapsed: false,
    toString: () => "For events",
    getRangeAt: () => selRange,
    removeAllRanges() {},
  });
  w.document.dispatchEvent(new w.MouseEvent("mouseup", { bubbles: true }));
  await tick();
  await tick();
  expect(sent.some((m) => m.command === "resources.upsert" && m.params.url === "https://hft.md/learn/bayes/")).toBe(true);

  // Trigger offline capture + pre-translate + export StudyDeck (shared + download + shelf)
  const ctrl = w.LC_BILINGUAL.init();
  ctrl.mount();
  await tick();
  const sr = w.document.getElementById("marginway-fab")!.shadowRoot!;
  const menuBtn = (label: string) =>
    Array.from(sr.querySelectorAll(".menu button")).find(
      (b: any) => b.textContent === label,
    ) as HTMLButtonElement;

  menuBtn("打开浏览器离线书架").click();
  expect(sent.some((m) => m.lc === "open" && m.target === "offlineShelf")).toBe(true);

  // A mirror refreshes the original URL, not the localhost copy.
  expect(menuBtn("保存网页到离线书架")).toBeUndefined();
  expect(menuBtn("更新离线网页").dataset.caption).toBe("从原网址重新保存，刷新页面查看新版");
  menuBtn("更新离线网页").click();
  await tick();
  await tick();
  expect(sent.some((m) => m.lc === "captureOffline" && m.url === "https://hft.md/learn/bayes/")).toBe(true);

  // Export StudyDeck (writtenToShared = true)
  menuBtn("导出双语文档 (.md)").click();
  await tick();
  await tick();
  expect(exportedPayloads[0].blocks.some((b: any) => b.tag === "MATH" && b.original === "P(A \\mid B)")).toBe(true);

  // Export StudyDeck (writtenToShared = false -> triggers window.open download)
  exportMode = "download";
  menuBtn("导出双语文档 (.md)").click();
  await tick();
  await tick();
  expect(sr.querySelector(".toast")!.textContent).toContain("书架 → 导入");
  expect(openedUrls[0]).toContain("/offline/exports/bayes.md");

  // Error branches: capture fail, export fail, export throw, missing segment, pretranslate fail
  exportMode = "fail";
  menuBtn("导出双语文档 (.md)").click();
  await tick();
  exportMode = "throw";
  menuBtn("导出双语文档 (.md)").click();
  await tick();

  captureOk = false;
  menuBtn("更新离线网页").click();
  await tick();

  // Empty page offline save + export + pretranslate fail without meta canonical
  const fEmpty = makeDom(`<main><p>First English paragraph to test pretranslate failure path.</p></main>`, {
    withObserver: false,
    onMessage: async (m) => {
      if (m.lc === "captureOffline") return { ok: true, result: { snapshot: { assetCount: 1 } } };
      if (m.lc === "translatePage") {
        if (!pretranslateOk) return { ok: false, error: "" };
        return { ok: true, result: { success: true, segments: [] } };
      }
      if (m.lc === "exportStudyDeck") return { ok: true, result: { filename: "x.md", writtenToShared: true } };
      return { ok: true };
    },
  });
  evaluate(fEmpty.w, "bilingual");
  const cEmpty = fEmpty.w.LC_BILINGUAL.init();
  cEmpty.mount();
  const sr2 = fEmpty.w.document.getElementById("marginway-fab")!.shadowRoot!;
  const btn2 = (label: string) =>
    Array.from(sr2.querySelectorAll(".menu button")).find((b: any) => b.textContent === label) as HTMLButtonElement;

  pretranslateOk = false;
  btn2("保存网页到离线书架").click();
  await tick();
  await tick();

  expect(sr2.querySelector(".toast")!.textContent).toContain("网页已存到浏览器离线书架。译文未完成");
  pretranslateOk = true;
  includeSegment = false;
  btn2("导出双语文档 (.md)").click(); // missing segment -> translated undefined
  await tick();
  await tick();

  // Completely empty page (0 blocks): both capture success (0 blocks skip) and throw
  let zeroThrow = false;
  const fZero = makeDom(`<main><p>短</p></main>`, {
    withObserver: false,
    onMessage: async (m) => {
      if (m.lc === "captureOffline") {
        if (zeroThrow) throw {};
        return { ok: true, result: { snapshot: { assetCount: 1 } } };
      }
      if (m.lc === "exportStudyDeck") return { ok: true, result: { filename: "z.md", writtenToShared: true } };
      return { ok: true };
    },
  });
  evaluate(fZero.w, "bilingual");
  const cZero = fZero.w.LC_BILINGUAL.init();
  cZero.mount();
  const sr3 = fZero.w.document.getElementById("marginway-fab")!.shadowRoot!;
  const btn3 = (label: string) =>
    Array.from(sr3.querySelectorAll(".menu button")).find((b: any) => b.textContent === label) as HTMLButtonElement;
  btn3("保存网页到离线书架").click();
  await tick();
  zeroThrow = true;
  btn3("保存网页到离线书架").click();
  await tick();
  btn3("导出双语文档 (.md)").click();
  await tick();
});


test("Vivaldi reading menu dismisses cleanly, distinguishes the shelf and protects unpaired exports", async () => {
  for (const onShelf of [false, true]) {
    let paired = false;
    const { w, sent } = makeDom(onShelf ? "<main data-sideorb-shelf data-mw-skip></main>" : "<main></main>", {
      onMessage: async () => ({ ok: true, result: { hasSideOrb: paired } }),
    });
    evaluate(w, "bilingual");
    const c = w.LC_BILINGUAL.init();
    c.mount();
    await tick();
    const sr = w.document.getElementById("marginway-fab").shadowRoot;
    const more = sr.querySelector(".more");
    const menu = sr.querySelector(".menu");
    more.click();
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(!sr.querySelector(".main")).toBe(onShelf);
    expect(menu.textContent.includes("打开浏览器离线书架")).toBe(!onShelf);
    expect(menu.textContent).toContain("SideOrb 阅读助手");
    expect(menu.textContent).not.toContain("Marginway");
    expect(menu.querySelector('button[data-caption^="浏览器中的生词"]')?.textContent).toBe("语境");
    if (!onShelf) {
      expect(menu.textContent).toContain("先在语境设置中配对");
      const gated = menu.querySelectorAll("[data-brain=required]");
      expect(gated.length).toBe(2);
      for (const action of gated) action.click();
      expect(sent.map(m => m.lc)).toEqual(["pageConfig", "pageConfig"]);
      more.click();
      paired = true;
      more.click();
      await tick();
      expect(menu.textContent).not.toContain("先在语境设置中配对");
      for (const action of gated) expect(action.disabled).toBe(false);
    }
    more.dispatchEvent(new w.Event("pointerdown", { bubbles: true, composed: true }));
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter" }));
    expect(menu.hidden).toBe(false);
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
    expect(menu.hidden).toBe(true);
    more.click();
    w.document.dispatchEvent(new w.Event("pointerdown"));
    expect(more.getAttribute("aria-expanded")).toBe("false");
    more.click();
    more.click();
    expect(menu.hidden).toBe(true);
    more.click();
    c.destroy();
    w.document.dispatchEvent(new w.Event("pointerdown"));
    c.destroy();
    c.mount();
    c.destroy();
    await tick();
  }
});
