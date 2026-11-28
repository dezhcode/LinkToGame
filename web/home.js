import {
  $, android, clearShortcut, core, defaultIcon, is_removed, message, publishShortcut, rawLibrary,
  readIcon, read_library, remove_app, save_app, showSite, startUrl, storeLibrary,
} from "./browser.js";

const home = $("#home");
const apps = $("#apps");
const editor = $("#editor");
const removal = $("#removal");
const confirmRemoval = $("#removal-form button[type=submit]");
const nameField = $("#app-name");
const urlField = $("#app-url");
const iconField = $("#app-icon");
const preview = $("#icon-preview");
const resetIcon = $("#reset-icon");
const viewer = $("#viewer");
const status = $("#status");

let editing;
let deleting;
let icon = "";
let readingIcon = false;
let iconChange = 0;
let viewedId;
let enteredFullscreen = false;

function listApps() {
  return JSON.parse(read_library(rawLibrary()));
}

function render() {
  const saved = listApps();
  $("#empty").hidden = saved.length > 0;
  const items = saved.map((app) => {
    const card = $("#app-template").content.firstElementChild.cloneNode(true);
    card.querySelector("img").src = app.icon || defaultIcon;
    card.querySelector(".app-name").textContent = app.name;
    card.querySelector(".app-domain").textContent = new URL(app.url).host;
    card.querySelector(".run").addEventListener("click", () => run(app));
    const edit = card.querySelector(".edit");
    edit.setAttribute("aria-label", "ویرایش " + app.name);
    edit.addEventListener("click", () => openEditor(app));
    const remove = card.querySelector(".remove");
    remove.setAttribute("aria-label", "حذف " + app.name);
    remove.addEventListener("click", () => {
      deleting = app.id;
      $("#removal-name").textContent = app.name;
      message($("#removal-error"), "");
      removal.showModal();
    });
    const install = card.querySelector(".install");
    install.addEventListener("click", () => prepareInstall(app, install));
    return card;
  });
  apps.replaceChildren(...items);
}

function setIcon(value) {
  icon = value;
  preview.src = value || defaultIcon;
  resetIcon.hidden = !value && !readingIcon;
}

function openEditor(app) {
  editing = app;
  iconChange++;
  readingIcon = false;
  $("#editor-title").textContent = app ? "ویرایش برنامه" : "افزودن برنامه";
  nameField.value = app?.name ?? "";
  urlField.value = app?.url ?? "";
  iconField.value = "";
  message($("#form-error"), "");
  setIcon(app?.icon ?? "");
  editor.showModal();
}

async function prepareInstall(app, button) {
  button.disabled = true;
  message(status, "");
  try {
    const raw = rawLibrary();
    const latest = JSON.parse(read_library(raw)).find(({ id }) => id === app.id);
    if (!latest) return;
    if (android) {
      android.pin(latest.id, latest.name, latest.icon);
      return;
    }
    await publishShortcut(raw, latest);
    if (is_removed(rawLibrary(), latest.id)) {
      await clearShortcut(latest.id);
      return;
    }
    const url = new URL(startUrl(latest), location.href);
    url.searchParams.set("install", "1");
    location.assign(url);
  } catch (error) {
    message(status, error?.message || "ساخت میانبر انجام نشد. دوباره امتحان کن.");
  } finally {
    button.disabled = false;
  }
}

function showViewer(app) {
  showSite(viewer, app.url, app.name);
  viewedId = app.id;
  home.hidden = true;
}

function closeViewer() {
  viewer.replaceChildren();
  viewer.hidden = true;
  home.hidden = false;
  viewedId = undefined;
  enteredFullscreen = false;
  if (document.fullscreenElement === viewer) document.exitFullscreen().catch(() => {});
}

function run(app) {
  if (android) {
    android.open(app.url);
    return;
  }
  history.pushState({ linkToGame: app.id }, "", "#run-" + app.id);
  showViewer(app);
  viewer.requestFullscreen?.().catch(() => {});
}

function syncViewer() {
  const id = location.hash.startsWith("#run-") ? location.hash.slice(5) : null;
  if (viewedId === id) return;
  const app = id && listApps().find((item) => item.id === id);
  if (app) showViewer(app);
  else closeViewer();
}

$("#add").addEventListener("click", () => openEditor());
$("#cancel").addEventListener("click", () => editor.close());
$("#removal-cancel").addEventListener("click", () => removal.close());

$("#removal-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = deleting;
  try {
    storeLibrary(remove_app(rawLibrary(), id));
  } catch {
    message($("#removal-error"), "حذف برنامه انجام نشد. دوباره امتحان کن.");
    return;
  }
  confirmRemoval.disabled = true;
  if (android) android.disable(id);
  else await clearShortcut(id).catch(() => {});
  confirmRemoval.disabled = false;
  removal.close();
  render();
  message(status, "برنامه حذف شد.");
});

resetIcon.addEventListener("click", () => {
  iconChange++;
  readingIcon = false;
  iconField.value = "";
  setIcon("");
  message($("#form-error"), "");
});

iconField.addEventListener("change", async () => {
  const file = iconField.files[0];
  if (!file) return;

  const change = ++iconChange;
  readingIcon = true;
  resetIcon.hidden = false;
  message($("#form-error"), "");
  try {
    const value = await readIcon(file);
    if (change === iconChange) setIcon(value);
  } catch (error) {
    if (change !== iconChange) return;
    iconField.value = "";
    message($("#form-error"), error?.message || "این تصویر قابل خواندن نیست.");
  } finally {
    if (change === iconChange) {
      readingIcon = false;
      resetIcon.hidden = !icon;
    }
  }
});

$("#app-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (readingIcon) {
    message($("#form-error"), "چند لحظه صبر کن تا تصویر آماده شود.");
    return;
  }
  try {
    const id = editing?.id ?? crypto.randomUUID();
    storeLibrary(save_app(rawLibrary(), id, nameField.value, urlField.value, icon));
    if (android && editing) android.refresh(id, nameField.value.trim(), icon);
    editor.close();
    message(status, "");
    render();
  } catch (error) {
    message($("#form-error"), typeof error === "string" ? error : "ذخیره انجام نشد. دسترسی مرورگر به فضای ذخیره‌سازی را بررسی کن.");
  }
});

document.addEventListener("fullscreenchange", () => {
  if (!viewedId) return;
  if (document.fullscreenElement === viewer) enteredFullscreen = true;
  if (!document.fullscreenElement && enteredFullscreen) {
    if (history.state?.linkToGame === viewedId) history.back();
    else closeViewer();
  }
});

try {
  await core;
  render();
  syncViewer();
  $("#add").disabled = false;
  if (android) {
    window.linkToGameUrl = (id) => listApps().find((app) => app.id === id)?.url ?? null;
    android.ready();
  }
  window.addEventListener("popstate", syncViewer);
  window.addEventListener("storage", render);
} catch {
  message(status, "صفحه آماده نشد. دوباره بارگیری کن یا دسترسی مرورگر به فضای ذخیره‌سازی را بررسی کن.");
}
