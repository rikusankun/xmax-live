/**
 * 一条命令发布：npm run deploy
 * 先构建，再把 dist 的内容推到 gh-pages 分支，GitHub Pages 会自动更新。
 */

import { execSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const run = (command, cwd) => execSync(command, { cwd, stdio: "inherit" });
const git = (args, cwd) =>
  execSync(`git ${args}`, { cwd, stdio: "inherit" });

const root = process.cwd();
const remote = execSync("git remote get-url origin", { cwd: root })
  .toString()
  .trim();

run("npm run build", root);

const staging = mkdtempSync(path.join(tmpdir(), "xmax-pages-"));
cpSync(path.join(root, "dist"), staging, { recursive: true });
writeFileSync(path.join(staging, ".nojekyll"), "");

git("init -q", staging);
git("add -A", staging);
git('commit -q -m "发布构建产物"', staging);
git(`remote add origin ${remote}`, staging);
git("push -q -f origin HEAD:gh-pages", staging);

rmSync(staging, { recursive: true, force: true });
console.log("已发布到 gh-pages 分支，稍等一会儿线上就是最新版本。");
