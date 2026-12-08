export async function loadConfig() {
  if (window.BIN_GAME_CONFIG) return window.BIN_GAME_CONFIG;
  const response = await fetch("./config/generated/game-config.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`配置加载失败（HTTP ${response.status}）`);
  const config = await response.json();
  if (config?.meta?.schemaVersion !== "1.1.0") throw new Error("配置版本不兼容");
  return config;
}
