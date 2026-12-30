/** JSON RPC payloads are validated by the SQLite or local store command boundary. */
type DataRecord = Record<string, any>;
type TranslationProvider = "auto" | "sideorb" | "deepseek" | "gemini" | "google";
type TranslationStyle = "quote" | "blur" | "dim";
type StorageMode = "auto" | "native" | "local";
interface ContextSettings {
  aiApiKey: string;
  aiKeyProvider: "deepseek" | "gemini" | "unknown";
  supadataApiKey: string;
  aiBaseUrl: string;
  aiModel: string;
  translationProvider: TranslationProvider;
  translationStyle: TranslationStyle;
  storageMode: StorageMode;
  sideorbUrl: string;
  sideorbToken: string;
}
interface CardOptions {
  container: HTMLElement | ShadowRoot;
  resource: DataRecord;
  anchor: DataRecord;
  selected?: string;
  translation?: string;
  sideorb?: boolean;
  close?: () => void;
  pause?: (token: string) => void;
  resume?: (token: string) => void;
}
interface HTMLElement {
  dispose?: () => void;
  cleanup?: () => void;
  getSelection?: () => Selection | null;
}
interface ShadowRoot {
  getSelection?: () => Selection | null;
}
interface LearningClient {
  call: (message: DataRecord) => Promise<any>;
  api: (command: string, params?: DataRecord) => Promise<any>;
  el: <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string | null,
    cls?: string,
  ) => HTMLElementTagNameMap[K];
  button: (
    label: string,
    handler: (event: MouseEvent) => unknown,
  ) => HTMLButtonElement;
  time: (seconds: number) => string;
  all: (command: string, params?: DataRecord) => Promise<DataRecord[]>;
  waitJob: (
    id: string,
    onStatus?: (status: string) => void,
  ) => Promise<DataRecord>;
  isCaption: (anchor: DataRecord) => boolean;
  captionFailure: (
    container: HTMLElement,
    message: string,
    retry: () => unknown,
    resource: DataRecord,
  ) => void;
  css: string;
  discussionCard: (options: CardOptions) => HTMLElement;
  clipboard: (
    text: string,
    container: HTMLElement | ShadowRoot,
  ) => Promise<boolean>;
}
interface BilingualController {
  mount: () => void;
  toggle: () => Promise<boolean>;
  setStyle: (style: TranslationStyle) => void;
  isActive: () => boolean;
  hasSideOrb: () => boolean;
  setSelectionAction: (handler: (() => void) | null) => void;
  destroy: () => void;
}
declare var LC: LearningClient;
declare var LC_BILINGUAL: {
  init: () => BilingualController;
  extractProtected: (element: Element) => { text: string; tokens: Node[] };
  buildFragment: (
    doc: Document,
    text: string,
    tokens: Node[],
  ) => DocumentFragment;
  collectBlocks: (root: ParentNode) => HTMLElement[];
  toMarkdownText: (element: Element) => string;
  restoreTokensMarkdown: (text: string, tokens: Node[]) => string;
};
declare var CONTEXT_SETTINGS: {
  STORAGE_KEY: string;
  DEFAULTS: ContextSettings;
  normalize: (input?: unknown) => ContextSettings;
};
declare function getSettings(): Promise<ContextSettings>;
declare function requestAiCompletion(input: {
  messages: { role: string; content: string }[];
  maxTokens?: number;
  temperature?: number;
}): Promise<{ text: string; settings: ContextSettings }>;
declare function requestGoogleTranslate(text: string): Promise<string>;
declare function requestSideOrbPair(
  url: string,
  pairCode: string,
): Promise<{ token: string; label: string; url: string }>;
declare function requestSideOrbLookup(
  selected: string,
  context: string,
  title: string,
): Promise<string>;
declare function requestSideOrbAsk(params: {
  question: string;
  selected: string;
  context: string;
  title: string;
  url: string;
}): Promise<{ answer: string; itemId: string }>;
declare function requestSideOrbCapture(
  url: string,
  title: string,
): Promise<{ snapshot: DataRecord; offlineFullUrl: string }>;
declare function requestSideOrbExportStudyDeck(params: {
  url: string;
  title: string;
  blocks: { tag: string; original: string; translated?: string }[];
}): Promise<{
  filename: string;
  writtenToShared: boolean;
  downloadUrl: string;
  markdown: string;
}>;
declare function handleFetchTranscript(videoId: string): Promise<any>;
declare function handleTranslateContent(
  content: DataRecord,
  kind: string,
  language: string,
  title: string,
): Promise<any>;
declare function handleTranslateWebBatch(
  segments: { id: string; text: string }[],
  title: string,
): Promise<any>;
declare function localStoreRpc(
  command: string,
  params?: DataRecord,
): Promise<any>;
declare function localStoreSetNotifier(fn: () => void): void;
declare function importScripts(...scripts: string[]): void;

declare var __lcPage: boolean | undefined;
