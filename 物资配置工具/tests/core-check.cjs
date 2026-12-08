"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Core = require("../core.js");

const first = Core.createItem({ fileName: "军用U盘.png", relativePath: "电子/军用U盘.png" }, 0);
Object.assign(first, {
  enabled: true,
  reviewed: true,
  name: "军用U盘",
  rarity: "rare",
  value: 68000
});

const second = Core.createItem({ fileName: "手术包.png", relativePath: "医疗/手术包.png" }, 1);
Object.assign(second, {
  enabled: true,
  reviewed: true,
  name: "战地手术包",
  rarity: "epic",
  value: 96000,
  shape: {
    id: "shape_2x2",
    width: 2,
    height: 2,
    cells: [[0, 0], [1, 0], [0, 1], [1, 1]],
    allowRotate: true
  },
  rule: Core.clone(Core.RULE_PRESETS.find(rule => rule.id === "rule_large_loot"))
});

const project = {
  schemaVersion: 1,
  projectName: "核心检查",
  assetPrefix: "../pic/原版物资/",
  items: [first, second],
  lootContainers: [{
    ...Core.createLootContainer(0),
    id: "loot_test_case",
    name: "测试物资箱",
    assetUri: "../pic/容器/保险箱.png",
    loot: [
      { itemId: first.itemId, weight: 70, minQuantity: 1, maxQuantity: 2 },
      { itemId: second.itemId, weight: 30, minQuantity: 1, maxQuantity: 1 }
    ]
  }],
  maps: [{
    ...Core.createMap(0),
    id: "map_test",
    name: "测试地图",
    isDefault: true,
    spawns: [
      { id: "spawn_outdoor", type: "outdoor", refId: first.itemId, x: 2, y: 3, quantity: 2 },
      { id: "spawn_container", type: "container", refId: "loot_test_case", x: 7, y: 2, quantity: 1 }
    ]
  }]
};

const validation = Core.validateProject(project);
assert.deepStrictEqual(validation.errors, [], validation.errors.join("\n"));
assert.strictEqual(Core.RARITIES.length, 7, "应提供 7 个稀有度层级");
assert(Core.RARITIES.some(row => row.id === "mythic" && row.label === "6级"));
assert(Core.RARITIES.some(row => row.id === "prismatic" && row.label === "7级"));
assert.deepStrictEqual(Core.CATEGORIES.map(([, label]) => label), [
  "工艺藏品", "工具材料", "电子物品", "家居物品", "能源燃料", "医疗道具", "资料情报", "头盔",
  "护甲", "枪械", "胸挂", "背包", "配件", "钥匙卡", "子弹", "消耗品"
], "物资类别名称或顺序不正确");
assert(Core.SHAPE_PRESETS.some(row => row.id === "shape_1x4"));
assert(Core.SHAPE_PRESETS.some(row => row.id === "shape_2x4"));
assert(Core.SHAPE_PRESETS.some(row => row.id === "shape_3x4"));
assert.strictEqual(Core.hasDistinctRotation(second.shape.cells), false, "2x2 正方形不应产生有效旋转");
assert.strictEqual(Core.hasDistinctRotation([[0, 0], [0, 1]]), true, "1x2 长方形应允许旋转");
assert.strictEqual(Core.isConnected([[0, 0], [1, 0], [1, 1]]), true, "连续形状判断错误");
assert.strictEqual(Core.isConnected([[0, 0], [2, 0]]), false, "断开的形状应校验失败");

const result = Core.buildExportFiles(project);
assert.strictEqual(result.count, 2);
assert(result.files["items.csv"].startsWith("\ufeff"), "CSV 应包含 UTF-8 BOM");
assert(result.files["assets.csv"].includes("../pic/原版物资/电子/军用U盘.png"));
assert(result.files["shapes.csv"].includes("shape_2x2,0:0;1:0;0:1;1:1,0"), "正方形应导出为禁止旋转");
assert(!result.files["initial_loot.csv"], "物资导出不应再包含初始地面数量表");
assert(result.files["loot_containers.csv"].includes("loot_test_case,测试物资箱"));
assert(result.files["container_loot.csv"].includes("loot_test_case,itm_0001,70,1,2"));
assert(result.files["maps.csv"].includes("map_test,测试地图,12,8,1"));
assert(result.files["map_spawns.csv"].includes("map_test,spawn_container,container,loot_test_case,7,2,1"));

const zip = Core.createZip(result.files, new Date(2026, 11, 7, 12, 0, 0));
const zipBuffer = Buffer.from(zip);
assert.strictEqual(zipBuffer.readUInt32LE(0), 0x04034b50, "ZIP 本地文件头错误");
assert(zipBuffer.includes(Buffer.from("items.csv")), "ZIP 缺少 items.csv");
assert(zipBuffer.includes(Buffer.from("loot_containers.csv")), "ZIP 缺少搜索容器配置");
assert(zipBuffer.includes(Buffer.from("map_spawns.csv")), "ZIP 缺少地图刷新点配置");
assert(zipBuffer.includes(Buffer.from("README.txt")), "ZIP 缺少 README.txt");
assert(zipBuffer.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])), "ZIP 缺少结束记录");

const outputPath = path.join(os.tmpdir(), "inventory-config-tool-check.zip");
fs.writeFileSync(outputPath, zipBuffer);
console.log(`配置工具核心检查通过：2 物品，1 个搜索容器，1 张地图，ZIP ${zip.length} bytes`);
console.log(outputPath);
