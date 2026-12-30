/** Webpage bilingual reading overlay with formula/code protection and SideOrb styling. */
(() => {
  const PROTECTED = ".katex,mjx-container,math,code,kbd";
  const SKIP_ANCESTOR =
    "nav,footer,aside,pre,code,script,style,noscript,svg,canvas,form,button,select,textarea,.katex-display,.MathJax,#learning-companion-subtitles,#marginway-fab,.mw-bilingual-block,[contenteditable='true'],[data-mw-skip]";
  const BLOCK_SELECTOR = "h1,h2,h3,h4,p,li,blockquote,figcaption";
  const HEADING_TAGS = new Set(["H1", "H2", "H3", "H4"]);
  const STYLE_ID = "mw-bilingual-style";
  const FAB_ID = "marginway-fab";
  const PAGE_CSS = `
.mw-bilingual-block{display:block;margin:0.42em 0 0.85em;padding:0.15em 0 0.15em 0.78em;border-left:3px solid #1e5631;color:#274e34;font-size:0.94em;line-height:1.72;font-weight:400;letter-spacing:0.01em;word-break:break-word}
li>.mw-bilingual-block{margin:0.32em 0 0.45em}
html[data-mw-style="dim"] .mw-bilingual-block{border-left:none;padding-left:0;color:inherit;opacity:0.76}
html[data-mw-style="blur"] .mw-bilingual-block{filter:blur(5px);cursor:pointer;transition:filter .18s ease}
html[data-mw-style="blur"] .mw-bilingual-block.mw-revealed{filter:none}
html[data-mw-dark="true"] .mw-bilingual-block{color:#b4d9c4;border-left-color:#34d399}
@media (prefers-color-scheme: dark){
  html:not([data-mw-dark="false"]) .mw-bilingual-block{color:#b4d9c4;border-left-color:#34d399}
}
.mw-bilingual-block .katex,.mw-bilingual-block mjx-container,.mw-bilingual-block code{font-style:normal}
.mw-bilingual-pending{opacity:0.7;font-size:0.86em}
@media (prefers-reduced-motion:reduce){html[data-mw-style="blur"] .mw-bilingual-block{transition:none}}
`;
  const FAB_CSS = `
:host {
  all:initial; position:fixed; right:max(10px,env(safe-area-inset-right));
  bottom:max(env(safe-area-inset-bottom),min(76px,10dvh));
  z-index:2147483645; font:14px/1.5 system-ui,-apple-system,sans-serif;
  font-variant-numeric:tabular-nums; user-select:none;
  --surface:#fff; --line:#dfdfda; --ink:#141518; --muted:#5f626b;
  --well:#ecece8; --accent:#1e5631; --soft:#e3f0e8; --done:#34d399;
  --shadow:#10111429;
}
@media (prefers-color-scheme:dark) {
  :host {
    --surface:#1c1d21; --line:#2d2f36; --ink:#f4f4f2; --muted:#9a9ca4;
    --well:#101114; --accent:#34d399; --soft:#163429; --done:#059669;
    --shadow:#0008;
  }
}
* { box-sizing:border-box; }
[hidden] { display:none!important; }
.stack { display:flex; flex-direction:column; align-items:flex-end; gap:8px; }
.pill,.menu {
  background:var(--surface); border:1px solid var(--line); color:var(--ink);
  box-shadow:0 6px 24px var(--shadow);
}
.pill { display:flex; align-items:center; border-radius:99px; overflow:hidden; }
button {
  display:inline-flex; align-items:center; justify-content:center;
  min-width:44px; min-height:44px; padding:9px 13px; border:0;
  font:inherit; color:var(--ink); background:transparent; cursor:pointer; touch-action:manipulation;
  transition:transform 200ms cubic-bezier(.2,0,0,1),background-color 150ms;
}
button:disabled { opacity:.55; cursor:default; }
button:enabled:hover { background:var(--well); }
button:enabled:active { transform:scale(.96); transition-duration:80ms; }
button:focus-visible { outline:2px solid currentColor; outline-offset:-3px; }
.main { gap:6px; font-weight:650; }
.main.active,.main.active:enabled:hover,.lookup,.lookup:enabled:hover,.toast { background:var(--ink); color:var(--surface); }
.dot { width:7px; height:7px; border-radius:50%; background:var(--done); }
.more { padding-inline:11px; font-size:15px; }
.main + .more { border-left:1px solid var(--line); }
.lookup { border-radius:99px; font-weight:600; box-shadow:0 6px 20px var(--shadow); }
.menu {
  width:min(286px,calc(100vw - 20px)); max-height:calc(90dvh - 70px);
  overflow:auto; overscroll-behavior:contain; border-radius:20px; padding:10px;
}
.menu-title { font-size:13px; font-weight:600; color:var(--muted); padding:5px 10px; }
.menu button {
  display:flex; width:100%; justify-content:flex-start; padding:9px 10px; border-radius:12px;
  font-size:15px; line-height:1.45; text-align:left;
}
.menu button:enabled:active { transform:scale(.985); }
.menu button.selected { background:var(--soft); color:var(--accent); font-weight:650; }
.styles { display:flex; gap:3px; }
.styles button { font-size:13px; justify-content:center; padding:6px; }
.menu button[data-caption] { display:block; }
.menu button[data-caption]::after { display:block; content:attr(data-caption); font-size:12px; color:var(--muted); margin-top:2px; }
.sep { height:1px; background:var(--line); margin:6px 4px; }
.toast {
  padding:10px 14px; border-radius:14px; box-shadow:0 6px 20px var(--shadow);
  max-width:min(306px,calc(100vw - 20px)); overflow-wrap:anywhere; line-height:1.55;
}
@media (prefers-reduced-motion:reduce) {
  button,button:enabled:active,.menu button:enabled:active { transition:none; transform:none; }
}
`;

  function tokenToMarkdown(node: Node): string {
    const el = node as Element;
    if (el.matches(".katex,mjx-container,math")) {
      const tex = el
        .querySelector('annotation[encoding="application/x-tex"]')
        ?.textContent?.trim();
      return tex ? `$${tex}$` : el.textContent!.trim();
    }
    return `\`${el.textContent!.trim()}\``;
  }

  function toMarkdownText(element: Element): string {
    const { text, tokens } = extractProtected(element);
    return restoreTokensMarkdown(text, tokens);
  }

  function restoreTokensMarkdown(text: string, tokens: Node[]): string {
    return text.replace(/\[\[\s*MW\s*(\d+)\s*\]\]/gi, (raw, idx) => {
      const node = tokens[Number(idx)];
      return node ? tokenToMarkdown(node) : raw;
    });
  }

  function extractProtected(element: Element) {
    const tokens: Node[] = [];
    const walk = (node: Node): string => {
      if (node.nodeType === 3) return node.textContent!;
      if (node.nodeType !== 1) return "";
      const el = node as Element;
      if (el.classList.contains("mw-bilingual-block")) return "";
      if (el.matches(PROTECTED)) {
        const idx = tokens.length;
        tokens.push(el);
        return `[[MW${idx}]]`;
      }
      let out = "";
      for (const child of el.childNodes) out += walk(child);
      return out;
    };
    return { text: walk(element).replace(/\s+/g, " ").trim(), tokens };
  }

  function buildFragment(doc: Document, text: string, tokens: Node[]) {
    const frag = doc.createDocumentFragment();
    const parts = text.split(/(\[\[\s*MW\s*\d+\s*\]\])/gi);
    for (const part of parts) {
      const m = /^\[\[\s*MW\s*(\d+)\s*\]\]$/i.exec(part);
      if (m) {
        const node = tokens[Number(m[1])];
        if (node) frag.append(node.cloneNode(true));
        else frag.append(doc.createTextNode(part));
      } else if (part) {
        frag.append(doc.createTextNode(part));
      }
    }
    return frag;
  }

  function isTranslatable(text: string, isHeading: boolean) {
    const clean = text.replace(/\[\[MW\d+\]\]/g, "").trim();
    if (clean.length < (isHeading ? 4 : 12)) return false;
    const latin = (clean.match(/[A-Za-z]{2,}/g) || []).length;
    const cjk = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
    return latin >= (isHeading ? 1 : 3) && cjk < latin * 2;
  }

  function collectBlocks(root: ParentNode): HTMLElement[] {
    const all = Array.from(
      root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR),
    );
    const out: HTMLElement[] = [];
    for (const el of all) {
      if (el.closest(SKIP_ANCESTOR)) continue;
      if (el.closest("header") && !el.closest("main,article")) continue;
      if (el.querySelector(BLOCK_SELECTOR)) continue;
      const { text } = extractProtected(el);
      if (!isTranslatable(text, HEADING_TAGS.has(el.tagName))) continue;
      out.push(el);
    }
    return out;
  }

  function detectDarkTheme() {
    const bg = getComputedStyle(document.body).backgroundColor;
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(bg);
    if (!m) return;
    const lum =
      0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
    document.documentElement.dataset.mwDark = lum < 120 ? "true" : "false";
  }

  function init(): BilingualController {
    let active = false;
    let hidden = false;
    let style: TranslationStyle = "quote";
    let batchSize = 4;
    let pendingLabel = "翻译中…";
    let sideorbConnected = false;
    let observer: IntersectionObserver | null = null;
    let host: HTMLElement | null = null;
    let mainBtn: HTMLButtonElement | null = null;
    let menuEl: HTMLElement | null = null;
    let lookupBtn: HTMLButtonElement | null = null;
    let toastEl: HTMLElement | null = null;
    let selectionHandler: (() => void) | null = null;
    let dismissMenu: (() => void) | undefined;
    let toastTimer: ReturnType<typeof setTimeout> | null = null;
    const cache = new Map<string, string>();
    const inflight = new Set<HTMLElement>();
    const queue: HTMLElement[] = [];
    let draining = false;

    function showToast(msg: string) {
      if (!toastEl) return;
      toastEl.textContent = msg;
      toastEl.hidden = false;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        if (toastEl) toastEl.hidden = true;
      }, 5200);
    }

    function ensureStyle() {
      if (!document.getElementById(STYLE_ID)) {
        const s = document.createElement("style");
        s.id = STYLE_ID;
        s.textContent = PAGE_CSS;
        document.head.append(s);
      }
      document.documentElement.dataset.mwStyle = style;
      detectDarkTheme();
    }

    function updateFab() {
      if (!mainBtn) return;
      mainBtn.classList.toggle("active", active);
      mainBtn.replaceChildren();
      if (active) {
        const dot = document.createElement("span");
        dot.className = "dot";
        mainBtn.append(dot);
      }
      mainBtn.append(document.createTextNode("双语"));
      mainBtn.setAttribute("aria-pressed", String(active));
      for (const b of menuEl!.querySelectorAll<HTMLButtonElement>(
        "[data-style]",
      )) {
        b.classList.toggle("selected", b.dataset.style === style);
        b.setAttribute("aria-pressed", String(b.dataset.style === style));
      }
    }

    function renderTranslation(el: HTMLElement, text: string, tokens: Node[]) {
      const existing = findBlock(el);
      const box = existing || document.createElement("div");
      box.className = "mw-bilingual-block";
      box.replaceChildren(buildFragment(document, text, tokens));
      box.onclick = () => {
        if (style === "blur") box.classList.toggle("mw-revealed");
      };
      if (!existing) attachBlock(el, box);
    }

    function findBlock(el: HTMLElement) {
      if (el.tagName === "LI")
        return el.querySelector<HTMLElement>(":scope > .mw-bilingual-block");
      const next = el.nextElementSibling as HTMLElement | null;
      return next?.classList.contains("mw-bilingual-block") ? next : null;
    }

    function attachBlock(el: HTMLElement, box: HTMLElement) {
      if (el.tagName === "LI") el.append(box);
      else el.after(box);
    }

    async function drainQueue() {
      if (draining) return;
      draining = true;
      try {
        while (active && queue.length) {
          const batch = queue.splice(0, batchSize);
          const items = batch.map((el, i) => ({
            id: `b${i}`,
            el,
            ...extractProtected(el),
          }));
          const pending: typeof items = [];
          for (const item of items) {
            const cached = cache.get(item.text);
            if (cached) {
              renderTranslation(item.el, cached, item.tokens);
              inflight.delete(item.el);
            } else {
              const placeholder = document.createElement("div");
              placeholder.className = "mw-bilingual-block mw-bilingual-pending";
              placeholder.textContent = pendingLabel;
              attachBlock(item.el, placeholder);
              pending.push(item);
            }
          }
          if (!pending.length) continue;
          const reply = await chrome.runtime.sendMessage({
            lc: "translatePage",
            title: document.title,
            segments: pending.map((x) => ({ id: x.id, text: x.text })),
          });
          if (!active) break;
          if (!reply?.ok || !reply.result?.success) {
            const err = reply?.result?.error || reply?.error || "翻译失败";
            for (const item of pending) {
              findBlock(item.el)?.remove();
              inflight.delete(item.el);
            }
            showToast(err);
            continue;
          }
          const byId = new Map<string, string>(
            reply.result.segments.map((s: { id: string; text: string }) => [
              s.id,
              s.text,
            ]),
          );
          for (const item of pending) {
            const translated = byId.get(item.id);
            if (translated) {
              cache.set(item.text, translated);
              renderTranslation(item.el, translated, item.tokens);
            }
            inflight.delete(item.el);
          }
        }
      } catch (e) {
        showToast(e.message || "翻译请求失败");
      } finally {
        draining = false;
      }
    }

    function enqueue(el: HTMLElement) {
      if (!active || inflight.has(el) || findBlock(el)) return;
      inflight.add(el);
      queue.push(el);
      queueMicrotask(() => void drainQueue());
    }

    function startTranslation() {
      ensureStyle();
      const blocks = collectBlocks(document.body);
      if (!blocks.length) {
        showToast("当前页面未检测到可翻译的英文段落");
        active = false;
        updateFab();
        return;
      }
      if (typeof IntersectionObserver === "function") {
        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) {
                observer?.unobserve(entry.target);
                enqueue(entry.target as HTMLElement);
              }
            }
          },
          { rootMargin: "320px 0px" },
        );
        for (const el of blocks) observer.observe(el);
      } else {
        for (const el of blocks) enqueue(el);
      }
    }

    function clearTranslations() {
      observer?.disconnect();
      observer = null;
      queue.length = 0;
      inflight.clear();
      document
        .querySelectorAll(".mw-bilingual-block")
        .forEach((n) => n.remove());
    }

    function setStyle(next: TranslationStyle) {
      style = next;
      document.documentElement.dataset.mwStyle = style;
      updateFab();
    }

    function canonicalPageUrl() {
      const meta = document
        .querySelector<HTMLMetaElement>('meta[name="marginway-canonical"]')
        ?.content?.trim();
      return meta && /^https?:\/\//.test(meta) ? meta : location.href.split("#")[0];
    }

    async function pretranslateAll(blocks: HTMLElement[]) {
      if (!active) {
        active = true;
        updateFab();
      }
      ensureStyle();
      const todo = blocks.filter((el) => !findBlock(el));
      for (let i = 0; i < todo.length; i += batchSize) {
        const chunk = todo.slice(i, i + batchSize);
        showToast(
          `正在翻译全文（${Math.min(i + chunk.length, todo.length)}/${todo.length}）…`,
        );
        const items = chunk.map((el, idx) => ({
          id: `p${idx}`,
          el,
          ...extractProtected(el),
        }));
        const reply = await chrome.runtime.sendMessage({
          lc: "translatePage",
          title: document.title,
          segments: items.map((x) => ({ id: x.id, text: x.text })),
        });
        if (!reply?.ok || !reply.result?.success) {
          throw new Error(reply?.result?.error || reply?.error || "翻译未完成");
        }
        const byId = new Map<string, string>(
          reply.result.segments.map((s: { id: string; text: string }) => [
            s.id,
            s.text,
          ]),
        );
        for (const item of items) {
          const translated = byId.get(item.id);
          if (translated) {
            cache.set(item.text, translated);
            renderTranslation(item.el, translated, item.tokens);
          }
        }
      }
    }

    async function saveOfflinePack() {
      const url = canonicalPageUrl();
      showToast("正在保存网页和可用资源…");
      try {
        const cap = await chrome.runtime.sendMessage({
          lc: "captureOffline",
          url,
          title: document.title,
        });
        if (!cap?.ok) throw new Error(cap?.error || "网页未保存，请检查 SideOrb 大脑连接");
        const blocks = collectBlocks(document.body);
        try {
          if (blocks.length) await pretranslateAll(blocks);
        } catch {
          showToast("网页已存到浏览器离线书架。译文未完成，重新打开网页后可再试。");
          return;
        }
        showToast("网页已存到浏览器离线书架。部分互动内容可能仍需联网。");
      } catch (e) {
        showToast(e.message || "网页未保存，请稍后重试");
      }
    }

    async function exportToStudyDeck() {
      const url = canonicalPageUrl();
      const blocks = collectBlocks(document.body);
      try {
        if (blocks.length) await pretranslateAll(blocks);
        const exportedBlocks: {
          tag: string;
          original: string;
          translated?: string;
        }[] = [];
        for (const node of document.querySelectorAll<HTMLElement>(
          `${BLOCK_SELECTOR},.katex-display`,
        )) {
          if (node.classList.contains("katex-display")) {
            const tex = node
              .querySelector('annotation[encoding="application/x-tex"]')
              ?.textContent?.trim();
            if (tex) exportedBlocks.push({ tag: "MATH", original: tex });
            continue;
          }
          if (!blocks.includes(node)) continue;
          const { text, tokens } = extractProtected(node);
          const transRaw = cache.get(text) || "";
          exportedBlocks.push({
            tag: node.tagName,
            original: restoreTokensMarkdown(text, tokens),
            translated: transRaw
              ? restoreTokensMarkdown(transRaw, tokens)
              : undefined,
          });
        }
        const res = await chrome.runtime.sendMessage({
          lc: "exportStudyDeck",
          url,
          title: document.title,
          blocks: exportedBlocks,
        });
        if (!res?.ok) throw new Error(res?.error || "双语文档导出失败");
        if (res.result.writtenToShared) {
          showToast("已存到 Documents/StudyDeck-Inbox。在 SideOrb App 的「书架 → 导入」中选择 .md 文件。");
        } else {
          showToast("请下载 .md 文件，再到 SideOrb App 的「书架 → 导入」中选择它。");
          window.open(res.result.downloadUrl, "_blank", "noopener");
        }
      } catch (e) {
        showToast(e.message || "双语文档导出失败");
      }
    }

    function mount() {
      if (hidden || host?.isConnected || !document.body) return;
      document.getElementById(FAB_ID)?.remove();
      host = document.createElement("div");
      host.id = FAB_ID;
      const sr = host.attachShadow({ mode: "open" });
      const st = document.createElement("style");
      st.textContent = FAB_CSS;
      const stack = document.createElement("div");
      stack.className = "stack";
      toastEl = document.createElement("div");
      toastEl.className = "toast";
      toastEl.setAttribute("role", "status");
      toastEl.hidden = true;
      lookupBtn = document.createElement("button");
      lookupBtn.className = "lookup";
      lookupBtn.type = "button";
      lookupBtn.textContent = "查词与笔记";
      lookupBtn.hidden = !selectionHandler;
      lookupBtn.onclick = () => {
        const fn = selectionHandler;
        setSelectionAction(null);
        fn?.();
      };
      menuEl = document.createElement("div");
      menuEl.className = "menu";
      menuEl.hidden = true;
      const onShelf = !!document.querySelector("main[data-sideorb-shelf]");
      const pill = document.createElement("div");
      pill.className = "pill";
      const more = document.createElement("button");
      more.type = "button";
      more.className = "more";
      more.textContent = onShelf ? "语境 ⋯" : "⋯";
      more.setAttribute("aria-label", "SideOrb 阅读菜单");
      more.setAttribute("aria-expanded", "false");
      menuEl.id = "reading-menu";
      more.setAttribute("aria-controls", menuEl.id);

      const closeMenu = () => {
        menuEl!.hidden = true;
        more.setAttribute("aria-expanded", "false");
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("keydown", escape, true);
      };
      dismissMenu = closeMenu;
      function outside(event: Event) {
        if (!event.composedPath().includes(host!)) closeMenu();
      }
      function escape(event: KeyboardEvent) {
        if (event.key === "Escape") {
          closeMenu();
          more.focus();
        }
      }
      more.onclick = () => {
        if (!menuEl!.hidden) return closeMenu();
        refreshConfig();
        menuEl!.hidden = false;
        more.setAttribute("aria-expanded", "true");
        document.addEventListener("pointerdown", outside, true);
        document.addEventListener("keydown", escape, true);
      };
      function section(text: string) {
        const title = document.createElement("div");
        title.className = "menu-title";
        title.textContent = text;
        menuEl!.append(title);
        return title;
      }
      function divider() {
        const sep = document.createElement("div");
        sep.className = "sep";
        menuEl!.append(sep);
      }
      function item(label: string, action: () => unknown, caption?: string) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        if (caption) button.dataset.caption = caption;
        button.onclick = () => {
          closeMenu();
          action();
        };
        menuEl!.append(button);
        return button;
      }

      if (!onShelf) {
        section("译文样式");
        const styles = document.createElement("div");
        styles.className = "styles";
        menuEl.append(styles);
        for (const [key, label] of [
          ["quote", "引用线"],
          ["blur", "轻触显示"],
          ["dim", "淡化译文"],
        ] as const) {
          const b = item(label, () => {
            setStyle(key);
            void chrome.runtime
              .sendMessage({ lc: "saveStyle", style: key })
              .catch(() => {});
          });
          b.dataset.style = key;
          styles.append(b);
        }
        divider();
        const brain = section("SideOrb 大脑");
        const mirror = location.pathname.startsWith("/offline/") &&
          canonicalPageUrl() !== location.href.split("#")[0];
        const capture = item(
          mirror ? "更新离线网页" : "保存网页到离线书架",
          saveOfflinePack,
          mirror ? "从原网址重新保存，刷新页面查看新版" : "保存网页资源并翻译全文",
        );
        const exportFile = item("导出双语文档 (.md)", exportToStudyDeck, "可在 SideOrb App「书架 → 导入」中打开");
        capture.dataset.brain = exportFile.dataset.brain = "required";
        brain.dataset.brain = "title";
        item("打开浏览器离线书架", () =>
          chrome.runtime.sendMessage({ lc: "open", target: "offlineShelf" }),
        );
        divider();
      }
      section("SideOrb 阅读助手");
      item("语境", () =>
        chrome.runtime.sendMessage({ lc: "open", target: "library" }),
        "浏览器中的生词、笔记和复习进度",
      );
      item("语境设置", () =>
        chrome.runtime.sendMessage({ lc: "open", target: "options" }),
      );
      item("在本页隐藏", () => {
        hidden = true;
        destroy();
      });

      mainBtn = document.createElement("button");
      mainBtn.className = "main";
      mainBtn.type = "button";
      mainBtn.title = "双语对照";
      mainBtn.onclick = () => {
        closeMenu();
        void toggle();
      };
      if (!onShelf) pill.append(mainBtn);
      pill.append(more);
      stack.append(toastEl, lookupBtn, menuEl, pill);
      sr.append(st, stack);
      document.documentElement.append(host);
      updateFab();
      const mountedMenu = menuEl;
      function refreshConfig() {
        void chrome.runtime
          .sendMessage({ lc: "pageConfig" })
          .then((r) => {
            if (!r?.ok || !r.result || menuEl !== mountedMenu) return;
            sideorbConnected = Boolean(r.result.hasSideOrb);
            if (!onShelf) {
              const needsPairing = r.result.hasSideOrb === false;
              mountedMenu.querySelector('[data-brain="title"]')!.textContent =
                needsPairing ? "SideOrb 大脑 · 请先在语境设置中配对" : "SideOrb 大脑";
              for (const button of mountedMenu.querySelectorAll<HTMLButtonElement>('[data-brain="required"]'))
                button.disabled = needsPairing;
            }
            if (r.result.translationStyle) setStyle(r.result.translationStyle);
            const useSideOrb =
              r.result.translationProvider === "sideorb" ||
              (r.result.translationProvider === "auto" &&
                sideorbConnected &&
                !r.result.hasAiKey);
            batchSize = useSideOrb ? 10 : 4;
            pendingLabel = useSideOrb ? "SideOrb 大脑翻译中…" : "翻译中…";
          })
          .catch(() => {});
      }
      refreshConfig();
    }

    async function toggle() {
      active = !active;
      updateFab();
      if (active) startTranslation();
      else clearTranslations();
      return active;
    }

    function setSelectionAction(handler: (() => void) | null) {
      selectionHandler = handler;
      if (lookupBtn) lookupBtn.hidden = !handler;
    }

    function destroy() {
      dismissMenu?.();
      dismissMenu = undefined;
      active = false;
      clearTranslations();
      if (toastTimer) clearTimeout(toastTimer);
      host?.remove();
      host = null;
      mainBtn = null;
      menuEl = null;
      lookupBtn = null;
      toastEl = null;
    }

    return {
      mount,
      toggle,
      setStyle,
      isActive: () => active,
      hasSideOrb: () => sideorbConnected,
      setSelectionAction,
      destroy,
    };
  }

  globalThis.LC_BILINGUAL = {
    init,
    extractProtected,
    buildFragment,
    collectBlocks,
    toMarkdownText,
    restoreTokensMarkdown,
  };
})();
