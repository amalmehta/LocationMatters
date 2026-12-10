// Gives the page the same window.claude.use(...) shape the claude.ai viewer provides,
// backed by a local file and the Anthropic API instead of the artifact platform.
const { contextBridge, ipcRenderer } = require("electron");

const LOCAL_USER = "local";

const db = {
  doc(path) {
    const isProfile = /^data\/users\/[^/]+\/profile$/.test(path);
    return {
      id: path.split("/").pop(),
      path,
      async get() {
        const data = isProfile ? await ipcRenderer.invoke("store:read") : null;
        return { exists: Boolean(data), data: () => data ?? undefined };
      },
      async set(value) {
        if (isProfile) await ipcRenderer.invoke("store:write", value);
      },
      async update(value) {
        if (!isProfile) return;
        const current = (await ipcRenderer.invoke("store:read")) ?? {};
        await ipcRenderer.invoke("store:write", { ...current, ...value });
      },
      async delete() {
        if (isProfile) await ipcRenderer.invoke("store:clear");
      },
      collection: () => emptyCollection,
    };
  },
  collection: () => emptyCollection,
};

// Shared collections (roommate listings) need other people, so they stay empty here.
const emptyCollection = {
  doc: () => db.doc("unused/doc"),
  async add() { throw { code: "capability_disabled", message: "Shared listings need the web version." }; },
  async get() { return { docs: [], empty: true }; },
  onSnapshot(next) { setTimeout(() => next({ docs: [], empty: true }), 0); return () => {}; },
  where() { return emptyCollection; },
  orderBy() { return emptyCollection; },
  limit() { return emptyCollection; },
};

const user = {
  async id() { return LOCAL_USER; },
  async me() { return { id: LOCAL_USER, name: "", email: null, isOwner: true }; },
  async isOwner() { return true; },
  async canEdit() { return true; },
  async can() { return true; },
  async profiles(ids) { return Object.fromEntries((ids ?? []).map((id) => [id, { id, name: "" }])); },
};

async function sample(input, options = {}) {
  const prompt = typeof input === "string" ? input : input.map((m) => m.content).join("\n\n");
  const { text, error, message } = await ipcRenderer.invoke("sample:run", { prompt, tier: options.modelTier });
  if (error) {
    const codes = { not_granted: "not_granted", bad_key: "not_granted", rate_limited: "rate_limited", refused: "invalid_request" };
    throw { code: codes[error] ?? "api_error", message: message ?? error };
  }
  options.onText?.({ text, delta: text });
  return { text, truncated: false };
}

sample.json = async (input, options) => {
  const { text } = await sample(input, options);
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  const end = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
  try {
    return JSON.parse(start >= 0 && end > start ? body.slice(start, end + 1) : body);
  } catch {
    throw { code: "invalid_json", message: "The model didn't return JSON.", text };
  }
};
sample.limits = async () => ({ maxInputBytes: 64 * 1024 });

let hasKey = false;
ipcRenderer.invoke("key:has").then((v) => { hasKey = v; });
ipcRenderer.on("key:changed", (_e, v) => { hasKey = v; window.dispatchEvent(new CustomEvent("lm:key-changed", { detail: v })); });

contextBridge.exposeInMainWorld("claude", {
  async use(name) {
    if (name === "db") return db;
    if (name === "user") return user;
    if (name === "sample") return hasKey ? sample : null;
    return null;
  },
});

contextBridge.exposeInMainWorld("locationMatters", {
  desktop: true,
  hasKey: () => ipcRenderer.invoke("key:has"),
  maskedKey: () => ipcRenderer.invoke("key:get-masked"),
  setKey: (key) => ipcRenderer.invoke("key:set", key),
});
