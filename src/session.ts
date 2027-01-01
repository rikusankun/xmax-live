/**
 * 对 XMAX Web SDK 的一层薄封装：负责客户端、实时会话、双画面视图和统计上报。
 * SDK 体积较大（内含 RTC），所以一律按需动态加载。
 */

import type {
  DownlinkVideoStatistics,
  RealtimeMediaStream,
  RealtimeState,
  RealtimeVideoTrack,
  XmaxClient,
  XmaxConfiguration as XmaxConfigurationType,
  XmaxEnvironment,
  XmaxError,
  XmaxRealtimeDualVideoView,
  XmaxRealtimeManaging,
} from "@xmaxai/web-sdk";

type SDKModule = typeof import("@xmaxai/web-sdk");

/** 用户可选的服务区域。 */
export type Env = "global" | "china";

export interface StudioStatus {
  /** SDK 的原始状态名，便于调试。 */
  readonly state: string;
  /** 中文展示文案。 */
  readonly label: string;
  /** 失败原因，仅在出错时出现。 */
  readonly error?: string;
}

const STATE_LABELS: Record<string, string> = {
  Idle: "待机",
  Preparing: "准备摄像头",
  Ready: "摄像头就绪",
  Connecting: "连接云端",
  Connected: "已连接",
  Starting: "生成启动中",
  Generating: "实时生成中",
  Disconnecting: "正在结束",
};

/** 把 SDK 抛出的错误翻成人话，附带原始错误码方便排查。 */
export function describeError(error: unknown): string {
  const sdkError = error as Partial<XmaxError> | undefined;
  const message = error instanceof Error ? error.message : String(error);
  const code = sdkError?.code ?? "";
  const apiCode = sdkError?.apiCode;
  const notes: Record<string, string> = {
    INVALID_API_KEY: "API Key 是空的或格式不对，请在右上角重新填写。",
    NETWORK_ERROR: "网络连不上 XMAX 服务，检查网络后重试。",
    PERMISSION_DENIED: "浏览器拒绝了摄像头权限，请在地址栏的权限设置里允许后刷新。",
    UNAUTHORIZED: "API Key 没有权限或已失效，请确认区域（全球站 / 国内站）选对了。",
    QUOTA_EXCEEDED: "额度不足，请到 XMAX 控制台充值。",
  };
  const friendly = notes[code];
  const tail = code ? `（${code}${apiCode !== undefined ? ` / ${apiCode}` : ""}）` : "";
  return friendly ? `${friendly}${tail}` : `${message}${tail}`;
}

export class LiveStudio {
  private sdk?: SDKModule;
  private client?: XmaxClient;
  private manager?: XmaxRealtimeManaging;
  private view?: XmaxRealtimeDualVideoView;
  private localStream?: RealtimeMediaStream;

  onStatus?: (status: StudioStatus) => void;
  onStats?: (text: string) => void;
  /** 摄像头画面的宽高比，用于撑开舞台容器。 */
  onAspect?: (ratio: number) => void;

  private async sdkModule(): Promise<SDKModule> {
    if (!this.sdk) this.sdk = await import("@xmaxai/web-sdk");
    return this.sdk;
  }

  get localTrack(): RealtimeVideoTrack | undefined {
    return this.localStream?.videoTrack;
  }

  get cameraAspect(): number | undefined {
    const format = this.manager?.currentCameraFormat ?? this.localStream?.videoTrack?.videoFormat;
    return format ? format.width / format.height : undefined;
  }

  /** 查询当前 Key 的剩余额度，顺带验证 Key 是否可用。 */
  async fetchBalance(apiKey: string, env: Env): Promise<number> {
    const sdk = await this.sdkModule();
    const client = new sdk.XmaxClient(
      new sdk.XmaxConfiguration({ apiKey, environment: env as unknown as XmaxEnvironment }),
    );
    const balance = await client.getCreditBalance();
    return balance.currentBalance;
  }

  /**
   * 创建会话、挂载双画面视图并打开摄像头。
   * 此时画面里还是本人，等 start() 之后才会出现生成结果。
   */
  async open(options: {
    apiKey: string;
    env: Env;
    container: HTMLElement;
    provider?: "agora" | "trtc";
  }): Promise<void> {
    const sdk = await this.sdkModule();
    const configuration: XmaxConfigurationType = new sdk.XmaxConfiguration({
      apiKey: options.apiKey,
      environment: options.env as unknown as XmaxEnvironment,
    });
    this.client = new sdk.XmaxClient(configuration);

    const manager = this.client.createRealtimeManager(
      new sdk.RealtimeConfiguration({
        model: sdk.RealtimeModel.x2_2,
        provider:
          options.provider === "trtc"
            ? sdk.RtcProvider.trtc
            : options.provider === "agora"
              ? sdk.RtcProvider.agora
              : undefined,
      }),
    );
    this.manager = manager;

    const view = new sdk.XmaxRealtimeDualVideoView({ videoContentMode: sdk.VideoContentMode.fill });
    view.attach(options.container);
    this.view = view;

    await manager.setStateListener((state: RealtimeState) => this.handleState(state));
    await manager.setDownlinkVideoStatisticsListener((stats) => this.handleStats(stats));

    const formats = sdk.supportedVideoFormats(manager.configuration.model);
    const landscape = formats.find((format) => format.width > format.height);
    const stream = await manager.createLocalCameraStream({
      videoFormat: landscape ?? sdk.defaultCameraVideoFormat(manager.configuration.model),
      microphone: sdk.RealtimeMicrophone.disabled,
    });
    this.localStream = stream;
    if (stream.videoTrack) view.localTrack = stream.videoTrack;

    const aspect = this.cameraAspect;
    if (aspect) this.onAspect?.(aspect);
    this.onStatus?.({ state: manager.currentState.connectionState, label: "摄像头就绪" });
  }

