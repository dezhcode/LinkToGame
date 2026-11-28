import init, { is_removed, normalize_url, read_library, remove_app, save_app, shortcut_manifest } from "./wasm/link_to_game.js";

export const core = init();
export { is_removed, normalize_url, read_library, remove_app, save_app };
export const defaultIcon = "./icons/default-192.png";
const storageKey = "link-to-game.library.v1";
const shortcutCache = "link-to-game.shortcuts:" + new URL("./", import.meta.url).pathname;
export const android = location.origin === "https://appassets.androidplatform.net"
  ? window.LinkToGameAndroid
  : undefined;

export function rawLibrary() {
  return localStorage.getItem(storageKey) ?? "[]";
}

export function storeLibrary(json) {
  localStorage.setItem(storageKey, json);
}

export function startUrl(app) {
  // The fragment lets installed shortcuts open in contexts with separate storage.
  return "./play.html?app=" + app.id + "#" + encodeURIComponent(app.url);
}

export function manifestUrl(id) {
  return "./manifest.webmanifest?app=" + id;
}

export const $ = (selector) => document.querySelector(selector);

export function message(element, value) {
  element.textContent = value;
  element.hidden = !value;
}

export function showSite(viewer, target, title) {
  const frame = document.createElement("iframe");
  frame.title = title;
  frame.referrerPolicy = "no-referrer";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-downloads allow-pointer-lock allow-modals");
  frame.setAttribute("allow", "fullscreen; autoplay; gamepad");
  frame.src = normalize_url(target);
  viewer.replaceChildren(frame);
  viewer.hidden = false;
}

let workerReady;
function shortcutWorkerReady() {
  if (!navigator.serviceWorker) {
    return Promise.reject(new Error("برای ساخت میانبر، صفحه را با HTTPS باز کن."));
  }
  workerReady ??= navigator.serviceWorker.register("./sw.js").then(() => {
    return new Promise((resolve, reject) => {
      const workers = navigator.serviceWorker;
      const timer = setTimeout(() => {
        workers.removeEventListener("controllerchange", check);
        reject(new Error("مرورگر هنوز برای ساخت میانبر آماده نیست. دوباره امتحان کن."));
      }, 6000);
      function check() {
        if (!workers.controller) return;
        clearTimeout(timer);
        workers.removeEventListener("controllerchange", check);
        resolve();
      }
      workers.addEventListener("controllerchange", check);
      check();
    });
  }).catch((error) => {
    workerReady = undefined;
    throw error;
  });
  return workerReady;
}

export async function imageCanvas(source, size) {
  const image = new Image();
  image.src = source;
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  if (!side) throw new Error("این تصویر قابل خواندن نیست.");
  const context = canvas.getContext("2d");
  context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
    side, side, 0, 0, size, size);
  return canvas;
}

export async function readIcon(file) {
  if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
    throw new Error("یک تصویر با حجم کمتر از ۱۰ مگابایت انتخاب کن.");
  }
  const url = URL.createObjectURL(file);
  try {
    const canvas = await imageCanvas(url, 384);
    return canvas.toDataURL("image/webp", 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function publishShortcut(raw, app) {
  await shortcutWorkerReady();
  const cache = await caches.open(shortcutCache);
  const revision = Date.now().toString(36);
  const manifest = shortcut_manifest(raw, app.id, startUrl(app), revision);
  const { icons } = JSON.parse(manifest);

  if (app.icon) {
    for (const [index, size] of [192, 512].entries()) {
      const canvas = await imageCanvas(app.icon, size);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("آیکن میانبر ساخته نشد.");
      await cache.put(icons[index].src, new Response(blob, {
        headers: { "Content-Type": "image/png" },
      }));
    }
  }

  await cache.put(manifestUrl(app.id), new Response(manifest, {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" },
  }));

  const currentIcons = new Set(icons.map(({ src }) => new URL(src, location.href).href));
  for (const previous of await cache.keys()) {
    const url = new URL(previous.url);
    if (url.searchParams.get("app") === app.id && url.searchParams.has("v") &&
        !currentIcons.has(url.href)) {
      await cache.delete(previous);
    }
  }
}

export async function clearShortcut(id) {
  if (!(await caches.has(shortcutCache))) return;
  const cache = await caches.open(shortcutCache);
  const resources = await cache.keys();
  await Promise.all(resources
    .filter((request) => new URL(request.url).searchParams.get("app") === id)
    .map((request) => cache.delete(request)));
}
