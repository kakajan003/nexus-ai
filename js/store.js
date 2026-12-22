const wait = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function openDatabase() {
  const request = indexedDB.open("nexus", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("signals", { keyPath: "id" }).createIndex("closeTime", "closeTime");
    request.result.createObjectStore("settings");
  };
  const timeout = new Promise((_, reject) => { setTimeout(() => reject(new Error("timeout")), 5000); });
  const db = await Promise.race([wait(request), timeout]);
  db.onversionchange = () => db.close();
  return db;
}

class DatabaseStore {
  constructor(db) { this.db = db; this.persistent = true; }

  table(name, mode = "readonly") { return this.db.transaction(name, mode).objectStore(name); }

  recent(sinceMs) { return wait(this.table("signals").index("closeTime").getAll(IDBKeyRange.lowerBound(sinceMs))); }

  /** Returns the stored record: the given one, or the one another tab stored first. */
  async add(record) {
    const table = this.table("signals", "readwrite");
    const existing = await wait(table.get(record.id));
    if (existing) return existing;
    await wait(table.add(record));
    return record;
  }

  /** `change` edits the stored copy inside one transaction, so two tabs cannot overwrite each other. */
  async update(id, change) {
    const table = this.table("signals", "readwrite");
    const record = await wait(table.get(id));
    if (!record) return null;
    change(record);
    await wait(table.put(record));
    return record;
  }

  getSetting(key) { return wait(this.table("settings").get(key)); }

  setSetting(key, value) { return wait(this.table("settings", "readwrite").put(value, key)); }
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
