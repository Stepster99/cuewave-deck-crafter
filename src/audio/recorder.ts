/** Records the master bus and downloads it as mix-DATE.webm. */
import { log, useStore } from "@/store";
import { recDest, resume } from "./engine";

let rec: MediaRecorder | null = null;
let chunks: Blob[] = [];

export function toggleRecording() {
  if (rec) {
    rec.stop();
    return;
  }
  if (typeof MediaRecorder === "undefined") {
    log("Aufnahme wird von diesem Browser nicht unterstützt");
    return;
  }
  chunks = [];
  const r = new MediaRecorder(recDest.stream);
  r.ondataavailable = (e) => chunks.push(e.data);
  r.onstop = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(chunks, { type: r.mimeType }));
    a.download = "mix-" + new Date().toISOString().slice(0, 19).replace(/:/g, "-") + ".webm";
    a.click();
    rec = null;
    useStore.setState({ recording: false });
    log("Aufnahme gespeichert: " + a.download);
  };
  r.start();
  rec = r;
  useStore.setState({ recording: true });
  resume();
  log("Aufnahme läuft …");
}
