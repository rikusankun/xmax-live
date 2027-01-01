/** 页面逻辑：设置、角色选择、会话开关。 */

import "./styles.css";
import {
  DEFAULT_PROMPT,
  PRESETS,
  STORAGE_KEY_APIKEY,
  STORAGE_KEY_ENV,
  STORAGE_KEY_PROVIDER,
  assetURL,
} from "./config";
import { LiveStudio, describeError, uploadReference, type Env } from "./session";

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`缺少元素 #${id}`);
  return element as T;
};

const el = {
  balance: $("balance"),
  keyDot: $("key-dot"),
  openSettings: $<HTMLButtonElement>("btn-open-settings"),
  setup: $("setup"),
  presets: $("presets"),
  refNote: $("ref-note"),
  file: $<HTMLInputElement>("file"),
  prompt: $<HTMLTextAreaElement>("prompt"),
  uploadProgress: $("upload-progress"),
  barFill: $("bar-fill"),
  uploadText: $("upload-text"),
  start: $<HTMLButtonElement>("btn-start"),
  notice: $("last-error"),
  stage: $("stage"),
  stateChip: $("state-chip"),
  flip: $<HTMLButtonElement>("btn-flip"),
  swap: $<HTMLButtonElement>("btn-swap"),
  stop: $<HTMLButtonElement>("btn-stop"),
  viewport: $("viewport"),
  viewMount: $("view-mount"),
  pip: $("pip"),
  pipVideo: $<HTMLVideoElement>("pip-video"),
  viewportMsg: $("viewport-msg"),
  statLine: $("stat-line"),
  whoLine: $("who-line"),
  toast: $("toast"),
  settings: $<HTMLDialogElement>("settings"),
  apiKey: $<HTMLInputElement>("api-key"),
  env: $<HTMLSelectElement>("env"),
  provider: $<HTMLSelectElement>("provider"),
  check: $<HTMLButtonElement>("btn-check"),
  balanceText: $("balance-text"),
  saveSettings: $<HTMLButtonElement>("btn-save-settings"),
};

interface ChosenReference {
  readonly name: string;
  /** 传给云端下载的绝对地址。 */
  readonly url: string;
  readonly preview: string;
}

let apiKey = localStorage.getItem(STORAGE_KEY_APIKEY) ?? "";
let env = (localStorage.getItem(STORAGE_KEY_ENV) as Env | null) ?? "global";
/** 传输通道：auto 用 SDK 默认（x2.2 走声网），网络不通时可以手动换 TRTC。 */
let provider = (localStorage.getItem(STORAGE_KEY_PROVIDER) as "auto" | "agora" | "trtc" | null) ?? "auto";
let chosen: ChosenReference | undefined;
let studio: LiveStudio | undefined;
let generating = false;
let starting = false;
/** 最近一次失败原因，回退到首屏后仍然展示。 */
let currentFailure: string | undefined;

/* ---------------- 基础 UI ---------------- */

let toastTimer: number | undefined;
function toast(message: string, kind: "info" | "error" = "error"): void {
  el.toast.textContent = message;
  el.toast.dataset.kind = kind;
  el.toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.toast.hidden = true;
  }, kind === "error" ? 6000 : 3000);
}

function showViewportMessage(message?: string): void {
  if (!message) {
    el.viewportMsg.hidden = true;
    el.viewportMsg.textContent = "";
    return;
  }
  el.viewportMsg.textContent = message;
  el.viewportMsg.hidden = false;
}

function setChip(label: string, tone: "idle" | "work" | "error" = "idle"): void {
  el.stateChip.textContent = label;
  el.stateChip.dataset.tone = tone;
}

/** 首屏上的常驻提示：toast 会消失，这里留着让用户知道上次为什么失败。 */
function showNotice(message?: string): void {
  currentFailure = message;
  if (!message) {
    el.notice.hidden = true;
    el.notice.textContent = "";
    return;
  }
  el.notice.textContent = message;
  el.notice.hidden = false;
}

function refreshKeyIndicator(): void {
  const ready = apiKey.trim().length > 0;
  el.keyDot.dataset.ready = String(ready);
  el.openSettings.title = ready ? "已保存 API Key" : "还没有填写 API Key";
}

/* ---------------- 设置 ---------------- */

function openSettings(): void {
  el.apiKey.value = apiKey;
  el.env.value = env;
  el.provider.value = provider;
  el.balanceText.textContent = "";
  el.settings.showModal();
}

