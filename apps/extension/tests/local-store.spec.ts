import { test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { runInContext } from "node:vm";
import { script, createContext } from "./support.js";

function fixture(storage: Record<string, any> = {}) {
  let notifications = 0;
  let time = Date.parse("2026-12-29T12:00:00.000Z");
  const ctx = createContext({
    Date: class extends Date {
      constructor(ms = time) {
        super(ms);
      }
      static now() {
        return time;
      }
    },
    crypto: { randomUUID },
    chrome: {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: storage[key] }),
          set: async (data: Record<string, any>) =>
            Object.assign(storage, data),
        },
      },
    },
  });
  runInContext(script("local-store"), ctx);
  ctx.localStoreSetNotifier(() => notifications++);
  return {
    rpc: (cmd: string, p?: any) => ctx.localStoreRpc(cmd, p),
    notifications: () => notifications,
    advance: (milliseconds: number) => {
      time += milliseconds;
    },
    storage,
  };
}

test("local store covers full Marginway RPC lifecycle without Native Host", async () => {
  const f = fixture();
  expect(await f.rpc("bridge.heartbeat")).toEqual({ ok: true, mode: "local" });
  expect(await f.rpc("records.history", { id: "missing" })).toEqual([]);
  await expect(f.rpc("records.get", { id: "missing" })).rejects.toThrow("记录不存在");
  await expect(f.rpc("bogus.list")).rejects.toThrow("未知命令");
  await expect(f.rpc("bogus.action")).rejects.toThrow("未知命令");

  const web = await f.rpc("resources.upsert", {
    url: "https://hft.md/learn/bayes/",
    title: "Bayes",
  });
  expect(web.type).toBe("web");
  expect((await f.rpc("resources.upsert", { url: "https://hft.md/learn/bayes/" })).id).toBe(web.id);
  const video = await f.rpc("resources.upsert", {
    url: "https://www.youtube.com/watch?v=abcdef12345",
  });
  expect(video.type).toBe("video");
  expect(video.title).toBe(video.url);

  const anchor = await f.rpc("anchors.upsert", {
    resourceId: web.id,
    quote: "Bayes theorem",
  });
  expect(anchor.context).toBe("Bayes theorem");
  expect(
    (await f.rpc("anchors.upsert", { resourceId: web.id, quote: "Bayes theorem" })).id,
  ).toBe(anchor.id);
  const anchor2 = await f.rpc("anchors.upsert", {
    resourceId: web.id,
    quote: "Prior",
    context: "Prior belief",
    prefix: "A ",
    suffix: " B",
    start: 1,
    end: 3,
  });
  expect(anchor2.start).toBe(1);

  const note = await f.rpc("notes.append", { anchorId: anchor.id, text: " Important note " });
  expect(note.text).toBe("Important note");

  const saved1 = await f.rpc("vocabulary.save", {
    anchorId: anchor.id,
    word: "Prior",
    meaning: "先验",
  });
  const saved2 = await f.rpc("vocabulary.save", {
    anchorId: anchor2.id,
    word: "prior",
  });
  expect(saved2.vocabulary.id).toBe(saved1.vocabulary.id);
  expect(saved2.occurrence.meaning).toBe("");
  const saved3 = await f.rpc("vocabulary.save", {
    anchorId: anchor2.id,
    word: "posterior",
  });
  expect(saved3.vocabulary.meaning).toBe("");

  const disc = await f.rpc("discussions.create", {
    anchorId: anchor.id,
    question: "Why?",
    selected: "Bayes",
    selectionTranslation: "贝叶斯",
  });
  const discEmpty = await f.rpc("discussions.create", { anchorId: anchor.id });
  expect(discEmpty.question).toBe("");

  const exported1 = await f.rpc("context.export", {
    anchorId: anchor.id,
    discussionId: disc.id,
  });
  expect(exported1.prompt).toContain("选中：Bayes");
  expect(exported1.prompt).toContain("问题：Why?");
  const exported2 = await f.rpc("context.export", { anchorId: anchor.id });
  expect(exported2.prompt).toContain("原文：Bayes theorem");
  f.storage.marginway_local_db.objects[anchor.id].context = "";
  expect(
    (await f.rpc("context.export", { anchorId: anchor.id })).prompt,
  ).toContain("原文：Bayes theorem");

  const job1 = await f.rpc("jobs.submit", {
    type: "lookup",
    resourceId: web.id,
    anchorId: anchor.id,
    text: "Bayes",
  });
  const job2 = await f.rpc("jobs.submit", {
    type: "translate",
    resourceId: video.id,
    anchorIds: [anchor2.id],
    seconds: 5,
  });
  const job3 = await f.rpc("jobs.submit", {
    type: "transcript",
    resourceId: video.id,
  });
  expect((await f.rpc("jobs.get", { id: job1.id })).status).toBe("queued");

  const claimed1 = await f.rpc("jobs.claim");
  expect(claimed1.id).toBe(job1.id);
  await f.rpc("jobs.complete", { id: claimed1.id, text: "贝叶斯" });
  const claimed2 = await f.rpc("jobs.claim");
  await f.rpc("jobs.complete", {
    id: claimed2.id,
    translations: [{ id: anchor2.id, text: "先验" }],
  });
  const claimed3 = await f.rpc("jobs.claim");
  await f.rpc("jobs.complete", {
    id: claimed3.id,
    segments: [{ text: "Line 1", start: 0, duration: 2 }],
    error: "partial",
  });
  expect(await f.rpc("jobs.claim")).toBeNull();

  expect((await f.rpc("stats")).resource).toBe(2);
  expect((await f.rpc("status")).database).toBe("chrome.storage.local");
  expect((await f.rpc("export")).objects.length).toBeGreaterThan(5);
  expect((await f.rpc("records.history", { id: job1.id })).length).toBe(3);

  expect((await f.rpc("notes.list", { resourceId: web.id, query: "important" })).items).toHaveLength(1);
  expect((await f.rpc("resources.list", { resourceId: web.id })).items).toHaveLength(1);
  expect(
    (await f.rpc("occurrences.list", { vocabularyId: saved1.vocabulary.id, offset: 0, limit: 1 })).next,
  ).toBe(1);
  expect((await f.rpc("activity.list")).items.length).toBeGreaterThan(0);
  expect((await f.rpc("search", { query: "bayes" })).items.length).toBeGreaterThan(0);
  expect((await f.rpc("translations.list", { resourceId: video.id })).items).toHaveLength(1);

  const updRes = await f.rpc("resources.update", { id: web.id, title: "Updated Bayes" });
  expect(updRes.title).toBe("Updated Bayes");
  const updNote = await f.rpc("notes.update", { id: note.id, text: "Edited" });
  expect(updNote.text).toBe("Edited");
  const updVoc = await f.rpc("vocabulary.update", { id: saved1.vocabulary.id, meaning: "先验概率" });
  expect(updVoc.meaning).toBe("先验概率");

  await f.rpc("notes.delete", { id: note.id });
  expect((await f.rpc("trash.list")).items.some((x: any) => x.id === note.id)).toBe(true);
  expect((await f.rpc("notes.list", { includeArchived: true })).items).toHaveLength(0);
  await f.rpc("notes.restore", { id: note.id });
  expect((await f.rpc("notes.list")).items).toHaveLength(1);

  // Verify default notifier before custom notifier and default revision branch
  f.storage.marginway_local_db.objects[note.id].revision = 0;
  f.storage.marginway_local_db.objects[note.id].archived = true;
  expect((await f.rpc("stats")).note).toBeUndefined();
  expect((await f.rpc("notes.list", { includeArchived: true })).items).toHaveLength(1);
  const revUpd = await f.rpc("notes.update", { id: note.id, text: "Re-edited" });
  expect(revUpd.revision).toBe(2);
  const delRev = await f.rpc("notes.delete", { id: note.id });
  expect(delRev.deleted).toBe(true);
  f.storage.marginway_local_db.objects[note.id].revision = 0;
  await f.rpc("notes.restore", { id: note.id });
  expect(f.notifications()).toBeGreaterThan(0);
});

