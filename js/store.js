const TIMEOUT_MS = 4000;

const wait = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const limit = (promise) => Promise.race([
  promise, new Promise((_, reject) => { setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS); }),
]);

async function openDatabase() {
  const request = indexedDB.open("nexus", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("signals", { keyPath: "id" }).createIndex("closeTime", "closeTime");
    request.result.createObjectStore("settings");
  };
  const db = await limit(wait(request));
  db.onversionchange = () => db.close();
  return db;
}

class DatabaseStore {
  constructor(db) { this.db = db; this.persistent = true; }

  /** Safari can drop or freeze the connection while the page is in the background, so one new one is tried. */
  async use(name, mode, work) {
    const once = () => limit(work(this.db.transaction(name, mode).objectStore(name)));
    try {
      return await once();
    } catch {
      this.db = await openDatabase();
      return once();
    }
  }

  recent(sinceMs) {
    return this.use("signals", "readonly", (table) => wait(table.index("closeTime").getAll(IDBKeyRange.lowerBound(sinceMs))));
  }

  /** Returns the stored record: the given one, or the one another tab stored first. */
  add(record) {
    return this.use("signals", "readwrite", async (table) => {
      const existing = await wait(table.get(record.id));
      if (existing) return existing;
      await wait(table.add(record));
      return record;
    });
  }

  /** `change` edits the stored copy inside one transaction, so two tabs cannot overwrite each other. */
  update(id, change) {
    return this.use("signals", "readwrite", async (table) => {
      const record = await wait(table.get(id));
      if (!record) return null;
      change(record);
      await wait(table.put(record));
      return record;
    });
  }

  getSetting(key) { return this.use("settings", "readonly", (table) => wait(table.get(key))); }

  setSetting(key, value) { return this.use("settings", "readwrite", (table) => wait(table.put(value, key))); }
}

/** Same interface without a database: for tests, and when the browser refuses storage. */
export class MemoryStore {
  constructor() { this.persistent = false; this.signals = new Map(); this.settings = new Map(); }

  async recent(sinceMs) { return structuredClone([...this.signals.values()].filter((r) => r.closeTime >= sinceMs)); }

  async add(record) {
    if (!this.signals.has(record.id)) this.signals.set(record.id, structuredClone(record));
    return structuredClone(this.signals.get(record.id));
  }

  async update(id, change) {
    const record = this.signals.get(id);
    if (!record) return null;
    change(record);
    return structuredClone(record);
  }

  async getSetting(key) { return this.settings.get(key); }

  async setSetting(key, value) { this.settings.set(key, value); }
}

export async function openStore() {
  try { return new DatabaseStore(await openDatabase()); } catch { return new MemoryStore(); }
}
