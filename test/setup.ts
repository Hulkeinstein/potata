import { vi } from "vitest";

// Node 26 exposes native storage without a browser origin. Browser tests must
// use the jsdom window's storage; node-environment integration suites skip this.
const browser = (globalThis as typeof globalThis & {
  jsdom?: { window: Window };
}).jsdom?.window;

if (browser) {
  vi.stubGlobal("localStorage", browser.localStorage);
  vi.stubGlobal("sessionStorage", browser.sessionStorage);
}
