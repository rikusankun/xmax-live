# XMAX 实时化身（网页版）

打开摄像头，选一张角色图，画面里的人当场变成该角色。基于 XMAX 实时视频生成 Web SDK（`@xmaxai/web-sdk` 2.2.1）做的网页版，纯前端、没有后端。

## 本地跑起来

```bash
npm install
npm run dev
```

浏览器打开终端里给出的地址（一般是 http://localhost:5173）。摄像头要求 `https` 或 `localhost`，用 `localhost` 就行。

- 右上角「API Key」里粘你自己的 Key（保存在浏览器 localStorage，不会上传到任何服务器）
- 选一个内置角色，或上传自己的角色图
- 点「开始实时化身」，允许摄像头就行

## 部署成别人也能开的在线站

推到 GitHub 后，仓库里的 `.github/workflows/deploy.yml` 会自动构建并发布到 GitHub Pages：

1. `gh repo create <用户名>/xmax-live --public --source=. --push`
2. 仓库 Settings → Pages → Source 选 **GitHub Actions**
3. 等 Actions 跑完，地址是 `https://<用户名>.github.io/xmax-live/`

也可以用任何静态托管（Netlify / Vercel / Cloudflare Pages），构建命令 `npm run build`，产物目录 `dist`。

## 结构

```
index.html          页面骨架（首屏 + 会话舞台 + 设置弹层）
src/main.ts         UI 逻辑：设置、角色选择、会话开关、错误提示
src/session.ts      SDK 封装：客户端、实时会话、双画面视图、统计、参考图上传
src/config.ts       内置角色、默认描述、存储键
src/styles.css      样式
public/presets/     内置角色图（3 张，已压缩到 100KB 左右）
```

## 能改的地方

- **换内置角色**：把图片放进 `public/presets/`，改 `src/config.ts` 里的 `PRESETS`。
- **模型**：`src/session.ts` 里 `RealtimeModel.x2_2`，可换成 `x2_2_flash`（更快、更省）。
- **换装玩法**：把「高级：自定义生成描述」改成 `视频中人物衣服替换成参考图中衣服`，参考图换成衣服图即可。
- **传输通道**：设置里可以选自动 / 声网 Agora / 腾讯 TRTC。SDK 默认让 x2.2 走声网，某些网络下声网 WebSocket 端口被挡，换 TRTC 往往能通。
- **静止图当输入**：SDK 还支持 `createLocalImageStream` / `createLocalVideoStream`，不用摄像头也能拿图片或视频文件跑生成。

## 几个要知道的坑

- **API Key 不要写进代码里**。GitHub Pages 是公开的，仓库里写死的 Key 等于公开。现在的方式是每个访问者填自己的 Key。
- **每次会话都会扣额度**，连接失败也可能扣。额度可以在设置里点「检测 Key」查。
- **浏览器必须支持 WebRTC + WebCodecs**，桌面 Chrome / Edge 最稳；iOS Safari 14.3 以上也认，但视图在小屏上会变竖版。
- **网络**：SDK 要连 XMAX 的 API 和 RTC 边缘节点（声网/Trtc，走 UDP 和 4704 等端口）。公司网络、某些代理会挡，现象是停在「连接云端」然后报 `CANCELLED` 或 `NETWORK_ERROR`。
- **想让朋友不用 Key 也能玩**：需要加一个只做转发的后端（例如 Cloudflare Worker 把 `/realtime` 和 `/storage` 反代并注入 Key），否则只能各自带 Key。

## 对应官方文档

- 快速开始：https://platform.xmax.ai/docs/quick-start
- SDK 仓库与示例：https://github.com/Xmax-AI/XmaxSDK-Web
