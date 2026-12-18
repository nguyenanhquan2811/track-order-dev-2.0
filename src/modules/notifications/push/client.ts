export type PushDeviceState =
  | "unsupported"
  | "ios-not-installed"
  | "default"
  | "denied"
  | "subscribed"
  | "error";

const DEVICE_ID_KEY = "track-order-push-device-id";

export type PushClientResult<T> =
  | { success: true; message: string; data: T }
  | { success: false; error: string };

const pushSuccess = <T>(data: T, message: string): PushClientResult<T> => ({
  success: true,
  message,
  data,
});

const pushFailure = (error: string): PushClientResult<never> => ({ success: false, error });

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  return new Uint8Array(bytes.buffer);
}

export function isIosDevice(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandaloneDisplayMode(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches
    || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

export function getOrCreatePushDeviceId(): string {
  const current = window.localStorage.getItem(DEVICE_ID_KEY);
  if (current) return current;
  const deviceId = crypto.randomUUID();
  window.localStorage.setItem(DEVICE_ID_KEY, deviceId);
  return deviceId;
}

export function getDeviceLabel(): string {
  if (isIosDevice()) return "iPhone/iPad PWA";
  if (/Android/.test(navigator.userAgent)) return "Android";
  return "Trình duyệt desktop";
}

export function resolvePushDeviceState(input: {
  supported: boolean;
  ios: boolean;
  standalone: boolean;
  permission: NotificationPermission;
  subscribed: boolean;
}): PushDeviceState {
  if (!input.supported) return "unsupported";
  if (input.ios && !input.standalone) return "ios-not-installed";
  if (input.permission === "denied") return "denied";
  if (input.subscribed) return "subscribed";
  return "default";
}

export function supportsWebPush(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function sendSubscriptionToServer(subscription: PushSubscription): Promise<PushClientResult<null>> {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    return pushFailure("Trình duyệt trả về push subscription không hợp lệ.");
  }

  try {
    const response = await fetch("/api/push/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: getOrCreatePushDeviceId(),
        endpoint: json.endpoint,
        expirationTime: json.expirationTime ?? null,
        keys: json.keys,
        deviceLabel: getDeviceLabel(),
      }),
    });
    return response.ok
      ? pushSuccess(null, "Đã lưu đăng ký thông báo.")
      : pushFailure("Không thể lưu đăng ký thông báo trên máy chủ.");
  } catch {
    return pushFailure("Không thể lưu đăng ký thông báo trên máy chủ.");
  }
}

async function deactivateSubscriptionOnServer(endpoint: string): Promise<PushClientResult<null>> {
  try {
    const response = await fetch("/api/push/subscriptions", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: getOrCreatePushDeviceId(), endpoint }),
    });
    return response.ok
      ? pushSuccess(null, "Đã tắt đăng ký thông báo.")
      : pushFailure("Không thể tắt đăng ký thông báo trên máy chủ.");
  } catch {
    return pushFailure("Không thể tắt đăng ký thông báo trên máy chủ.");
  }
}

export async function unsubscribeThenDeactivate(
  subscription: Pick<PushSubscription, "endpoint" | "unsubscribe">,
  deactivate: (endpoint: string) => Promise<PushClientResult<null> | void>,
): Promise<PushClientResult<null>> {
  const endpoint = subscription.endpoint;
  let browserError: unknown;
  try {
    await subscription.unsubscribe();
  } catch (error) {
    browserError = error;
  }
  try {
    const deactivated = await deactivate(endpoint);
    if (deactivated && !deactivated.success) return deactivated;
  } catch {
    return pushFailure("Không thể tắt đăng ký thông báo trên máy chủ.");
  }
  if (browserError) return pushFailure("Không thể tắt đăng ký thông báo trên trình duyệt.");
  return pushSuccess(null, "Đã tắt thông báo trên thiết bị này.");
}

export async function registerPushServiceWorker(): Promise<PushClientResult<ServiceWorkerRegistration>> {
  try {
    return pushSuccess(
      await navigator.serviceWorker.register("/sw.js", { scope: "/" }),
      "Khởi tạo dịch vụ thông báo thành công.",
    );
  } catch {
    return pushFailure("Không thể khởi tạo dịch vụ thông báo trên trình duyệt.");
  }
}

export async function getCurrentPushSubscription(): Promise<PushClientResult<PushSubscription | null>> {
  if (!supportsWebPush()) return pushSuccess(null, "Trình duyệt không hỗ trợ thông báo đẩy.");
  const registration = await registerPushServiceWorker();
  if (!registration.success) return registration;
  try {
    return pushSuccess(
      await registration.data.pushManager.getSubscription(),
      "Đã kiểm tra đăng ký thông báo.",
    );
  } catch {
    return pushFailure("Không thể kiểm tra đăng ký thông báo trên thiết bị.");
  }
}

export async function subscribeCurrentDevice(): Promise<PushClientResult<PushSubscription>> {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!publicKey) return pushFailure("Thông báo đẩy đang tạm gián đoạn.");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return pushFailure("Quyền thông báo chưa được cấp.");

  const registration = await registerPushServiceWorker();
  if (!registration.success) return registration;
  try {
    const existing = await registration.data.pushManager.getSubscription();
    const subscription = existing ?? await registration.data.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
    const saved = await sendSubscriptionToServer(subscription);
    return saved.success
      ? pushSuccess(subscription, "Bật thông báo trên thiết bị thành công.")
      : saved;
  } catch {
    return pushFailure("Không thể bật thông báo trên thiết bị.");
  }
}

export async function unsubscribeCurrentDevice(): Promise<PushClientResult<boolean>> {
  const current = await getCurrentPushSubscription();
  if (!current.success) return current;
  if (!current.data) return pushSuccess(false, "Thiết bị chưa đăng ký thông báo.");
  const result = await unsubscribeThenDeactivate(current.data, deactivateSubscriptionOnServer);
  return result.success ? pushSuccess(true, result.message) : result;
}

export async function reconcileCurrentPushSubscription(): Promise<PushClientResult<PushSubscription | null>> {
  const current = await getCurrentPushSubscription();
  if (!current.success || !current.data) return current;
  const saved = await sendSubscriptionToServer(current.data);
  return saved.success
    ? pushSuccess(current.data, "Đồng bộ đăng ký thông báo thành công.")
    : saved;
}

/** Explicit logout: browser unsubscribe trước, server soft-deactivate sau. */
export async function preparePushForLogout(): Promise<PushClientResult<null>> {
  if (!supportsWebPush()) return pushSuccess(null, "Thiết bị không sử dụng thông báo đẩy.");
  const result = await unsubscribeCurrentDevice();
  return result.success ? pushSuccess(null, result.message) : result;
}
