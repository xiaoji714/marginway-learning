/** Runtime configuration belongs to Marginway; credentials never enter SQLite or exports. */
const SETTINGS_KEY = "context_settings";
const PROVIDERS = ["auto", "sideorb", "deepseek", "gemini", "google"] as const;
const STYLES = ["quote", "blur", "dim"] as const;
const MODES = ["auto", "native", "local"] as const;
const DEFAULT_SIDEORB_URL = "http://127.0.0.1:8787";
const defaults: ContextSettings = {
  aiApiKey: "",
  aiKeyProvider: "unknown",
  supadataApiKey: "",
  aiModel: "deepseek-v4-flash",
  aiBaseUrl: "https://api.deepseek.com",
  translationProvider: "auto",
  translationStyle: "quote",
  storageMode: "auto",
  sideorbUrl: DEFAULT_SIDEORB_URL,
  sideorbToken: "",
};
function pick<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && allowed.includes(value as T)
    ? (value as T)
    : fallback;
}
function normalizeSideOrbUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return DEFAULT_SIDEORB_URL;
  try {
    const u = new URL(value.trim());
    const isLocal = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (u.protocol !== "https:" && !(u.protocol === "http:" && isLocal))
      return DEFAULT_SIDEORB_URL;
    return u.origin;
  } catch {
    return DEFAULT_SIDEORB_URL;
  }
}
// Older profiles have one key and no owner. Pairing used to overwrite the
// selected provider, so a paired profile alone cannot identify that key.
function keyProvider(
  input: Partial<ContextSettings>,
): ContextSettings["aiKeyProvider"] {
  if (input.aiKeyProvider !== undefined)
    return pick(input.aiKeyProvider, ["deepseek", "gemini"], "unknown");
  if (input.sideorbToken) return "unknown";
  if (
    input.translationProvider === "gemini" ||
    input.translationProvider === "deepseek"
  )
    return input.translationProvider;
  if (
    input.translationProvider === undefined ||
    input.translationProvider === "auto"
  )
    return "deepseek";
  return "unknown";
}
function normalize(value: unknown = {}): ContextSettings {
  const input = (
    value && typeof value === "object" ? value : {}
  ) as Partial<ContextSettings>;
  const aiApiKey =
    typeof input.aiApiKey === "string" ? input.aiApiKey.trim() : "";
  return {
    ...defaults,
    aiApiKey,
    aiKeyProvider: aiApiKey ? keyProvider(input) : "unknown",
    supadataApiKey:
      typeof input.supadataApiKey === "string"
        ? input.supadataApiKey.trim()
        : "",
    translationProvider: pick(
      input.translationProvider,
      PROVIDERS,
      defaults.translationProvider,
    ),
    translationStyle: pick(
      input.translationStyle,
      STYLES,
      defaults.translationStyle,
    ),
    storageMode: pick(input.storageMode, MODES, defaults.storageMode),
    sideorbUrl: normalizeSideOrbUrl(input.sideorbUrl),
    sideorbToken:
      typeof input.sideorbToken === "string" ? input.sideorbToken.trim() : "",
  };
}
Object.assign(globalThis, {
  CONTEXT_SETTINGS: {
    STORAGE_KEY: SETTINGS_KEY,
    DEFAULTS: defaults,
    normalize,
  },
});
