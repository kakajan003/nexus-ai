import { checkRecord } from "./book.js";
import { SITE_VERSION } from "./config.js";

/** Hands the records over as a file: the share sheet on a phone, a download elsewhere. */
export async function exportFile(core) {
  const records = await core.exportRecords(), name = `nexus-kayit-${new Date().toISOString().slice(0, 10)}.txt`;
  if (!records.length) return "Henüz kayıt yok.";
  const file = new File([JSON.stringify({ app: "nexus-ai", site: SITE_VERSION, records })], name, { type: "text/plain" });
  if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { return e.name === "AbortError" ? "Vazgeçildi." : "Dosya paylaşılamadı."; }
  } else {
    const link = document.createElement("a"), url = URL.createObjectURL(file);
    Object.assign(link, { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return `${records.length} kayıt dosyaya yazıldı.`;
}

export async function importFile(core, file) {
  let records;
  try {
    records = JSON.parse(await file.text())?.records.map(checkRecord);
  } catch {
    return "Bu dosya bir NEXUS kaydı değil. Hiçbir şey değişmedi.";
  }
  const added = await core.importRecords(records);
  return `${added} kayıt eklendi, ${records.length - added} tanesi zaten vardı.`;
}