test("local store works with default no-op notifier and default empty params", async () => {
  const storage: Record<string, any> = {};
  const ctx = createContext({
    crypto: { randomUUID },
    chrome: {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: storage[key] }),
          set: async (data: Record<string, any>) => Object.assign(storage, data),
        },
      },
    },
  });
  runInContext(script("local-store"), ctx);
  expect(await ctx.localStoreRpc("stats")).toEqual({});
  await ctx.localStoreRpc("resources.upsert", { url: "https://example.com/" });
});

async function learner() {
  const f = fixture();
  const resource = await f.rpc("resources.upsert", {
    url: "https://example.org/learn/",
    tags: ["A"],
  });
  const anchor = await f.rpc("anchors.upsert", {
    resourceId: resource.id,
    quote: "The prior probability.",
  });
  const saved = await f.rpc("vocabulary.save", {
    anchorId: anchor.id,
    word: "Prior",
    meaning: "先验",
  });
  return { ...f, resource, anchor, ...saved };
}

test("new and legacy words are due immediately; feedback advances the schedule once per operation", async () => {
  const f = await learner();
  const id = f.vocabulary.id;
  const due = (params = {}) =>
    f.rpc("vocabulary.list", { due: true, ...params });
  expect(f.vocabulary.intervalDays).toBe(0);
  expect(f.vocabulary.dueAt).toBe("2026-12-29T12:00:00.000Z");
  expect((await due()).total).toBe(1);
  const old = f.storage.marginway_local_db.objects[id];
  delete old.intervalDays;
  delete old.dueAt;
  delete old.language;
  delete old.normalized;
  expect((await due()).total).toBe(1);
  expect(
    (await f.rpc("vocabulary.save", { anchorId: f.anchor.id, word: "Prior" }))
      .occurrence.id,
  ).toBe(f.occurrence.id);
  const params = {
    vocabularyId: id,
    rating: "good",
    operationId: "review-1",
    feedbackSource: "user-confirmed",
  };
  const [feedback, replay] = await Promise.all([
    f.rpc("reviews.record", params),
    f.rpc("reviews.record", params),
  ]);
  expect(feedback).toMatchObject({
    kind: "review",
    rating: "good",
    origin: "human",
    feedbackSource: "user-confirmed",
    vocabularyId: id,
  });
  expect(replay).toEqual(feedback);
  expect(await fixture(f.storage).rpc("reviews.record", params)).toEqual(
    feedback,
  );
  await expect(
    f.rpc("reviews.record", { ...params, rating: "hard" }),
  ).rejects.toThrow("operationId");
  expect((await f.rpc("stats")).review).toBe(1);
  expect((await f.rpc("reviews.list", { vocabularyId: id })).items).toEqual([
    feedback,
  ]);
  expect(
    (await f.rpc("activity.list")).items.some((r: any) => r.id === feedback.id),
  ).toBe(true);
  expect((await due()).total).toBe(0);
  const day = 86400000;
  for (const [rating, delay, interval] of [
    ["good", 2 * day, 4],
    ["again", 4 * day, 0],
    ["hard", 600000, 1],
  ] as const) {
    f.advance(delay - 1);
    expect((await due()).total).toBe(0);
    f.advance(1);
    expect((await due()).total).toBe(1);
    await f.rpc("reviews.record", { vocabularyId: id, rating });
    expect((await f.rpc("records.get", { id })).intervalDays).toBe(interval);
  }
  const added = await f.rpc("vocabulary.save", {
    anchorId: f.anchor.id,
    word: "second",
  });
  expect(await due({ limit: 1 })).toMatchObject({
    items: [added.vocabulary],
    total: 1,
    next: null,
  });
  f.advance(day);
  expect(await due({ query: "Prior" })).toMatchObject({ total: 1 });
  expect((await f.rpc("reviews.list")).total).toBe(4);
  expect(await f.rpc("records.history", { id })).toHaveLength(5);
  const before = f.notifications();
  await expect(
    f.rpc("reviews.record", { vocabularyId: id, rating: "unknown" }),
  ).rejects.toThrow("复习参数无效");
  await expect(
    f.rpc("reviews.record", { vocabularyId: f.anchor.id, rating: "good" }),
  ).rejects.toThrow("复习参数无效");
  await expect(
    f.rpc("reviews.record", {
      ...params,
      operationId: "invalid",
      feedbackSource: "guess",
    }),
  ).rejects.toThrow("feedbackSource");
  expect(f.notifications()).toBe(before);
});

