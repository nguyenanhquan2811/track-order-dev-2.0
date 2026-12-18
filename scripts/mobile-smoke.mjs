// Usage: PLAYWRIGHT_MODULE_PATH=/path/to/playwright/index.mjs node scripts/mobile-smoke.mjs
// Or install Playwright as a local test tool, then: node scripts/mobile-smoke.mjs
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
const { chromium, webkit, devices } = await import(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const stub = resolve(root, "scripts/mobile-smoke/stubs.jsx");
const server = await createServer({ root, configFile: false, envDir: false,
  esbuild: { jsx: "automatic" },
  resolve: { alias: [
    ...["next/navigation", "next/image", "@prisma/client", "@/modules/orders/actions",
      "@/modules/orders/client/uploadOrderPhotos", "@/shared/utils/upload-photos-helper",
      "@/lib/supabaseBrowserClient"].map(find => ({ find, replacement: stub })),
    { find: "@", replacement: resolve(root, "src") },
  ] },
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const address = server.httpServer.address();
const origin = `http://127.0.0.1:${address.port}`;
const file = { name: "same-photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from("test-photo") };
let checks = 0;
try {
  for (const [name, engine, device] of [["Android Chromium", chromium, devices["Pixel 7"]], ["iPhone WebKit", webkit, devices["iPhone 13"]]]) {
    const browser = await engine.launch({ headless: true });
    try {
      const context = await browser.newContext(device);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      let issued = 0; let finalized = 0;
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/api/public/payments/evidence/upload-urls") {
          issued += 1;
          return route.fulfill({ json: { uploads: [{ ticketId: "test", bucket: "test", path: "test", token: "test" }] } });
        }
        if (url.pathname === "/api/public/payments/evidence/finalize") {
          finalized += 1; return route.fulfill({ json: { success: true } });
        }
        return route.continue();
      });
      const reset = async () => {
        await page.goto(`${origin}/scripts/mobile-smoke/index.html`);
        await page.waitForFunction(() => window.mobileQA?.setIds && window.mobileQA?.setDirty);
      };
      await reset();
      const encoded = await page.evaluate(() => window.mobileQA.encodeRoundTrip());
      assert.equal(encoded.width, 320); assert.equal(encoded.height, 240);
      assert.equal(encoded.type, "image/jpeg"); assert.ok(encoded.size > 0);
      checks += 1;
      await page.evaluate(() => { window.mobileQA.holdUpload = true; });
      const input = page.locator('#upload input[name="file"]');
      await input.setInputFiles(file);
      await page.waitForFunction(() => window.mobileQA.uploadCalls === 1);
      assert.equal(await input.inputValue(), "");
      assert.equal(await input.isDisabled(), true);
      await page.waitForFunction(() => document.querySelector("#upload-dirty").textContent === "true");
      await page.evaluate(() => {
        const input = document.querySelector('#upload input[name="file"]');
        const transfer = new DataTransfer(); transfer.items.add(new File(["again"], "same-photo.jpg", { type: "image/jpeg" }));
        input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      assert.equal(await page.evaluate(() => window.mobileQA.uploadCalls), 1);
      await page.evaluate(() => { window.mobileQA.holdUpload = false; window.mobileQA.finishUpload(); });
      await page.waitForFunction(() => !document.querySelector('#upload input[name="file"]').disabled);
      await input.setInputFiles(file);
      await page.waitForFunction(() => window.mobileQA.uploadCalls === 2);
      await input.setInputFiles(Array.from({ length: 11 }, (_, i) => ({ ...file, name: `${i}.jpg` })));
      await page.getByText("Mỗi lần chỉ có thể tải tối đa 10 ảnh.").waitFor();
      assert.equal(await page.evaluate(() => window.mobileQA.uploadCalls), 2);
      checks += 4;

      await reset();
      await page.locator("#gallery button").first().click();
      await page.evaluate(() => window.mobileQA.setIds([2, 1]));
      await page.getByRole("button", { name: "Xóa ảnh", exact: true }).click();
      await page.waitForFunction(() => window.mobileQA.deletedIds.length === 1);
      assert.deepEqual(await page.evaluate(() => window.mobileQA.deletedIds), [1]);
      await page.locator("#gallery button").first().click();
      await page.evaluate(() => window.mobileQA.setIds([1]));
      await page.getByRole("button", { name: "Xóa ảnh", exact: true }).click();
      await page.getByText("Ảnh này không còn trong danh sách. Vui lòng kiểm tra lại.").waitFor();
      assert.deepEqual(await page.evaluate(() => window.mobileQA.deletedIds), [1]);
      checks += 2;

      await reset();
      await page.evaluate(() => { window.mobileQA.setDirty(true); });
      await page.waitForFunction(() => document.querySelector("#resume-dirty").textContent === "true");
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await page.waitForTimeout(30);
      assert.deepEqual(await page.evaluate(() => window.mobileQA.refreshCalls), []);
      await page.evaluate(() => window.mobileQA.setDirty(false));
      await page.waitForFunction(() => window.mobileQA.refreshCalls.length === 1);
      assert.deepEqual(await page.evaluate(() => window.mobileQA.refreshCalls), [null]);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.waitForFunction(() => window.mobileQA.refreshCalls.length === 2);
      checks += 2;

      await reset();
      await page.locator('#payment input[type="file"]').setInputFiles(file);
      await page.evaluate(() => {
        const form = document.querySelector("#payment form");
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await page.getByText("Đã gửi ảnh. Bộ phận kế toán sẽ kiểm tra thanh toán của bạn.").waitFor();
      assert.equal(issued, 1); assert.equal(finalized, 1);
      assert.equal(await page.locator('#payment [role="alert"]').count(), 0);
      checks += 2;

      await reset();
      await page.evaluate(() => {
        window.mobileQA.mediaCalls = 0; window.mobileQA.stops = 0;
        const stream = { getTracks: () => [{ stop: () => { window.mobileQA.stops += 1; } }] };
        navigator.mediaDevices.getUserMedia = async () => { window.mobileQA.mediaCalls += 1; return stream; };
        Object.defineProperty(HTMLMediaElement.prototype, "srcObject", { configurable: true, set() {}, get() { return null; } });
        HTMLMediaElement.prototype.play = async () => {};
        Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 2 });
        Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 1280 });
        Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 720 });
        CanvasRenderingContext2D.prototype.drawImage = () => {};
      });
      await page.locator("#open-camera").click();
      await page.getByRole("dialog", { name: "Camera chụp ảnh" }).getByRole("button", { name: "Chụp ảnh", exact: true }).waitFor();
      await page.locator("#rerender").evaluate(button => button.click());
      await page.getByText("Render 1", { exact: true }).waitFor({ state: "attached" });
      await page.waitForTimeout(30);
      assert.equal(await page.evaluate(() => window.mobileQA.mediaCalls), 1);
      await page.getByRole("dialog", { name: "Camera chụp ảnh" }).getByRole("button", { name: "Chụp ảnh", exact: true }).click();
      await page.waitForFunction(() => typeof window.mobileQA.finishEncode === "function");
      await page.getByRole("button", { name: "Hủy", exact: true }).click();
      await page.evaluate(() => window.mobileQA.finishEncode());
      await page.waitForTimeout(30);
      assert.equal(await page.evaluate(() => window.mobileQA.captures), 0);
      assert.equal(await page.evaluate(() => window.mobileQA.stops), 1);
      checks += 2;
      assert.deepEqual(errors, []);
      console.log(`${name}: 13 mobile checks passed (including real image encoding); no uncaught browser errors`);
    } finally { await browser.close(); }
  }
  console.log(`${checks} checks passed across Chromium and WebKit. Device emulation; physical-device QA is separate.`);
} finally { await server.close(); }
