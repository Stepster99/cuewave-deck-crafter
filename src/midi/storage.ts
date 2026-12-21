import { emptyProfile, sanitizeProfile, type Profile } from "./mapping";

const KEY = "webdj-map";

/**
 * 1.0.2: The Mixtrack GO pitch faders run reversed. Mappings saved from the 1.0.1 preset lack
 * the invert flag; add it once (recognised by the preset's exact pitch entries and SHIFT keys).
 */
function migrate(p: Profile): Profile {
  const isGo = p.shift.includes("note:4:0") && p.shift.includes("note:5:0");
  for (const [key, ctl] of [["cc:0:9", "A.pitch"], ["cc:1:9", "B.pitch"]] as const) {
    const e = p.map[key];
    if (isGo && e && e.ctl === ctl && e.mode === "abs14" && e.invert === undefined) e.invert = true;
  }
  return p;
}

export function loadProfile(): Profile {
  try {
    return migrate(sanitizeProfile(JSON.parse(localStorage.getItem(KEY) ?? "{}")));
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(p: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage blocked */
  }
}

export function downloadJson(name: string, data: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