test("editing keeps word identity, all occurrences, separate meanings, tags and review history", async () => {
  const f = await learner();
  const id = f.vocabulary.id;
  const second = await f.rpc("anchors.upsert", {
    resourceId: f.resource.id,
    quote: "A different prior.",
  });
  const { occurrence } = await f.rpc("vocabulary.save", {
    anchorId: second.id,
    word: "prior",
    meaning: "已有",
  });
  const other = await f.rpc("vocabulary.save", {
    anchorId: f.anchor.id,
    word: "later",
  });
  expect(
    (
      await f.rpc("vocabulary.save", {
        anchorId: f.anchor.id,
        word: "later",
        language: "fr",
      })
    ).vocabulary.id,
  ).not.toBe(other.vocabulary.id);
  await f.rpc("reviews.record", { vocabularyId: id, rating: "hard" });
  const params = {
    id,
    word: " Earlier ",
    expectedRevision: 2,
    operationId: "edit-word",
  };
  const changed = await f.rpc("vocabulary.update", params);
  expect(changed).toMatchObject({
    id,
    word: "Earlier",
    normalized: "earlier",
    revision: 3,
    intervalDays: 1,
  });
  expect(await f.rpc("vocabulary.update", params)).toEqual(changed);
  expect(
    (await f.rpc("vocabulary.save", { anchorId: f.anchor.id, word: "Earlier" }))
      .vocabulary.id,
  ).toBe(id);
  expect(
    (await f.rpc("occurrences.list", { vocabularyId: id })).items,
  ).toHaveLength(2);
  for (const oid of [f.occurrence.id, occurrence.id]) {
    expect(await f.rpc("records.get", { id: oid })).toMatchObject({
      word: "Earlier",
      revision: 2,
    });
  }
  await f.rpc("occurrences.update", {
    id: occurrence.id,
    expectedRevision: 2,
    meaning: "早先",
  });
  expect((await f.rpc("records.get", { id: occurrence.id })).meaning).toBe(
    "早先",
  );
  expect((await f.rpc("records.get", { id: f.occurrence.id })).meaning).toBe(
    "先验",
  );
  expect((await f.rpc("reviews.list", { vocabularyId: id })).total).toBe(1);
  expect((await f.rpc("records.get", { id: f.anchor.id })).quote).toBe(
    "The prior probability.",
  );
  await expect(
    f.rpc("vocabulary.update", { id, word: "x", expectedRevision: 1 }),
  ).rejects.toThrow("已更新");
  await expect(
    f.rpc("vocabulary.update", { id, word: "LATER" }),
  ).rejects.toThrow("已存在");
  await expect(f.rpc("vocabulary.update", { id, word: " " })).rejects.toThrow(
    "不能为空",
  );
  await expect(
    f.rpc("vocabulary.save", { anchorId: f.anchor.id, word: "  " }),
  ).rejects.toThrow("不能为空");
  await expect(
    f.rpc("occurrences.update", { id, meaning: "x" }),
  ).rejects.toThrow();
  expect(f.resource.tags).toEqual(["A"]);
  const edited = await f.rpc("resources.update", {
    id: f.resource.id,
    title: "Learn",
    tags: ["English", "x".repeat(100)],
    expectedRevision: 1,
  });
  expect(edited.tags).toEqual(["English", "x".repeat(60)]);
  expect((await f.rpc("resources.list", { query: "English" })).total).toBe(1);
  expect(
    (await f.rpc("resources.update", { id: f.resource.id, tags: [] })).tags,
  ).toEqual([]);
});

