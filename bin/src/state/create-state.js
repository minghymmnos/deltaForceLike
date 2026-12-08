import { cellBounds, itemArea, itemCells, makeInstance, orientationOptions } from "../domain/inventory.js";

function hashSeed(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seedText) {
  let seed = hashSeed(seedText) || 1;
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0x100000000;
  };
}

function randomInteger(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

function chooseWeighted(random, rows) {
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  let cursor = random() * total;
  for (const row of rows) {
    cursor -= row.weight;
    if (cursor <= 0) return row;
  }
  return rows[rows.length - 1];
}

export function createRaidSeed() {
  return crypto.randomUUID?.() || `raid-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function packWorldItems(config, candidates, width, height, allowIrregular) {
  const occupied = new Set();
  const packed = [];
  const ordered = candidates.slice().sort((a, b) => itemArea(config, b, allowIrregular) - itemArea(config, a, allowIrregular));
  for (const item of ordered) {
    let placement = null;
    for (const orientation of orientationOptions(config, { allowIrregular }, item)) {
      const bounds = cellBounds(orientation.cells);
      for (let y = 0; y <= height - bounds.height && !placement; y++) {
        for (let x = 0; x <= width - bounds.width && !placement; x++) {
          const cells = orientation.cells.map(([dx, dy]) => `${x + dx},${y + dy}`);
          if (cells.some(cell => occupied.has(cell))) continue;
          placement = { x, y, rotation: orientation.rotation, cells };
        }
      }
      if (placement) break;
    }
    if (!placement) continue;
    placement.cells.forEach(cell => occupied.add(cell));
    packed.push(Object.assign(item, {
      x: placement.x,
      y: placement.y,
      rotation: placement.rotation,
      source: "ground",
      containerId: null
    }));
  }
  return packed;
}

function createWorld(config) {
  const locations = [];
  const ground = [];
  for (const map of Object.values(config.maps)) {
    for (const spawn of map.spawns) {
      for (let index = 0; index < spawn.quantity; index++) {
        const location = {
          id: `${spawn.id}-${index + 1}`,
          spawnId: spawn.id,
          mapId: map.id,
          type: spawn.type,
          refId: spawn.refId,
          mapX: Math.min(map.width - 1, spawn.x + index % 3),
          mapY: Math.min(map.height - 1, spawn.y + Math.floor(index / 3)),
          opened: spawn.type === "outdoor",
          searched: spawn.type === "outdoor"
        };
        locations.push(location);
        if (spawn.type === "outdoor") {
          ground.push(makeInstance(spawn.refId, "ground", {
            worldSourceId: location.id,
            x: 1,
            y: 1
          }));
        }
      }
    }
  }
  return { locations, ground };
}

export function createInitialState(config) {
  const equipment = { ...config.defaults };
  const items = config.initialInventory.map(row =>
    makeInstance(row.itemId, "carried", {
      containerId: row.containerId,
      x: row.x,
      y: row.y,
      rotation: row.rotation
    })
  );
  const world = createWorld(config);
  const activeMapId = config.defaultMapId;
  const activeSourceId = world.locations.find(location => location.mapId === activeMapId && location.type === "outdoor")?.id ||
    world.locations.find(location => location.mapId === activeMapId)?.id || null;
  return {
    raidSeed: createRaidSeed(),
    equipment,
    items,
    ground: world.ground,
    worldLocations: world.locations,
    activeMapId,
    activeSourceId,
    allowIrregular: false,
    secureDensityThreshold: 100000,
    raidSeconds: 1122,
    selectedId: null,
    lastMessage: "配置与资源校验已通过"
  };
}

export function openLootContainer(config, state, locationId) {
  const location = state.worldLocations.find(candidate => candidate.id === locationId);
  if (!location || location.type !== "container") return [];
  if (location.opened) return state.ground.filter(item => item.worldSourceId === location.id);
  const definition = config.lootContainers[location.refId];
  if (!definition) return [];
  const random = seededRandom(`${state.raidSeed}:${location.mapId}:${location.id}:${definition.id}`);
  const rolls = randomInteger(random, definition.minRolls, definition.maxRolls);
  const generated = [];
  for (let roll = 0; roll < rolls; roll++) {
    const row = chooseWeighted(random, definition.loot);
    const quantity = randomInteger(random, row.minQuantity, row.maxQuantity);
    for (let index = 0; index < quantity; index++) {
      generated.push(makeInstance(row.itemId, "ground", { worldSourceId: location.id }));
    }
  }
  const packed = packWorldItems(config, generated, definition.width, definition.height, state.allowIrregular);
  state.ground.push(...packed);
  location.opened = true;
  return packed;
}
