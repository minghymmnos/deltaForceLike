"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({ console, crypto: crypto.webcrypto });
const modules = new Map();

async function loadModule(filePath) {
  const absolutePath = path.resolve(filePath);
  if (modules.has(absolutePath)) return modules.get(absolutePath);
  const module = new vm.SourceTextModule(fs.readFileSync(absolutePath, "utf8"), {
    context,
    identifier: absolutePath
  });
  modules.set(absolutePath, module);
  await module.link((specifier, parent) =>
    loadModule(path.resolve(path.dirname(parent.identifier), specifier)));
  return module;
}

function assertNoOverlaps(config, state, inventory) {
  const occupied = new Set();
  for (const item of state.items) {
    const container = config.containers[item.containerId];
    assert(container, `${item.itemId} 缺少容器`);
    for (const [dx, dy] of inventory.itemCells(config, item, state.allowIrregular)) {
      const key = `${item.containerId}:${item.x + dx},${item.y + dy}`;
      assert(!occupied.has(key), `检测到物品重叠：${key}`);
      occupied.add(key);
    }
    assert(inventory.canPlace(config, state, item, item), `${item.itemId} 初始位置非法`);
  }
}

(async () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, "config", "generated", "game-config.json"), "utf8"));
  const [stateModule, inventoryModule, packerModule] = await Promise.all([
    loadModule(path.join(root, "src", "state", "create-state.js")),
    loadModule(path.join(root, "src", "domain", "inventory.js")),
    loadModule(path.join(root, "src", "packing", "packer.js"))
  ]);
  await Promise.all([...modules.values()].map(module =>
    module.status === "linked" ? module.evaluate() : undefined));

  const state = stateModule.namespace.createInitialState(config);
  const inventory = inventoryModule.namespace;
  const packer = packerModule.namespace;
  const itemIdsByShape = shapeId => Object.values(config.items)
    .filter(item => item.shapeId === shapeId)
    .map(item => item.id);
  assert(Object.keys(config.items).length > 0, "配置中至少应有一个物品");
  assert(state.raidSeed, "每局状态应包含独立随机种子");
  assert.notStrictEqual(stateModule.namespace.createRaidSeed(), stateModule.namespace.createRaidSeed(), "连续创建的两局随机种子不应相同");
  assert.deepStrictEqual(
    Object.fromEntries(Object.entries(inventory.RARITIES).map(([id, rarity]) => [id, rarity.label])),
    {
      common: "1级",
      uncommon: "2级",
      rare: "3级",
      epic: "4级",
      legendary: "5级",
      mythic: "6级",
      prismatic: "7级"
    },
    "稀有度层级或名称不正确"
  );
  assert(Object.keys(config.shapes).length > 0, "配置中至少应包含一个被物品引用的形状");
  assert.strictEqual(state.allowIrregular, false, "异形物资应默认关闭");
  assert(Object.keys(config.lootContainers).length > 0, "应包含搜索容器配置");
  assert(Object.keys(config.maps).length > 0 && config.defaultMapId, "应包含默认地图配置");
  assertNoOverlaps(config, state, inventory);

  const instanceForShape = (shapeId, instanceId) => ({
    instanceId,
    itemId: itemIdsByShape(shapeId)[0],
    source: "ground",
    containerId: null,
    x: 0,
    y: 0,
    rotation: 0
  });
  const oneByOne = instanceForShape("shape_1x1", "shape-test-1x1");
  const twoByTwo = instanceForShape("shape_2x2", "shape-test-2x2");
  const rectangle = instanceForShape("shape_1x2", "shape-test-1x2");
  assert(oneByOne && twoByTwo && rectangle, "测试配置需包含 1x1、2x2、1x2 物品");
  assert.strictEqual(inventory.canRotateItem(config, oneByOne, state.allowIrregular), false, "1x1 物品不应旋转");
  assert.strictEqual(inventory.canRotateItem(config, twoByTwo, state.allowIrregular), false, "2x2 物品不应旋转");
  assert.strictEqual(inventory.canRotateItem(config, rectangle, state.allowIrregular), true, "长方形物品仍应允许旋转");

  const rotationState = {
    ...state,
    items: [],
    equipment: { ...state.equipment, safe: "ctr_safe_12" }
  };
  const rotatedPose = packer.resolvePointerPlacement(
    config,
    rotationState,
    rectangle,
    "ctr_safe_12",
    { x: 0, y: 0 },
    { x: 0, y: 0 }
  );
  assert(rotatedPose?.rotated && rotatedPose.rotation % 2 === 1, "1x2 物品放入 1x2 横向安全箱时应自动旋转");

  const carriedRectangle = {
    ...rectangle,
    instanceId: "test-carried-rectangle",
    source: "carried",
    containerId: state.equipment.safe,
    x: 0,
    y: 0,
    rotation: 0
  };
  const incomingSmall = {
    ...oneByOne,
    instanceId: "test-ground-small",
    source: "ground",
    containerId: null,
    x: 1,
    y: 1,
    rotation: 0
  };
  const replacementState = { ...state, items: [carriedRectangle], ground: [incomingSmall] };
  const replacement = packer.resolveReplacementPlacement(
    config,
    replacementState,
    incomingSmall,
    carriedRectangle,
    { x: carriedRectangle.x, y: carriedRectangle.y },
    { x: 0, y: 0 }
  );
  assert(replacement, "小物品应能替换安全箱中的物品");

  const threeByThreeId = itemIdsByShape("shape_3x3")[0];
  assert(threeByThreeId, "测试配置需包含 3x3 物品");
  const incomingLarge = { ...incomingSmall, instanceId: "test-ground-large", itemId: threeByThreeId };
  const impossibleReplacement = packer.resolveReplacementPlacement(
    config,
    replacementState,
    incomingLarge,
    carriedRectangle,
    { x: carriedRectangle.x, y: carriedRectangle.y },
    { x: 0, y: 0 }
  );
  assert.strictEqual(impossibleReplacement, null, "3x3 物品不应能替换进入 2x2 安全箱");

  const closedLocation = state.worldLocations.find(location => location.type === "container");
  assert(closedLocation && !closedLocation.opened, "地图搜索容器初始应为未开启状态");
  assert.strictEqual(state.ground.filter(item => item.worldSourceId === closedLocation.id).length, 0, "未开启容器不应提前暴露物资");
  const openedItems = stateModule.namespace.openLootContainer(config, state, closedLocation.id);
  assert(closedLocation.opened, "搜索后容器应标记为已开启");
  assert(openedItems.length > 0, "搜索容器应按掉落池生成物资");
  assert(openedItems.every(item => item.worldSourceId === closedLocation.id), "容器物资应绑定对应搜索点");
  assert.strictEqual(stateModule.namespace.openLootContainer(config, state, closedLocation.id).length, openedItems.length, "重复打开容器不应重新刷新物资");
  const nextRaidState = stateModule.namespace.createInitialState(config);
  assert.notStrictEqual(nextRaidState.raidSeed, state.raidSeed, "地图刷新后应使用新的掉落随机种子");
  const lootDefinition = config.lootContainers[closedLocation.refId];
  const lootOccupied = new Set();
  for (const item of openedItems) {
    for (const [dx, dy] of inventory.itemCells(config, item, state.allowIrregular)) {
      const x = item.x + dx;
      const y = item.y + dy;
      const key = `${x},${y}`;
      assert(x >= 0 && y >= 0 && x < lootDefinition.width && y < lootDefinition.height, "容器物资超出固定格子范围");
      assert(!lootOccupied.has(key), `容器物资重叠：${key}`);
      lootOccupied.add(key);
    }
  }

  const optimized = packer.optimizeLoadout(config, state);
  assert(optimized.length > 0, "最优整理应至少保留一个物品");
  assert(optimized.length <= state.items.length + state.ground.length, "最优整理不应产生额外物品");
  const optimizedState = { ...state, items: optimized, ground: [] };
  assertNoOverlaps(config, optimizedState, inventory);

  const equipmentCases = [
    { rig: "ctr_rig_scout", backpack: "ctr_bag_field", safe: "ctr_safe_22" },
    { rig: "ctr_rig_assault", backpack: "ctr_bag_sling", safe: "ctr_safe_22" },
    { rig: "ctr_rig_ranger", backpack: "ctr_bag_commander", safe: "ctr_safe_33" },
    { rig: "ctr_rig_scout", backpack: "ctr_bag_commander", safe: "ctr_safe_33" }
  ];
  const timings = [];
  for (const equipment of equipmentCases) {
    const caseState = { ...state, equipment: { ...state.equipment, ...equipment } };
    const started = Date.now();
    const result = packer.optimizeLoadout(config, caseState);
    const elapsed = Date.now() - started;
    assert(result.length > 0, `装备组合未返回整理结果：${JSON.stringify(equipment)}`);
    assert(elapsed < 1800, `装备组合整理超时 ${elapsed}ms：${JSON.stringify(equipment)}`);
    timings.push(elapsed);
  }

  console.log(`核心检查通过：${Object.keys(config.items).length} 个物资，${Object.keys(config.lootContainers).length} 个搜索容器，${Object.keys(config.maps).length} 张地图，隐藏掉落与固定格校验通过，整理 ${timings.join("/")}ms`);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
