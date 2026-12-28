import { copyFileSync, globSync, mkdirSync, statSync } from "node:fs";

const [target, bundles, platform] = process.argv.slice(2);
const version = process.env.WING_VERSION;
const extensions = { dmg: "dmg", nsis: "exe", msi: "msi", appimage: "AppImage", deb: "deb", rpm: "rpm" };
if (!version || !target || !bundles || !platform) throw new Error("Missing installer build metadata");

mkdirSync("installers", { recursive: true });
for (const bundle of bundles.split(",")) {
  const ext = extensions[bundle];
  const pattern = `src-tauri/target/${target}/release/bundle/${bundle}/*.${ext}`;
  const files = globSync(pattern);
  if (files.length !== 1 || !statSync(files[0]).size) {
    throw new Error(`Expected one nonempty installer matching ${pattern}, found: ${files.join(", ")}`);
  }
  copyFileSync(files[0], `installers/Wing-${version}-${platform}.${ext}`);
}
