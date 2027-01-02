/**
 * 「我的角色」：把角色图直接存进 GitHub 仓库，换电脑也能拿到。
 *
 * 站点是纯静态的，没有后端，所以用 GitHub 的 Contents API 当存储：
 * 图片写进 public/presets/mine/<文件>.jpg，清单写进同目录的 index.json。
 * 读的时候走 raw.githubusercontent（公开仓库任何人可读，不用 key）；
 * 只有上传和删除需要你自己填一个有 contents 写权限的 GitHub token。
 */

export const REPO = "rikusankun/xmax-live";
export const BRANCH = "master";
export const MINE_DIR = "public/presets/mine";

const RAW_BASE = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${MINE_DIR}`;
const API_BASE = `https://api.github.com/repos/${REPO}/contents/${MINE_DIR}`;
const TOKEN_KEY = "xmax.mine.token";

export interface MyRole {
  /** 仓库里的文件名，同时也是去重用的标识。 */
  readonly file: string;
  /** 列表里显示的名字。 */
  readonly name: string;
  /** 生成时用的文本条件，留空则用角色替换模式的默认条件。 */
  readonly prompt?: string;
  /** 添加时间，仅用于排序和展示。 */
  readonly addedAt?: number;
}

export function myRoleUrl(file: string): string {
  return `${RAW_BASE}/${encodeURIComponent(file)}`;
}

/* ---------- token ---------- */

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setToken(token: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 隐私模式下写不进去，忽略 */
  }
}

/* ---------- GitHub 读写 ---------- */

interface ContentsEntry {
  readonly sha: string;
  readonly content?: string;
}

function authHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function decodeBase64(value: string): string {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

async function ghGet(fileName: string, token: string): Promise<ContentsEntry | null> {
  const response = await fetch(`${API_BASE}/${encodeURIComponent(fileName)}?ref=${BRANCH}`, {
    headers: authHeaders(token),
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`读取仓库失败（${response.status}）：${await response.text().catch(() => "")}`.trim());
  }
  return (await response.json()) as ContentsEntry;
}

async function ghPut(
  fileName: string,
  content: Uint8Array,
  message: string,
  token: string,
): Promise<void> {
  const existing = token ? await ghGet(fileName, token) : null;
  const body: Record<string, unknown> = {
    message,
    content: encodeBase64(content),
    branch: BRANCH,
  };
  if (existing?.sha) body.sha = existing.sha;
  const response = await fetch(`${API_BASE}/${encodeURIComponent(fileName)}`, {
    method: "PUT",
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`写入仓库失败（${response.status}）：${await response.text().catch(() => "")}`.trim());
  }
}

async function ghDelete(fileName: string, message: string, token: string): Promise<void> {
  const existing = await ghGet(fileName, token);
  if (!existing?.sha) return;
  const response = await fetch(`${API_BASE}/${encodeURIComponent(fileName)}`, {
    method: "DELETE",
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify({ message, sha: existing.sha, branch: BRANCH }),
  });
  if (!response.ok) {
    throw new Error(`删除失败（${response.status}）：${await response.text().catch(() => "")}`.trim());
  }
}

/* ---------- 清单 ---------- */

const INDEX_FILE = "index.json";
const IMAGE_RE = /\.(jpe?g|png|webp|avif)$/i;

/** 最近一次读取是否降级（限流时退回清单），供界面提示。 */
let loadWarning = "";

export function getLoadWarning(): string {
  return loadWarning;
}

interface DirEntry {
  readonly name: string;
  readonly type: string;
}

/** 列出仓库里这个文件夹的内容（GitHub 不是 web 服务器，没有目录页，只能走 API）。 */
async function listDir(token: string): Promise<DirEntry[]> {
  const response = await fetch(`${API_BASE}?ref=${BRANCH}&t=${Date.now()}`, {
    headers: authHeaders(token),
    cache: "no-store",
  });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`列目录失败（${response.status}）`);
  const data = (await response.json()) as unknown;
  return Array.isArray(data) ? (data as DirEntry[]) : [];
}

/** 直接从文件名推显示名：去掉扩展名和上传时加的时间戳前缀。 */
function nameFromFile(file: string): string {
  return file
    .replace(/\.[^.]+$/, "")
    .replace(/^[0-9a-z]{5,10}-/i, "")
    .replace(/[_-]+/g, " ")
    .trim() || file;
}

