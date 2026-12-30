import { test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { runInContext } from "node:vm";
import { script, createContext } from "./support.js";

function fixture() {
  const storage: Record<string, any> = {};
  let notifications = 0;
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
  ctx.localStoreSetNotifier(() => notifications++);
  return {
    rpc: (cmd: string, p?: any) => ctx.localStoreRpc(cmd, p),
    notifications: () => notifications,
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
