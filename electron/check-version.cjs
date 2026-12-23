/**
 * Release workflow: the version in package.json is the source. When the run was started by a
 * tag, the tag must be "v" + that version, otherwise the release would get another number.
 */
const { version } = require("../package.json");

const tag = process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : "";
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(
    `[release] Abbruch – ungültige Version in package.json: "${version}" (erwartet z. B. 1.2.3).`,
  );
  process.exit(1);
}
if (tag && tag !== `v${version}`) {
  console.error(
    `[release] Abbruch – der Tag "${tag}" passt nicht zur Version in package.json ("${version}").`,
  );
  console.error(
    `[release] Entweder den Tag "v${version}" anlegen oder zuerst "version" in package.json ändern.`,
  );
  process.exit(1);
}
console.log(`[release] Version ${version}${tag ? ` (Tag ${tag})` : ""}`);
