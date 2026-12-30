/** Browser-local store adapter implementing Marginway RPC commands without a desktop Native Host. */
(() => {
  const DB_KEY = "marginway_local_db";
  const HUMAN = {
    origin: "human",
    createdBy: { id: "browser-local", name: "本机浏览器" },
  };
  let notify: () => void = () => {};
  interface LocalDb {
    objects: Record<string, DataRecord>;
    history: Record<string, DataRecord[]>;
    operations: Record<string, { request: string; id: string; index: number }>;
  }
  async function loadDb(): Promise<LocalDb> {
    const raw = (await chrome.storage.local.get(DB_KEY))[DB_KEY] as
      Partial<LocalDb> | undefined;
    return {
      ...raw,
      objects: { ...raw?.objects },
      history: { ...raw?.history },
      operations: { ...raw?.operations },
    };
  }
  async function saveDb(db: LocalDb) {
    await chrome.storage.local.set({ [DB_KEY]: db });
    notify();
  }
  const now = () => new Date().toISOString();
  function put(db: LocalDb, record: DataRecord): DataRecord {
    const next: DataRecord = { ...record, updatedAt: now() };
    db.objects[next.id] = next;
    const hist = db.history[next.id] || [];
    db.history[next.id] = [...hist, next];
    return next;
  }
  function values(db: LocalDb) {
    return Object.values(db.objects).sort((a, b) =>
      String(b.updatedAt).localeCompare(String(a.updatedAt)),
    );
  }
  function paginate(items: DataRecord[], p: DataRecord) {
    const offset = Math.max(0, Number(p.offset) || 0);
    const limit = Math.min(200, Math.max(1, Number(p.limit) || 100));
    return {
      items: items.slice(offset, offset + limit),
      total: items.length,
      offset,
      next: offset + limit < items.length ? offset + limit : null,
    };
  }
  function requireRecord(db: LocalDb, id: string) {
    const rec = db.objects[id];
    if (!rec) throw new Error("记录不存在");
    return rec;
  }
  function hidden(db: LocalDb, record: DataRecord) {
    return (
      record.deleted ||
      db.objects[record.resourceId]?.deleted ||
      db.objects[record.vocabularyId]?.deleted
    );
  }
  function active(db: LocalDb, record: DataRecord) {
    if (hidden(db, record))
      throw new Error("记录或所属资料已删除，请先从回收站恢复");
    return record;
  }
  function revise(db: LocalDb, record: DataRecord, patch: DataRecord) {
    return put(db, {
      ...record,
      ...patch,
      revision: (record.revision || 1) + 1,
    });
  }
  function tags(values: unknown[]) {
    return values
      .slice(0, 20)
      .map((v) => (typeof v === "string" ? v.slice(0, 60) : ""));
  }
  function wordText(value: unknown, previous?: string) {
    const word = typeof value === "string" ? value.trim() : "";
    if (!word) throw new Error("词条不能为空");
    // page.ts allows a full 2,000-character selection. Older local entries may
    // be longer and must survive a meaning-only edit without losing their tail.
    if (word.length > 2000 && word !== previous)
      throw new Error("词条最多 2000 个字符，请缩短选文后再保存");
    return word;
  }
  function findWord(
    db: LocalDb,
    word: string,
    language = "en",
    except?: string,
  ) {
    return Object.values(db.objects).find(
      (v) =>
        v.kind === "vocabulary" &&
        v.id !== except &&
        (v.language || "en") === language &&
        v.word.toLocaleLowerCase() === word.toLocaleLowerCase(),
    );
  }
  function pendingJob(record: DataRecord) {
    return (
      record.kind === "job" && ["queued", "running"].includes(record.status)
    );
  }
  function listRecords(db: LocalDb, cmd: string, p: DataRecord) {
    const kinds: Record<string, string> = {
      resources: "resource",
      anchors: "anchor",
      notes: "note",
      vocabulary: "vocabulary",
      occurrences: "occurrence",
      reviews: "review",
      jobs: "job",
      translations: "translation",
    };
    const prefix = cmd.split(".")[0]!;
    let list = values(db);
    if (cmd === "trash.list") list = list.filter((x) => x.deleted);
    else if (cmd === "activity.list")
      list = list.filter(
        (x) =>
          ["occurrence", "note", "review"].includes(x.kind) &&
          (x.origin === "human" ||
            (x.kind === "review" && x.feedbackSource === "user-confirmed")),
      );
    else if (cmd === "search")
      list = list.filter((x) => !["job", "translation"].includes(x.kind));
    else {
      const kind = kinds[prefix];
      if (!kind) throw new Error("未知命令");
      list = list.filter((x) => x.kind === kind);
    }
    if (cmd !== "trash.list") {
      list = list.filter((x) => !hidden(db, x));
      if (!p.includeArchived) list = list.filter((x) => !x.archived);
    }
    if (p.resourceId)
      list = list.filter(
        (x) => x.resourceId === p.resourceId || x.id === p.resourceId,
      );
    if (p.vocabularyId)
      list = list.filter((x) => x.vocabularyId === p.vocabularyId);
    if (p.query) {
      const q = String(p.query).toLocaleLowerCase();
      list = list.filter((x) =>
        JSON.stringify(x).toLocaleLowerCase().includes(q),
      );
    }
    if (p.due)
      list = list.filter((x) => !x.dueAt || Date.parse(x.dueAt) <= Date.now());
    if (cmd === "activity.list")
      list = list.map((item) => ({
        id: item.id,
        kind: item.kind,
        createdAt: item.createdAt,
        origin: item.origin,
        createdBy: item.createdBy,
        resourceId: item.resourceId,
        feedbackSource: item.feedbackSource,
      }));
    return paginate(list, p);
  }

  function review(db: LocalDb, p: DataRecord) {
    const word = active(db, requireRecord(db, p.vocabularyId));
    if (
      word.kind !== "vocabulary" ||
      !["again", "hard", "good"].includes(p.rating)
    )
      throw new Error("复习参数无效");
    if (p.feedbackSource !== undefined && p.feedbackSource !== "user-confirmed")
      throw new Error("feedbackSource 必须是 user-confirmed");
    if (p.expectedRevision !== undefined && p.expectedRevision !== word.revision)
      throw new Error("复习卡已更新，请刷新后再评分");
    const days =
      p.rating === "again"
        ? 0
        : p.rating === "hard"
          ? 1
          : Math.max(2, (word.intervalDays || 1) * 2);
    const result = put(db, {
      id: "rev_" + crypto.randomUUID(),
      kind: "review",
      vocabularyId: word.id,
      rating: p.rating,
      ...(p.feedbackSource ? { feedbackSource: p.feedbackSource } : {}),
      createdAt: now(),
      revision: 1,
      ...HUMAN,
    });
    revise(db, word, {
      intervalDays: days,
      dueAt: new Date(
        Date.now() + (days ? days * 86400000 : 600000),
      ).toISOString(),
    });
    return result;
  }

  function edit(db: LocalDb, command: string, p: DataRecord) {
    const record = requireRecord(db, p.id);
    // Older local clients did not send expectedRevision.
    if (
      p.expectedRevision !== undefined &&
      p.expectedRevision !== record.revision
    )
      throw new Error("记录已更新，请重新读取");
    if (command === "records.setDeleted") {
      if (
        !["resource", "vocabulary", "occurrence", "note"].includes(record.kind)
      )
        throw new Error("只能删除或恢复资源、词条、笔记和词汇语境");
      if (typeof p.deleted !== "boolean")
        throw new Error("deleted 必须为布尔值");
      if (!p.deleted) active(db, { ...record, deleted: false });
      if (Boolean(record.deleted) === p.deleted) return record;
      if (p.deleted && record.kind === "resource")
        for (const job of Object.values(db.objects))
          if (job.resourceId === record.id && pendingJob(job))
            revise(db, job, { status: "cancelled" });
      return revise(db, record, {
        deleted: p.deleted,
        deletedAt: p.deleted ? now() : null,
      });
    }
    active(db, record);
    if (command === "resources.update" && record.kind === "resource")
      return revise(db, record, {
        ...(p.title?.trim() ? { title: p.title.trim().slice(0, 500) } : {}),
        ...(Array.isArray(p.tags) ? { tags: tags(p.tags) } : {}),
      });
    if (command === "notes.update" && record.kind === "note") {
      const text = String(p.text || "").trim();
      if (!text) throw new Error("笔记不能为空");
      return revise(db, record, { text });
    }
    if (command === "occurrences.update" && record.kind === "occurrence")
      return revise(db, record, {
        meaning: String(p.meaning || "")
          .slice(0, 4000)
          .trim(),
      });
    if (command === "vocabulary.update" && record.kind === "vocabulary") {
      const word = wordText(p.word ?? record.word, record.word);
      if (findWord(db, word, record.language, record.id))
        throw new Error("该词条已存在，请在「生词」中编辑已有词条");
      if (word !== record.word)
        for (const o of Object.values(db.objects))
          if (o.kind === "occurrence" && o.vocabularyId === record.id)
            revise(db, o, { word });
      return revise(db, record, {
        word,
        normalized: word.toLocaleLowerCase(),
        ...(p.meaning != null ? { meaning: String(p.meaning).trim() } : {}),
      });
    }
    throw new Error("记录类型不匹配");
  }

  // Chrome storage has no read/modify/write transaction. Order mutations in this
  // service worker, while allowing a batch of post-write read requests to overlap.
  let writes: Promise<unknown> = Promise.resolve();
  const reads = new Set([
    "bridge.heartbeat",
    "records.get",
    "records.history",
    "jobs.get",
    "search",
    "stats",
    "status",
    "export",
    "context.export",
  ]);
  function localStoreRpc(command: string, p: DataRecord = {}) {
    const result = writes.then(() => execute(command, p));
    if (!reads.has(command) && !command.endsWith(".list"))
      writes = result.catch(() => {});
    return result;
  }
  async function execute(command: string, p: DataRecord) {
    if (command === "bridge.heartbeat") return { ok: true, mode: "local" };
    const db = await loadDb();
    if (command === "records.get") return requireRecord(db, p.id);
    if (command === "records.history") return db.history[p.id] || [];
    if (command === "stats" || command === "status") {
      const counts: Record<string, number> = {};
      for (const r of values(db))
        if (!hidden(db, r) && !r.archived)
          counts[r.kind] = (counts[r.kind] || 0) + 1;
      return command === "stats"
        ? counts
        : {
            schemaVersion: 1,
            database: "chrome.storage.local",
            ...counts,
            bridge: { mode: "local" },
          };
    }
    if (command === "export")
      return {
        schemaVersion: 1,
        exportedAt: now(),
        objects: values(db),
        history: Object.values(db.history).flat(),
      };
    if (command === "search" || command.endsWith(".list"))
      return listRecords(db, command, p);
    if (command === "resources.upsert") {
      const existing = values(db).find(
        (x) => x.kind === "resource" && x.url === p.url,
      );
      if (existing) return active(db, existing);
      const isVideo = String(p.url).includes("youtube.com/watch");
      const rec = put(db, {
        id: "res_" + crypto.randomUUID(),
        kind: "resource",
        type: isVideo ? "video" : "web",
        url: p.url,
        title: String(p.title || p.url).trim(),
        tags: Array.isArray(p.tags) ? tags(p.tags) : [],
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return rec;
    }
    if (command === "anchors.upsert") {
      active(db, requireRecord(db, p.resourceId));
      const context = p.context || p.quote;
      const prefix = p.prefix || "";
      const suffix = p.suffix || "";
      const start = p.start ?? null;
      const end = p.end ?? null;
      // Legacy captures may omit empty location fields. A zero-second caption
      // still has a location, unlike an un-timed selection in the article.
      const existing = values(db).find(
        (x) =>
          x.kind === "anchor" &&
          x.resourceId === p.resourceId &&
          x.quote === p.quote &&
          (x.prefix || "") === prefix &&
          (x.suffix || "") === suffix &&
          (x.start ?? null) === start &&
          (x.end ?? null) === end &&
          (x.context || x.quote) === context &&
          !x.deleted,
      );
      if (existing) return existing;
      const rec = put(db, {
        id: "anc_" + crypto.randomUUID(),
        kind: "anchor",
        resourceId: p.resourceId,
        quote: p.quote,
        context,
        prefix,
        suffix,
        start,
        end,
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return rec;
    }
    if (command === "notes.append") {
      const anchor = active(db, requireRecord(db, p.anchorId));
      const rec = put(db, {
        id: "not_" + crypto.randomUUID(),
        kind: "note",
        resourceId: anchor.resourceId,
        anchorId: anchor.id,
        text: String(p.text).trim(),
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return rec;
    }
    if (command === "vocabulary.save") {
      const anchor = active(db, requireRecord(db, p.anchorId));
      const word = wordText(p.word);
      const language = String(p.language || "en").slice(0, 20);
      let vocab = findWord(db, word, language);
      if (!vocab)
        vocab = put(db, {
          id: "voc_" + crypto.randomUUID(),
          kind: "vocabulary",
          word,
          normalized: word.toLocaleLowerCase(),
          language,
          intervalDays: 0,
          dueAt: now(),
          meaning: p.meaning || "",
          createdAt: now(),
          revision: 1,
          ...HUMAN,
        });
      active(db, vocab);
      const existing = Object.values(db.objects).find(
        (o) =>
          o.kind === "occurrence" &&
          o.vocabularyId === vocab.id &&
          o.anchorId === anchor.id &&
          o.word === word,
      );
      if (existing)
        return { vocabulary: vocab, occurrence: active(db, existing) };
      const occ = put(db, {
        id: "occ_" + crypto.randomUUID(),
        kind: "occurrence",
        vocabularyId: vocab.id,
        resourceId: anchor.resourceId,
        anchorId: anchor.id,
        word,
        meaning: p.meaning || "",
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return { vocabulary: vocab, occurrence: occ };
    }
    if (command === "discussions.create") {
      const anchor = active(db, requireRecord(db, p.anchorId));
      const rec = put(db, {
        id: "dis_" + crypto.randomUUID(),
        kind: "discussion",
        resourceId: anchor.resourceId,
        anchorId: anchor.id,
        question: p.question || "",
        selected: p.selected || "",
        selectionTranslation: p.selectionTranslation || "",
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return rec;
    }
    if (command === "context.export") {
      const anchor = active(db, requireRecord(db, p.anchorId));
      const resource = requireRecord(db, anchor.resourceId);
      const disc = p.discussionId ? db.objects[p.discussionId] : null;
      return {
        prompt: [
          `来源：${resource.title} (${resource.url})`,
          `原文：${anchor.context || anchor.quote}`,
          disc?.selected ? `选中：${disc.selected}` : "",
          disc?.question ? `问题：${disc.question}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      };
    }
    if (command === "jobs.submit") {
      active(db, requireRecord(db, p.resourceId));
      const rec = put(db, {
        id: "job_" + crypto.randomUUID(),
        kind: "job",
        type: p.type,
        status: "queued",
        resourceId: p.resourceId,
        anchorIds: p.anchorIds || (p.anchorId ? [p.anchorId] : []),
        text: p.text || "",
        seconds: p.seconds ?? null,
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return rec;
    }
    if (command === "jobs.claim") {
      const queued = Object.values(db.objects).find(
        (x) => x.kind === "job" && x.status === "queued" && !hidden(db, x),
      );
      if (!queued) return null;
      const claimed = put(db, {
        ...queued,
        status: "running",
        revision: queued.revision + 1,
      });
      await saveDb(db);
      return claimed;
    }
    if (command === "jobs.cancel") {
      const job = requireRecord(db, p.id);
      if (job.kind !== "job") throw new Error("需要任务 ID");
      if (!pendingJob(job)) return job;
      const cancelled = revise(db, job, { status: "cancelled" });
      await saveDb(db);
      return cancelled;
    }
    if (command === "jobs.complete") {
      const job = active(db, requireRecord(db, p.id));
      if (job.kind !== "job" || job.status !== "running")
        throw new Error("任务状态已改变");
      if (Array.isArray(p.translations)) {
        for (const item of p.translations)
          put(db, {
            id: "trn_" + item.id,
            kind: "translation",
            resourceId: job.resourceId,
            anchorId: item.id,
            text: item.text,
            createdAt: now(),
            revision: 1,
            ...HUMAN,
          });
      }
      if (Array.isArray(p.segments)) {
        for (const seg of p.segments)
          put(db, {
            id: "anc_" + crypto.randomUUID(),
            kind: "anchor",
            resourceId: job.resourceId,
            quote: seg.text,
            context: seg.text,
            start: seg.start,
            end: seg.start + seg.duration,
            createdAt: now(),
            revision: 1,
            origin: "import",
            createdBy: { id: "supadata", name: "Supadata" },
          });
      }
      const done = put(db, {
        ...job,
        status: p.error ? "error" : "done",
        result: p.text || "",
        error: p.error || "",
        revision: job.revision + 1,
      });
      await saveDb(db);
      return done;
    }
    if (command === "jobs.get") return requireRecord(db, p.id);
    if (command.endsWith(".delete") || command.endsWith(".restore")) {
      p = { ...p, deleted: command.endsWith(".delete") };
      command = "records.setDeleted";
    }
    if (
      command === "reviews.record" ||
      command === "records.setDeleted" ||
      command.endsWith(".update")
    ) {
      // Resolve a retry from its original revision, even after later edits or a worker restart.
      const key = p.operationId && "op:" + p.operationId;
      const previous = db.operations[key];
      const request = JSON.stringify([command, p]);
      if (previous) {
        if (previous.request !== request)
          throw new Error("同一 operationId 的请求内容不同");
        return db.history[previous.id]![previous.index];
      }
      const previousRecord = db.objects[p.id];
      const result =
        command === "reviews.record" ? review(db, p) : edit(db, command, p);
      if (result === previousRecord) return result;
      if (key)
        db.operations[key] = {
          request,
          id: result.id,
          index: db.history[result.id]!.length - 1,
        };
      await saveDb(db);
      return result;
    }
    throw new Error("未知命令");
  }
  Object.assign(globalThis, {
    localStoreRpc,
    localStoreSetNotifier: (fn: () => void) => {
      notify = fn;
    },
  });
})();
