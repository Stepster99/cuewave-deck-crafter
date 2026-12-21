/**
 * Mapping presets. Drop a JSON file into this folder and it shows up in the menus:
 *   {
 *     "name": "My controller", "controller": "My controller",
 *     "steps": [ … ],                      // optional: step list of the setup assistant
 *     "map": { "note:0:11": { "ctl": "A.play", "mode": "button" },
 *              "shift+note:0:11": { "ctl": "A.stutter", "mode": "button" } },
 *     "shift": ["note:0:32"],              // buttons that act as SHIFT while held
 *     "ledFeedback": true
 *   }
 * Keys are "note|cc|pb:channel(0-15):number", with "shift+" in front for the SHIFT layer;
 * modes are "button", "abs", "abs14" (14-bit CC pair, key = MSB), "relative" and "relative64".
 * A file exported by the assistant has exactly this shape. A preset with an empty map only
 * offers its steps to the assistant; one with a map also offers "only missing elements".
 */
import { sanitizeProfile, type Profile } from "../mapping";
import { sanitizeSteps, type Step } from "../wizard";

interface PresetFile {
  name?: string;
  controller?: string;
  steps?: unknown;
  map?: unknown;
  shift?: unknown;
  ledFeedback?: unknown;
}
export interface Preset extends Profile {
  id: string;
  name: string;
  controller: string;
  steps: Step[];
}

const files = import.meta.glob<PresetFile>("./*.json", { eager: true, import: "default" });

export const PRESETS: Preset[] = Object.entries(files)
  .map(([path, f]) => {
    const id = path.replace(/^\.\/|\.json$/g, "");
    const name = f.name ?? id;
    return {
      id,
      name,
      controller: f.controller ?? name,
      steps: sanitizeSteps(f.steps),
      ...sanitizeProfile({ map: f.map ?? {}, shift: f.shift, ledFeedback: f.ledFeedback }),
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));
