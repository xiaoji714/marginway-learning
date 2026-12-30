const ai = document.querySelector<HTMLInputElement>("#aiApiKey")!;
const supadata = document.querySelector<HTMLInputElement>("#supadataApiKey")!;
const provider = document.querySelector<HTMLSelectElement>(
  "#translationProvider",
)!;
const style = document.querySelector<HTMLSelectElement>("#translationStyle")!;
const storage = document.querySelector<HTMLSelectElement>("#storageMode")!;
const sideorbUrl = document.querySelector<HTMLInputElement>("#sideorbUrl")!;
const sideorbPairCode =
  document.querySelector<HTMLInputElement>("#sideorbPairCode")!;
const pairBtn = document.querySelector<HTMLButtonElement>("#pairSideOrb")!;
const sideorbStatus = document.querySelector<HTMLElement>("#sideorbStatus")!;
const status = document.querySelector<HTMLElement>("#status")!;
let currentSideOrbToken = "";
document.querySelector("#extensionId")!.textContent = chrome.runtime.id;
void chrome.storage.local
  .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
  .then(() => chrome.storage.local.get(CONTEXT_SETTINGS.STORAGE_KEY))
  .then((data) => {
    const s = CONTEXT_SETTINGS.normalize(data[CONTEXT_SETTINGS.STORAGE_KEY]);
    ai.value = s.aiApiKey;
    supadata.value = s.supadataApiKey;
    provider.value = s.translationProvider;
    style.value = s.translationStyle;
    storage.value = s.storageMode;
    sideorbUrl.value = s.sideorbUrl;
    currentSideOrbToken = s.sideorbToken;
    sideorbStatus.textContent = currentSideOrbToken
      ? `已连接（${s.sideorbUrl}）`
      : "未配对";
  })
  .catch(() => {
    status.textContent = "读取设置失败，请重新打开设置页";
  });
pairBtn.addEventListener("click", () => {
  pairBtn.disabled = true;
  sideorbStatus.textContent = "正在配对连接 SideOrb…";
  void chrome.runtime
    .sendMessage({
      lc: "pairSideOrb",
      url: sideorbUrl.value,
      pairCode: sideorbPairCode.value || "SIDEORB-LOCAL",
    })
    .then(async (reply) => {
      if (!reply?.ok) throw new Error(reply?.error || "配对失败");
      const data = await chrome.storage.local.get(CONTEXT_SETTINGS.STORAGE_KEY);
      const s = CONTEXT_SETTINGS.normalize(data[CONTEXT_SETTINGS.STORAGE_KEY]);
      currentSideOrbToken = s.sideorbToken;
      sideorbUrl.value = s.sideorbUrl;
      provider.value = s.translationProvider;
      sideorbPairCode.value = "";
      sideorbStatus.textContent = `已连接：${reply.result.label}（${reply.result.url}）`;
    })
    .catch((e) => {
      sideorbStatus.textContent = `连接失败：${e.message}`;
    })
    .finally(() => {
      pairBtn.disabled = false;
    });
});
document.querySelector("form")!.addEventListener("submit", (event) => {
  event.preventDefault();
  void chrome.storage.local
    .set({
      [CONTEXT_SETTINGS.STORAGE_KEY]: CONTEXT_SETTINGS.normalize({
        aiApiKey: ai.value,
        supadataApiKey: supadata.value,
        translationProvider: provider.value,
        translationStyle: style.value,
        storageMode: storage.value,
        sideorbUrl: sideorbUrl.value,
        sideorbToken: currentSideOrbToken,
      }),
    })
    .then(() => {
      status.textContent = "设置已保存";
    })
    .catch(() => {
      status.textContent = "保存失败，请重试";
    });
});
