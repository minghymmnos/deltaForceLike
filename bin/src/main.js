import { loadConfig } from "./config/load-config.js";
import { createInitialState } from "./state/create-state.js";
import { InventoryApp } from "./ui/inventory-app.js";

async function bootstrap() {
  const config = await loadConfig();
  const state = createInitialState(config);
  new InventoryApp(config, state).mount();
}

bootstrap().catch(error => {
  document.body.innerHTML = `<main class="fatal"><p>CONFIG ERROR</p><h1>重构版配置加载失败</h1><pre>${String(error.message || error)}</pre></main>`;
  console.error(error);
});
