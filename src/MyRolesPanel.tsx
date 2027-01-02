import { useCallback, useEffect, useRef, useState } from "react";
import {
  getLoadWarning,
  getToken,
  loadMyRoles,
  myRoleUrl,
  removeMyRole,
  setToken,
  uploadMyRole,
  type MyRole,
} from "./myRoles";
import type { StylePreset } from "./presets";

const DEFAULT_CHARX_PROMPT = "视频中角色替换成参考图中角色";

interface MyRolesPanelProps {
  /** 角色清单变化时回调，供会话页的参考图列表复用。 */
  onRolesChange?: (presets: readonly StylePreset[]) => void;
}

function toPresets(roles: readonly MyRole[]): StylePreset[] {
  return roles.map((role) => ({
    id: `preset:mine:${role.file}`,
    name: role.name,
    thumbnail: myRoleUrl(role.file),
    reference: myRoleUrl(role.file),
    prompt: role.prompt?.trim() || DEFAULT_CHARX_PROMPT,
  }));
}

/**
 * 首屏的「我的角色」：角色图存在 GitHub 仓库里，换电脑、换浏览器都还在。
 * 浏览不需要 key；上传和删除需要填一个只能写这个仓库的 token。
 */
export function MyRolesPanel({ onRolesChange }: MyRolesPanelProps) {
  const [roles, setRoles] = useState<readonly MyRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tokenOpen, setTokenOpen] = useState(false);
  const [tokenDraft, setTokenDraft] = useState("");
  const [tokenSaved, setTokenSaved] = useState(Boolean(getToken()));
  const [warning, setWarning] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const publish = useCallback((next: readonly MyRole[]) => {
    setRoles(next);
    onRolesChange?.(toPresets(next));
  }, [onRolesChange]);

  const reload = useCallback(async () => {
    setLoading(true);
    setWarning("");
    try {
      const list = await loadMyRoles();
      publish(list);
      const notes = getLoadWarning();
      if (notes) setWarning(notes);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  }, [publish]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleFiles = async (files: FileList) => {
    const token = getToken();
    if (!token) {
      setTokenOpen(true);
      setError("请先填 GitHub token，再添加角色图");
      return;
    }
    const list = Array.from(files).filter((file) => file.type.startsWith("image/"));
    if (!list.length) return;
    setError("");
    setNotice("");
    try {
      let latest: readonly MyRole[] = roles;
      for (const [index, file] of list.entries()) {
        setBusy(`正在保存 ${index + 1}/${list.length}：${file.name}`);
        const name = file.name.replace(/\.[^.]+$/, "").slice(0, 24) || "我的角色";
        latest = await uploadMyRole(file, name);
        publish(latest);
      }
      setNotice(`已存进仓库：${list.length} 张。刷新或换电脑打开都能看到。`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy("");
    }
  };

  const handleRemove = async (role: MyRole) => {
    if (!getToken()) {
      setTokenOpen(true);
      setError("请先填 GitHub token，再删除角色图");
      return;
    }
    if (!window.confirm(`从仓库里删掉「${role.name}」？`)) return;
    setBusy(`正在删除：${role.name}`);
    setError("");
    setNotice("");
    try {
      publish(await removeMyRole(role.file));
      setNotice("已删除");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy("");
    }
  };

  const saveToken = () => {
    const value = tokenDraft.trim();
    setToken(value);
    setTokenSaved(Boolean(value));
    setTokenDraft("");
    setTokenOpen(false);
    setNotice(value ? "token 已保存在这台电脑的浏览器里" : "已清空 token");
  };

  return (
    <section className="myRoles" aria-label="我的角色">
      <div className="myRolesHead">
        <div>
          <h2>我的角色</h2>
          <p className="myRolesHint">存在你自己的 GitHub 仓库里，换电脑、换浏览器都还在。</p>
        </div>
        <div className="myRolesTools">
          <button
            type="button"
            className="myRolesRefresh"
            disabled={Boolean(busy) || loading}
            onClick={() => void reload()}
            title="重新扫描仓库里的角色图"
          >
            刷新
          </button>
          <button
            type="button"
            className="myRolesAdd"
            disabled={Boolean(busy)}
            onClick={() => {
              if (!getToken()) {
                setTokenOpen(true);
                setError("第一次添加要先填 GitHub token，填一次以后就记住了");
                return;
              }
              inputRef.current?.click();
            }}
          >
            + 添加角色
          </button>
          <button
            type="button"
            className={tokenSaved ? "myRolesToken ok" : "myRolesToken"}
            onClick={() => {
              setTokenDraft("");
              setTokenOpen((open) => !open);
            }}
            title={tokenSaved ? "已保存 token" : "还没填 token"}
          >
            {tokenSaved ? "key 已保存" : "填 key"}
          </button>
        </div>
      </div>

      {tokenOpen && (
        <div className="myRolesTokenBox">
          <p>
            打开 GitHub 的 fine-grained token 页面，只勾这一个仓库的 <b>Contents: Read and write</b>，
            其余全部留空。生成后把那串 <code>github_pat_…</code> 粘进来。
            <a
              href="https://github.com/settings/personal-access-tokens/new"
              target="_blank"
              rel="noreferrer"
            >
              去生成 →
            </a>
          </p>
          <div className="myRolesTokenRow">
            <input
              type="password"
              autoFocus
              placeholder="github_pat_… 或 ghp_…"
              value={tokenDraft}
              onChange={(event) => setTokenDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") saveToken();
                if (event.key === "Escape") setTokenOpen(false);
              }}
            />
            <button type="button" onClick={saveToken}>保存</button>
            {tokenSaved && (
              <button
                type="button"
                className="myRolesTokenClear"
                onClick={() => { setToken(""); setTokenSaved(false); setTokenOpen(false); }}
              >
                清除
              </button>
            )}
          </div>
          <p className="myRolesTokenWarn">
            token 只存在这台电脑的这个浏览器里，不会写进仓库、不会上传到别处。
          </p>
        </div>
      )}

      {loading ? (
        <p className="myRolesState">正在读取你的角色清单…</p>
      ) : roles.length ? (
        <ul className="myRolesGrid">
          {roles.map((role) => (
            <li key={role.file}>
              <img src={myRoleUrl(role.file)} alt={role.name} loading="lazy" />
              <span className="myRolesName">{role.name}</span>
              <button
                type="button"
                className="myRolesRemove"
                aria-label={`删除 ${role.name}`}
                disabled={Boolean(busy)}
                onClick={() => void handleRemove(role)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="myRolesState">
          还没有自己的角色图。点「+ 添加角色」上传一张，它会存进仓库，进会话就能直接选。
        </p>
      )}

      {busy && <p className="myRolesState">{busy}</p>}
      {notice && <p className="myRolesNotice">{notice}</p>}
      {warning && <p className="myRolesWarning">{warning}</p>}
      {error && <p className="myRolesError">{error}</p>}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="角色图文件"
        onChange={(event) => {
          const input = event.currentTarget;
          const files = input.files;
          input.value = "";
          if (files?.length) void handleFiles(files);
        }}
      />
    </section>
  );
}