test("cancelling pending jobs rejects stale completion and preserves finished jobs", async () => {
  const f = await learner();
  const job = () =>
    f.rpc("jobs.submit", {
      type: "lookup",
      resourceId: f.resource.id,
      anchorId: f.anchor.id,
      text: "word",
    });
  const queued = await job();
  const cancel = (id: string) => f.rpc("jobs.cancel", { id });
  expect((await cancel(queued.id)).status).toBe("cancelled");
  expect(await f.rpc("jobs.claim")).toBeNull();
  const active = await job();
  await f.rpc("jobs.claim");
  expect((await cancel(active.id)).status).toBe("cancelled");
  await expect(
    f.rpc("jobs.complete", {
      id: active.id,
      translations: [{ id: f.anchor.id, text: "stale" }],
    }),
  ).rejects.toThrow("任务状态已改变");
  expect((await f.rpc("translations.list")).total).toBe(0);
  const finished = await job();
  await f.rpc("jobs.claim");
  const done = await f.rpc("jobs.complete", { id: finished.id, text: "done" });
  expect(await cancel(done.id)).toEqual(done);
  await expect(cancel(f.resource.id)).rejects.toThrow("任务 ID");
});

test("trash hides dependent records without deleting them and cancels work only for this resource", async () => {
  const f = await learner();
  const v = f.vocabulary.id;
  const note = await f.rpc("notes.append", {
    anchorId: f.anchor.id,
    text: "note",
  });
  const change = (
    id: string,
    deleted: boolean,
    expectedRevision: number,
    operationId?: string,
  ) =>
    f.rpc("records.setDeleted", { id, deleted, expectedRevision, operationId });
  const feedback = await f.rpc("reviews.record", {
    vocabularyId: v,
    rating: "again",
  });
  await expect(change(feedback.id, true, 1)).rejects.toThrow("只能删除");
  await expect(
    f.rpc("records.setDeleted", { id: v, expectedRevision: 2, deleted: 1 }),
  ).rejects.toThrow("布尔值");
  await expect(change(v, true, 1)).rejects.toThrow("已更新");
  const job = await f.rpc("jobs.submit", {
    resourceId: f.resource.id,
    type: "translate",
    anchorIds: [f.anchor.id],
  });
  await f.rpc("jobs.claim");
  const pending = await f.rpc("jobs.submit", {
    resourceId: f.resource.id,
    type: "lookup",
    anchorId: f.anchor.id,
  });
  const elsewhere = await f.rpc("resources.upsert", {
    url: "https://example.org/else",
  });
  const keep = await f.rpc("jobs.submit", {
    resourceId: elsewhere.id,
    type: "transcript",
  });
  await change(note.id, true, 1);
  const deleted = await change(f.resource.id, true, 1, "trash");
  expect(await change(f.resource.id, true, 1, "trash")).toEqual(deleted);
  expect(await change(f.resource.id, true, 2)).toEqual(deleted);
  expect((await f.rpc("stats")).review).toBe(1);
  expect(
    (await f.rpc("search", { query: "prior" })).items.map((r: any) => r.kind),
  ).toEqual(["vocabulary"]);
  expect((await f.rpc("occurrences.list")).total).toBe(0);
  expect((await f.rpc("trash.list")).total).toBe(2);
  expect((await f.rpc("jobs.get", { id: job.id })).status).toBe("cancelled");
  expect((await f.rpc("jobs.get", { id: pending.id })).status).toBe(
    "cancelled",
  );
  expect((await f.rpc("jobs.claim")).id).toBe(keep.id);
  await expect(change(note.id, false, 2)).rejects.toThrow("回收站");
  await change(f.resource.id, false, 2);
  expect((await f.rpc("notes.list")).total).toBe(0);
  expect((await f.rpc("occurrences.list")).total).toBe(1);
  await change(note.id, false, 2);
  await change(v, true, 2);
  expect((await f.rpc("reviews.list")).total).toBe(0);
  expect((await f.rpc("occurrences.list")).total).toBe(0);
  await expect(
    f.rpc("reviews.record", { vocabularyId: v, rating: "good" }),
  ).rejects.toThrow("回收站");
  await change(v, false, 3);
  expect((await f.rpc("reviews.list")).total).toBe(1);
  expect((await f.rpc("notes.list")).total).toBe(1);
});

