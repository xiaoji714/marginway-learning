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
  }
  async function loadDb(): Promise<LocalDb> {
    const raw = (await chrome.storage.local.get(DB_KEY))[DB_KEY] as
      | Partial<LocalDb>
      | undefined;
    return {
      objects: raw?.objects ? { ...raw.objects } : {},
      history: raw?.history ? { ...raw.history } : {},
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
          !x.deleted &&
          ["occurrence", "note", "review"].includes(x.kind) &&
          x.origin === "human",
      );
    else if (cmd === "search")
      list = list.filter(
        (x) => !x.deleted && !["job", "translation"].includes(x.kind),
      );
    else {
      const kind = kinds[prefix];
      if (!kind) throw new Error("未知命令");
      list = list.filter((x) => x.kind === kind && !x.deleted);
    }
    if (cmd !== "trash.list" && !p.includeArchived)
      list = list.filter((x) => !x.archived);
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
    return paginate(list, p);
  }
  async function localStoreRpc(command: string, p: DataRecord = {}) {
    if (command === "bridge.heartbeat") return { ok: true, mode: "local" };
    const db = await loadDb();
    if (command === "records.get") return requireRecord(db, p.id);
    if (command === "records.history") return db.history[p.id] || [];
    if (command === "stats" || command === "status") {
      const counts: Record<string, number> = {};
      for (const r of values(db))
        if (!r.deleted && !r.archived) counts[r.kind] = (counts[r.kind] || 0) + 1;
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
        (x) => x.kind === "resource" && x.url === p.url && !x.deleted,
      );
      if (existing) return existing;
      const isVideo = String(p.url).includes("youtube.com/watch");
      const rec = put(db, {
        id: "res_" + crypto.randomUUID(),
        kind: "resource",
        type: isVideo ? "video" : "web",
        url: p.url,
        title: String(p.title || p.url).trim(),
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return rec;
    }
    if (command === "anchors.upsert") {
      const existing = values(db).find(
        (x) =>
          x.kind === "anchor" &&
          x.resourceId === p.resourceId &&
          x.quote === p.quote &&
          !x.deleted,
      );
      if (existing) return existing;
      const rec = put(db, {
        id: "anc_" + crypto.randomUUID(),
        kind: "anchor",
        resourceId: p.resourceId,
        quote: p.quote,
        context: p.context || p.quote,
        prefix: p.prefix || "",
        suffix: p.suffix || "",
        start: p.start ?? null,
        end: p.end ?? null,
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return rec;
    }
    if (command === "notes.append") {
      const anchor = requireRecord(db, p.anchorId);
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
      const anchor = requireRecord(db, p.anchorId);
      const key = String(p.word).trim().toLowerCase();
      let vocab = values(db).find(
        (x) => x.kind === "vocabulary" && x.normalized === key && !x.deleted,
      );
      if (!vocab)
        vocab = put(db, {
          id: "voc_" + crypto.randomUUID(),
          kind: "vocabulary",
          word: String(p.word).trim(),
          normalized: key,
          meaning: p.meaning || "",
          createdAt: now(),
          revision: 1,
          ...HUMAN,
        });
      const occ = put(db, {
        id: "occ_" + crypto.randomUUID(),
        kind: "occurrence",
        vocabularyId: vocab.id,
        resourceId: anchor.resourceId,
        anchorId: anchor.id,
        word: String(p.word).trim(),
        meaning: p.meaning || "",
        createdAt: now(),
        revision: 1,
        ...HUMAN,
      });
      await saveDb(db);
      return { vocabulary: vocab, occurrence: occ };
    }
    if (command === "discussions.create") {
      const anchor = requireRecord(db, p.anchorId);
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
      const anchor = requireRecord(db, p.anchorId);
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
        (x) => x.kind === "job" && x.status === "queued",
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
    if (command === "jobs.complete") {
      const job = requireRecord(db, p.id);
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
    if (command.endsWith(".update")) {
      const rec = requireRecord(db, p.id);
      const next = put(db, {
        ...rec,
        ...(p.title != null ? { title: String(p.title).trim() } : {}),
        ...(p.text != null ? { text: String(p.text).trim() } : {}),
        ...(p.meaning != null ? { meaning: String(p.meaning).trim() } : {}),
        revision: (rec.revision || 1) + 1,
      });
      await saveDb(db);
      return next;
    }
    if (command.endsWith(".delete") || command.endsWith(".restore")) {
      const rec = requireRecord(db, p.id);
      const next = put(db, {
        ...rec,
        deleted: command.endsWith(".delete"),
        revision: (rec.revision || 1) + 1,
      });
      await saveDb(db);
      return next;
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
