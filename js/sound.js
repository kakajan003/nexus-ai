let audio = null;
const heard = new Set();

/** Has to run inside a tap, or the iPhone keeps the sound locked. */
export function unlockSound() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) return;
  audio ??= new Context();
  if (audio.state !== "running") audio.resume().catch(() => {});
}

/** Short tones, once per `key`. */
export function beep(key, times) {
  if (heard.has(key)) return;
  heard.add(key);
  if (audio?.state !== "running") return;
  for (let k = 0; k < times; k++) {
    const tone = audio.createOscillator(), volume = audio.createGain(), at = audio.currentTime + k * 0.28;
    tone.frequency.value = times > 1 ? 880 : 620;
    volume.gain.setValueAtTime(0.16, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.22);
  }
}
