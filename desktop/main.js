// Location Matters for macOS. Serves the same app the web version runs,
// with local storage in place of claude.ai's and the Anthropic API for resume reading.
const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const RENDERER = path.join(__dirname, "renderer");
const dataFile = () => path.join(app.getPath("userData"), "answers.json");
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
};
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));

// Serving over app:// instead of file:// so ES modules and relative paths work.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 420,
    minHeight: 560,
    title: "Location Matters",
    backgroundColor: "#f4f3f1",
    titleBarStyle: "hiddenInset",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false },
  });
  win.loadURL("app://local/index.html");
  // Credits and map links open in the real browser, not inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

function askForKey() {
  const keyWin = new BrowserWindow({
    width: 520, height: 300, resizable: false, parent: win, modal: true,
    title: "Anthropic API key",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true },
  });
  keyWin.loadFile(path.join(__dirname, "key.html"));
  keyWin.setMenu(null);
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu", submenu: [
      { role: "about" },
      { type: "separator" },
      { label: "Anthropic API Key…", click: askForKey },
      { label: "Reveal Saved Answers…", click: () => shell.showItemInFolder(dataFile()) },
      { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { type: "separator" }, { role: "quit" },
    ] },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
    { role: "help", submenu: [
      { label: "Where does this data come from?", click: () => shell.openExternal("https://commons.wikimedia.org/") },
    ] },
  ]));
}

app.whenReady().then(() => {
  protocol.handle("app", (request) => {
    const rel = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, "") || "index.html";
    const file = path.join(RENDERER, rel);
    if (!file.startsWith(RENDERER)) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  buildMenu();
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

/* ---- storage: one JSON file, the local stand-in for the per-account store ---- */

ipcMain.handle("store:read", () => readJson(dataFile(), null));
ipcMain.handle("store:write", (_e, value) => { writeJson(dataFile(), value); return true; });
ipcMain.handle("store:clear", () => { try { fs.unlinkSync(dataFile()); } catch {} return true; });

/* ---- the API key ---- */

const storedKey = () => process.env.ANTHROPIC_API_KEY || readJson(settingsFile(), {}).apiKey || "";
ipcMain.handle("key:has", () => Boolean(storedKey()));
ipcMain.handle("key:get-masked", () => { const k = storedKey(); return k ? `…${k.slice(-6)}` : ""; });
ipcMain.handle("key:set", (_e, key) => {
  const value = String(key || "").trim();
  writeJson(settingsFile(), { ...readJson(settingsFile(), {}), apiKey: value });
  if (win) win.webContents.send("key:changed", Boolean(value));
  return true;
});

/* ---- resume reading and explanations ---- */

let client = null;
function anthropic() {
  const key = storedKey();
  if (!key) return null;
  if (!client || client.apiKey !== key) {
    const Anthropic = require("@anthropic-ai/sdk");
    client = new Anthropic({ apiKey: key });
    client.apiKey = key;
  }
  return client;
}

ipcMain.handle("sample:run", async (_e, { prompt, tier }) => {
  const api = anthropic();
  if (!api) return { error: "not_granted" };
  try {
    const response = await api.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: tier === "quick" ? "low" : "medium" },
      messages: [{ role: "user", content: prompt }],
    });
    if (response.stop_reason === "refusal") return { error: "refused" };
    const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return { text };
  } catch (e) {
    const Anthropic = require("@anthropic-ai/sdk");
    if (e instanceof Anthropic.AuthenticationError) return { error: "bad_key" };
    if (e instanceof Anthropic.RateLimitError) return { error: "rate_limited" };
    return { error: "failed", message: String(e.message ?? e).slice(0, 200) };
  }
});

ipcMain.handle("dialog:error", (_e, message) => {
  dialog.showMessageBox(win, { type: "warning", message: String(message).slice(0, 300) });
});
