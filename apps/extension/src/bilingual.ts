/** Webpage bilingual reading overlay with formula/code protection and Marginway styling. */
(() => {
  const PROTECTED = ".katex,mjx-container,math,code,kbd";
  const SKIP_ANCESTOR =
    "nav,footer,aside,pre,code,script,style,noscript,svg,canvas,form,button,select,textarea,.katex-display,.MathJax,#learning-companion-subtitles,#marginway-fab,.mw-bilingual-block,[contenteditable='true'],[data-mw-skip]";
  const BLOCK_SELECTOR = "h1,h2,h3,h4,p,li,blockquote,figcaption";
  const HEADING_TAGS = new Set(["H1", "H2", "H3", "H4"]);
  const STYLE_ID = "mw-bilingual-style";
  const FAB_ID = "marginway-fab";
  const PAGE_CSS = `
.mw-bilingual-block{display:block;margin:0.42em 0 0.85em;padding:0.15em 0 0.15em 0.78em;border-left:3px solid #355746;color:#2c4d3e;font-size:0.94em;line-height:1.72;font-weight:400;letter-spacing:0.01em;word-break:break-word}
li>.mw-bilingual-block{margin:0.32em 0 0.45em}
html[data-mw-style="dim"] .mw-bilingual-block{border-left:none;padding-left:0;color:inherit;opacity:0.76}
html[data-mw-style="blur"] .mw-bilingual-block{filter:blur(5px);cursor:pointer;transition:filter .18s ease}
html[data-mw-style="blur"] .mw-bilingual-block.mw-revealed{filter:none}
html[data-mw-dark="true"] .mw-bilingual-block{color:#a8cbb9;border-left-color:#5fa385}
@media (prefers-color-scheme: dark){
  html:not([data-mw-dark="false"]) .mw-bilingual-block{color:#a8cbb9;border-left-color:#5fa385}
}
.mw-bilingual-block .katex,.mw-bilingual-block mjx-container,.mw-bilingual-block code{font-style:normal}
.mw-bilingual-pending{opacity:0.58;font-size:0.86em}
`;
  const FAB_CSS = `:host{all:initial;position:fixed;right:10px;bottom:84px;z-index:2147483645;font-family:system-ui,-apple-system,sans-serif;user-select:none}
*{box-sizing:border-box}
.stack{display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.pill{display:flex;align-items:center;background:#fcfcf8;border:1px solid #c9d8cf;border-radius:999px;box-shadow:0 6px 24px rgba(24,59,54,.18);overflow:hidden}
button{font:inherit;cursor:pointer;border:0;background:transparent;color:#203d36;display:inline-flex;align-items:center;justify-content:center}
.main{gap:6px;padding:9px 13px;font-size:14px;font-weight:650;min-height:42px}
.main.active{background:#28564a;color:#fff}
.dot{width:7px;height:7px;border-radius:50%;background:#79c99e}
.more{padding:9px 11px;min-height:42px;border-left:1px solid #dce4de;font-size:15px;color:#4f6b5f}
.lookup{background:#28564a;color:#fff;border-radius:999px;padding:8px 13px;font-size:13px;font-weight:600;box-shadow:0 6px 20px rgba(24,59,54,.24);min-height:38px}
.menu{background:#fcfcf8;border:1px solid #c9d8cf;border-radius:14px;padding:8px;width:196px;box-shadow:0 12px 32px rgba(24,59,54,.22);display:flex;flex-direction:column;gap:4px}
.menu-title{font-size:11px;color:#67766e;padding:4px 8px 2px;letter-spacing:.06em}
.menu button{justify-content:flex-start;padding:8px 10px;border-radius:8px;font-size:13px;min-height:36px}
.menu button:hover,.menu button.selected{background:#eaf0e7;color:#1d443a;font-weight:600}
.sep{height:1px;background:#e4ebe5;margin:4px 2px}
.toast{background:#203d36;color:#fff;padding:7px 12px;border-radius:10px;font-size:12px;max-width:240px;line-height:1.5;box-shadow:0 6px 20px rgba(0,0,0,.22)}
[hidden]{display:none!important}`;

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
      }, 3200);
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
      mainBtn.append(document.createTextNode(active ? "双语" : "语"));
      mainBtn.setAttribute("aria-pressed", String(active));
      for (const b of menuEl!.querySelectorAll<HTMLButtonElement>(
        "[data-style]",
      ))
        b.classList.toggle("selected", b.dataset.style === style);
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
          `正在预翻译整页（${Math.min(i + chunk.length, todo.length)}/${todo.length}）…`,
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
          throw new Error(reply?.result?.error || reply?.error || "预翻译失败");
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
      showToast("正在离线打包网页（保留 3D 与资源）…");
      try {
        const cap = await chrome.runtime.sendMessage({
          lc: "captureOffline",
          url,
          title: document.title,
        });
        if (!cap?.ok) throw new Error(cap?.error || "离线抓取失败");
        const blocks = collectBlocks(document.body);
        if (blocks.length) await pretranslateAll(blocks);
        showToast(
          `已离线保存（${cap.result.snapshot.assetCount} 个资源）并完成双语预翻 ✓`,
        );
      } catch (e) {
        showToast(e.message || "离线保存失败");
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
        if (!res?.ok) throw new Error(res?.error || "导出拾页失败");
        if (res.result.writtenToShared) {
          showToast("已导出双语版到拾页目录 StudyDeck-Inbox ✓");
        } else {
          showToast("已生成双语 Markdown，正在下载（可在拾页→手机文件导入）");
          window.open(res.result.downloadUrl, "_blank", "noopener");
        }
      } catch (e) {
        showToast(e.message || "导出拾页失败");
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
      toastEl.hidden = true;
      lookupBtn = document.createElement("button");
      lookupBtn.className = "lookup";
      lookupBtn.type = "button";
      lookupBtn.textContent = "语 · 查词与笔记";
      lookupBtn.hidden = !selectionHandler;
      lookupBtn.onclick = () => {
        const fn = selectionHandler;
        setSelectionAction(null);
        fn?.();
      };
      menuEl = document.createElement("div");
      menuEl.className = "menu";
      menuEl.hidden = true;
      const title = document.createElement("div");
      title.className = "menu-title";
      title.textContent = "译文样式";
      menuEl.append(title);
      for (const [key, label] of [
        ["quote", "森绿引用线"],
        ["blur", "模糊学习模式"],
        ["dim", "柔和弱化"],
      ] as const) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.style = key;
        b.textContent = label;
        b.onclick = () => {
          setStyle(key);
          menuEl!.hidden = true;
          void chrome.runtime
            .sendMessage({ lc: "saveStyle", style: key })
            .catch(() => {});
        };
        menuEl.append(b);
      }
      const sep = document.createElement("div");
      sep.className = "sep";
      menuEl.append(sep);
      const offTitle = document.createElement("div");
      offTitle.className = "menu-title";
      offTitle.textContent = "离线与拾页";
      menuEl.append(offTitle);
      for (const [label, action] of [
        ["离线保存（保留 3D）", () => saveOfflinePack()],
        ["存双语版到拾页 (.md)", () => exportToStudyDeck()],
        [
          "打开离线书架",
          () =>
            chrome.runtime.sendMessage({ lc: "open", target: "offlineShelf" }),
        ],
      ] as const) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.onclick = () => {
          menuEl!.hidden = true;
          void action();
        };
        menuEl.append(b);
      }
      const sep2 = document.createElement("div");
      sep2.className = "sep";
      menuEl.append(sep2);
      for (const [label, action] of [
        [
          "学习资料库",
          () => chrome.runtime.sendMessage({ lc: "open", target: "library" }),
        ],
        [
          "翻译与模型设置",
          () => chrome.runtime.sendMessage({ lc: "open", target: "options" }),
        ],
        [
          "暂时隐藏悬浮球",
          () => {
            hidden = true;
            destroy();
          },
        ],
      ] as const) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.onclick = () => {
          menuEl!.hidden = true;
          void action();
        };
        menuEl.append(b);
      }
      const pill = document.createElement("div");
      pill.className = "pill";
      mainBtn = document.createElement("button");
      mainBtn.className = "main";
      mainBtn.type = "button";
      mainBtn.title = "开关 Marginway 双语对照";
      mainBtn.onclick = () => void toggle();
      const more = document.createElement("button");
      more.className = "more";
      more.type = "button";
      more.textContent = "⋯";
      more.setAttribute("aria-label", "更多双语阅读选项");
      more.onclick = () => {
        menuEl!.hidden = !menuEl!.hidden;
      };
      pill.append(mainBtn, more);
      stack.append(toastEl, lookupBtn, menuEl, pill);
      sr.append(st, stack);
      document.documentElement.append(host);
      updateFab();
      void chrome.runtime
        .sendMessage({ lc: "pageConfig" })
        .then((r) => {
          if (!r?.ok || !r.result) return;
          sideorbConnected = Boolean(r.result.hasSideOrb);
          if (r.result.translationStyle) setStyle(r.result.translationStyle);
          const useSideOrb =
            r.result.translationProvider === "sideorb" ||
            (r.result.translationProvider === "auto" &&
              sideorbConnected &&
              !r.result.hasAiKey);
          if (useSideOrb) {
            batchSize = 10;
            pendingLabel = "SideOrb 本机大脑精翻中…";
          }
        })
        .catch(() => {});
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