  /** 首次调用开始生成；已在生成中时则为更新条件（换角色）。 */
  async start(prompt: string, referencePath?: string): Promise<void> {
    const sdk = this.sdk;
    const manager = this.manager;
    const stream = this.localStream;
    if (!sdk || !manager || !stream) throw new Error("会话还没准备好，请重新开始");

    const remote = await manager.startGeneration({
      localStream: stream,
      faceRestoration: false,
      context: new sdk.RealtimeContext({ prompt, referencePath }),
    });
    if (remote.videoTrack && this.view) this.view.remoteTrack = remote.videoTrack;
  }

  /** 前后摄像头切换；桌面只有一个摄像头时会抛错，交给调用方提示。 */
  async flipCamera(): Promise<void> {
    const manager = this.manager;
    if (!manager) return;
    const stream = await manager.switchCamera();
    this.localStream = stream;
    if (stream.videoTrack && this.view) this.view.localTrack = stream.videoTrack;
    const aspect = this.cameraAspect;
    if (aspect) this.onAspect?.(aspect);
  }

  async close(): Promise<void> {
    const manager = this.manager;
    this.manager = undefined;
    this.view?.detach();
    this.view = undefined;
    this.localStream = undefined;
    if (manager) await manager.close().catch(() => undefined);
    this.onStatus?.({ state: "Idle", label: "已结束" });
  }

  private handleState(state: RealtimeState): void {
    const label = STATE_LABELS[state.connectionState] ?? state.connectionState;
    if (state.connectionState === "Disconnecting" || state.connectionState === "Idle") {
      if (this.view) this.view.remoteTrack = undefined;
    }
    const failed = state.reason?.kind === "failure";
    this.onStatus?.({
      state: state.connectionState,
      label: failed ? "连接异常" : label,
      error: failed ? describeError(state.reason?.error) : undefined,
    });
  }

  private handleStats(stats: DownlinkVideoStatistics | undefined): void {
    if (!stats) {
      this.onStats?.("—");
      return;
    }
    const size = stats.width && stats.height ? `${stats.width}×${stats.height}` : "—";
    const fps = stats.renderFrameRate ? `${Math.round(stats.renderFrameRate)}fps` : "—";
    const bitrate = stats.bitrateKbps ? `${(stats.bitrateKbps / 1000).toFixed(1)}Mbps` : "—";
    const delay = stats.endToEndDelayMs ? `延迟 ${Math.round(stats.endToEndDelayMs)}ms` : "延迟 —";
    this.onStats?.(`${size} · ${fps} · ${bitrate} · ${delay}`);
  }
}

/** 本地上传的角色图：先统一转 JPEG，再传到 XMAX 对象存储换取公网地址。 */
export async function uploadReference(options: {
  apiKey: string;
  env: Env;
  file: File;
  onProgress?: (ratio: number) => void;
}): Promise<string> {
  const sdk = await import("@xmaxai/web-sdk");
  const client = new sdk.XmaxClient(
    new sdk.XmaxConfiguration({
      apiKey: options.apiKey,
      environment: options.env as unknown as XmaxEnvironment,
    }),
  );
  const jpeg = await toJpeg(options.file);
  const stored = await client.createStorageService().uploadImage({
    data: jpeg,
    fileName: jpeg.name,
    contentType: jpeg.type,
    onProgress: (transferred: number, total: number) => {
      if (total > 0) options.onProgress?.(transferred / total);
    },
  });
  if (!stored.url) throw new Error("上传成功但没有拿到图片地址");
  return stored.url;
}

/** 保留原分辨率，透明通道铺白底，避免 PNG 转 JPEG 出现黑底。 */
async function toJpeg(file: File): Promise<File> {
  const image = new Image();
  const source = URL.createObjectURL(file);
  let canvas: HTMLCanvasElement | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("这张图片打不开，换一张试试"));
      image.src = source;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("图片尺寸无效");
    canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("浏览器不支持图片处理");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas?.toBlob(resolve, "image/jpeg", 0.9);
    });
    if (!blob) throw new Error("图片压缩失败");
    const basename = file.name.replace(/\.[^.]*$/, "") || "reference";
    return new File([blob], `${basename}.jpg`, { type: "image/jpeg" });
  } finally {
    image.onload = null;
    image.onerror = null;
    URL.revokeObjectURL(source);
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
