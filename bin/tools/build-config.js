"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const sourceDir = path.join(root, "config", "source");
const outputDir = path.join(root, "config", "generated");
const checkOnly = process.argv.includes("--check");
const errors = [];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  const headers = rows.shift().map(value => value.replace(/^\uFEFF/, "").trim());
  return rows.filter(values => values.some(value => value.trim())).map(values =>
    Object.fromEntries(headers.map((header, index) => [header, (values[index] || "").trim()]))
  );
}

function table(name) {
  return parseCsv(fs.readFileSync(path.join(sourceDir, `${name}.csv`), "utf8"));
}

function number(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) errors.push(`${label} 必须是数字`);
  return parsed;
}

function uniqueIndex(rows, key, label) {
  const result = {};
  for (const row of rows) {
    const id = row[key];
    if (!id) errors.push(`${label} 存在空 ID`);
    else if (result[id]) errors.push(`${label} ID 重复: ${id}`);
    else result[id] = row;
  }
  return result;
}

function parseCells(value, label) {
  const cells = value.split(";").filter(Boolean).map(point => point.split(":").map(Number));
  const seen = new Set();
  for (const [x, y] of cells) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) errors.push(`${label} 包含非法坐标`);
    const key = `${x},${y}`;
    if (seen.has(key)) errors.push(`${label} 包含重复坐标 ${key}`);
    seen.add(key);
  }
  if (!cells.some(([x, y]) => x === 0 && y === 0)) errors.push(`${label} 必须包含 0:0`);
  const connected = new Set(["0,0"]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [x, y] of cells) {
      const key = `${x},${y}`;
      if (connected.has(key)) continue;
      if ([[x-1,y],[x+1,y],[x,y-1],[x,y+1]].some(([nx,ny]) => connected.has(`${nx},${ny}`))) {
        connected.add(key);
        changed = true;
      }
    }
  }
  if (connected.size !== cells.length) errors.push(`${label} 必须是连续形状`);
  return cells;
}

function parseZones(value, width, height, label) {
  const zones = value.split("/").map(line => line.split("|").map(Number));
  if (zones.length !== height || zones.some(line => line.length !== width)) errors.push(`${label} 的 zones 与宽高不一致`);
  return zones;
}

const shapeRows = table("shapes");
const ruleRows = table("container_rules");
const assetRows = table("assets");
const localeRows = table("localization");
const itemRows = table("items");
const containerRows = table("containers");
const inventoryRows = table("initial_inventory");
const lootContainerRows = table("loot_containers");
const containerLootRows = table("container_loot");
const mapRows = table("maps");
const mapSpawnRows = table("map_spawns");

const shapeSource = uniqueIndex(shapeRows, "shape_id", "shapes");
const ruleSource = uniqueIndex(ruleRows, "rule_id", "container_rules");
const assetSource = uniqueIndex(assetRows, "asset_id", "assets");
const localeSource = uniqueIndex(localeRows, "name_key", "localization");
const itemSource = uniqueIndex(itemRows, "item_id", "items");
const containerSource = uniqueIndex(containerRows, "container_id", "containers");
const lootContainerSource = uniqueIndex(lootContainerRows, "container_id", "loot_containers");
const mapSource = uniqueIndex(mapRows, "map_id", "maps");

const shapes = Object.fromEntries(Object.entries(shapeSource).map(([id, row]) => [id, {
  id,
  cells: parseCells(row.cells, `shape ${id}`),
  allowRotate: row.allow_rotate === "1"
}]));

const rules = Object.fromEntries(Object.entries(ruleSource).map(([id, row]) => [id, {
  id,
  allowedTypes: ["pockets", "rig", "backpack", "safe"].filter(type => row[type] === "1")
}]));

const assets = Object.fromEntries(Object.entries(assetSource).map(([id, row]) => {
  const diskPath = path.resolve(root, row.uri);
  if (!diskPath.startsWith(path.resolve(root, "..") + path.sep) || !fs.existsSync(diskPath)) errors.push(`asset ${id} 文件不存在: ${row.uri}`);
  return [id, { id, uri: row.uri }];
}));

const localization = Object.fromEntries(Object.entries(localeSource).map(([id, row]) => [id, row.zh_cn]));
const rarities = new Set(["common", "uncommon", "rare", "epic", "legendary", "mythic", "prismatic"]);
const categories = new Set([
  "craft_collectible", "tool_material", "electronics", "household", "energy_fuel", "medical", "intel", "helmet",
  "armor", "firearm", "rig", "backpack", "attachment", "keycard", "ammo", "consumable"
]);

