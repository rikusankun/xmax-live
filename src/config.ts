/** 站点级别的常量：内置角色、默认描述、本机存储键。 */

export interface Preset {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly prompt: string;
}

export const DEFAULT_PROMPT = "视频中角色替换成参考图中角色";
export const TRY_ON_PROMPT = "视频中人物衣服替换成参考图中衣服";

export const PRESETS: readonly Preset[] = [
  { id: "cyber", name: "赛博少女", file: "presets/char-cyber.jpg", prompt: DEFAULT_PROMPT },
  { id: "hoodie", name: "卫衣少年", file: "presets/char-hoodie.jpg", prompt: DEFAULT_PROMPT },
  { id: "cat", name: "橘猫玩偶", file: "presets/char-cat.jpg", prompt: DEFAULT_PROMPT },
];

export const STORAGE_KEY_APIKEY = "xmax-live.apikey";
export const STORAGE_KEY_ENV = "xmax-live.env";
export const STORAGE_KEY_PROVIDER = "xmax-live.provider";

/** 内置素材要走绝对地址：生成的 referencePath 由云端下载。 */
export function assetURL(relative: string): string {
  return new URL(relative, document.baseURI).href;
}
