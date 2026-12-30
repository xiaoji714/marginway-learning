(() => {
  if (globalThis.LC) return;
  const call = async (message: DataRecord) => {
    const r = await chrome.runtime.sendMessage(message);
    if (!r?.ok) throw new Error(r?.error || "扩展已更新，请刷新页面");
    return r.result;
  };
  const api = (command: string, params: DataRecord = {}) => {
    const canonical =
      document
        .querySelector<HTMLMetaElement>('meta[name="marginway-canonical"]')
        ?.content?.trim() || "";
    return call({
      lc: "rpc",
      command,
      params: canonical ? { ...params, canonicalUrl: canonical } : params,
    });
  };
  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string | null,
    cls?: string,
  ) => {
    const x = document.createElement(tag);
    if (text != null) x.textContent = text;
    if (cls) x.className = cls;
    return x;
  };
  const button = (label: string, handler: (event: MouseEvent) => unknown) => {
    const b = el("button", label);
    b.type = "button";
    b.onclick = handler;
    return b;
  };
  const time = (s: number) =>
    `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  async function all(command: string, params: DataRecord = {}) {
    let items: DataRecord[] = [],
      offset = 0;
    while (true) {
      const r = await api(command, { ...params, offset, limit: 200 });
      items.push(...r.items);
      if (r.next == null) return items;
      offset = r.next;
    }
  }
  async function waitJob(id: string, onStatus?: (status: string) => void) {
    for (let i = 0; i < 240; i++) {
      const j = await api("jobs.get", { id });
      if (j.status === "done") return j;
      if (["error", "cancelled"].includes(j.status))
        throw new Error(j.error || "任务已取消");
      onStatus?.(j.status);
      await new Promise((r) => setTimeout(r, 750));
    }
    throw new Error("任务仍在执行，可在「语境 → 任务状态」查看进度");
  }
  const isCaption = (a: DataRecord) =>
    a.origin === "import" &&
    a.createdBy?.id === "supadata" &&
    Number.isFinite(a.start);
  function captionFailure(
    container: HTMLElement,
    message: string,
    retry: () => unknown,
    resource: DataRecord,
  ) {
    const box = el("div", null, "lc-caption-error");
    box.setAttribute("role", "alert");
    box.style.cssText = "line-height:1.6;overflow-wrap:anywhere;color:var(--error)";
    box.append(el("strong", "字幕获取失败"), el("p", message));
    const actions = el("div", null, "lc-row");
    actions.style.cssText =
      "display:flex;flex-wrap:wrap;gap:8px;margin-top:12px";
    const copy = button("复制诊断信息", async () => {
      const text = `SideOrb 阅读助手 · 字幕诊断\n视频：${resource.url}\n阶段：获取原生字幕\n错误：${message}`;
      copy.textContent = (await clipboard(text, box))
        ? "已复制"
        : "复制失败，请重试";
    });
    actions.append(button("重试获取", retry), copy);
    box.append(actions);
    container.replaceChildren(box);
  }
  const css = `
:host {
  all: initial;
  color-scheme: light dark;
  --surface:#fff; --well:#f4f4f2; --line:#dfdfda; --ink:#141518; --muted:#5f626b;
  --accent:#1e5631; --soft:#e3f0e8; --error:#b42318; --shadow:#10111429;
  font:14px/1.6 system-ui,-apple-system,sans-serif;
  font-variant-numeric:tabular-nums;
  color:var(--ink);
}
@media (prefers-color-scheme:dark) {
  :host {
    --surface:#1c1d21; --well:#101114; --line:#2d2f36; --ink:#f4f4f2; --muted:#9a9ca4;
    --accent:#34d399; --soft:#163429; --error:#ff978e; --shadow:#0008;
  }
  .lc-icon { filter:brightness(0) invert(.96); }
}
* { box-sizing:border-box; }
[hidden] { display:none!important; }
button,input,textarea { font:inherit; font-variant-numeric:tabular-nums; }
button {
  display:inline-flex; align-items:center; justify-content:center; gap:6px;
  min-height:42px; min-width:40px; padding:6px 12px;
  color:var(--ink); background:var(--surface); border:1px solid var(--line);
  border-radius:99px; cursor:pointer; touch-action:manipulation;
  font-size:13px; font-weight:550;
  transition:transform 200ms cubic-bezier(.2,0,0,1),background-color 150ms;
}
button:enabled:hover { background:var(--well); }
button:enabled:active { transform:scale(.96); transition-duration:80ms; }
button:disabled { opacity:.55; cursor:wait; }
:is(button,input,textarea,a):focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
textarea,input {
  width:100%; padding:10px 12px; background:var(--well); border:1px solid var(--line);
  border-radius:14px; color:var(--ink); font-size:16px; font-weight:400;
}
textarea { display:block; resize:vertical; margin-top:8px; min-height:76px; }
textarea::placeholder { color:var(--muted); }
.lc-card {
  padding:0 16px 16px; max-height:80dvh; overflow:auto; overscroll-behavior:contain;
  color:var(--ink); background:var(--surface); border:1px solid var(--line);
  border-radius:18px; box-shadow:0 12px 50px var(--shadow); overflow-wrap:anywhere;
  container-type:inline-size;
}
.lc-row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.lc-muted,.lc-explanation,.lc-agent-hint { color:var(--muted); font-size:13px; }
.lc-text { white-space:pre-wrap; user-select:text; }
.lc-head {
  position:sticky; top:0; z-index:1; justify-content:space-between;
  padding-block:8px; background:var(--surface);
}
.lc-head strong { font-size:14px; font-weight:600; color:var(--muted); }
.lc-head button { border-color:transparent; padding-inline:8px; flex-shrink:0; }
.lc-icon { width:16px; height:16px; flex-shrink:0; }
.lc-word-section,.lc-context-section { padding-bottom:12px; border-bottom:1px solid var(--line); }
.lc-word { font-size:30px; line-height:1.2; font-weight:700; }
.lc-definition-row { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:start; gap:10px; margin-top:10px; }
.lc-meaning { white-space:pre-wrap; font-size:16px; line-height:1.55; }
.lc-meaning:empty { display:none; }
.lc-definition { font-size:19px; font-weight:600; line-height:1.5; }
.lc-primary,.lc-primary:enabled:hover { background:var(--ink); color:var(--surface); border-color:transparent; }
.lc-primary .lc-icon { filter:brightness(0) invert(1); }
@media (prefers-color-scheme:dark) { .lc-primary .lc-icon { filter:brightness(0); } }
.lc-primary[data-saved=true] { opacity:1; cursor:default; color:var(--accent); background:var(--soft); }
.lc-context-section,.lc-note-section { padding-top:12px; }
.lc-context-head { justify-content:space-between; }
.lc-quote {
  margin:6px 0; padding:10px 12px; background:var(--well);
  border-left:3px solid var(--accent); border-radius:0 12px 12px 0;
  white-space:pre-wrap; max-height:160px; overflow:auto; line-height:1.7;
}
.lc-quote:last-child { margin-bottom:0; }
.lc-card mark { color:var(--accent); background:var(--soft); border-radius:3px; padding:1px 2px; font-weight:650; }
.lc-source { display:inline-flex; align-items:center; justify-content:center; min-width:40px; min-height:40px; color:var(--accent); font-size:13px; text-underline-offset:3px; }
.lc-note-label { display:block; font-weight:600; }
.lc-footer { display:grid; grid-template-columns:1fr 1.35fr; gap:8px; margin-top:12px; }
.lc-footer button { padding-inline:6px; }
.lc-ask,.lc-ask:enabled:hover { grid-column:1/-1; min-height:44px; color:#141518; background:#ff5a1f; border-color:transparent; font-size:14px; font-weight:650; }
.lc-ask .lc-icon { filter:brightness(0); }
.lc-note-section .lc-quote { max-height:45dvh; margin-top:12px; }
.lc-note-section .lc-quote button { margin-top:8px; }
.lc-agent-hint { margin-top:8px; font-size:12px; }
.lc-status { white-space:pre-wrap; font-size:13px; color:var(--accent); margin-top:8px; }
.lc-error { color:var(--error); }
.lc-status:empty { display:none; }
@container (width < 265px) {
  .lc-definition-row,.lc-footer { grid-template-columns:1fr; }
  .lc-word { font-size:25px; }
}
@media (max-height:360px) { .lc-head { position:static; } }
@media (prefers-reduced-motion:reduce) { button,button:enabled:active { transition:none; transform:none; } }
`;
  async function clipboard(text: string, container: HTMLElement | ShadowRoot) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = el("textarea");
      area.value = text;
      area.readOnly = true;
      container.append(area);
      area.select();
      return document.execCommand("copy");
    }
  }
  function discussionCard({
    container,
    resource,
    anchor,
    selected,
    translation = "",
    sideorb = false,
    close,
    pause,
    resume,
  }: CardOptions) {
    let lookup = "",
      lookupFor = "",
      collected = false,
      disposed = false,
      lookupSequence = 0,
      lookupTimer: ReturnType<typeof setTimeout> | undefined;
    const selectionText = (selected || "").trim();
    const token = crypto.randomUUID();
    pause?.(token);
    const card = el("section", null, "lc-card");
    card.setAttribute("aria-label", "学习选区");
    card.addEventListener("mouseup", (e) => e.stopPropagation());
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      lookupSequence++;
      clearTimeout(lookupTimer);
      card.remove();
      resume?.(token);
      close?.();
    };
    card.dispose = dispose;
    const icon = (b: HTMLButtonElement, name: string) => {
      if (chrome.runtime.getURL) {
        const img = el("img", null, "lc-icon");
        img.src = chrome.runtime.getURL(`icons/${name}.svg`);
        img.alt = "";
        b.prepend(img);
      }
      return b;
    };
    const head = el("div", null, "lc-row lc-head");
    const heading = el("strong", "SideOrb · 语境");
    head.append(
      heading,
      button("关闭", (e) => {
        e.stopPropagation();
        container.getSelection?.()?.removeAllRanges?.();
        window.getSelection()?.removeAllRanges?.();
        dispose();
      }),
    );
    card.append(head);
    const wordSection = el("div", null, "lc-word-section");
    const wordRow = el("div", null, "lc-row lc-word-row");
    const word = el("strong", selectionText, "lc-word");
    wordRow.append(word);
    wordSection.append(wordRow);
    const explanation = el("div", "AI 释义", "lc-explanation");
    const meaning = el("div", null, "lc-meaning");
    meaning.setAttribute("aria-live", "polite");
    const wordActions = el("div", null, "lc-row lc-word-actions");
    const result = el("div", null, "lc-status");
    result.setAttribute("role", "status");
    result.setAttribute("aria-live", "polite");
    const busy = async (b: HTMLButtonElement, fn: () => Promise<void>) => {
      b.disabled = true;
      try {
        result.classList.remove("lc-error");
        await fn();
      } catch (e) {
        if (!disposed) {
          result.textContent = e.message;
          result.classList.add("lc-error");
        }
      } finally {
        b.disabled = b === collect && collected;
      }
    };
    const collect = icon(
      button("收藏生词", () =>
        busy(collect, async () => {
          if (!selectionText || collected) return;
          const selectedWord = selectionText;
          await api("vocabulary.save", {
            anchorId: anchor.id,
            word: selectedWord,
            meaning: lookupFor === selectedWord ? lookup : "",
            operationId: crypto.randomUUID(),
          });
          if (disposed) return;
          collected = true;
          result.textContent = "";
          renderCollection();
        }),
      ),
      "bookmark-simple",
    );
    collect.className = "lc-primary";
    wordActions.append(collect);
    const definitionRow = el("div", null, "lc-definition-row");
    definitionRow.append(meaning, wordActions);
    wordSection.append(definitionRow, explanation);
    card.append(wordSection);
    const contextSection = el("div", null, "lc-context-section");
    const contextHead = el("div", null, "lc-row lc-context-head");
    contextHead.append(el("span", "原文语境", "lc-muted"));
    const quote = el("div", anchor.context || anchor.quote, "lc-quote");
    const translatedLabel = el("div", "中文翻译", "lc-muted");
    const translated = el("div", translation, "lc-quote lc-translation");
    translated.hidden = translatedLabel.hidden = !translation;
    const source = el("a", null, "lc-source");
    if (anchor.start != null)
      source.append(el("span", time(anchor.start), "lc-source-time"));
    try {
      const u = new URL(resource.url);
      if (["http:", "https:"].includes(u.protocol)) {
        if (anchor.start != null)
          u.searchParams.set("t", String(Math.floor(anchor.start)));
        source.href = u.href;
        source.target = "_blank";
        source.rel = "noopener";
      }
    } catch {}
    source.title = `在视频中查看 ${time(anchor.start || 0)}`;
    if (anchor.start != null && source.hasAttribute("href"))
      contextHead.append(source);
    contextSection.append(contextHead, quote, translatedLabel, translated);
    card.append(contextSection);
    const noteSection = el("div", null, "lc-note-section");
    const noteLabel = el("label", "我的想法", "lc-note-label");
    const note = el("textarea");
    note.placeholder = "写下理解，或想继续讨论的问题…";
    note.setAttribute("aria-label", "我的笔记");
    noteLabel.append(note);
    noteSection.append(noteLabel);
    const footer = el("div", null, "lc-footer");
    const save = icon(
      button("保存笔记", () =>
        busy(save, async () => {
          const text = note.value;
          if (!text.trim()) {
            note.focus();
            throw new Error("先写下想法，再保存笔记");
          }
          await api("notes.append", {
            anchorId: anchor.id,
            text,
            operationId: crypto.randomUUID(),
          });
          result.textContent = "笔记已保存，已关联原文位置";
          if (note.value === text) note.value = "";
        }),
      ),
      "note",
    );
    const discuss = icon(
      button("在 Agent 中讨论", () =>
        busy(discuss, async () => {
          const d = await api("discussions.create", {
            anchorId: anchor.id,
            question:
              note.value || `我想理解“${selectionText || anchor.quote}”`,
            selected: selectionText || anchor.quote,
            selectionTranslation:
              lookupFor === (selectionText || anchor.quote) ? lookup : "",
            operationId: crypto.randomUUID(),
          });
          const x = await api("context.export", {
            anchorId: anchor.id,
            discussionId: d.id,
          });
          if (await clipboard(x.prompt, card))
            result.textContent =
              "讨论上下文已复制，请粘贴到 Agent 中继续讨论。";
          else result.textContent = "请手动复制下方内容";
        }),
      ),
      "chat-circle-dots",
    );
    discuss.title = "复制上下文，粘贴到 Agent 中继续讨论";
    const sideorbBox = el("div", null, "lc-quote");
    sideorbBox.hidden = true;
    const sideorbBody = el("div", "", "lc-text");
    let lastSideOrbQa = "";
    const saveReply = button("存入笔记", () =>
      busy(saveReply, async () => {
        await api("notes.append", {
          anchorId: anchor.id,
          text: lastSideOrbQa,
          operationId: crypto.randomUUID(),
        });
        result.textContent = "SideOrb 回答已存入笔记";
      }),
    );
    sideorbBox.append(sideorbBody, saveReply);
    const askSideOrb = icon(
      button("问 SideOrb", () =>
        busy(askSideOrb, async () => {
          const target = selectionText || anchor.quote;
          const q = note.value.trim() || `请结合上下文解释“${target}”`;
          result.textContent = "SideOrb 大脑正在回答…";
          const r = await call({
            lc: "askSideOrb",
            question: q,
            selected: target,
            context: anchor.context || anchor.quote,
            title: resource.title,
            url: resource.url,
          });
          lastSideOrbQa = `问 SideOrb：${q}\n${r.answer}`;
          sideorbBody.textContent = r.answer;
          sideorbBox.hidden = false;
          result.textContent = "SideOrb 已回复";
        }),
      ),
      "chat-circle-dots",
    );
    askSideOrb.className = "lc-ask";
    askSideOrb.hidden = !sideorb;
    footer.append(save, discuss, askSideOrb);
    noteSection.append(
      footer,
      sideorbBox,
      el("div", "「在 Agent 中讨论」会复制上下文，粘贴给 Agent 即可继续。", "lc-agent-hint"),
      result,
    );
    card.append(noteSection);
    function highlight() {
      const text = anchor.context || anchor.quote;
      quote.replaceChildren();
      const at = selectionText
        ? text.toLowerCase().indexOf(selectionText.toLowerCase())
        : -1;
      if (at < 0) {
        quote.textContent = text;
        return;
      }
      quote.append(
        document.createTextNode(text.slice(0, at)),
        el("mark", text.slice(at, at + selectionText.length)),
        document.createTextNode(text.slice(at + selectionText.length)),
      );
    }
    wordSection.hidden = !selectionText;
    heading.textContent = selectionText ? "SideOrb · 语境" : "记录想法";
    function renderCollection() {
      collect.textContent = collected
        ? "已收藏"
        : selectionText && !/\s/.test(selectionText)
          ? "收藏生词"
          : "收藏选中内容";
      collect.disabled = !selectionText || collected;
      collect.dataset.saved = String(collected);
      if (collected) {
        const check = el("span", "✓");
        check.setAttribute("aria-hidden", "true");
        collect.prepend(check);
      } else icon(collect, "bookmark-simple");
    }
    collect.setAttribute("aria-live", "polite");
    renderCollection();
    if (selectionText)
      void all("occurrences.list", { resourceId: resource.id })
        .then((items) => {
          if (disposed || collected) return;
          if (
            items.some(
              (item) =>
                item.anchorId === anchor.id && item.word === selectionText,
            )
          ) {
            collected = true;
            renderCollection();
          }
        })
        .catch(() => {
          /* Saving remains idempotent if status lookup is unavailable. */
        });
    highlight();
    async function translateSelection() {
      clearTimeout(lookupTimer);
      const requested = selectionText;
      if (!requested || disposed) return;
      const seq = ++lookupSequence;
      const stale = () => disposed || seq !== lookupSequence;
      const target = meaning;
      target.textContent = "正在翻译…";
      try {
        const job = await api("jobs.submit", {
          type: "lookup",
          resourceId: resource.id,
          anchorId: anchor.id,
          text: requested,
          operationId: crypto.randomUUID(),
        });
        for (let i = 0; i < 240; i++) {
          if (stale()) return;
          const done = await api("jobs.get", { id: job.id });
          if (done.status === "done") {
            if (stale()) return;
            const text = done.result || "";
            {
              const lines = text.trim().split(/\n+/);
              target.replaceChildren(
                el("div", lines.shift() || "", "lc-definition"),
              );
              // The full context translation has its own section below.
              // Older lookup jobs may contain additional sentence translations.
              explanation.textContent = "AI 释义";
            }
            {
              lookup = text;
              lookupFor = requested;
            }
            return;
          }
          if (["error", "cancelled"].includes(done.status))
            throw new Error(done.error || "翻译未完成");
          await new Promise((r) => setTimeout(r, 750));
        }
        throw new Error("翻译仍在执行，可稍后重新划词");
      } catch (e) {
        if (!stale()) {
          target.textContent = e.message;
        }
      }
    }
    if (selectionText)
      lookupTimer = setTimeout(() => void translateSelection(), 0);
    container.append(card);
    return card;
  }

  globalThis.LC = {
    call,
    api,
    el,
    button,
    time,
    all,
    waitJob,
    isCaption,
    captionFailure,
    css,
    discussionCard,
    clipboard,
  };
})();
