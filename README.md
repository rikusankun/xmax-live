# Xmax 实时化身 · 网页版

官方 [XmaxSDK-Web](https://github.com/Xmax-AI/XmaxSDK-Web) 里的 Web 示例 `examples/xlab-react`，改成不依赖官方 monorepo、可直接独立构建部署的版本，发布在 GitHub Pages。

**线上地址：https://rikusankun.github.io/xmax-live/**

## 角色图：存在站点里，换电脑也在

内置的 45 张角色图已经全部下载到 `public/presets/<模式>/`，不再指向 XMAX 的 CDN（`cdn.22duck.cn`）。图片随站点一起发布，换电脑、换浏览器、断网、官方换图床都不影响；`public/presets/<模式>/thumb/` 是列表用的小图（256×256 WebP，每张几 KB 到十几 KB）。

要补图或更新内置图，跑一次：

```bash
npm run presets
```

脚本会读 `src/presets.ts` 里的 `makePreset(...)` 逐个下载、长边压到 1024、生成缩略图；已经存在的会跳过，断网中断后重跑即可补齐。

**加自己的角色**：

1. 把图（jpg/png/webp，建议长边 ≥ 1024、人物正面、光线均匀）放进 `public/presets/mine/`；
2. `npm run presets` —— 生成缩略图，并打印出要粘贴的那一行；
3. 把打印的 `makeMine("名字", "文件名")` 粘到 `src/presets.ts` 的 `MY_PRESETS` 数组；
4. `npm run deploy`。

自己传的临时参考图（界面里点上传的那张）目前仍只存在当次页面，刷新就没了——它要先传到 XMAX 图床才能生成，属于消耗额度的临时素材，不适合长期囤。

## 外观：自定义皮肤

`src/styles.css` 末尾有一段「自定义皮肤：深夜霓虹」，只覆盖颜色变量和少量浅色硬编码值，不动布局和结构。想恢复官方浅色皮肤，把那段整块删掉即可。

配套的小改动：

- 顶栏 logo 换成文字标识「✦ 实时化身 LIVE」（`App.tsx` 里的 `.brandLockup`），不再引用官方 wordmark 图。
- 顶栏 API Key 只显示首尾各 4 位（`maskApiKey`），完整值放在悬浮提示里。
- 页脚隐藏官方社交/公众号入口（CSS 里 `.footerSocial { display: none }`），版权行改成「实时生成能力由 XMAX.AI 提供 · 本站为个人体验站」。

## 和官方仓库的差别（只有三处）

| 位置 | 官方示例 | 这里 |
| --- | --- | --- |
| `package.json` | `@xmaxai/web-sdk: "*"`，靠 pnpm workspace 链接本地源码 | `@xmaxai/web-sdk: "^2.2.1"`，直接用 npm 上发布的版本 |
| `vite.config.ts` | 把 `@xmaxai/web-sdk` 别名指向 `../../packages/xmax-sdk/src` | 去掉别名；另加 `base: "./"` 以便部署到 Pages 子路径 |
| `tsconfig.json` | `extends "../../tsconfig.base.json"` | 把那份基础配置内联进来，`src` 一行没改 |

`src/`、`index.html` 基本是官方原样（`src/presets.ts` 里的图地址换成了本地、`App.tsx` 有中文与顶栏改动）。官方仓库更新时，覆盖前先看这两处别被冲掉。

## 本地跑

```bash
npm install
npm run dev
```

打开 http://localhost:7100 ，右上角 🔑 填自己的 XMAX API Key（存在浏览器 localStorage，`xmax.xlab.apiKey`）。

注意：`@xmaxai/web-sdk` 自带是 `x2.2` 模型；页面上默认 RTC 通道是 **VeRTC**，实测能连通。如果换 Agora 连不上（卡在连接、报 CANCELLED），换回 VeRTC 或选 TRTC。

## 发布

```bash
npm run deploy
```

构建 + 把 `dist` 推到 `gh-pages` 分支，GitHub Pages 自动更新。

## 功能（官方示例自带的）

- 模型切换：X2.0 / X2.1 / X2.1-Flash / X2.2 / X2.2-Flash
- RTC 通道：Agora / TRTC / VeRTC
- 摄像头：前/后、按设备选、旋转、5 种画面比例、单麦克风开关
- 四种玩法：角色替换 / 虚拟试衣 / 风格迁移 / 虚拟召唤，另有自由输入
- 内置几十个官方角色图（走官方 CDN），也能上传自己的参考图
- 录制（WebCodecs + MediaRecorder）、结果美颜、远端音量
- 实时统计：启动耗时、上下行分辨率/帧率/码率、丢包、E2E 延迟

## 要知道的

- **Key 显示在右上角**：官方示例把已保存的 Key 明文显示在标题栏，做公开站点时注意别录屏分享。
- **每次会话扣额度**，连接失败也可能扣。额度在 XMAX 控制台看。
- **网络**：要能连 XMAX API 和所选 RTC 通道。某些网络封 Agora 的 4704 端口，表现为卡在建立连接，换 VeRTC/TRTC 即可。
- **页面文案和版权是官方的**（“Reimagining Live Video with Xmax”、Copyright © 2026 XMAX.AI PTE.LTD.）。要改成自己的品牌，得动 `src/App.tsx`、`index.html` 标题和 logo，另外内置角色图在官方 CDN 上，正式对外运营前建议换成自己的素材并把版权行改成自己的。
