import { checkApp } from "./check.js";
import { localStore, memoryStore, mountApp } from "./frame.js";

declare global {
  interface Window {
    __checkApp: typeof checkApp;
    __mountApp: typeof mountApp;
    __memoryStore: typeof memoryStore;
    __localStore: typeof localStore;
  }
}

window.__checkApp = checkApp;
window.__mountApp = mountApp;
window.__memoryStore = memoryStore;
window.__localStore = localStore;
