/** Output devices: master and headphones on separate sound cards. */
import { log, useStore } from "@/store";
import { setHeadphoneSink, setMasterSink } from "./engine";

export async function listOutputs() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput");
  const outputs = devs.map((d) => ({
    id: d.deviceId,
    label: d.label || "Gerät " + d.deviceId.slice(0, 6),
  }));
  const s = useStore.getState();
  useStore.setState({
    outputs,
    outMaster: outputs.some((o) => o.id === s.outMaster) ? s.outMaster : (outputs[0]?.id ?? ""),
    outHp: outputs.some((o) => o.id === s.outHp) ? s.outHp : "off",
  });
}

/** The browser only reveals device names after a microphone permission. */
export async function unlockDevices() {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
  } catch {
    /* denied — list what we can */
  }
  await listOutputs();
  log(`Ausgabegeräte geladen (${useStore.getState().outputs.length})`);
}

const labelOf = (id: string) => useStore.getState().outputs.find((o) => o.id === id)?.label ?? id;

export async function chooseMasterOutput(id: string) {
  try {
    await setMasterSink(id);
    useStore.setState({ outMaster: id });
    log("Master → " + labelOf(id));
  } catch (err) {
    log("Master-Ausgang: " + (err instanceof Error ? err.message : String(err)));
  }
}

export async function chooseHeadphoneOutput(id: string) {
  try {
    if (id === "off") {
      await setHeadphoneSink(null);
      useStore.setState({ outHp: "off" });
      log("Kopfhörer-Ausgang aus");
      return;
    }
    await setHeadphoneSink(id);
    useStore.setState({ outHp: id });
    log(
      id === useStore.getState().outMaster
        ? "Hinweis: Kopfhörer und Master nutzen dasselbe Gerät"
        : "Kopfhörer → " + labelOf(id),
    );
  } catch (err) {
    log("Kopfhörer-Ausgang: " + (err instanceof Error ? err.message : String(err)));
  }
}
