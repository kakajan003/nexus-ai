const limit = (promise, ms = 5000) => Promise.race([
  promise, new Promise((_, reject) => { setTimeout(() => reject(new Error("süre doldu")), ms); }),
]);
const wait = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function attempt(work) {
  try {
    return { status: "Bağlı", works: true, detail: await limit(work()) };
  } catch (e) {
    return { status: "Engelli", works: false, detail: e?.message || e?.name || "desteklenmiyor" };
  }
}

export const checkStorage = () => attempt(async () => {
  const open = indexedDB.open("nexus-test", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("t");
  const db = await wait(open);
  try {
    const store = () => db.transaction("t", "readwrite").objectStore("t");
    await wait(store().put(42, "k"));
    if (await wait(store().get("k")) !== 42) throw new Error("okunan değer farklı");
  } finally {
    db.close();
  }
  // Not awaited: iPhone may delay the deletion although writing and reading worked.
  indexedDB.deleteDatabase("nexus-test");
  return "yazıldı ve okundu";
});

/** Must be called directly inside a tap, or iPhone refuses it. */
export function checkWakeLock(keep) {
  return attempt(async () => {
    if (!navigator.wakeLock) throw new Error("bu tarayıcıda yok");
    keep(await navigator.wakeLock.request("screen"));
    return "ekran açık tutulabiliyor";
  });
}

/** Must be called directly inside a tap, or iPhone refuses it. */
export function checkAudio() {
  return attempt(async () => {
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) throw new Error("bu tarayıcıda yok");
    const audio = new Context();
    const tone = audio.createOscillator(), volume = audio.createGain();
    volume.gain.value = 0.08;
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.15);
    try {
      await limit(audio.resume(), 3000);
      if (audio.state !== "running") throw new Error("ses başlamadı");
      await new Promise((resolve) => { setTimeout(resolve, 250); });
    } finally {
      audio.close().catch(() => {});
    }
    return "kısa bir ses çalındı";
  });
}
