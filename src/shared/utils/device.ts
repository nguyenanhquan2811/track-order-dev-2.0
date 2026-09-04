type NavigatorDeviceInfo = Pick<Navigator, "maxTouchPoints" | "platform" | "userAgent">;

export function isMobileCaptureDevice(device: NavigatorDeviceInfo): boolean {
  const mobileUserAgent = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    device.userAgent,
  );
  const ipadUsingDesktopUserAgent = device.platform === "MacIntel" && device.maxTouchPoints > 1;

  return mobileUserAgent || ipadUsingDesktopUserAgent;
}
