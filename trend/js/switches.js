// The switches of dusus/ and dip/: sound, and a screen that stays on. The phone remembers them.
import { $, show } from "../../js/dom.js";
import { unlockSound } from "../../js/sound.js";

const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
let lock = null;

function option(id, key, changed = () => {}) {
  $(id).checked = stored(key) === "1";
  $(id).addEventListener("change", () => { try { localStorage.setItem(key, $(id).checked ? "1" : "0"); } catch { /* Asked again next time. */ } changed(); });
}

/** The browser lets go of the screen whenever the page is hidden, so this is asked again at every tap and return. */
async function stayAwake() {
  if (!$("awake").checked) { lock?.release(); lock = null; return; }
  if (document.hidden || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request("screen"); } catch { /* Low battery or no tap yet; the next tap asks again. */ }
}

/** The switches "sound" and "awake" of a page, remembered under `<name>-sound` and `<name>-awake`. */
export function soundAndScreen(name) {
  option("sound", `${name}-sound`);
  option("awake", `${name}-awake`, stayAwake);
  show($("awake-row"), "wakeLock" in navigator);
  document.addEventListener("click", () => { if ($("sound").checked) unlockSound(); stayAwake(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) stayAwake(); });
}
