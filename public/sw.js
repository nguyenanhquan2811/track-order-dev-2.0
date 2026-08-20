const FALLBACK_NOTIFICATION = {
  title: "Track Order",
  body: "Có cập nhật đơn hàng mới.",
  url: "/notifications",
  tag: "track-order-update",
};

function parsePushPayload(event) {
  try {
    const payload = event.data?.json();
    if (
      payload?.version === 1
      && Number.isInteger(payload.notificationId)
      && typeof payload.title === "string"
      && typeof payload.body === "string"
      && typeof payload.url === "string"
      && payload.url.startsWith("/")
      && typeof payload.tag === "string"
    ) {
      return payload;
    }
  } catch {
    // Fall through to a non-sensitive notification.
  }
  return FALLBACK_NOTIFICATION;
}

self.addEventListener("push", (event) => {
  const payload = parsePushPayload(event);
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: payload.tag,
    renotify: true,
    data: {
      url: payload.url,
      notificationId: payload.notificationId ?? null,
    },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const relativeUrl = typeof event.notification.data?.url === "string"
    && event.notification.data.url.startsWith("/")
    ? event.notification.data.url
    : FALLBACK_NOTIFICATION.url;
  const targetUrl = new URL(relativeUrl, self.location.origin).href;
  const notificationId = event.notification.data?.notificationId;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = windows.find((candidate) => new URL(candidate.url).origin === self.location.origin);
    let targetClient = client;
    if (targetClient) {
      if ("navigate" in targetClient) await targetClient.navigate(targetUrl);
      await targetClient.focus();
    } else {
      targetClient = await self.clients.openWindow(targetUrl);
    }
    if (targetClient && Number.isInteger(notificationId)) {
      targetClient.postMessage({ type: "PUSH_NOTIFICATION_CLICKED", notificationId });
    }
  })());
});