function saveSettings(): void {
  apiKey = el.apiKey.value.trim();
  env = el.env.value as Env;
  provider = el.provider.value as "auto" | "agora" | "trtc";
  localStorage.setItem(STORAGE_KEY_APIKEY, apiKey);
  localStorage.setItem(STORAGE_KEY_ENV, env);
  localStorage.setItem(STORAGE_KEY_PROVIDER, provider);
  refreshKeyIndicator();
  el.settings.close();
  if (apiKey) void checkBalance();
}

async function checkBalance(): Promise<void> {
  if (!apiKey.trim()) {
    el.balanceText.textContent = "先填 Key";
    return;
  }
  el.check.disabled = true;
  el.balanceText.textContent = "检测中…";
  try {
    const studioProbe = new LiveStudio();
    const balance = await studioProbe.fetchBalance(apiKey, env);
    el.balanceText.textContent = `可用额度 ${balance.toFixed(2)}`;
    el.balance.textContent = `额度 ${balance.toFixed(0)}`;
    el.balance.hidden = false;
  } catch (error) {
    el.balanceText.textContent = describeError(error);
    el.balance.hidden = true;
  } finally {
    el.check.disabled = false;
  }
}

/* ---------------- 角色选择 ---------------- */

function renderPresets(): void {
  el.presets.replaceChildren(
    ...PRESETS.map((preset) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "preset";
      button.dataset.id = preset.id;
      const url = assetURL(preset.file);
      button.innerHTML = `
        <img src="${url}" alt="${preset.name}" loading="lazy" />
        <span>${preset.name}</span>`;
      button.addEventListener("click", () => {
        void chooseReference({ name: preset.name, url, preview: url }, preset.id);
      });
      return button;
    }),
  );
}

function paintSelection(): void {
  for (const button of el.presets.querySelectorAll<HTMLButtonElement>(".preset")) {
    button.classList.toggle("is-active", button.dataset.id === activePresetId);
  }
  el.refNote.textContent = chosen ? `已选：${chosen.name}` : "还没选";
  el.whoLine.textContent = chosen ? `角色：${chosen.name}` : "";
  el.start.disabled = starting || !chosen;
}

let activePresetId: string | undefined;

async function chooseReference(next: ChosenReference, presetId?: string): Promise<void> {
  chosen = next;
  activePresetId = presetId;
  paintSelection();
  // 会话已经在跑时，换角色直接更新条件，不需要重连。
  if (!generating || !studio) return;
  setChip("切换角色中", "work");
  try {
    await studio.start(el.prompt.value.trim() || DEFAULT_PROMPT, chosen.url);
    setChip("实时生成中", "work");
  } catch (error) {
    setChip("切换失败", "error");
    toast(describeError(error));
  }
}

async function handleUpload(file: File): Promise<void> {
  if (!apiKey.trim()) {
    toast("先填 API Key，上传图片要用它");
    openSettings();
    return;
  }
  el.uploadProgress.hidden = false;
  el.barFill.style.width = "0%";
  el.uploadText.textContent = "压缩并上传…";
  try {
    const url = await uploadReference({
      apiKey,
      env,
      file,
      onProgress: (ratio) => {
        el.barFill.style.width = `${Math.round(ratio * 100)}%`;
        el.uploadText.textContent = `上传中 ${Math.round(ratio * 100)}%`;
      },
    });
    await chooseReference({ name: file.name.replace(/\.[^.]*$/, ""), url, preview: url });
    el.uploadText.textContent = "上传完成";
  } catch (error) {
    el.uploadText.textContent = "上传失败";
    toast(describeError(error));
  } finally {
    window.setTimeout(() => {
      el.uploadProgress.hidden = true;
    }, 1200);
  }
}

/* ---------------- 会话 ---------------- */

function applyAspect(ratio: number): void {
  el.viewport.style.setProperty("--ar", String(ratio));
}

function enterStage(): void {
  el.setup.hidden = true;
  el.stage.hidden = false;
}

function leaveStage(): void {
  el.stage.hidden = true;
  el.setup.hidden = false;
  showViewportMessage(undefined);
  el.pip.hidden = true;
  el.pipVideo.srcObject = null;
  setChip("待机");
  el.statLine.textContent = "—";
  el.start.textContent = "开始实时化身";
  el.start.disabled = !chosen;
}

