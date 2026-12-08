"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const sourceFiles = [
  path.join(root, "src", "domain", "inventory.js"),
  path.join(root, "src", "packing", "packer.js"),
  path.join(root, "src", "state", "create-state.js"),
  path.join(root, "src", "ui", "inventory-app.js")
];

function stripModuleSyntax(source) {
  return source
    .replace(/import\s*\{[\s\S]*?\}\s*from\s*["'][^"']+["'];\s*/g, "")
    .replace(/^export\s+/gm, "");
}

execFileSync(process.execPath, [path.join(root, "tools", "build-config.js")], {
  cwd: root,
  stdio: "inherit"
});

const config = JSON.parse(fs.readFileSync(path.join(root, "config", "generated", "game-config.json"), "utf8"));
const modules = sourceFiles.map(file => stripModuleSyntax(fs.readFileSync(file, "utf8")));
const configJson = JSON.stringify(config).replace(/</g, "\\u003c");
const bundle = `"use strict";
(() => {
${modules.join("\n\n")}

try {
  const config = ${configJson};
  const state = createInitialState(config);
  new InventoryApp(config, state).mount();
} catch (error) {
  document.body.innerHTML = \`<main class="fatal"><p>CONFIG ERROR</p><h1>独立版加载失败</h1><pre>\${String(error.message || error)}</pre></main>\`;
  console.error(error);
}
})();`;

const css = fs.readFileSync(path.join(root, "styles.css"), "utf8").replace(/<\/style/gi, "<\\/style");
let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
html = html
  .replace(/\s*<link\s+rel="stylesheet"\s+href="\.\/styles\.css">/, "")
  .replace("</head>", `  <style>\n${css}\n  </style>\n</head>`)
  .replace(/\s*<script\s+src="\.\/config\/generated\/config-bundle\.js"><\/script>/, "")
  .replace(/\s*<script\s+type="module"\s+src="\.\/src\/main\.js"><\/script>/, `\n  <script>\n${bundle.replace(/<\/script/gi, "<\\/script")}\n  </script>`);

const output = path.join(root, "index-standalone.html");
fs.writeFileSync(output, html, "utf8");
console.log(`独立版已生成：${output}`);
console.log(`配置物品：${config.meta.sourceItemCount}，双击 HTML 即可运行`);
