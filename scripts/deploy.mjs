/**
 * 一条命令发布：npm run deploy
 * 先构建，再把 dist 的内容推到 gh-pages 分支，GitHub Pages 会自动更新。
 */

import { execSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const run = (command) => execSync(command, { cwd: root, stdio: "inherit" });
const git = (args, cwd) => execSync(`git ${args}`, { cwd, stdio: "inherit" });

const root = process.cwd();
const remote = execSync("git remote get-url origin", { cwd: root }).toString().trim();

run("npm run build");

// 放在项目内的临时目录里（已在 .gitignore），避开系统临时目录的权限问题。
const staging = path.join(root, ".deploy-tmp");
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
try {
  // robocopy 复制大文件比 fs.cpSync 稳，退出码 0-7 都算成功。
  execSync(`robocopy "${path.join(root, "dist")}" "${staging}" /E /NFL /NDL /NJH /NJS /NP`, {
    stdio: "ignore",
  });
} catch (error) {
  if (!(typeof error.status === "number" && error.status < 8)) throw error;
}
writeFileSync(path.join(staging, ".nojekyll"), "");

git("init -q", staging);
// 临时仓库没有 git 身份，优先沿用本仓库已有的配置。
const identity = (key, fallback) => {
  try {
    return execSync(`git config --get ${key}`, { cwd: root }).toString().trim() || fallback;
  } catch {
    return fallback;
  }
};
git(`config user.name "${identity("user.name", "xmax-live")}"`, staging);
git(`config user.email "${identity("user.email", "noreply@localhost")}"`, staging);
git("add -A", staging);
git('commit -q -m "发布构建产物"', staging);
git(`remote add origin ${remote}`, staging);
git("push -q -f origin HEAD:gh-pages", staging);

rmSync(staging, { recursive: true, force: true });
console.log("已发布到 gh-pages 分支，稍等一会儿线上就是最新版本。");