export async function loadMyRoles(): Promise<MyRole[]> {
  const token = getToken();
  let entries: DirEntry[] = [];
  loadWarning = "";
  try {
    entries = await listDir(token);
  } catch (apiError) {
    // 列目录失败（限流/断网）时退回 CDN 上的清单，至少不至于整块空白。
    const response = await fetch(`${RAW_BASE}/${INDEX_FILE}?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw apiError;
    loadWarning = "GitHub 目录接口这次没读成功（多半是临时限流），下面显示的是仓库清单里的记录，可能不全，等一下点「刷新」再看。";
    return parseIndex(await response.text());
  }

  const files = entries
    .filter((entry) => entry.type === "file" && IMAGE_RE.test(entry.name))
    .map((entry) => entry.name);
  const overrides = await readIndex(token).catch(() => [] as MyRole[]);
  const byFile = new Map(overrides.map((role) => [role.file, role]));

  const roles: MyRole[] = [];
  // 清单里登记过的先按清单顺序排（还能带上自定义名字、提示词）。
  for (const role of overrides) {
    if (files.includes(role.file)) roles.push(role);
  }
  // 文件夹里多出来的图（直接拖进 GitHub 的）自动补上，名字取自文件名。
  for (const file of files.slice().sort().reverse()) {
    if (!byFile.has(file)) roles.push({ file, name: nameFromFile(file) });
  }
  return roles;
}

/** 清单只用来覆盖名字/提示词，缺了也不影响列表。 */
async function readIndex(token: string): Promise<MyRole[]> {
  const entry = await ghGet(INDEX_FILE, token);
  if (!entry?.content) return [];
  return parseIndex(decodeBase64(entry.content));
}

function parseIndex(text: string): MyRole[] {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return [];
    // 兼容被多包了一层数组的清单（手工改过也不至于整个列表消失）。
    const flat = parsed.flat(2) as unknown[];
    return flat.filter((entry): entry is MyRole => {
      const candidate = entry as Partial<MyRole> | null;
      return Boolean(candidate && typeof candidate.file === "string" && candidate.file);
    }).map((entry) => ({
      file: entry.file,
      name: typeof entry.name === "string" && entry.name ? entry.name : entry.file,
      prompt: typeof entry.prompt === "string" ? entry.prompt : undefined,
      addedAt: typeof entry.addedAt === "number" ? entry.addedAt : undefined,
    }));
  } catch {
    return [];
  }
}

async function writeIndex(roles: readonly MyRole[], token: string): Promise<void> {
  const text = `${JSON.stringify(roles, null, 2)}\n`;
  await ghPut(INDEX_FILE, new TextEncoder().encode(text), "更新我的角色清单", token);
}

/* ---------- 图片处理 ---------- */

/** 压到长边 1024 的 JPEG，既够换脸清晰度，又不会让仓库变肥。 */
export async function prepareImage(file: File, maxEdge = 1024, quality = 0.88): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("浏览器不支持图片压缩");
  // 透明 PNG 垫白底，避免换脸时出现黑边。
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("图片压缩失败");
  return new Uint8Array(await blob.arrayBuffer());
}

/** 文件名自带时间戳前缀 + 名字，既能排序，清单丢了也认得出是哪张。 */
function makeFileName(name: string): string {
  const stamp = Date.now().toString(36);
  const safe = name.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  return `${stamp}-${safe || "role"}.jpg`;
}

/** 上传一张角色图；只写一个文件，名字就在文件名里，不额外维护清单。 */
export async function uploadMyRole(file: File, name: string): Promise<MyRole[]> {
  const token = getToken();
  if (!token) throw new Error("先填一个 GitHub token 才能上传");
  const bytes = await prepareImage(file);
  const fileName = makeFileName(name);
  await ghPut(fileName, bytes, `新增角色图：${name}`, token);
  return loadMyRoles();
}

/** 删掉仓库里的一张图；清单里登记过就顺手去掉那条。 */
export async function removeMyRole(file: string): Promise<MyRole[]> {
  const token = getToken();
  if (!token) throw new Error("先填一个 GitHub token 才能删除");
  await ghDelete(file, `删除角色图：${file}`, token);
  const overrides = await readIndex(token).catch(() => [] as MyRole[]);
  if (overrides.some((role) => role.file === file)) {
    await ghPut(INDEX_FILE, new TextEncoder().encode(`${JSON.stringify(
      overrides.filter((role) => role.file !== file), null, 2)}\n`), "清单去掉一张", token)
      .catch(() => { /* 清单写不进去也不影响，文件已经删了 */ });
  }
  return loadMyRoles();
}
