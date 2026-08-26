export type PushDeviceState =
  | "unsupported"
  | "ios-not-installed"
  | "default"
  | "denied"
  | "subscribed"
  | "error";

const DEVICE_ID_KEY = "track-order-push-device-id";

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

async function sendSubscriptionToServer(subscription: PushSubscription): Promise<void> {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    throw new Error("Trình duyệt trả về push subscription không hợp lệ.");
  }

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
  if (!response.ok) throw new Error("Không thể lưu đăng ký thông báo trên máy chủ.");
}

async function deactivateSubscriptionOnServer(endpoint: string): Promise<void> {
  const response = await fetch("/api/push/subscriptions", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceId: getOrCreatePushDeviceId(), endpoint }),
  });
  if (!response.ok) throw new Error("Không thể tắt đăng ký thông báo trên máy chủ.");
}

export async function unsubscribeThenDeactivate(
  subscription: Pick<PushSubscription, "endpoint" | "unsubscribe">,
  deactivate: (endpoint: string) => Promise<void>,
): Promise<void> {
  const endpoint = subscription.endpoint;
  let browserError: unknown;
  try {
    await subscription.unsubscribe();
  } catch (error) {
    browserError = error;
  }
  await deactivate(endpoint);
  if (browserError) throw browserError;
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!supportsWebPush()) return null;
  const registration = await registerPushServiceWorker();
  return registration.pushManager.getSubscription();
}

export async function subscribeCurrentDevice(): Promise<PushSubscription> {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!publicKey) throw new Error("Thông báo đẩy đang tạm gián đoạn.");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Quyền thông báo chưa được cấp.");

  const registration = await registerPushServiceWorker();
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing ?? await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });
  await sendSubscriptionToServer(subscription);
  return subscription;
}

export async function unsubscribeCurrentDevice(): Promise<boolean> {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return false;
  await unsubscribeThenDeactivate(subscription, deactivateSubscriptionOnServer);
  return true;
}

export async function reconcileCurrentPushSubscription(): Promise<PushSubscription | null> {
  const subscription = await getCurrentPushSubscription();
  if (subscription) await sendSubscriptionToServer(subscription);
  return subscription;
}

/** Explicit logout: browser unsubscribe trước, server soft-deactivate sau. */
export async function preparePushForLogout(): Promise<void> {
  if (!supportsWebPush()) return;
  await unsubscribeCurrentDevice();
}
