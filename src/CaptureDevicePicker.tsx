import { useCallback, useEffect, useRef, useState } from "react";
import { MediaDevices } from "@xmaxai/web-sdk";

export type CaptureInputKind = "videoinput" | "audioinput";

const ALLOW_ACCESS = "allow";
const DEFAULT_INPUT = "default";
const INPUT_OFF = "off";
const DEVICE_PREFIX = "device:";

/** Reads input devices through the SDK and requests access on an explicit picker action. */
export function useCaptureDevices(showPickers: boolean) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [requestingAccess, setRequestingAccess] = useState(false);
  const requestInProgress = useRef(false);
  const revision = useRef(0);
  const media = globalThis.navigator?.mediaDevices;

  const refresh = useCallback(async () => {
    const current = ++revision.current;
    const [cameras, microphones] = await Promise.all([
      MediaDevices.listCameraDevices(),
      MediaDevices.listMicrophoneDevices(),
    ]);
    if (current === revision.current) setDevices([...cameras, ...microphones]);
  }, []);

  useEffect(() => {
    if (!showPickers || !media) return;
    const refreshList = () => void refresh().catch(() => {});
    refreshList();
    media.addEventListener?.("devicechange", refreshList);
    window.addEventListener("focus", refreshList);
    return () => {
      revision.current += 1;
      media.removeEventListener?.("devicechange", refreshList);
      window.removeEventListener("focus", refreshList);
    };
  }, [media, refresh, showPickers]);

  async function requestAccess(kind: CaptureInputKind) {
    if (!media?.getUserMedia) throw new Error("当前浏览器不支持访问摄像头或麦克风");
    if (requestInProgress.current) return;
    requestInProgress.current = true;
    setRequestingAccess(true);
    let stream: MediaStream | undefined;
    try {
      stream = await media.getUserMedia(kind === "videoinput" ? { video: true } : { audio: true });
      await refresh();
    } finally {
      stream?.getTracks().forEach(track => track.stop());
      requestInProgress.current = false;
      setRequestingAccess(false);
    }
  }

  return { devices, requestingAccess, requestAccess };
}

interface CaptureDevicePickerProps {
  kind: CaptureInputKind;
  devices: readonly MediaDeviceInfo[];
  /** Null is microphone off, undefined is the default input. */
  selected: string | null | undefined;
  disabled: boolean;
  onSelect: (deviceId: string | null | undefined) => void;
  onRequestAccess: (kind: CaptureInputKind) => void;
}

/** Shows default input, available devices, and the microphone-off choice in compact selectors. */
export function CaptureDevicePicker({ kind, devices, selected, disabled, onSelect, onRequestAccess }: CaptureDevicePickerProps) {
  const microphone = kind === "audioinput";
  const label = microphone ? "麦克风" : "摄像头";
  const inputs = devices.filter(device => device.kind === kind && device.deviceId && device.deviceId !== DEFAULT_INPUT);
  const value = selected === null ? INPUT_OFF : selected === undefined ? DEFAULT_INPUT : DEVICE_PREFIX + selected;
  const defaultLabel = microphone ? "默认麦克风" : "默认摄像头";
  const options: { value: string; text: string; disabled?: boolean }[] = [
    ...(microphone ? [{ value: INPUT_OFF, text: "关闭麦克风" }] : []),
    { value: DEFAULT_INPUT, text: defaultLabel },
    ...inputs.map((device, index) => ({
      value: DEVICE_PREFIX + device.deviceId,
      text: device.label.replace(/\s*\([\da-f]{4}:[\da-f]{4}\)\s*$/i, "") || `${label} ${index + 1}`,
    })),
  ];
  if (typeof selected === "string" && !options.some(option => option.value === value)) {
    options.push({ value, text: `${label}不可用`, disabled: true });
  }
  const selectedText = options.find(option => option.value === value)?.text ?? defaultLabel;

  return (
    <label className="heroInputPicker">
      <select aria-label={label} title={selectedText} value={value} disabled={disabled}
        onChange={event => {
          const input = event.currentTarget.value;
          if (input === ALLOW_ACCESS) onRequestAccess(kind);
          else if (input === INPUT_OFF) onSelect(null);
          else if (input === DEFAULT_INPUT) onSelect(undefined);
          else onSelect(input.slice(DEVICE_PREFIX.length));
        }}>
        {options.map(option => (
          <option key={option.value} value={option.value} disabled={option.disabled}>{option.text}</option>
        ))}
        {inputs.length === 0 && <option value={ALLOW_ACCESS}>允许访问{label}…</option>}
      </select>
      <span className="heroInputButton" aria-hidden="true">
        <span className="heroInputText">{selectedText}</span>
      </span>
    </label>
  );
}
