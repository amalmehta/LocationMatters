// Loads the packaged UI in Electron and checks the app actually works:
// data present, survey renders, results rank, storage round-trips.
// Run: npx electron smoke-test.mjs
import { app, BrowserWindow, ipcMain, net, protocol } from "electron";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const RENDERER = path.join(here, "renderer");
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let store = null;
ipcMain.handle("store:read", () => store);
ipcMain.handle("store:write", (_e, v) => { store = v; return true; });
ipcMain.handle("store:clear", () => { store = null; return true; });
ipcMain.handle("key:has", () => false);
ipcMain.handle("key:get-masked", () => "");
ipcMain.handle("key:set", () => true);
ipcMain.handle("sample:run", () => ({ error: "not_granted" }));

const checks = [];
const check = (name, ok, detail = "") => checks.push({ name, ok: Boolean(ok), detail });

setTimeout(() => { console.log("✗ timed out after 90s"); app.exit(1); }, 90_000);

app.whenReady().then(async () => {
  protocol.handle("app", (request) => {
    const rel = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, "") || "index.html";
    return net.fetch(pathToFileURL(path.join(RENDERER, rel)).toString());
  });

  const win = new BrowserWindow({
    width: 1280, height: 900, show: false,
    webPreferences: { preload: path.join(here, "preload.js"), contextIsolation: true },
  });
  const errors = [];
  win.webContents.on("console-message", (_e, level, message) => { if (level >= 2) errors.push(message); });
  await win.loadURL("app://local/index.html");

  const run = async (js) => {
    try {
      return await win.webContents.executeJavaScript(js, true);
    } catch (e) {
      console.log(`! failed: ${js.slice(0, 80)} — ${e.message.split("\n")[0]}`);
      return null;
    }
  };
  // Poll until the page reaches a state instead of guessing how long rendering takes.
  const waitFor = async (js, ms = 10_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
      if (await win.webContents.executeJavaScript(`Boolean(${js})`, true).catch(() => false)) return true;
    }
    console.log(`! timed out waiting for: ${js.slice(0, 80)}`);
    return false;
  };
  const isTrue = async (pred, ms = 10_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (pred()) return true;
    return false;
  };

  await waitFor("document.querySelector('.step-head h2')");

  check("desktop mode detected", await run("Boolean(window.locationMatters?.desktop)"));
  check("data bundled", (await run("import('./data.js').then(m => m.METROS.length)")) === 150);
  const districts = await run("import('./data.js').then(m => Object.keys(m.DISTRICT_INDEX).length)");
  check("45 cities with neighborhoods", districts === 45, `got ${districts}`);
  const perCity = await run("import('./districts/seattle.js').then(m => m.default.length).catch(() => 0)");
  check("neighborhoods load per city", perCity >= 24, `seattle: ${perCity}`);
  check("step 1 renders", (await run("document.querySelector('.step-head h2')?.textContent")) === "Start with your work");

  await run("document.querySelector('#next').click()");
  await waitFor("document.querySelector('.rank-name') && document.querySelector('.thumb.city')?.style.backgroundImage");
  const first = await run("document.querySelector('.rank-name')?.textContent");
  check("ranking appears after step 1", Boolean(first), `top metro: ${first}`);
  check("city photo thumbnails", await run("Boolean(document.querySelector('.thumb.city')?.style.backgroundImage)"));

  // open a city, then a neighborhood
  await waitFor("document.querySelector('#list .rank-row')");
  await run("document.querySelector('#list .rank-row').click()");
  await waitFor("document.querySelector('[data-districts]')");
  await run("document.querySelector('[data-districts]').click()");
  await waitFor("document.querySelectorAll('#dlist .rank-row').length > 5 && document.querySelector('.citymap [data-district]') && document.querySelector('.scale text')");
  check("neighborhood list", (await run("document.querySelectorAll('#dlist .rank-row').length")) > 5);
  const cells = await run("document.querySelectorAll('.citymap [data-district][data-rank]').length");
  check("neighborhood map drawn", cells > 3, `${cells} areas`);
  check("map areas are keyboard-reachable", (await run("document.querySelector('.citymap [data-district]')?.getAttribute('tabindex')")) === "0");
  check("map announces the focused area", await run("Boolean(document.querySelector('.map-wrap .sr-live'))"));
  check("city has its own URL", (await run("location.hash")).startsWith("#/"), await run("location.hash"));
  check("map labelled + scaled", Boolean(await run("document.querySelector('.scale text')?.textContent")));
  check("sprite photos load", await run("Boolean(document.querySelector('.thumb')?.style.backgroundImage)"));
  await run("document.querySelectorAll('#dlist .rank-row')[0].click()");
  await new Promise((r) => setTimeout(r, 400));
  const rental = await run("[...document.querySelectorAll('.listings a')].map(a => a.href)");
  check("rental search links", Array.isArray(rental) && rental.length === 3 && rental.every((u) => u.startsWith("https://")), (rental ?? []).join(" "));
  check("apartment questions asked", (await run("document.querySelectorAll('#dsurvey input[value=two], #dsurvey input[value=studio]').length")) >= 2);
  check("roommate tab hidden on desktop", !(await run("Boolean(document.querySelector('[data-tab=\\\"roommates\\\"]'))")));

  // storage round-trip
  await run("history.back()");
  await waitFor("location.hash === '' && document.querySelector('[data-star]')");
  check("back button leaves the city", (await run("location.hash")) === "" && (await run("Boolean(document.querySelector('#list'))")));
  await run("document.querySelector('[data-star]').click()");
  await isTrue(() => store?.shortlist?.length === 1);
  check("answers saved locally", Boolean(store?.survey), store ? `keys: ${Object.keys(store).join(", ")}` : "nothing written");
  check("shortlist saved", Array.isArray(store?.shortlist) && store.shortlist.length === 1);

  // deleting saved answers: Cancel keeps them, Delete removes them and they stay gone
  await waitFor("document.querySelector('#forget')");
  check("saved-data section says where answers live", /answers\.json/.test(await run("document.querySelector('#saved-body')?.textContent")));
  await run("document.querySelector('#forget').click()");
  await waitFor("document.querySelector('#forget-no')");
  await run("document.querySelector('#forget-no').click()");
  await waitFor("document.querySelector('#forget')");
  check("cancel keeps saved answers", Boolean(store?.survey));
  await run("document.querySelector('#forget').click()");
  await waitFor("document.querySelector('#forget-yes')");
  await run("document.querySelector('#forget-yes').click()");
  await isTrue(() => store === null);
  await waitFor("document.querySelector('#save-status')?.textContent === 'Deleted from this Mac'");
  await new Promise((r) => setTimeout(r, 1600)); // longer than the save debounce
  check("delete removes saved answers", store === null, store ? `still has: ${Object.keys(store).join(", ")}` : "");
  check("page starts over after delete", (await run("document.querySelector('.step-head h2')?.textContent")) === "Start with your work"
    && (await run("document.querySelector('#save-status')?.textContent")) === "Deleted from this Mac");
  check("no console errors", errors.length === 0, errors.slice(0, 2).join(" | "));

  for (const c of checks) console.log(`${c.ok ? "✓" : "✗"} ${c.name}${c.detail ? `  (${c.detail})` : ""}`);
  const failed = checks.filter((c) => !c.ok).length;
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
  app.exit(failed ? 1 : 0);
});
