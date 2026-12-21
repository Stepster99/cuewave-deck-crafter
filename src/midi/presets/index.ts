/**
 * Mapping presets. Drop a JSON file into this folder and it shows up in the preset menu:
 *   { "name": "My controller", "map": { "note:0:11": { "ctl": "A.play", "mode": "button" } } }
 * Keys are "note|cc|pb:channel(0-15):number"; modes are "button", "abs" and "relative".
 */
import { sanitizeMap, type MidiMap } from "../mapping";

interface PresetFile {
  name?: string;
  map?: unknown;
}
export interface Preset {
  id: string;
  name: string;
  map: MidiMap;
}

const files = import.meta.glob<PresetFile>("./*.json", { eager: true, import: "default" });

export const PRESETS: Preset[] = Object.entries(files)
  .map(([path, f]) => {
    const id = path.replace(/^\.\/|\.json$/g, "");
    return { id, name: f.name ?? id, map: sanitizeMap(f.map) };
  })
  .sort((a, b) => a.name.localeCompare(b.name));