test("existing local data survives concurrent edits and a worker restart", async () => {
  const f = await learner();
  const db = f.storage.marginway_local_db;
  db.customField = { locale: "zh" };
  f.storage.options = { style: "dim" };
  delete db.operations;
  delete db.objects[f.vocabulary.id].language;
  const [word, resource] = await Promise.all([
    f.rpc("vocabulary.update", {
      id: f.vocabulary.id,
      word: "previous",
      expectedRevision: 1,
    }),
    f.rpc("resources.update", {
      id: f.resource.id,
      tags: ["Grammar", null],
      expectedRevision: 1,
    }),
  ]);
  const restarted = fixture(f.storage);
  expect((await restarted.rpc("records.get", { id: word.id })).word).toBe(
    "previous",
  );
  expect(
    (await restarted.rpc("records.get", { id: resource.id })).tags,
  ).toEqual(["Grammar", ""]);
  expect(f.storage.marginway_local_db.customField).toEqual({ locale: "zh" });
  expect(f.storage.options).toEqual({ style: "dim" });
  await expect(
    f.rpc("vocabulary.save", { anchorId: f.anchor.id }),
  ).rejects.toThrow("不能为空");
  const note = await f.rpc("notes.append", {
    anchorId: f.anchor.id,
    text: "fixture",
  });
  await expect(
    f.rpc("notes.update", { id: note.id, text: "" }),
  ).rejects.toThrow("不能为空");
  expect(
    (await f.rpc("occurrences.update", { id: f.occurrence.id, meaning: "" }))
      .meaning,
  ).toBe("");
});

