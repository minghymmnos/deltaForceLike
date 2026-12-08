import {
  allowedContainerTypes,
  canPlace,
  cellBounds,
  createOccupancy,
  itemArea,
  itemCells,
  orientationOptions
} from "../domain/inventory.js";

function containerIdsByType(config, state, types) {
  return types.map(type => state.equipment[type]).filter(Boolean);
}

function stableVariation(itemId, run) {
  let hash = 2166136261 ^ run;
  for (let index = 0; index < itemId.length; index++) {
    hash ^= itemId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0xffffffff;
}

export function findFirstPlacement(config, state, item, preferredTypes = []) {
  const allowed = allowedContainerTypes(config, item);
  const types = [...new Set([...preferredTypes, ...allowed])].filter(type => allowed.includes(type));
  const occupancy = createOccupancy(config, state, item.instanceId);
  for (const containerId of containerIdsByType(config, state, types)) {
    const container = config.containers[containerId];
    for (const orientation of orientationOptions(config, state, item)) {
      const bounds = cellBounds(orientation.cells);
      for (let y = 0; y <= container.height - bounds.height; y++) {
        for (let x = 0; x <= container.width - bounds.width; x++) {
          const pose = { containerId, x, y, rotation: orientation.rotation };
          if (canPlace(config, state, item, pose, occupancy)) return pose;
        }
      }
    }
  }
  return null;
}

function cellsForPose(config, state, item, pose) {
  return itemCells(config, item, state.allowIrregular, pose.rotation).map(([dx, dy]) => `${pose.x + dx},${pose.y + dy}`);
}

function placementOptions(config, state, item, occupancy, preferredTypes, original) {
  let allowed = allowedContainerTypes(config, item);
  if (!state.reassignSafe) {
    if (original?.containerId && config.containers[original.containerId]?.type === "safe") allowed = ["safe"];
    else if (original && item.instanceId !== state.requiredPickupId) allowed = allowed.filter(type => type !== "safe");
  }
  if (state.reserveSafeForPreferred && preferredTypes[0] !== "safe") {
    allowed = allowed.filter(type => type !== "safe");
  }
  const types = [...new Set([...preferredTypes, original?.containerId ? config.containers[original.containerId]?.type : null, ...allowed])]
    .filter(type => type && allowed.includes(type));
  const options = [];
  for (const containerId of containerIdsByType(config, state, types)) {
    const container = config.containers[containerId];
    for (const orientation of orientationOptions(config, state, item)) {
      const bounds = cellBounds(orientation.cells);
      for (let y = 0; y <= container.height - bounds.height; y++) {
        for (let x = 0; x <= container.width - bounds.width; x++) {
          const pose = { containerId, x, y, rotation: orientation.rotation };
          if (!canPlace(config, { ...state, items: [] }, item, pose, occupancy)) continue;
          const type = container.type;
          const preferredIndex = preferredTypes.indexOf(type);
          const stays = original?.containerId === containerId ? 1 : 0;
          options.push({ ...pose, score: stays * 20000 - (preferredIndex < 0 ? 10000 : preferredIndex * 5000) - y * container.width - x });
        }
      }
    }
  }
  return options.sort((a, b) => b.score - a.score);
}

export function packAll(config, state, candidates, options = {}) {
  const originals = new Map(state.items.map(item => [item.instanceId, item]));
  const occupancy = Object.fromEntries(Object.values(state.equipment).map(id => [id, new Set()]));
  const placements = new Map();
  const workingState = {
    ...state,
    requiredPickupId: options.requiredPickupId,
    reassignSafe: options.reassignSafe === true,
    reserveSafeForPreferred: options.reserveSafeForPreferred === true
  };
  let searched = 0;
  const maxNodes = options.maxNodes || 100000;
  const deadline = Number.isFinite(options.maxTimeMs)
    ? Date.now() + Math.max(1, options.maxTimeMs)
    : Infinity;

  function search(remaining) {
    if (!remaining.length) return true;
    if (++searched > maxNodes || Date.now() > deadline) return false;
    let chosenIndex = -1;
    let chosenOptions = null;
    for (let index = 0; index < remaining.length; index++) {
      const item = remaining[index];
      const original = originals.get(item.instanceId);
      const preferred = typeof options.preferenceTypes === "function"
        ? options.preferenceTypes(item, original)
        : item.instanceId === options.requiredPickupId
          ? options.pickupPreferences || []
          : [config.containers[original?.containerId]?.type].filter(Boolean);
      const choices = placementOptions(config, workingState, item, occupancy, preferred, original);
      if (!choices.length) return false;
      if (!chosenOptions || choices.length < chosenOptions.length ||
        (choices.length === chosenOptions.length && itemArea(config, item, state.allowIrregular) > itemArea(config, remaining[chosenIndex], state.allowIrregular))) {
        chosenIndex = index;
        chosenOptions = choices;
      }
    }
    const item = remaining[chosenIndex];
    const next = remaining.filter((_, index) => index !== chosenIndex);
    for (const pose of chosenOptions) {
      const cells = cellsForPose(config, state, item, pose);
      cells.forEach(cell => occupancy[pose.containerId].add(cell));
      placements.set(item.instanceId, pose);
      if (search(next)) return true;
      placements.delete(item.instanceId);
      cells.forEach(cell => occupancy[pose.containerId].delete(cell));
    }
    return false;
  }

  const copies = candidates.map(item => ({ ...item }));
  if (!search(copies)) return null;
  return copies.map(item => Object.assign(item, placements.get(item.instanceId)));
}

export function optimizeLoadout(config, state) {
  const pool = [...state.items, ...state.ground].map(item => ({ ...item, containerId: null, x: 0, y: 0 }));
  const totalArea = pool.reduce((sum, item) => sum + itemArea(config, item, state.allowIrregular), 0);
  const capacity = Object.values(state.equipment).reduce((sum, id) =>
    sum + config.containers[id].zones.flat().filter(Boolean).length, 0);
  const preferencesFor = item => {
    const definition = config.items[item.itemId];
    const density = definition.value / itemArea(config, item, state.allowIrregular);
    return density > state.secureDensityThreshold
      ? ["safe", "backpack", "rig", "pockets"]
      : ["backpack", "rig", "pockets", "safe"];
  };

  // Skip impossible full-pack searches and bound feasible searches so equipment changes cannot freeze the UI.
  if (totalArea <= capacity) {
    const preferredPacking = packAll(config, state, pool, {
      maxNodes: 120000,
      maxTimeMs: 350,
      preferenceTypes: preferencesFor,
      reserveSafeForPreferred: true,
      reassignSafe: true
    });
    if (preferredPacking) return preferredPacking;

    const completePacking = packAll(config, state, pool, {
      maxNodes: 120000,
      maxTimeMs: 350,
      preferenceTypes: preferencesFor,
      reassignSafe: true
    });
    if (completePacking) return completePacking;
  }

  let best = null;
  const runs = 48;
  for (let run = 0; run < runs; run++) {
    const trialState = { ...state, items: [] };
    const placed = [];
    const variable = pool.slice().sort((a, b) => {
      const aDef = config.items[a.itemId];
      const bDef = config.items[b.itemId];
      const aArea = itemArea(config, a, state.allowIrregular);
      const bArea = itemArea(config, b, state.allowIrregular);
      const aDensity = aDef.value / aArea;
      const bDensity = bDef.value / bArea;
      const aSafePriority = aDensity > state.secureDensityThreshold ? 1 : 0;
      const bSafePriority = bDensity > state.secureDensityThreshold ? 1 : 0;
      if (aSafePriority !== bSafePriority) return bSafePriority - aSafePriority;
      const aScore = (aDef.value + aDef.utility * 3000) / aArea * (0.9 + stableVariation(a.itemId, run) * 0.2);
      const bScore = (bDef.value + bDef.utility * 3000) / bArea * (0.9 + stableVariation(b.itemId, run) * 0.2);
      return bScore - aScore;
    });
    for (const item of variable) {
      const pose = findFirstPlacement(config, { ...trialState, items: placed }, item, preferencesFor(item));
      if (pose) placed.push(Object.assign({ ...item }, pose));
    }
    const score = placed.reduce((sum, item) => sum + config.items[item.itemId].value, 0);
    if (!best || score > best.score) best = { score, items: placed };
  }
  return best?.items || state.items;
}

export function resolvePointerPlacement(config, state, item, containerId, pointerCell, grabCell) {
  for (const rotation of [item.rotation, (item.rotation + 1) % 4]) {
    let best = null;
    const cells = itemCells(config, item, state.allowIrregular, rotation);
    for (const [anchorX, anchorY] of cells) {
      for (const [offsetX, offsetY] of [[0,0],[-1,0],[1,0],[0,-1],[0,1]]) {
        const pose = {
          containerId,
          x: pointerCell.x - anchorX + offsetX,
          y: pointerCell.y - anchorY + offsetY,
          rotation
        };
        if (!canPlace(config, state, item, pose)) continue;
        const score = (Math.abs(offsetX) + Math.abs(offsetY)) * 4 + Math.abs(anchorX - grabCell.x) + Math.abs(anchorY - grabCell.y);
        if (!best || score < best.score) best = { ...pose, rotated: rotation !== item.rotation, score };
      }
    }
    if (best) return best;
  }
  return null;
}

export function resolveReplacementPlacement(config, state, incoming, outgoing, pointerCell, grabCell) {
  const stateWithoutOutgoing = {
    ...state,
    items: state.items.filter(item => item.instanceId !== outgoing.instanceId)
  };
  return resolvePointerPlacement(
    config,
    stateWithoutOutgoing,
    incoming,
    outgoing.containerId,
    pointerCell,
    grabCell
  );
}