async function startSession(): Promise<void> {
  if (starting) return;
  if (!apiKey.trim()) {
    toast("先填 API Key 才能用");
    openSettings();
    return;
  }
  if (!chosen) {
    toast("先选一个角色");
    return;
  }
  if (!window.isSecureContext) {
    toast("摄像头需要 HTTPS 或 localhost，请用 https 地址打开");
    return;
  }

  starting = true;
  el.start.disabled = true;
  el.start.textContent = "正在打开摄像头…";
  showNotice(undefined);
  enterStage();
  setChip("准备摄像头", "work");
  showViewportMessage("正在请求摄像头权限…");

  const session = new LiveStudio();
  studio = session;
  let failed = false;
  session.onStatus = (status) => {
    if (studio !== session) return;
    if (status.error) {
      // SDK 自己判定失败时（例如 RTC 连不上）先收尾，别再往下启动生成。
      failed = true;
      currentFailure = status.error;
      setChip("连接失败", "error");
      showViewportMessage(status.error);
      void teardown(session);
      return;
    }
    setChip(status.label, status.state === "Generating" ? "work" : "idle");
    if (status.state === "Generating") showViewportMessage(undefined);
  };
  session.onStats = (text) => {
    if (studio === session) el.statLine.textContent = text;
  };
  session.onAspect = (ratio) => {
    if (studio === session) applyAspect(ratio);
  };

  try {
    await session.open({
      apiKey,
      env,
      container: el.viewMount,
      provider: provider === "auto" ? undefined : provider,
    });
    if (failed) return;
    bindPip(session);
    showViewportMessage("正在连接云端并启动生成…");
    await session.start(el.prompt.value.trim() || DEFAULT_PROMPT, chosen.url);
    if (failed) return;
    generating = true;
    setChip("实时生成中", "work");
    showViewportMessage(undefined);
  } catch (error) {
    if (studio === session) await teardown(session);
    showNotice(describeError(error));
  } finally {
    starting = false;
    el.start.disabled = !chosen;
    el.start.textContent = "开始实时化身";
    paintSelection();
  }
}

/** 关掉会话、退回首屏，并把原因留在面板上（toast 会自己消失，这里留着）。 */
async function teardown(session: LiveStudio): Promise<void> {
  if (studio === session) {
    studio = undefined;
    generating = false;
  }
  await session.close();
  leaveStage();
  showNotice(currentFailure ?? "连接已中断");
}

async function stopSession(): Promise<void> {
  const session = studio;
  studio = undefined;
  generating = false;
  if (session) await session.close();
  leaveStage();
  showNotice(undefined);
}

/** 用同一条本地视频轨做小窗「原画面」，只做展示，不停轨道。 */
function bindPip(session: LiveStudio): void {
  const track = session.localTrack?.mediaStreamTrack;
  if (!track) {
    el.pip.hidden = true;
    return;
  }
  el.pipVideo.srcObject = new MediaStream([track]);
  el.pip.hidden = false;
  void el.pipVideo.play().catch(() => undefined);
}

/* ---------------- 事件绑定 ---------------- */

el.openSettings.addEventListener("click", openSettings);
el.saveSettings.addEventListener("click", saveSettings);
el.check.addEventListener("click", () => {
  apiKey = el.apiKey.value.trim();
  env = el.env.value as Env;
  void checkBalance();
});
el.apiKey.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    saveSettings();
  }
});

el.file.addEventListener("change", () => {
  const file = el.file.files?.[0];
  el.file.value = "";
  if (file) void handleUpload(file);
});

el.start.addEventListener("click", () => void startSession());
el.stop.addEventListener("click", () => void stopSession());

el.flip.addEventListener("click", async () => {
  if (!studio) return;
  try {
    await studio.flipCamera();
  } catch (error) {
    toast(`切换摄像头失败：${describeError(error)}`);
  }
});

el.swap.addEventListener("click", () => {
  void stopSession();
  el.file.focus();
});

el.prompt.addEventListener("change", () => {
  if (!generating || !studio || !chosen) return;
  void studio
    .start(el.prompt.value.trim() || DEFAULT_PROMPT, chosen.url)
    .catch((error: unknown) => toast(describeError(error)));
});

window.addEventListener("beforeunload", () => {
  if (studio) void studio.close();
});

/* ---------------- 启动 ---------------- */

renderPresets();
paintSelection();
refreshKeyIndicator();
setChip("待机");
if (apiKey) void checkBalance();
else window.setTimeout(openSettings, 300);