const items = Object.fromEntries(Object.entries(itemSource).map(([id, row]) => {
  if (!shapes[row.shape_id]) errors.push(`item ${id} 引用了不存在的 shape_id: ${row.shape_id}`);
  if (!rules[row.rule_id]) errors.push(`item ${id} 引用了不存在的 rule_id: ${row.rule_id}`);
  if (!assets[row.asset_id]) errors.push(`item ${id} 引用了不存在的 asset_id: ${row.asset_id}`);
  if (!localization[row.name_key]) errors.push(`item ${id} 引用了不存在的 name_key: ${row.name_key}`);
  if (!rarities.has(row.rarity)) errors.push(`item ${id} 稀有度非法: ${row.rarity}`);
  if (!categories.has(row.category)) errors.push(`item ${id} 物资类别非法: ${row.category}`);
  return [id, {
    id,
    nameKey: row.name_key,
    category: row.category,
    rarity: row.rarity,
    value: number(row.value, `item ${id}.value`),
    weight: number(row.weight, `item ${id}.weight`),
    shapeId: row.shape_id,
    ruleId: row.rule_id,
    assetId: row.asset_id,
    utility: number(row.utility, `item ${id}.utility`)
  }];
}));

const defaults = {};
const containers = Object.fromEntries(Object.entries(containerSource).map(([id, row]) => {
  const width = number(row.width, `container ${id}.width`);
  const height = number(row.height, `container ${id}.height`);
  if (!["pockets", "rig", "backpack", "safe"].includes(row.type)) errors.push(`container ${id} 类型非法: ${row.type}`);
  if (row.is_default === "1") {
    if (defaults[row.type]) errors.push(`container ${row.type} 有多个默认项`);
    defaults[row.type] = id;
  }
  return [id, {
    id,
    type: row.type,
    name: row.name,
    value: number(row.value, `container ${id}.value`),
    width,
    height,
    zones: parseZones(row.zones, width, height, `container ${id}`)
  }];
}));

for (const type of ["pockets", "rig", "backpack", "safe"]) if (!defaults[type]) errors.push(`缺少默认 ${type} 容器`);

const lootContainers = Object.fromEntries(Object.entries(lootContainerSource).map(([id, row]) => {
  const width = number(row.width, `loot_container ${id}.width`);
  const height = number(row.height, `loot_container ${id}.height`);
  const minRolls = number(row.min_rolls, `loot_container ${id}.min_rolls`);
  const maxRolls = number(row.max_rolls, `loot_container ${id}.max_rolls`);
  const diskPath = path.resolve(root, row.asset_uri);
  if (!diskPath.startsWith(path.resolve(root, "..") + path.sep) || !fs.existsSync(diskPath)) {
    errors.push(`loot_container ${id} 图片不存在: ${row.asset_uri}`);
  }
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) errors.push(`loot_container ${id} 尺寸必须是正整数`);
  if (!Number.isInteger(minRolls) || !Number.isInteger(maxRolls) || minRolls < 0 || maxRolls < minRolls) {
    errors.push(`loot_container ${id} 开出次数范围非法`);
  }
  return [id, { id, name: row.name, assetUri: row.asset_uri, width, height, minRolls, maxRolls, loot: [] }];
}));

for (const [index, row] of containerLootRows.entries()) {
  const container = lootContainers[row.container_id];
  if (!container) errors.push(`container_loot 第 ${index + 2} 行容器不存在: ${row.container_id}`);
  if (!items[row.item_id]) errors.push(`container_loot 第 ${index + 2} 行物品不存在: ${row.item_id}`);
  const weight = number(row.weight, `container_loot ${row.container_id}/${row.item_id}.weight`);
  const minQuantity = number(row.min_quantity, `container_loot ${row.container_id}/${row.item_id}.min_quantity`);
  const maxQuantity = number(row.max_quantity, `container_loot ${row.container_id}/${row.item_id}.max_quantity`);
  if (weight <= 0) errors.push(`container_loot ${row.container_id}/${row.item_id} 权重必须大于 0`);
  if (!Number.isInteger(minQuantity) || !Number.isInteger(maxQuantity) || minQuantity < 1 || maxQuantity < minQuantity) {
    errors.push(`container_loot ${row.container_id}/${row.item_id} 数量范围非法`);
  }
  container?.loot.push({ itemId: row.item_id, weight, minQuantity, maxQuantity });
}
for (const container of Object.values(lootContainers)) if (!container.loot.length) errors.push(`loot_container ${container.id} 缺少掉落池`);

