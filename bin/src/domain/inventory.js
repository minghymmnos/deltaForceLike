export const CONTAINER_LABELS = { pockets: "口袋", rig: "胸挂", backpack: "背包", safe: "安全箱" };
export const RARITIES = {
  common: { label: "1级", color: "#9ba59f", weight: 0 },
  uncommon: { label: "2级", color: "#55c878", weight: 900 },
  rare: { label: "3级", color: "#4ca8df", weight: 2400 },
  epic: { label: "4级", color: "#b36bf2", weight: 5200 },
  legendary: { label: "5级", color: "#f2b84b", weight: 9000 },
  mythic: { label: "6级", color: "#eb625d", weight: 14500 },
  prismatic: { label: "7级", color: "#f3f5ef", weight: 22000 }
};

export function normalizeCells(cells) {
  const minX = Math.min(...cells.map(([x]) => x));
  const minY = Math.min(...cells.map(([, y]) => y));
  return cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

export function rotateCells(cells) {
  return normalizeCells(cells.map(([x, y]) => [-y, x]));
}

export function rectangularCells(cells) {
  const { width, height } = cellBounds(cells);
  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => [x, y])
  ).flat();
}

export function cellBounds(cells) {
  return {
    width: Math.max(...cells.map(([x]) => x)) + 1,
    height: Math.max(...cells.map(([, y]) => y)) + 1
  };
}

export function itemCells(config, item, allowIrregular, rotation = item.rotation) {
  const definition = config.items[item.itemId];
  const shape = config.shapes[definition.shapeId];
  let cells = allowIrregular ? shape.cells.map(cell => [...cell]) : rectangularCells(shape.cells);
  const turns = shape.allowRotate ? ((rotation % 4) + 4) % 4 : 0;
  for (let index = 0; index < turns; index++) cells = rotateCells(cells);
  return normalizeCells(cells);
}

export function itemArea(config, item, allowIrregular) {
  return itemCells(config, item, allowIrregular).length;
}

export function canRotateItem(config, item, allowIrregular) {
  const definition = config.items[item.itemId];
  const shape = config.shapes[definition.shapeId];
  if (!shape.allowRotate) return false;
  const current = itemCells(config, item, allowIrregular, item.rotation);
  const rotated = itemCells(config, item, allowIrregular, item.rotation + 1);
  return current.some(([x, y], index) => x !== rotated[index]?.[0] || y !== rotated[index]?.[1]);
}

export function equippedContainers(config, equipment) {
  return Object.fromEntries(Object.entries(equipment).map(([type, id]) => [id, config.containers[id]]));
}

export function allowedContainerTypes(config, item) {
  const definition = config.items[item.itemId];
  return config.rules[definition.ruleId].allowedTypes;
}

export function createOccupancy(config, state, excludeId = null) {
  const result = Object.fromEntries(Object.values(state.equipment).map(id => [id, new Set()]));
  for (const item of state.items) {
    if (item.instanceId === excludeId || !item.containerId || !result[item.containerId]) continue;
    for (const [dx, dy] of itemCells(config, item, state.allowIrregular)) {
      result[item.containerId].add(`${item.x + dx},${item.y + dy}`);
    }
  }
  return result;
}

export function canPlace(config, state, item, pose, occupancy = createOccupancy(config, state, item.instanceId)) {
  const container = config.containers[pose.containerId];
  if (!container || !Object.values(state.equipment).includes(container.id)) return false;
  if (!allowedContainerTypes(config, item).includes(container.type)) return false;
  const zones = new Set();
  for (const [dx, dy] of itemCells(config, item, state.allowIrregular, pose.rotation)) {
    const x = pose.x + dx;
    const y = pose.y + dy;
    if (x < 0 || y < 0 || x >= container.width || y >= container.height) return false;
    const zone = container.zones[y]?.[x];
    if (!zone || occupancy[container.id]?.has(`${x},${y}`)) return false;
    zones.add(zone);
  }
  return !["pockets", "rig"].includes(container.type) || zones.size === 1;
}

export function orientationOptions(config, state, item) {
  const seen = new Set();
  const options = [];
  for (let rotation = 0; rotation < 4; rotation++) {
    const cells = itemCells(config, item, state.allowIrregular, rotation);
    const key = cells.map(cell => cell.join(":")).join(";");
    if (!seen.has(key)) {
      seen.add(key);
      options.push({ rotation, cells });
    }
  }
  return options;
}

export function formatMoney(value) {
  if (Math.abs(value) >= 100000) return `¥${(value / 10000).toFixed(1)}万`;
  if (Math.abs(value) >= 10000) return `¥${(value / 10000).toFixed(2)}万`;
  return `¥${Math.round(value).toLocaleString("zh-CN")}`;
}

export function itemName(config, item) {
  return config.localization[config.items[item.itemId].nameKey] || item.itemId;
}

export function itemAsset(config, item) {
  return config.assets[config.items[item.itemId].assetId]?.uri || "";
}

export function makeInstance(itemId, source = "ground", extra = {}) {
  return {
    instanceId: crypto.randomUUID?.() || `${itemId}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    itemId,
    source,
    containerId: null,
    x: 0,
    y: 0,
    rotation: 0,
    ...extra
  };
}