test("activity includes confirmed relayed ratings and omits note content and generated events", async () => {
  const f = await learner();
  const note = await f.rpc("notes.append", {
    anchorId: f.anchor.id,
    text: "fixture only",
  });
  const review = await f.rpc("reviews.record", {
    vocabularyId: f.vocabulary.id,
    rating: "again",
    feedbackSource: "user-confirmed",
  });
  const data = f.storage.marginway_local_db.objects;
  data[review.id].origin = "agent";
  data[f.occurrence.id].origin = "agent";
  const items = (await f.rpc("activity.list")).items;
  expect(items.map((item: any) => item.id).sort()).toEqual(
    [note.id, review.id].sort(),
  );
  expect(items.find((item: any) => item.kind === "note")).not.toHaveProperty(
    "text",
  );
});

test("equal selections at different text or video positions keep separate anchors and occurrences", async () => {
  const f = await learner();
  const select = (location: Record<string, unknown>) =>
    f.rpc("anchors.upsert", {
      resourceId: f.resource.id,
      quote: "Prior",
      ...location,
    });
  const places = [
    { prefix: "A ", suffix: " belief" },
    { prefix: "New ", suffix: " belief" },
    { prefix: "A ", suffix: " value" },
    { start: 0, end: 3 },
    { start: 1, end: 3 },
    { start: 1, end: 4 },
    { context: "Prior assumptions" },
    { context: "Prior results" },
  ];
  const ids = new Set<string>();
  for (const location of places) {
    const anchor = await select(location);
    ids.add(anchor.id);
    expect((await select(location)).id).toBe(anchor.id);
    const saved = await f.rpc("vocabulary.save", {
      anchorId: anchor.id,
      word: "Prior",
    });
    expect(saved.vocabulary.id).toBe(f.vocabulary.id);
  }
  expect(ids.size).toBe(places.length);
  expect(
    (await f.rpc("occurrences.list", { vocabularyId: f.vocabulary.id })).total,
  ).toBe(places.length + 1);
  const first = await select({});
  const old = f.storage.marginway_local_db.objects[first.id];
  for (const key of ["prefix", "suffix", "start", "end", "context"])
    delete old[key];
  expect((await select({ start: null, prefix: "" })).id).toBe(first.id);
  expect((await f.rpc("records.get", { id: f.anchor.id })).quote).toBe(
    "The prior probability.",
  );
});

test("two open review cards cannot score one revision twice; retries return the first result", async () => {
  const f = await learner();
  const params = {
    vocabularyId: f.vocabulary.id,
    rating: "hard",
    expectedRevision: 1,
    operationId: "first",
  };
  const [saved, stale] = await Promise.allSettled([
    f.rpc("reviews.record", params),
    f.rpc("reviews.record", { ...params, operationId: "second" }),
  ]);
  expect(saved.status).toBe("fulfilled");
  expect(stale).toMatchObject({
    status: "rejected",
    reason: { message: expect.stringContaining("刷新") },
  });
  const feedback = await fixture(f.storage).rpc("reviews.record", params);
  expect(saved).toEqual({ status: "fulfilled", value: feedback });
  expect((await f.rpc("reviews.list")).total).toBe(1);
  expect((await f.rpc("records.get", { id: f.vocabulary.id })).revision).toBe(
    2,
  );
});

test("long selections preserve their distinct suffixes and never silently truncate a legacy word", async () => {
  const f = await learner();
  const save = (word: string) =>
    f.rpc("vocabulary.save", { anchorId: f.anchor.id, word });
  const prefix = "x".repeat(1999);
  const a = await save(prefix + "A");
  const b = await save(prefix + "B");
  expect(a.vocabulary.id).not.toBe(b.vocabulary.id);
  expect(a.occurrence.word).toBe(prefix + "A");
  expect(
    (
      await f.rpc("vocabulary.update", {
        id: a.vocabulary.id,
        word: prefix + "C",
      })
    ).word,
  ).toBe(prefix + "C");
  const legacy = prefix + "DD";
  const writes = f.notifications();
  await expect(save(legacy)).rejects.toThrow("2000");
  await expect(
    f.rpc("vocabulary.update", { id: b.vocabulary.id, word: legacy }),
  ).rejects.toThrow("2000");
  expect(f.notifications()).toBe(writes);
  const old = f.storage.marginway_local_db.objects[b.vocabulary.id];
  old.word = legacy;
  expect(
    (await f.rpc("vocabulary.update", { id: old.id, meaning: "fixture" })).word,
  ).toBe(legacy);
  expect(
    (await f.rpc("vocabulary.update", { id: old.id, word: legacy })).word,
  ).toBe(legacy);
});
