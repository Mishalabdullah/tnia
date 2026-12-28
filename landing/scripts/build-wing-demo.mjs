import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const landingDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wingDir = path.resolve(landingDir, "..", "wing");
const demoSourceDir = path.join(landingDir, "src", "demo");
const outDir = path.join(landingDir, "public", "wing-demo");

const copiedWingAssets = [
  "wing.svg",
  "caret.svg",
  "caret-light.svg",
  "fonts/roboto-var.woff2",
  "fonts/OFL.txt",
];
const demoScripts = ["sample-workspace.js", "mock-tauri.js"];
const rootAssetPattern = /(?<!\/wing-demo)(?<![\w./-])\/(wing\.svg|caret(?:-light)?\.svg|fonts\/roboto-var\.woff2)/g;
const rootAssetTest = /(?<!\/wing-demo)(?<![\w./-])\/(wing\.svg|caret(?:-light)?\.svg|fonts\/roboto-var\.woff2)/;

function fail(message) {
  throw new Error(`Wing demo build failed: ${message}`);
}

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

/** Wing references a few public files from the origin root; move them under the demo prefix. */
function relocateRootAssetPaths(source) {
  return source.replace(rootAssetPattern, (_, relative) => `/wing-demo/${relative}`);
}

export async function buildWingDemo() {
  const wingManifest = path.join(wingDir, "package.json");
  if (!existsSync(wingManifest)) fail(`Wing source was not found at ${wingDir}.`);
  for (const dependency of ["vite", "vite-plugin-solid"]) {
    if (!existsSync(path.join(wingDir, "node_modules", dependency))) {
      fail(`Wing dependencies are missing (${dependency}). Run "npm ci" in ../wing before building landing.`);
    }
  }
  for (const script of demoScripts) {
    if (!existsSync(path.join(demoSourceDir, script))) fail(`Missing demo source ${script}.`);
  }

  const wingRequire = createRequire(wingManifest);
  const { build } = await import(pathToFileURL(wingRequire.resolve("vite")).href);
  const solid = (await import(pathToFileURL(wingRequire.resolve("vite-plugin-solid")).href)).default;

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  // Build the real Wing frontend from wing/src into landing's own directory.
  // wing/dist is deliberately never read, written, or cleaned by this script.
  await build({
    root: wingDir,
    configFile: false,
    publicDir: false,
    base: "/wing-demo/",
    plugins: [solid()],
    logLevel: "error",
    build: {
      outDir,
      emptyOutDir: true,
      target: "es2022",
      chunkSizeWarningLimit: 2000,
    },
  });

  for (const relative of copiedWingAssets) {
    const source = path.join(wingDir, "public", relative);
    if (!existsSync(source)) fail(`Missing Wing asset wing/public/${relative}.`);
    const destination = path.join(outDir, relative);
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(source, destination);
  }

  for (const script of demoScripts) {
    cpSync(path.join(demoSourceDir, script), path.join(outDir, script));
  }

  const indexPath = path.join(outDir, "index.html");
  if (!existsSync(indexPath)) fail("Vite did not emit index.html.");
  let html = readFileSync(indexPath, "utf8");
  html = html.replace(/<title>[\s\S]*?<\/title>/, "<title>Wing sample \u2014 Tnia</title>");
  html = html.replace("<head>", '<head>\n    <meta name="robots" content="noindex" />');
  const injected = html.replace(
    /([ \t]*)(<script type="module")/,
    '    <script src="/wing-demo/sample-workspace.js"></script>\n    <script src="/wing-demo/mock-tauri.js"></script>\n$1$2',
  );
  if (injected === html) fail("Could not inject the local mock bridge into the Wing document.");
  writeFileSync(indexPath, injected);

  for (const file of walk(outDir)) {
    if (!/\.(?:html|js|css)$/.test(file)) continue;
    const source = readFileSync(file, "utf8");
    const relocated = relocateRootAssetPaths(source);
    if (relocated !== source) writeFileSync(file, relocated);
    if (rootAssetTest.test(relocated)) {
      fail(`Unrelocated root asset path remained in ${path.relative(outDir, file)}.`);
    }
  }

  const indexHtml = readFileSync(indexPath, "utf8");
  if (!indexHtml.includes('src="/wing-demo/mock-tauri.js"') || !indexHtml.includes('src="/wing-demo/sample-workspace.js"')) {
    fail("The mock bridge scripts are missing from Wing's index.html.");
  }
  console.log(`[wing-demo] built real Wing frontend into ${path.relative(landingDir, outDir)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await buildWingDemo();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
