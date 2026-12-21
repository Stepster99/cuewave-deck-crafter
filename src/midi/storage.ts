import { emptyProfile, sanitizeProfile, type Profile } from "./mapping";

const KEY = "webdj-map";

export function loadProfile(): Profile {
  try {
    return sanitizeProfile(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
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
