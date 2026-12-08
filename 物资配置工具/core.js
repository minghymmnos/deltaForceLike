(function initConfigToolCore(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ConfigToolCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createConfigToolCore() {
  "use strict";

  const RARITIES = [
    { id: "common", label: "1级", color: "#9ca8a1" },
    { id: "uncommon", label: "2级", color: "#42bd72" },
    { id: "rare", label: "3级", color: "#3e9ddb" },
    { id: "epic", label: "4级", color: "#a969df" },
    { id: "legendary", label: "5级", color: "#e8ad39" },
    { id: "mythic", label: "6级", color: "#e85d58" },
    { id: "prismatic", label: "7级", color: "#f3f5ef" }
  ];

  const CATEGORIES = [
    ["craft_collectible", "工艺藏品"],
    ["tool_material", "工具材料"],
    ["electronics", "电子物品"],
    ["household", "家居物品"],
    ["energy_fuel", "能源燃料"],
    ["medical", "医疗道具"],
    ["intel", "资料情报"],
    ["helmet", "头盔"],
    ["armor", "护甲"],
    ["firearm", "枪械"],
    ["rig", "胸挂"],
    ["backpack", "背包"],
    ["attachment", "配件"],
    ["keycard", "钥匙卡"],
    ["ammo", "子弹"],
    ["consumable", "消耗品"]
  ];

  const SHAPE_PRESETS = [
    { id: "shape_1x1", label: "1×1", width: 1, height: 1, cells: [[0, 0]], allowRotate: false },
    { id: "shape_1x2", label: "1×2", width: 1, height: 2, cells: [[0, 0], [0, 1]], allowRotate: true },
    { id: "shape_2x1", label: "2×1", width: 2, height: 1, cells: [[0, 0], [1, 0]], allowRotate: true },
    { id: "shape_2x2", label: "2×2", width: 2, height: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]], allowRotate: false },
    { id: "shape_2x3", label: "2×3", width: 2, height: 3, cells: [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]], allowRotate: true },
    { id: "shape_3x2", label: "3×2", width: 3, height: 2, cells: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]], allowRotate: true },
    { id: "shape_3x3", label: "3×3", width: 3, height: 3, cells: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]], allowRotate: false },
    { id: "shape_1x4", label: "1×4", width: 1, height: 4, cells: [[0, 0], [0, 1], [0, 2], [0, 3]], allowRotate: true },
    { id: "shape_2x4", label: "2×4", width: 2, height: 4, cells: [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2], [0, 3], [1, 3]], allowRotate: true },
    { id: "shape_3x4", label: "3×4", width: 3, height: 4, cells: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2], [0, 3], [1, 3], [2, 3]], allowRotate: true },
    { id: "shape_l3", label: "L / 3格", width: 2, height: 2, cells: [[0, 0], [0, 1], [1, 1]], allowRotate: true },
    { id: "shape_t4", label: "T / 4格", width: 3, height: 2, cells: [[0, 0], [1, 0], [2, 0], [1, 1]], allowRotate: true },
    { id: "shape_p5", label: "P / 5格", width: 3, height: 2, cells: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1]], allowRotate: true }
  ];

  const RULE_PRESETS = [
    { id: "rule_all", label: "通用物资", pockets: true, rig: true, backpack: true, safe: true },
    { id: "rule_field", label: "常规携行", pockets: false, rig: true, backpack: true, safe: true },
    { id: "rule_combat", label: "战斗装备", pockets: false, rig: true, backpack: true, safe: false },
    { id: "rule_large_loot", label: "大型物资", pockets: false, rig: false, backpack: true, safe: true },
    { id: "rule_backpack_only", label: "仅背包", pockets: false, rig: false, backpack: true, safe: false }
  ];

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function baseName(fileName) {
    return String(fileName || "未命名物资").replace(/\.[^.]+$/, "");
  }

  function pad(value, length = 4) {
    return String(value).padStart(length, "0");
  }

  function createItem(meta, index) {
    const serial = pad(index + 1);
    return {
      uid: `row_${Date.now().toString(36)}_${serial}_${Math.random().toString(36).slice(2, 7)}`,
      enabled: false,
      reviewed: false,
      fileName: meta.fileName,
      relativePath: meta.relativePath || meta.fileName,
      itemId: `itm_${serial}`,
      nameKey: `item.${serial}`,
      assetId: `asset_${serial}`,
      name: baseName(meta.fileName),
      category: "craft_collectible",
      rarity: "common",
      value: 1000,
      weight: 0.1,
      utility: 1,
      shape: clone(SHAPE_PRESETS[0]),
      rule: clone(RULE_PRESETS[0])
    };
  }

  function createLootContainer(index = 0) {
    const serial = pad(index + 1, 3);
    return {
      uid: `container_${Date.now().toString(36)}_${serial}_${Math.random().toString(36).slice(2, 7)}`,
      id: `loot_container_${serial}`,
      name: `搜索容器 ${index + 1}`,
      assetUri: "../pic/容器/保险箱.png",
      width: 7,
      height: 5,
      minRolls: 2,
      maxRolls: 4,
      loot: []
    };
  }

  function createMap(index = 0) {
    const serial = pad(index + 1, 3);
    return {
      uid: `map_${Date.now().toString(36)}_${serial}_${Math.random().toString(36).slice(2, 7)}`,
      id: `map_${serial}`,
      name: `游戏地图 ${index + 1}`,
      width: 12,
      height: 8,
      isDefault: index === 0,
      spawns: []
    };
  }

  function normalizeCells(cells) {
    if (!cells?.length) return [];
    const minX = Math.min(...cells.map(cell => Number(cell[0])));
    const minY = Math.min(...cells.map(cell => Number(cell[1])));
    const unique = new Map();
    for (const cell of cells) {
      const x = Number(cell[0]) - minX;
      const y = Number(cell[1]) - minY;
      if (Number.isInteger(x) && Number.isInteger(y)) unique.set(`${x}:${y}`, [x, y]);
    }
    return [...unique.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }

  function rotateCells(cells) {
    return normalizeCells(cells.map(([x, y]) => [-y, x]));
  }

  function cellKey(cells) {
    return normalizeCells(cells).map(cell => cell.join(":" )).join(";");
  }

  function hasDistinctRotation(cells) {
    return cellKey(cells) !== cellKey(rotateCells(cells));
  }

  function isConnected(cells) {
    const normalized = normalizeCells(cells);
    if (!normalized.length) return false;
    const remaining = new Set(normalized.map(([x, y]) => `${x}:${y}`));
    const queue = [normalized[0]];
    remaining.delete(`${normalized[0][0]}:${normalized[0][1]}`);
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const key = `${nx}:${ny}`;
        if (!remaining.has(key)) continue;
        remaining.delete(key);
        queue.push([nx, ny]);
      }
    }
    return remaining.size === 0;
  }

  function shapeSignature(shape) {
    return `${cellKey(shape.cells)}|${shape.allowRotate && hasDistinctRotation(shape.cells) ? 1 : 0}`;
  }

  function ruleSignature(rule) {
    return [rule.pockets, rule.rig, rule.backpack, rule.safe].map(Boolean).map(Number).join("");
  }

  function validateProject(project) {
    const errors = [];
    const warnings = [];
    const itemErrors = {};
    const enabled = (project.items || []).filter(item => item.enabled);
    const idPattern = /^[A-Za-z0-9._-]+$/;
    const uniqueFields = ["itemId", "nameKey", "assetId"];

    function addItemError(item, message) {
      if (!itemErrors[item.uid]) itemErrors[item.uid] = [];
      itemErrors[item.uid].push(message);
    }

    if (!enabled.length) errors.push("至少需要将一个物品加入导出");
    for (const field of uniqueFields) {
      const seen = new Map();
      for (const item of enabled) {
        const value = String(item[field] || "").trim();
        if (!value) addItemError(item, `${field} 不能为空`);
        else if (!idPattern.test(value)) addItemError(item, `${field} 只能包含英文、数字、点、下划线或短横线`);
        else if (seen.has(value)) {
          addItemError(item, `${field} 与其他物品重复：${value}`);
          addItemError(seen.get(value), `${field} 与其他物品重复：${value}`);
        } else seen.set(value, item);
      }
    }

    const rarityIds = new Set(RARITIES.map(row => row.id));
    const categoryIds = new Set(CATEGORIES.map(([id]) => id));
    const shapeIds = new Map();
    const ruleIds = new Map();
    for (const item of enabled) {
      if (!String(item.name || "").trim()) addItemError(item, "显示名称不能为空");
      if (!String(item.relativePath || "").trim()) addItemError(item, "图片相对路径不能为空");
      if (!rarityIds.has(item.rarity)) addItemError(item, "稀有度不在允许范围内");
      if (!categoryIds.has(item.category)) addItemError(item, "物资类别不在允许范围内");
      if (!Number.isFinite(Number(item.value)) || Number(item.value) < 0) addItemError(item, "价值必须是大于等于 0 的数字");
      if (!Number.isFinite(Number(item.weight)) || Number(item.weight) < 0) addItemError(item, "重量必须是大于等于 0 的数字");
      if (!Number.isFinite(Number(item.utility)) || Number(item.utility) < 0) addItemError(item, "实用性必须是大于等于 0 的数字");

      const shape = item.shape || {};
      if (!shape.id || !idPattern.test(shape.id)) addItemError(item, "形状 ID 格式非法");
      const width = Number(shape.width);
      const height = Number(shape.height);
      const cells = normalizeCells(shape.cells || []);
      if (!Number.isInteger(width) || width < 1 || width > 6 || !Number.isInteger(height) || height < 1 || height > 6) {
        addItemError(item, "形状宽高必须是 1 到 6 的整数");
      }
      if (!cells.length) addItemError(item, "形状至少需要一个格子");
      if (cells.some(([x, y]) => x < 0 || y < 0 || x >= width || y >= height)) addItemError(item, "形状格子超出宽高范围");
      if (!isConnected(cells)) addItemError(item, "形状必须上下左右连续");
      const shapeDef = shapeSignature(shape);
      if (shape.id && shapeIds.has(shape.id) && shapeIds.get(shape.id).signature !== shapeDef) {
        addItemError(item, `形状 ID ${shape.id} 对应了不同形状`);
        addItemError(shapeIds.get(shape.id).item, `形状 ID ${shape.id} 对应了不同形状`);
      } else if (shape.id) shapeIds.set(shape.id, { signature: shapeDef, item });

      const rule = item.rule || {};
      if (!rule.id || !idPattern.test(rule.id)) addItemError(item, "规则 ID 格式非法");
      if (![rule.pockets, rule.rig, rule.backpack, rule.safe].some(Boolean)) addItemError(item, "至少允许放入一种容器");
      const ruleDef = ruleSignature(rule);
      if (rule.id && ruleIds.has(rule.id) && ruleIds.get(rule.id).signature !== ruleDef) {
        addItemError(item, `规则 ID ${rule.id} 对应了不同规则`);
        addItemError(ruleIds.get(rule.id).item, `规则 ID ${rule.id} 对应了不同规则`);
      } else if (rule.id) ruleIds.set(rule.id, { signature: ruleDef, item });

      if (!item.reviewed) warnings.push(`${item.name || item.itemId} 尚未人工确认`);
    }

    for (const [uid, messages] of Object.entries(itemErrors)) {
      itemErrors[uid] = [...new Set(messages)];
      errors.push(...itemErrors[uid].map(message => `${enabled.find(item => item.uid === uid)?.name || uid}：${message}`));
    }

    const enabledIds = new Set(enabled.map(item => item.itemId));
    const containers = project.lootContainers || [];
    const containerIds = new Set();
    if (!containers.length) errors.push("至少需要配置一个搜索容器");
    for (const container of containers) {
      const label = container.name || container.id || "未命名搜索容器";
      if (!container.id || !idPattern.test(container.id)) errors.push(`${label}：容器 ID 格式非法`);
      else if (containerIds.has(container.id)) errors.push(`${label}：容器 ID 重复`);
      else containerIds.add(container.id);
      if (!String(container.name || "").trim()) errors.push(`${label}：容器名称不能为空`);
      if (!String(container.assetUri || "").trim()) errors.push(`${label}：容器图片路径不能为空`);
      if (!Number.isInteger(Number(container.width)) || Number(container.width) < 4 || Number(container.width) > 12 ||
          !Number.isInteger(Number(container.height)) || Number(container.height) < 3 || Number(container.height) > 10) {
        errors.push(`${label}：容器尺寸应为宽 4-12、高 3-10 的整数`);
      }
      if (!Number.isInteger(Number(container.minRolls)) || !Number.isInteger(Number(container.maxRolls)) ||
          Number(container.minRolls) < 0 || Number(container.maxRolls) < Number(container.minRolls)) {
        errors.push(`${label}：开出次数范围非法`);
      }
      if (!container.loot?.length) errors.push(`${label}：掉落池不能为空`);
      for (const row of container.loot || []) {
        if (!enabledIds.has(row.itemId)) errors.push(`${label}：掉落池引用了未加入导出的物品 ${row.itemId || "(空)"}`);
        if (!Number.isFinite(Number(row.weight)) || Number(row.weight) <= 0) errors.push(`${label}：掉落权重必须大于 0`);
        if (!Number.isInteger(Number(row.minQuantity)) || !Number.isInteger(Number(row.maxQuantity)) ||
            Number(row.minQuantity) < 1 || Number(row.maxQuantity) < Number(row.minQuantity)) {
          errors.push(`${label}：掉落数量范围非法`);
        }
      }
    }

    const maps = project.maps || [];
    const mapIds = new Set();
    const spawnIds = new Set();
    if (!maps.length) errors.push("至少需要配置一个游戏地图");
    if (maps.filter(map => map.isDefault).length !== 1) errors.push("必须且只能设置一个默认地图");
    for (const map of maps) {
      const label = map.name || map.id || "未命名地图";
      if (!map.id || !idPattern.test(map.id)) errors.push(`${label}：地图 ID 格式非法`);
      else if (mapIds.has(map.id)) errors.push(`${label}：地图 ID 重复`);
      else mapIds.add(map.id);
      if (!String(map.name || "").trim()) errors.push(`${label}：地图名称不能为空`);
      if (!Number.isInteger(Number(map.width)) || Number(map.width) < 4 || Number(map.width) > 30 ||
          !Number.isInteger(Number(map.height)) || Number(map.height) < 4 || Number(map.height) > 20) {
        errors.push(`${label}：地图尺寸应为宽 4-30、高 4-20 的整数`);
      }
      if (!map.spawns?.length) errors.push(`${label}：至少需要一个刷新点`);
      for (const spawn of map.spawns || []) {
        if (!spawn.id || !idPattern.test(spawn.id) || spawnIds.has(spawn.id)) errors.push(`${label}：刷新点 ID 为空、非法或重复`);
        spawnIds.add(spawn.id);
        if (!["outdoor", "container"].includes(spawn.type)) errors.push(`${label}：刷新点类型非法`);
        if (spawn.type === "outdoor" && !enabledIds.has(spawn.refId)) errors.push(`${label}：露天点引用了未加入导出的物品 ${spawn.refId || "(空)"}`);
        if (spawn.type === "container" && !containerIds.has(spawn.refId)) errors.push(`${label}：容器点引用不存在 ${spawn.refId || "(空)"}`);
        if (!Number.isInteger(Number(spawn.x)) || !Number.isInteger(Number(spawn.y)) || Number(spawn.x) < 0 || Number(spawn.y) < 0 ||
            Number(spawn.x) >= Number(map.width) || Number(spawn.y) >= Number(map.height)) errors.push(`${label}：刷新点 ${spawn.id || "(空)"} 坐标超出地图`);
        if (!Number.isInteger(Number(spawn.quantity)) || Number(spawn.quantity) < 1) errors.push(`${label}：刷新点数量必须是正整数`);
      }
    }
    return { valid: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)], itemErrors };
  }

  function csvEscape(value) {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function makeCsv(headers, rows) {
    return `\ufeff${[headers, ...rows].map(row => row.map(csvEscape).join(",")).join("\r\n")}\r\n`;
  }

  function joinUri(prefix, relativePath) {
    const left = String(prefix || "").replace(/\\/g, "/").replace(/\/+$/, "");
    const right = String(relativePath || "").replace(/\\/g, "/").replace(/^\/+/, "");
    return left ? `${left}/${right}` : right;
  }

  function buildExportFiles(project) {
    const validation = validateProject(project);
    if (!validation.valid) throw new Error(validation.errors.join("\n"));
    const items = project.items.filter(item => item.enabled).slice().sort((a, b) => a.itemId.localeCompare(b.itemId, "en"));
    const shapes = new Map();
    const rules = new Map();
    for (const item of items) {
      if (!shapes.has(item.shape.id)) shapes.set(item.shape.id, item.shape);
      if (!rules.has(item.rule.id)) rules.set(item.rule.id, item.rule);
    }

    const files = {
      "items.csv": makeCsv(
        ["item_id", "name_key", "category", "rarity", "value", "weight", "shape_id", "rule_id", "asset_id", "utility"],
        items.map(item => [item.itemId, item.nameKey, item.category, item.rarity, Number(item.value), Number(item.weight), item.shape.id, item.rule.id, item.assetId, Number(item.utility)])
      ),
      "assets.csv": makeCsv(
        ["asset_id", "uri"],
        items.map(item => [item.assetId, joinUri(project.assetPrefix, item.relativePath)])
      ),
      "localization.csv": makeCsv(
        ["name_key", "zh_cn"],
        items.map(item => [item.nameKey, item.name])
      ),
      "shapes.csv": makeCsv(
        ["shape_id", "cells", "allow_rotate"],
        [...shapes.entries()].map(([id, shape]) => [id, cellKey(shape.cells), shape.allowRotate && hasDistinctRotation(shape.cells) ? 1 : 0])
      ),
      "container_rules.csv": makeCsv(
        ["rule_id", "pockets", "rig", "backpack", "safe"],
        [...rules.entries()].map(([id, rule]) => [id, Number(Boolean(rule.pockets)), Number(Boolean(rule.rig)), Number(Boolean(rule.backpack)), Number(Boolean(rule.safe))])
      ),
      "initial_inventory.csv": makeCsv(["item_id", "container_id", "x", "y", "rotation"], []),
      "loot_containers.csv": makeCsv(
        ["container_id", "name", "asset_uri", "width", "height", "min_rolls", "max_rolls"],
        project.lootContainers.map(container => [container.id, container.name, container.assetUri, Number(container.width), Number(container.height), Number(container.minRolls), Number(container.maxRolls)])
      ),
      "container_loot.csv": makeCsv(
        ["container_id", "item_id", "weight", "min_quantity", "max_quantity"],
        project.lootContainers.flatMap(container => container.loot.map(row => [container.id, row.itemId, Number(row.weight), Number(row.minQuantity), Number(row.maxQuantity)]))
      ),
      "maps.csv": makeCsv(
        ["map_id", "name", "width", "height", "is_default"],
        project.maps.map(map => [map.id, map.name, Number(map.width), Number(map.height), Number(Boolean(map.isDefault))])
      ),
      "map_spawns.csv": makeCsv(
        ["map_id", "spawn_id", "type", "ref_id", "x", "y", "quantity"],
        project.maps.flatMap(map => map.spawns.map(spawn => [map.id, spawn.id, spawn.type, spawn.refId, Number(spawn.x), Number(spawn.y), Number(spawn.quantity)]))
      ),
      "README.txt": [
        `${project.projectName || "物资配置"} - 导出说明`,
        "",
        `物品数量：${items.length}`,
        `素材引用前缀：${project.assetPrefix || "(空)"}`,
        "",
        "将 CSV 文件复制到游戏工程的 config/source 目录。",
        `搜索容器数量：${project.lootContainers.length}`,
        `地图数量：${project.maps.length}`,
        "initial_inventory.csv 是空模板，初始携行坐标需在游戏工程中配置。",
        "ZIP 不包含图片文件；请保持 assets.csv 中的 uri 与实际素材目录一致。"
      ].join("\r\n")
    };
    return { files, validation, count: items.length, containerCount: project.lootContainers.length, mapCount: project.maps.length };
  }

  const crcTable = Array.from({ length: 256 }, (_, index) => {
    let crc = index;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    return crc >>> 0;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function concatBytes(chunks) {
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }

  function headerBytes(length, writer) {
    const bytes = new Uint8Array(length);
    writer(new DataView(bytes.buffer));
    return bytes;
  }

  function dosTimestamp(date) {
    const year = Math.max(1980, date.getFullYear());
    return {
      time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
      date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
    };
  }

  function createZip(files, now = new Date()) {
    const encoder = new TextEncoder();
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;
    const stamp = dosTimestamp(now);
    for (const [name, content] of Object.entries(files)) {
      const nameBytes = encoder.encode(name);
      const data = content instanceof Uint8Array ? content : encoder.encode(String(content));
      const checksum = crc32(data);
      const local = headerBytes(30, view => {
        view.setUint32(0, 0x04034b50, true);
        view.setUint16(4, 20, true);
        view.setUint16(6, 0x0800, true);
        view.setUint16(8, 0, true);
        view.setUint16(10, stamp.time, true);
        view.setUint16(12, stamp.date, true);
        view.setUint32(14, checksum, true);
        view.setUint32(18, data.length, true);
        view.setUint32(22, data.length, true);
        view.setUint16(26, nameBytes.length, true);
        view.setUint16(28, 0, true);
      });
      localChunks.push(local, nameBytes, data);

      const central = headerBytes(46, view => {
        view.setUint32(0, 0x02014b50, true);
        view.setUint16(4, 20, true);
        view.setUint16(6, 20, true);
        view.setUint16(8, 0x0800, true);
        view.setUint16(10, 0, true);
        view.setUint16(12, stamp.time, true);
        view.setUint16(14, stamp.date, true);
        view.setUint32(16, checksum, true);
        view.setUint32(20, data.length, true);
        view.setUint32(24, data.length, true);
        view.setUint16(28, nameBytes.length, true);
        view.setUint16(30, 0, true);
        view.setUint16(32, 0, true);
        view.setUint16(34, 0, true);
        view.setUint16(36, 0, true);
        view.setUint32(38, 0, true);
        view.setUint32(42, offset, true);
      });
      centralChunks.push(central, nameBytes);
      offset += local.length + nameBytes.length + data.length;
    }
    const centralData = concatBytes(centralChunks);
    const end = headerBytes(22, view => {
      view.setUint32(0, 0x06054b50, true);
      view.setUint16(4, 0, true);
      view.setUint16(6, 0, true);
      view.setUint16(8, Object.keys(files).length, true);
      view.setUint16(10, Object.keys(files).length, true);
      view.setUint32(12, centralData.length, true);
      view.setUint32(16, offset, true);
      view.setUint16(20, 0, true);
    });
    return concatBytes([...localChunks, centralData, end]);
  }

  return {
    RARITIES,
    CATEGORIES,
    SHAPE_PRESETS,
    RULE_PRESETS,
    clone,
    createItem,
    createLootContainer,
    createMap,
    normalizeCells,
    rotateCells,
    cellKey,
    hasDistinctRotation,
    isConnected,
    shapeSignature,
    ruleSignature,
    validateProject,
    buildExportFiles,
    createZip,
    joinUri,
    makeCsv
  };
});
