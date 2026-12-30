const ai = document.querySelector<HTMLInputElement>("#aiApiKey")!;
const keyOwner = document.querySelector<HTMLSelectElement>("#aiKeyProvider")!;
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
const fields = document.querySelector("fieldset")!;
let saved: ContextSettings;

async function readSettings() {
  const data = await chrome.storage.local.get(CONTEXT_SETTINGS.STORAGE_KEY);
  return CONTEXT_SETTINGS.normalize(data[CONTEXT_SETTINGS.STORAGE_KEY]);
}

function updateKeyOwner() {
  const unchanged = ai.value.trim() === saved.aiApiKey;
  // An existing key keeps its original destination across provider changes.
  // Legacy profiles with no recorded owner require an explicit choice.
  if (unchanged && saved.aiApiKey) {
    keyOwner.value = saved.aiKeyProvider;
    keyOwner.disabled = saved.aiKeyProvider !== "unknown";
  } else if (keyOwner.disabled || !ai.value.trim()) {
    keyOwner.disabled = false;
    keyOwner.value = ["deepseek", "gemini"].includes(provider.value)
      ? provider.value
      : "unknown";
  }
}

function showConnection(settings: ContextSettings) {
  saved = settings;
  sideorbUrl.value = saved.sideorbUrl;
  provider.value = saved.translationProvider;
  updateKeyOwner();
  pairBtn.textContent = saved.sideorbToken ? "重新配对" : "配对大脑";
  sideorbStatus.textContent = saved.sideorbToken ? "已配对" : "未配对";
}

// The shared normalizer falls back to loopback for malformed settings. Reject
// invalid edits instead of silently pairing with a different service.
function serviceAddress() {
  try {
    const url = new URL(sideorbUrl.value);
    if (
      url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      CONTEXT_SETTINGS.normalize({ sideorbUrl: url.href }).sideorbUrl !== url.origin
    ) throw new Error();
    return url;
  } catch {
    sideorbStatus.textContent = "请填写 HTTPS 或本机 HTTP 地址，只需域名和端口";
    sideorbUrl.focus();
    return null;
  }
}

document.querySelector("#extensionId")!.textContent = chrome.runtime.id;
void chrome.storage.local
  .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
  .then(readSettings)
  .then((s) => {
    ai.value = s.aiApiKey;
    supadata.value = s.supadataApiKey;
    style.value = s.translationStyle;
    storage.value = s.storageMode;
    showConnection(s);
    fields.disabled = false;
  })
  .catch(() => {
    status.textContent = "读取设置失败，请重新打开设置页";
  });

ai.addEventListener("input", updateKeyOwner);
provider.addEventListener("change", () => {
  if (!ai.value.trim()) updateKeyOwner();
});

sideorbUrl.addEventListener("input", () => {
  sideorbPairCode.value = "";
  pairBtn.textContent = "配对大脑";
  sideorbStatus.textContent = saved.sideorbToken
    ? "更换地址后需重新配对"
    : "未配对";
});

pairBtn.addEventListener("click", async () => {
  const url = serviceAddress();
  if (!url) return;
  const local = ["127.0.0.1", "localhost"].includes(url.hostname);
  const code = sideorbPairCode.value.trim();
  if (!local && !code) {
    sideorbStatus.textContent = "请输入配对码";
    sideorbPairCode.focus();
    return;
  }
  fields.disabled = true;
  status.textContent = "";
  sideorbStatus.textContent = "正在配对…";
  try {
    const reply = await chrome.runtime.sendMessage({
      lc: "pairSideOrb",
      url: url.origin,
      pairCode: code || "SIDEORB-LOCAL",
    });
    if (!reply?.ok) throw new Error();
    // The worker persists the token and selected provider together.
    showConnection(await readSettings());
    sideorbPairCode.value = "";
  } catch {
    sideorbStatus.textContent = "配对失败，请检查服务地址和配对码";
  } finally {
    fields.disabled = false;
  }
});

document.querySelector("form")!.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (fields.disabled) return;
  status.textContent = "";
  const url = serviceAddress();
  if (!url) return;
  const changed = url.origin !== saved.sideorbUrl;
  const aiApiKey = ai.value.trim();
  const keyChanged = aiApiKey !== saved.aiApiKey;
  const direct = ["gemini", "deepseek"].includes(provider.value);
  const aiKeyProvider = !keyChanged && saved.aiKeyProvider !== "unknown"
    ? saved.aiKeyProvider
    : keyOwner.value;
  if (
    aiApiKey && aiKeyProvider === "unknown" &&
    (keyChanged || direct || provider.value === "auto")
  ) {
    status.textContent = "请确认密钥所属服务";
    keyOwner.closest("details")!.open = true;
    keyOwner.focus();
    return;
  }
  if (aiApiKey && direct && provider.value !== aiKeyProvider) {
    status.textContent = "密钥与翻译服务不匹配，请切换服务或更换密钥";
    ai.closest("details")!.open = true;
    ai.focus();
    return;
  }
  const next = CONTEXT_SETTINGS.normalize({
    aiApiKey,
    aiKeyProvider,
    supadataApiKey: supadata.value,
    translationProvider: provider.value,
    translationStyle: style.value,
    storageMode: storage.value,
    sideorbUrl: url.origin,
    sideorbToken: changed ? "" : saved.sideorbToken,
  });
  fields.disabled = true;
  try {
    await chrome.storage.local.set({ [CONTEXT_SETTINGS.STORAGE_KEY]: next });
    status.textContent = changed && saved.sideorbToken
      ? "设置已保存，请重新配对大脑"
      : "设置已保存";
    showConnection(next);
  } catch {
    status.textContent = "保存失败，请重试";
  } finally {
    fields.disabled = false;
  }
});
