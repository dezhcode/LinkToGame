import { $, core, defaultIcon, is_removed, manifestUrl, message, normalize_url, rawLibrary, read_library, showSite, startUrl } from "./browser.js";

const shortcut = $("#shortcut");
const installButton = $("#install-shortcut");
const help = $("#install-help");
const externalLink = $("#external-link");
const params = new URL(location.href).searchParams;
const id = params.get("app");
const installed = ["fullscreen", "standalone"].some((mode) => matchMedia("(display-mode: " + mode + ")").matches) ||
  navigator.standalone === true;

let installPrompt;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});

window.addEventListener("appinstalled", () => {
  installPrompt = undefined;
  installButton.hidden = true;
  message(help, "میانبر به صفحهٔ اصلی اضافه شد.");
});

function manualInstall() {
  if (/iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.standalone === false) {
    return "در Safari، «اشتراک‌گذاری» و سپس «افزودن به صفحهٔ اصلی» را بزن.";
  }
  return "در منوی مرورگر، «افزودن به صفحهٔ اصلی» یا «نصب برنامه» را انتخاب کن.";
}

installButton.addEventListener("click", async () => {
  if (!installPrompt) {
    message(help, manualInstall());
    return;
  }

  const prompt = installPrompt;
  installPrompt = undefined;
  try {
    await prompt.prompt();
    const result = await prompt.userChoice;
    if (result.outcome === "accepted") {
      installButton.hidden = true;
      message(help, "میانبر به صفحهٔ اصلی اضافه شد.");
    }
  } catch {
    message(help, manualInstall());
  }
});

function storedLibrary() {
  try {
    return rawLibrary();
  } catch {
    return "[]";
  }
}

function fallbackUrl() {
  try {
    return normalize_url(decodeURIComponent(location.hash.slice(1)));
  } catch {
    return undefined;
  }
}

function setMetadata(app) {
  document.title = app.name;
  const appleTitle = document.createElement("meta");
  appleTitle.name = "apple-mobile-web-app-title";
  appleTitle.content = app.name;
  document.head.append(appleTitle);
  for (const [rel, href] of [["manifest", manifestUrl(app.id)], ["apple-touch-icon", app.icon || defaultIcon]]) {
    const link = document.createElement("link");
    link.rel = rel;
    link.href = href;
    document.head.append(link);
  }
}

function showInstall(app) {
  history.replaceState(null, "", startUrl(app));
  $("#shortcut-icon").src = app.icon || defaultIcon;
  $("#shortcut-name").textContent = app.name;
  installButton.hidden = false;
  externalLink.hidden = false;
  externalLink.href = app.url;
  shortcut.hidden = false;
}

function showError(error) {
  $("#shortcut-icon").src = defaultIcon;
  $("#shortcut-name").textContent = "لینک آماده نیست";
  message(help, error);
  shortcut.hidden = false;
}

try {
  await core;
  const raw = storedLibrary();
  if (id && is_removed(raw, id)) {
    showError("این برنامه حذف شده است. می‌توانی میانبرش را از صفحهٔ اصلی گوشی برداری.");
  } else {
    const app = JSON.parse(read_library(raw)).find((entry) => entry.id === id);
    const target = app?.url ?? fallbackUrl();
    if (app) setMetadata(app);

    if (app && params.get("install") === "1" && !installed) showInstall(app);
    else if (target) showSite($("#viewer"), target, app?.name ?? "اجرای لینک");
    else showError("به صفحهٔ برنامه‌ها برگرد و دوباره لینک را باز کن.");
  }
} catch {
  showError("صفحه آماده نشد. دوباره بارگیری کن.");
}
