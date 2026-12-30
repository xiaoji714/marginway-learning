import { test, expect, onTestFinished } from "vitest";
import { JSDOM } from "jsdom";
import { evaluate } from "./support.js";
import { readFileSync } from "node:fs";
test.each(["success", "read-error", "write-error"])(
  "settings page handles %s without leaking keys into status",
  async (mode) => {
    const dom = new JSDOM(
      readFileSync("apps/extension/public/options.html", "utf8"),
      { runScripts: "outside-only" },
    );
    onTestFinished(() => dom.window.close());
    const w = dom.window as any;
    let saved: any;
    w.chrome = {
      runtime: { id: "test-extension" },
      storage: {
        local: {
          setAccessLevel: async () => {},
          get: async () => {
            if (mode === "read-error") throw Error("read");
            return {
              context_settings: {
                aiApiKey: "test-ai",
                supadataApiKey: "test-subtitle",
              },
            };
          },
          set: async (data: any) => {
            if (mode === "write-error") throw Error("write");
            saved = data;
          },
        },
      },
    };
    evaluate(w, "settings");
    evaluate(w, "options");
    await new Promise((r) => setTimeout(r, 0));
    const status = w.document.querySelector("#status");
    if (mode === "read-error") {
      expect(status.textContent).toContain("读取设置失败");
      expect(w.document.querySelector("fieldset").disabled).toBe(true);
      w.document.querySelector("form").dispatchEvent(new w.Event("submit"));
      expect(saved).toBeUndefined();
      return;
    }
    expect(w.document.querySelector("#aiApiKey").value).toBe("test-ai");
    expect(w.document.querySelector("#aiApiKey").type).toBe("password");
    expect(w.document.querySelector("#supadataApiKey").type).toBe("password");
    expect(w.document.querySelector("#sideorbStatus").textContent).toBe("未配对");
    w.document
      .querySelector("form")
      .dispatchEvent(new w.Event("submit", { cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(status.textContent).toContain(
      mode === "success" ? "设置已保存" : "保存失败",
    );
    expect(status.textContent).not.toContain("test-ai");
    if (mode === "success")
      expect(saved.context_settings.supadataApiKey).toBe("test-subtitle");
  },
);

test("options page distinguishes stored pairing from availability and hides service errors", async () => {
  const dom = new JSDOM(
    readFileSync("apps/extension/public/options.html", "utf8"),
    { runScripts: "outside-only" },
  );
  onTestFinished(() => dom.window.close());
  const w = dom.window as any;
  let stored: any = {
    sideorbUrl: "http://127.0.0.1:8787",
    sideorbToken: "sorb_existing",
    translationProvider: "sideorb",
  };
  let pairResponse: any = {
    ok: true,
    result: { label: "Termux Agy 本机大脑", url: "http://127.0.0.1:8787" },
  };
  w.chrome = {
    runtime: {
      id: "test-extension",
      sendMessage: async () => pairResponse,
    },
    storage: {
      local: {
        setAccessLevel: async () => {},
        get: async () => ({ context_settings: stored }),
        set: async (data: any) => {
          stored = data.context_settings;
        },
      },
    },
  };
  evaluate(w, "settings");
  evaluate(w, "options");
  await new Promise((r) => setTimeout(r, 0));
  const sideorbStatus = w.document.querySelector("#sideorbStatus");
  expect(sideorbStatus.textContent).toBe("已配对");

  const pairBtn = w.document.querySelector("#pairSideOrb") as HTMLButtonElement;
  expect(pairBtn.textContent).toBe("重新配对");
  pairBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  expect(sideorbStatus.textContent).toBe("已配对");

  w.document.querySelector("#sideorbPairCode").value = "BAD";
  pairResponse = { ok: false, error: "invalid pairCode" };
  pairBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  expect(sideorbStatus.textContent).toContain("配对失败");
  expect(sideorbStatus.textContent).not.toContain("invalid pairCode");

  pairResponse = { ok: false };
  pairBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  expect(sideorbStatus.textContent).toContain("配对失败");
});

test("options keep credentials on the paired origin only and reject ambiguous addresses", async () => {
  const dom = new JSDOM(readFileSync("apps/extension/public/options.html", "utf8"), {
    runScripts: "outside-only",
  });
  onTestFinished(() => dom.window.close());
  const w = dom.window as any;
  const messages: any[] = [];
  let stored = {
    sideorbUrl: "https://first.example",
    sideorbToken: "synthetic-token",
    translationProvider: "sideorb",
  };
  w.chrome = {
    runtime: {
      id: "test-extension",
      sendMessage: async (request: any) => {
        messages.push(request);
        stored = { ...stored, sideorbUrl: request.url, sideorbToken: "new-token" };
        return { ok: true };
      },
    },
    storage: {
      local: {
        setAccessLevel: async () => {},
        get: async () => ({ context_settings: stored }),
        set: async (data: any) => {
          stored = data.context_settings;
        },
      },
    },
  };
  evaluate(w, "settings");
  evaluate(w, "options");
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  await tick();
  const form = w.document.querySelector("form");
  const input = w.document.querySelector("#sideorbUrl");
  const code = w.document.querySelector("#sideorbPairCode");
  const pair = w.document.querySelector("#pairSideOrb");
  const message = w.document.querySelector("#sideorbStatus");
  function editAddress(value: string) {
    input.value = value;
    input.dispatchEvent(new w.Event("input"));
  }
  function submit() {
    form.dispatchEvent(new w.Event("submit", { cancelable: true }));
  }
  for (const value of ["bad", "http://remote.example", "https://other.example/api", "https://user@other.example", "https://other.example/?key=secret", "https://other.example/#x"]) {
    editAddress(value);
    pair.click();
    submit();
    expect(message.textContent).toContain("请填写");
  }
  expect(stored.sideorbUrl).toBe("https://first.example");
  editAddress("https://FIRST.example:443/");
  submit();
  await tick();
  expect(stored.sideorbToken).toBe("synthetic-token");
  code.value = "do-not-forward";
  editAddress("https://second.example");
  expect(message.textContent).toContain("重新配对");
  expect(code.value).toBe("");
  pair.click();
  expect(message.textContent).toContain("请输入配对码");
  expect(messages).toEqual([]);
  submit();
  await tick();
  expect(stored.sideorbToken).toBe("");
  expect(stored.translationProvider).toBe("sideorb");
  expect(message.textContent).toBe("未配对");
  expect(w.document.querySelector("#status").textContent).toContain("重新配对");
  editAddress("https://second.example:8443");
  expect(message.textContent).toBe("未配对");
  code.value = "new-code";
  pair.click();
  submit();
  await tick();
  expect(messages).toEqual([{
    lc: "pairSideOrb", url: "https://second.example:8443", pairCode: "new-code",
  }]);
  expect(code.value).toBe("");
  expect(message.textContent).toBe("已配对");
  expect(w.document.body.textContent).not.toContain("new-token");
  submit();
  await tick();
  expect(stored.sideorbToken).toBe("new-token");
});

test.each(["gemini", "sideorb"])(
  "options retain and protect the key when switching from a legacy %s profile",
  async (initial) => {
    const dom = new JSDOM(
      readFileSync("apps/extension/public/options.html", "utf8"),
      { runScripts: "outside-only" },
    );
    onTestFinished(() => dom.window.close());
    const w = dom.window as any;
    let stored: any = {
      aiApiKey: "synthetic-gemini",
      translationProvider: initial,
      sideorbToken: initial === "sideorb" ? "old-pairing" : "",
    };
    w.chrome = {
      runtime: {
        id: "test-extension",
        sendMessage: async (message: any) => {
          expect(message.lc).toBe("pairSideOrb");
          expect(JSON.stringify(message)).not.toContain("synthetic-gemini");
          stored = {
            ...w.CONTEXT_SETTINGS.normalize(stored),
            translationProvider: "sideorb",
            sideorbToken: "new-pairing",
          };
          return { ok: true };
        },
      },
      storage: {
        local: {
          setAccessLevel: async () => {},
          get: async () => ({ context_settings: stored }),
          set: async (data: any) => { stored = data.context_settings; },
        },
      },
    };
    evaluate(w, "settings");
    evaluate(w, "options");
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
    const provider = w.document.querySelector("#translationProvider");
    const key = w.document.querySelector("#aiApiKey");
    const owner = w.document.querySelector("#aiKeyProvider");
    const status = w.document.querySelector("#status");
    const save = async (service: string) => {
      provider.value = service;
      provider.dispatchEvent(new w.Event("change"));
      w.document.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
      await tick();
    };
    w.document.querySelector("#pairSideOrb").click();
    await tick();
    expect(provider.value).toBe("sideorb");
    expect(stored.aiApiKey).toBe("synthetic-gemini");
    await save("sideorb");
    if (initial === "sideorb") {
      expect(owner.value).toBe("unknown");
      expect(owner.disabled).toBe(false);
      await save("auto");
      expect(stored.translationProvider).toBe("sideorb");
      expect(status.textContent).toContain("确认密钥所属服务");
      expect(owner.closest("details").open).toBe(true);
      owner.value = "gemini";
      await save("sideorb");
    }
    expect(owner.disabled).toBe(true);
    expect(owner.value).toBe("gemini");
    await save("deepseek");
    expect(status.textContent).toContain("不匹配");
    expect(stored.translationProvider).toBe("sideorb");
    await save("auto");
    expect(stored).toMatchObject({
      aiApiKey: "synthetic-gemini",
      aiKeyProvider: "gemini",
      translationProvider: "auto",
      sideorbToken: "new-pairing",
    });
    await save("gemini");
    expect(stored.translationProvider).toBe("gemini");
    await save("sideorb");
    expect(stored.aiKeyProvider).toBe("gemini");
    key.value = "synthetic-deepseek";
    key.dispatchEvent(new w.Event("input"));
    expect(owner.disabled).toBe(false);
    await save("sideorb");
    expect(status.textContent).toContain("确认密钥所属服务");
    owner.value = "deepseek";
    await save("deepseek");
    expect(stored.aiApiKey).toBe("synthetic-deepseek");
    expect(stored.aiKeyProvider).toBe("deepseek");
    key.value = "";
    key.dispatchEvent(new w.Event("input"));
    await save("auto");
    expect(stored.aiApiKey).toBe("");
    expect(stored.aiKeyProvider).toBe("unknown");
    await save("gemini");
    expect(owner.value).toBe("gemini");
    expect(owner.disabled).toBe(false);
    key.value = "synthetic-new";
    key.dispatchEvent(new w.Event("input"));
    await save("auto");
    expect(stored.aiKeyProvider).toBe("gemini");
    expect(w.document.body.textContent).not.toContain("synthetic-");
  },
);