let defaultMapId = null;
const maps = Object.fromEntries(Object.entries(mapSource).map(([id, row]) => {
  const width = number(row.width, `map ${id}.width`);
  const height = number(row.height, `map ${id}.height`);
  if (!Number.isInteger(width) || width < 4 || !Number.isInteger(height) || height < 4) errors.push(`map ${id} 尺寸至少为 4×4`);
  if (row.is_default === "1") {
    if (defaultMapId) errors.push(`存在多个默认地图: ${defaultMapId}, ${id}`);
    defaultMapId = id;
  }
  return [id, { id, name: row.name, width, height, spawns: [] }];
}));

const spawnIds = new Set();
for (const [index, row] of mapSpawnRows.entries()) {
  const map = maps[row.map_id];
  if (!map) errors.push(`map_spawns 第 ${index + 2} 行地图不存在: ${row.map_id}`);
  if (!row.spawn_id || spawnIds.has(row.spawn_id)) errors.push(`map_spawns spawn_id 为空或重复: ${row.spawn_id}`);
  spawnIds.add(row.spawn_id);
  if (!['outdoor', 'container'].includes(row.type)) errors.push(`map_spawn ${row.spawn_id} 类型非法: ${row.type}`);
  if (row.type === "outdoor" && !items[row.ref_id]) errors.push(`map_spawn ${row.spawn_id} 物品不存在: ${row.ref_id}`);
  if (row.type === "container" && !lootContainers[row.ref_id]) errors.push(`map_spawn ${row.spawn_id} 搜索容器不存在: ${row.ref_id}`);
  const x = number(row.x, `map_spawn ${row.spawn_id}.x`);
  const y = number(row.y, `map_spawn ${row.spawn_id}.y`);
  const quantity = number(row.quantity, `map_spawn ${row.spawn_id}.quantity`);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= (map?.width || 0) || y >= (map?.height || 0)) {
    errors.push(`map_spawn ${row.spawn_id} 坐标超出地图`);
  }
  if (!Number.isInteger(quantity) || quantity < 1) errors.push(`map_spawn ${row.spawn_id} 数量必须是正整数`);
  map?.spawns.push({ id: row.spawn_id, type: row.type, refId: row.ref_id, x, y, quantity });
}
if (!defaultMapId) errors.push("缺少默认地图");
for (const map of Object.values(maps)) if (!map.spawns.length) errors.push(`map ${map.id} 缺少刷新点`);

const initialInventory = inventoryRows.map((row, index) => {
  if (!items[row.item_id]) errors.push(`initial_inventory 第 ${index + 2} 行物品不存在: ${row.item_id}`);
  if (!containers[row.container_id]) errors.push(`initial_inventory 第 ${index + 2} 行容器不存在: ${row.container_id}`);
  return {
    itemId: row.item_id,
    containerId: row.container_id,
    x: number(row.x, `initial_inventory ${row.item_id}.x`),
    y: number(row.y, `initial_inventory ${row.item_id}.y`),
    rotation: number(row.rotation, `initial_inventory ${row.item_id}.rotation`)
  };
});

if (errors.length) {
  console.error(errors.map(error => `- ${error}`).join("\n"));
  process.exit(1);
}

const config = {
  meta: {
    schemaVersion: "1.1.0",
    contentVersion: "map-loot-prototype",
    generatedAt: new Date().toISOString(),
    sourceItemCount: Object.keys(items).length
  },
  items,
  shapes,
  rules,
  assets,
  containers,
  lootContainers,
  maps,
  defaultMapId,
  defaults,
  localization,
  initialInventory
};

if (!checkOnly) {
  fs.mkdirSync(outputDir, { recursive: true });
  const json = JSON.stringify(config, null, 2);
  fs.writeFileSync(path.join(outputDir, "game-config.json"), `${json}\n`, "utf8");
  fs.writeFileSync(path.join(outputDir, "config-bundle.js"), `"use strict";\nwindow.BIN_GAME_CONFIG = ${json};\n`, "utf8");
}

console.log(`配置校验通过：${Object.keys(items).length} 物品，${Object.keys(lootContainers).length} 搜索容器，${Object.keys(maps).length} 地图`);
