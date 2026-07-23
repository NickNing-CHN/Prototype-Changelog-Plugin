import { build, context } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const projectRoot = process.cwd();
const distDir = path.join(projectRoot, "dist");
const watchMode = process.argv.includes("--watch");
const releaseMode = process.argv.includes("--release");

await mkdir(distDir, { recursive: true });

const sharedOptions = {
  bundle: true,
  sourcemap: !releaseMode,
  minify: releaseMode,
  target: "es2022",
  logLevel: "info",
};

const pluginOptions = {
  ...sharedOptions,
  entryPoints: [path.join(projectRoot, "src/code.ts")],
  outfile: path.join(distDir, "code.js"),
  platform: "browser",
  format: "iife",
};

const uiOptions = {
  ...sharedOptions,
  entryPoints: [path.join(projectRoot, "src/ui/index.ts")],
  outfile: path.join(distDir, "ui.js"),
  platform: "browser",
  format: "iife",
};

if (watchMode) {
  const pluginContext = await context(pluginOptions);
  const uiContext = await context({
    ...uiOptions,
    plugins: [inlineUiPlugin()],
  });
  await Promise.all([pluginContext.watch(), uiContext.watch()]);
  console.log("Watching plugin and UI sources...");
} else {
  await Promise.all([
    build(pluginOptions),
    build({
      ...uiOptions,
      plugins: [inlineUiPlugin()],
    }),
  ]);
  console.log(
    releaseMode
      ? "Built environment-free release files in dist/"
      : "Built dist/code.js and dist/ui.html",
  );
}

function inlineUiPlugin() {
  return {
    name: "inline-ui",
    setup(buildApi) {
      buildApi.onEnd(async (result) => {
        if (result.errors.length > 0) return;

        const [template, styles, script] = await Promise.all([
          readFile(path.join(projectRoot, "src/ui/index.html"), "utf8"),
          readFile(path.join(projectRoot, "src/ui/styles.css"), "utf8"),
          readFile(path.join(distDir, "ui.js"), "utf8"),
        ]);
        const html = template
          .replace("/*__STYLES__*/", styles)
          .replace("/*__SCRIPT__*/", script);
        await writeFile(path.join(distDir, "ui.html"), html);
      });
    },
  };
}
