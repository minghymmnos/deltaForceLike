"use strict";

const Core = window.ConfigToolCore;
const STORAGE_KEY = "inventory-config-tool.project.v1";
const PAGE_SIZE = 60;
const IMAGE_PATTERN = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

const refs = Object.fromEntries([...document.querySelectorAll("[id]")].map(node => [node.id, node]));
const fileMap = new Map();
const previewUrls = new Map();
let selectedUid = null;
let currentPage = 1;
let saveTimer = null;
let toastTimer = null;

function blankProject() {
  return {
    schemaVersion: 1,
    projectName: "物资配置",
    folderName: "",
    assetPrefix: "../pic/原版物资/",
    items: [],
    lootContainers: [],
    maps: [],
    savedAt: null
  };
}

function sanitizeProject(input) {
  const categoryIds = new Set(Core.CATEGORIES.map(([id]) => id));
  const legacyCategories = {
    valuable: "craft_collectible",
    electronic: "electronics",
    material: "tool_material",
    magazine: "attachment",
    weapon: "firearm",
    tool: "tool_material",
    misc: "consumable"
  };
  const project = { ...blankProject(), ...(input || {}) };
  project.items = Array.isArray(project.items) ? project.items.map((item, index) => {
    const fallback = Core.createItem({
      fileName: item.fileName || item.relativePath || `item_${index + 1}.png`,
      relativePath: item.relativePath || item.fileName || `item_${index + 1}.png`
    }, index);
    return {
      ...fallback,
      ...item,
      category: categoryIds.has(item.category)
        ? item.category
        : legacyCategories[item.category] || fallback.category,
      enabled: Boolean(item.enabled),
      reviewed: Boolean(item.reviewed),
      shape: { ...fallback.shape, ...(item.shape || {}), cells: Core.normalizeCells(item.shape?.cells || fallback.shape.cells) },
      rule: { ...fallback.rule, ...(item.rule || {}) }
    };
  }) : [];
  project.lootContainers = Array.isArray(project.lootContainers) ? project.lootContainers.map((container, index) => ({
    ...Core.createLootContainer(index),
    ...container,
    loot: Array.isArray(container.loot) ? container.loot.map(row => ({
      itemId: String(row.itemId || ""),
      weight: Number(row.weight) || 1,
      minQuantity: Math.max(1, Math.trunc(Number(row.minQuantity) || 1)),
      maxQuantity: Math.max(1, Math.trunc(Number(row.maxQuantity) || 1))
    })) : []
  })) : [];
  project.maps = Array.isArray(project.maps) ? project.maps.map((map, index) => ({
    ...Core.createMap(index),
    ...map,
    isDefault: Boolean(map.isDefault),
    spawns: Array.isArray(map.spawns) ? map.spawns.map((spawn, spawnIndex) => ({
      id: spawn.id || `spawn_${index + 1}_${spawnIndex + 1}`,
      type: spawn.type === "container" ? "container" : "outdoor",
      refId: String(spawn.refId || ""),
      x: Math.max(0, Math.trunc(Number(spawn.x) || 0)),
      y: Math.max(0, Math.trunc(Number(spawn.y) || 0)),
      quantity: Math.max(1, Math.trunc(Number(spawn.quantity) || 1))
    })) : []
  })) : [];
  const fallbackContainerId = project.lootContainers[0]?.id || "";
  for (const map of project.maps) {
    for (const spawn of map.spawns) {
      if (spawn.type === "container" && !spawn.refId && fallbackContainerId) spawn.refId = fallbackContainerId;
    }
  }
  return project;
}

function loadLocalProject() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeProject(JSON.parse(raw)) : blankProject();
  } catch (error) {
    console.warn("无法读取本地草稿", error);
    return blankProject();
  }
}

let project = loadLocalProject();
let activePage = "items";
let selectedContainerUid = project.lootContainers[0]?.uid || null;
let selectedMapUid = project.maps[0]?.uid || null;
let containerPreviewObjectUrl = null;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function currentItem() {
  return project.items.find(item => item.uid === selectedUid) || null;
}

function currentLootContainer() {
  return project.lootContainers.find(container => container.uid === selectedContainerUid) || null;
}

function currentMap() {
  return project.maps.find(map => map.uid === selectedMapUid) || null;
}

function scheduleSave() {
  refs["save-state"].classList.add("saving");
  refs["save-state"].querySelector("span").textContent = "正在保存本地草稿";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      project.savedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
      refs["save-state"].classList.remove("saving");
      refs["save-state"].querySelector("span").textContent = "本地草稿已同步";
    } catch (error) {
      refs["save-state"].querySelector("span").textContent = "本地草稿保存失败";
      console.warn("无法保存本地草稿", error);
    }
  }, 260);
}

function showToast(message, isError = false) {
  clearTimeout(toastTimer);
  refs.toast.textContent = message;
  refs.toast.className = `toast show${isError ? " error" : ""}`;
  toastTimer = setTimeout(() => { refs.toast.className = "toast"; }, 2800);
}

function previewUrl(item) {
  const file = fileMap.get(item.relativePath);
  if (!file) return "";
  if (!previewUrls.has(item.relativePath)) previewUrls.set(item.relativePath, URL.createObjectURL(file));
  return previewUrls.get(item.relativePath);
}

function releasePreviews() {
  for (const url of previewUrls.values()) URL.revokeObjectURL(url);
  previewUrls.clear();
  if (containerPreviewObjectUrl) URL.revokeObjectURL(containerPreviewObjectUrl);
  containerPreviewObjectUrl = null;
}

function itemSearchText(item) {
  return `${item.name} ${item.itemId} ${item.fileName} ${item.relativePath}`.toLocaleLowerCase("zh-CN");
}

function validation() {
  return Core.validateProject(project);
}

function filteredItems(result = validation()) {
  const query = refs["asset-search"].value.trim().toLocaleLowerCase("zh-CN");
  const filter = refs["asset-filter"].value;
  return project.items.filter(item => {
    if (query && !itemSearchText(item).includes(query)) return false;
    if (filter === "enabled" && !item.enabled) return false;
    if (filter === "disabled" && item.enabled) return false;
    if (filter === "errors" && !result.itemErrors[item.uid]?.length) return false;
    if (filter === "unreviewed" && (!item.enabled || item.reviewed)) return false;
    return true;
  });
}

function visiblePage(result = validation()) {
  const filtered = filteredItems(result);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  return { filtered, pageItems: filtered.slice(start, start + PAGE_SIZE), totalPages };
}

function rarity(item) {
  return Core.RARITIES.find(row => row.id === item.rarity) || Core.RARITIES[0];
}

function renderList(result = validation()) {
  const { filtered, pageItems, totalPages } = visiblePage(result);
  refs["asset-list"].innerHTML = "";
  for (const item of pageItems) {
    const row = document.createElement("div");
    const hasErrors = Boolean(result.itemErrors[item.uid]?.length);
    const rowStatus = hasErrors ? "有问题" : item.enabled && item.reviewed ? "已配置" : item.enabled ? "待确认" : "未加入";
    const statusClass = hasErrors ? "error" : item.enabled && item.reviewed ? "ready" : "";
    const url = previewUrl(item);
    row.className = `asset-row${item.uid === selectedUid ? " selected" : ""}`;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(item.uid === selectedUid));
    row.tabIndex = 0;
    row.dataset.uid = item.uid;
    row.innerHTML = `
      <button class="asset-check${item.enabled ? " checked" : ""}" type="button" title="${item.enabled ? "从导出中移除" : "加入导出"}" aria-label="${item.enabled ? "从导出中移除" : "加入导出"}">
        <input type="checkbox" ${item.enabled ? "checked" : ""} tabindex="-1"><svg><use href="#icon-check"></use></svg>
      </button>
      <div class="asset-thumb">${url ? `<img src="${escapeHtml(url)}" alt="">` : "IMG"}</div>
      <div class="asset-row-copy"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.fileName)}</small></div>
      <div class="asset-row-meta"><i class="rarity-dot rarity-${rarity(item).id}" style="--rarity-color:${rarity(item).color}"></i><span class="row-status ${statusClass}">${rowStatus}</span></div>`;
    row.addEventListener("click", event => {
      if (event.target.closest(".asset-check")) {
        event.stopPropagation();
        item.enabled = !item.enabled;
        scheduleSave();
        render();
        return;
      }
      selectedUid = item.uid;
      render();
    });
    row.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectedUid = item.uid;
        render();
      }
    });
    refs["asset-list"].appendChild(row);
  }
  if (!pageItems.length) {
    refs["asset-list"].innerHTML = `<div class="rules-empty"><p>${project.items.length ? "没有符合筛选条件的素材" : "尚未载入图片素材"}</p></div>`;
  }
  refs["page-status"].textContent = `${filtered.length ? currentPage : 0} / ${filtered.length ? totalPages : 0}`;
  refs["page-prev"].disabled = currentPage <= 1;
  refs["page-next"].disabled = currentPage >= totalPages || !filtered.length;
  const allEnabled = pageItems.length && pageItems.every(item => item.enabled);
  refs["toggle-visible"].textContent = allEnabled ? "移除当前页" : "加入当前页";
}

function populateStaticOptions() {
  refs["item-category"].innerHTML = Core.CATEGORIES.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  refs["item-rarity"].innerHTML = Core.RARITIES.map(row => `<option value="${row.id}">${row.label}</option>`).join("");
  refs["shape-presets"].innerHTML = Core.SHAPE_PRESETS.map(row => `<button type="button" data-shape-preset="${row.id}">${row.label}</button>`).join("");
  refs["rule-presets"].innerHTML = Core.RULE_PRESETS.map(row => `<button type="button" data-rule-preset="${row.id}">${row.label}</button>`).join("");
}

function shapeMatchesPreset(shape, preset) {
  return Number(shape.width) === preset.width && Number(shape.height) === preset.height && Core.cellKey(shape.cells) === Core.cellKey(preset.cells);
}

function matchingShapePreset(shape) {
  return Core.SHAPE_PRESETS.find(preset => shapeMatchesPreset(shape, preset)) || null;
}

function matchingRulePreset(rule) {
  return Core.RULE_PRESETS.find(preset => Core.ruleSignature(preset) === Core.ruleSignature(rule)) || null;
}

function customSuffix(item) {
  return String(item.itemId || item.uid).replace(/^itm[_-]?/, "").replace(/[^A-Za-z0-9_-]/g, "_") || item.uid.slice(-8);
}

function syncShapeIdentity(item) {
  const preset = matchingShapePreset(item.shape);
  if (preset) {
    item.shape.id = preset.id;
    item.shape.allowRotate = preset.allowRotate;
  } else {
    item.shape.id = `shape_${customSuffix(item)}`;
    item.shape.allowRotate = item.shape.allowRotate && Core.hasDistinctRotation(item.shape.cells);
  }
}

function syncRuleIdentity(item) {
  const preset = matchingRulePreset(item.rule);
  item.rule.id = preset ? preset.id : `rule_${customSuffix(item)}`;
}

function updateItemReferences(previousId, nextId) {
  if (!previousId || previousId === nextId) return 0;
  let updated = 0;
  for (const container of project.lootContainers) {
    for (const row of container.loot) {
      if (row.itemId !== previousId) continue;
      row.itemId = nextId;
      updated++;
    }
  }
  for (const map of project.maps) {
    for (const spawn of map.spawns) {
      if (spawn.type !== "outdoor" || spawn.refId !== previousId) continue;
      spawn.refId = nextId;
      updated++;
    }
  }
  return updated;
}

function updateContainerReferences(previousId, nextId) {
  if (!previousId || previousId === nextId) return 0;
  let updated = 0;
  for (const map of project.maps) {
    for (const spawn of map.spawns) {
      if (spawn.type !== "container" || spawn.refId !== previousId) continue;
      spawn.refId = nextId;
      updated++;
    }
  }
  return updated;
}

function renderShape(item) {
  const shape = item.shape;
  const cells = new Set(Core.normalizeCells(shape.cells).map(cell => cell.join(":")));
  const width = Math.max(1, Math.min(6, Number(shape.width) || 1));
  const height = Math.max(1, Math.min(6, Number(shape.height) || 1));
  refs["shape-grid"].style.setProperty("--shape-width", width);
  refs["shape-grid"].style.setProperty("--shape-height", height);
  refs["shape-grid"].innerHTML = "";
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `shape-cell${cells.has(`${x}:${y}`) ? " active" : ""}`;
      button.dataset.x = x;
      button.dataset.y = y;
      button.title = `${x}:${y} ${cells.has(`${x}:${y}`) ? "已占用" : "空格"}`;
      refs["shape-grid"].appendChild(button);
    }
  }
  refs["shape-width"].value = width;
  refs["shape-height"].value = height;
  refs["shape-area"].textContent = `${cells.size} 格`;
  refs["shape-id"].value = shape.id;
  const distinctRotation = Core.hasDistinctRotation(shape.cells);
  refs["shape-rotate"].disabled = !distinctRotation;
  refs["shape-rotate"].checked = distinctRotation && Boolean(shape.allowRotate);
  refs["rotation-hint"].hidden = distinctRotation;
  const activePreset = matchingShapePreset(shape)?.id;
  refs["shape-presets"].querySelectorAll("button").forEach(button => button.classList.toggle("active", button.dataset.shapePreset === activePreset));
}

function renderRules(item) {
  refs["rule-id"].value = item.rule.id;
  document.querySelectorAll("[data-rule]").forEach(input => { input.checked = Boolean(item.rule[input.dataset.rule]); });
  const activePreset = matchingRulePreset(item.rule)?.id;
  refs["rule-presets"].querySelectorAll("button").forEach(button => button.classList.toggle("active", button.dataset.rulePreset === activePreset));
}

function renderValidation(item, result = validation()) {
  const errors = result.itemErrors[item.uid] || [];
  refs["item-errors"].hidden = !errors.length;
  refs["item-errors"].innerHTML = errors.map(message => `• ${escapeHtml(message)}`).join("<br>");
  refs["validation-state"].className = `validation-state ${errors.length ? "invalid" : "valid"}`;
  refs["validation-state"].innerHTML = errors.length
    ? `<svg><use href="#icon-info"></use></svg><div><b>当前物品有 ${errors.length} 个问题</b><small>修正后才能导出配置</small></div>`
    : `<svg><use href="#icon-check"></use></svg><div><b>${item.enabled ? "当前物品可导出" : "当前物品尚未加入导出"}</b><small>${item.reviewed ? "字段与引用检查通过" : "请检查默认值是否符合策划需求"}</small></div>`;
}

function renderEditor(result = validation()) {
  const item = currentItem();
  const hasItem = Boolean(item);
  refs["empty-editor"].hidden = hasItem;
  refs["item-editor"].hidden = !hasItem;
  refs["empty-rules"].hidden = hasItem;
  refs["rules-editor"].hidden = !hasItem;
  if (!item) return;

  refs["editor-title"].textContent = item.name || "未命名物资";
  refs["editor-path"].textContent = item.relativePath || "—";
  refs["item-enabled"].checked = item.enabled;
  for (const input of refs["item-editor"].querySelectorAll("[data-bind]")) input.value = item[input.dataset.bind] ?? "";
  const area = Math.max(1, Core.normalizeCells(item.shape.cells).length);
  refs["density-readout"].textContent = `单格价值 ¥${Math.round(Number(item.value || 0) / area).toLocaleString("zh-CN")}`;

  const url = previewUrl(item);
  refs["preview-image"].hidden = !url;
  refs["preview-fallback"].hidden = Boolean(url);
  refs["preview-size"].textContent = fileMap.has(item.relativePath) ? formatFileSize(fileMap.get(item.relativePath).size) : "需重新选择素材目录";
  if (url) {
    refs["preview-image"].src = url;
    refs["preview-image"].alt = `${item.name} 图片预览`;
    refs["preview-image"].onload = () => {
      const file = fileMap.get(item.relativePath);
      refs["preview-size"].textContent = `${refs["preview-image"].naturalWidth}×${refs["preview-image"].naturalHeight} · ${formatFileSize(file?.size || 0)}`;
    };
  } else refs["preview-image"].removeAttribute("src");

  renderShape(item);
  renderRules(item);
  renderValidation(item, result);
}

function renderMetrics(result = validation()) {
  const enabled = project.items.filter(item => item.enabled);
  refs["project-name"].value = project.projectName;
  refs["asset-prefix"].value = project.assetPrefix;
  refs["folder-name"].textContent = project.folderName ? `${project.folderName} · ${project.items.length} 张图片` : "支持 PNG、JPG、WEBP";
  refs["source-count"].textContent = project.items.length;
  refs["enabled-count"].textContent = enabled.length;
  refs["export-config"].disabled = false;
  refs["export-config"].classList.toggle("needs-attention", !result.valid);
  refs["export-config"].toggleAttribute("aria-invalid", !result.valid);
  refs["export-config"].dataset.issueCount = result.errors.length;
  refs["export-config"].title = result.valid
    ? `导出 ${enabled.length} 个物品的配置表`
    : `有 ${result.errors.length} 个问题，点击查看完整清单`;
  refs["project-summary"].textContent = project.items.length
    ? `${project.items.length} 张素材 · ${enabled.length} 项物资 · ${project.lootContainers.length} 个容器 · ${project.maps.length} 张地图 · ${result.errors.length} 个错误`
    : "等待选择素材目录";
}

function renderPages() {
  document.querySelectorAll("[data-config-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.configPage === activePage);
  });
  refs["items-page"].hidden = activePage !== "items";
  refs["containers-page"].hidden = activePage !== "containers";
  refs["maps-page"].hidden = activePage !== "maps";
}

function itemSelectOptions(selected) {
  return project.items.filter(item => item.enabled).map(item =>
    `<option value="${escapeHtml(item.itemId)}" ${item.itemId === selected ? "selected" : ""}>${escapeHtml(item.name)} · ${escapeHtml(item.itemId)}</option>`
  ).join("");
}

function containerSelectOptions(selected) {
  return project.lootContainers.map(container =>
    `<option value="${escapeHtml(container.id)}" ${container.id === selected ? "selected" : ""}>${escapeHtml(container.name)} · ${escapeHtml(container.id)}</option>`
  ).join("");
}

function renderLootContainers() {
  if (!currentLootContainer() && project.lootContainers.length) selectedContainerUid = project.lootContainers[0].uid;
  refs["loot-container-list"].innerHTML = project.lootContainers.map(container => `
    <button type="button" data-container-uid="${escapeHtml(container.uid)}" class="${container.uid === selectedContainerUid ? "active" : ""}">
      <img src="${escapeHtml(container.assetUri)}" alt=""><span><strong>${escapeHtml(container.name)}</strong><small>${escapeHtml(container.id)} · ${container.width}×${container.height} · ${container.loot.length} 项掉落</small></span>
    </button>`).join("") || `<div class="management-empty">尚未配置搜索容器</div>`;
  const container = currentLootContainer();
  refs["container-empty"].hidden = Boolean(container);
  refs["container-editor"].hidden = !container;
  if (!container) return;
  refs["container-editor-title"].textContent = container.name;
  for (const input of refs["container-editor"].querySelectorAll("[data-container-bind]")) {
    input.value = container[input.dataset.containerBind] ?? "";
  }
  if (!containerPreviewObjectUrl) refs["container-preview-image"].src = container.assetUri;
  refs["container-preview-image"].alt = `${container.name} 图片预览`;
  refs["container-grid-preview"].style.setProperty("--preview-cols", Math.max(1, Number(container.width) || 1));
  refs["container-grid-preview"].style.setProperty("--preview-rows", Math.max(1, Number(container.height) || 1));
  refs["container-loot-body"].innerHTML = container.loot.map((row, index) => `
    <tr>
      <td><select data-loot-index="${index}" data-loot-field="itemId">${itemSelectOptions(row.itemId)}</select></td>
      <td><input data-loot-index="${index}" data-loot-field="weight" data-number="number" type="number" min="0.01" value="${Number(row.weight)}"></td>
      <td><input data-loot-index="${index}" data-loot-field="minQuantity" data-number="integer" type="number" min="1" value="${Number(row.minQuantity)}"></td>
      <td><input data-loot-index="${index}" data-loot-field="maxQuantity" data-number="integer" type="number" min="1" value="${Number(row.maxQuantity)}"></td>
      <td><button class="row-delete" type="button" data-delete-loot="${index}" title="删除掉落项">×</button></td>
    </tr>`).join("") || `<tr><td colspan="5">尚未配置掉落物资</td></tr>`;
}

function renderMaps() {
  if (!currentMap() && project.maps.length) selectedMapUid = project.maps[0].uid;
  refs["map-config-list"].innerHTML = project.maps.map((map, index) => `
    <button type="button" data-map-uid="${escapeHtml(map.uid)}" class="${map.uid === selectedMapUid ? "active" : ""}">
      <span class="list-index">${String(index + 1).padStart(2, "0")}</span><span><strong>${escapeHtml(map.name)}</strong><small>${escapeHtml(map.id)} · ${map.width}×${map.height} · ${map.spawns.length} 个刷新组${map.isDefault ? " · 默认" : ""}</small></span>
    </button>`).join("") || `<div class="management-empty">尚未配置游戏地图</div>`;
  const map = currentMap();
  refs["map-empty"].hidden = Boolean(map);
  refs["map-editor"].hidden = !map;
  if (!map) return;
  refs["map-editor-title"].textContent = map.name;
  for (const input of refs["map-editor"].querySelectorAll("[data-map-bind]")) {
    if (input.type === "checkbox") input.checked = Boolean(map[input.dataset.mapBind]);
    else input.value = map[input.dataset.mapBind] ?? "";
  }
  const preview = refs["map-config-preview"];
  preview.style.setProperty("--preview-cols", Math.max(1, Number(map.width) || 1));
  preview.style.setProperty("--preview-rows", Math.max(1, Number(map.height) || 1));
  preview.innerHTML = map.spawns.map((spawn, index) => `
    <i class="map-preview-point ${spawn.type}" style="--px:${Number(spawn.x) || 0};--py:${Number(spawn.y) || 0}" title="${escapeHtml(spawn.id)}">${spawn.type === "container" ? "C" : "O"}${index + 1}</i>`).join("");
  refs["map-spawn-body"].innerHTML = map.spawns.map((spawn, index) => {
    const refsOptions = spawn.type === "container" ? containerSelectOptions(spawn.refId) : itemSelectOptions(spawn.refId);
    return `<tr>
      <td><input data-spawn-index="${index}" data-spawn-field="id" value="${escapeHtml(spawn.id)}"></td>
      <td><select data-spawn-index="${index}" data-spawn-field="type"><option value="outdoor" ${spawn.type === "outdoor" ? "selected" : ""}>露天物资</option><option value="container" ${spawn.type === "container" ? "selected" : ""}>搜索容器</option></select></td>
      <td><select data-spawn-index="${index}" data-spawn-field="refId">${refsOptions}</select></td>
      <td><input data-spawn-index="${index}" data-spawn-field="x" data-number="integer" type="number" min="0" value="${Number(spawn.x)}"></td>
      <td><input data-spawn-index="${index}" data-spawn-field="y" data-number="integer" type="number" min="0" value="${Number(spawn.y)}"></td>
      <td><input data-spawn-index="${index}" data-spawn-field="quantity" data-number="integer" type="number" min="1" value="${Number(spawn.quantity)}"></td>
      <td><button class="row-delete" type="button" data-delete-spawn="${index}" title="删除刷新点">×</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="7">尚未配置刷新点</td></tr>`;
}

function render() {
  const result = validation();
  renderPages();
  renderMetrics(result);
  renderList(result);
  renderEditor(result);
  renderLootContainers();
  renderMaps();
}

function formatFileSize(bytes) {
  if (!bytes) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function nextItemIndex() {
  let value = 1;
  const ids = new Set(project.items.map(item => item.itemId));
  while (ids.has(`itm_${String(value).padStart(4, "0")}`)) value++;
  return value - 1;
}

function relativePathFor(file) {
  const source = file.webkitRelativePath || file.name;
  const parts = source.replace(/\\/g, "/").split("/");
  return parts.length > 1 ? parts.slice(1).join("/") : parts[0];
}

function ingestFiles(fileList) {
  const images = [...fileList].filter(file => file.type.startsWith("image/") || IMAGE_PATTERN.test(file.name));
  if (!images.length) {
    showToast("所选目录中没有支持的图片文件", true);
    return;
  }
  const folderPath = images[0].webkitRelativePath || "";
  const folderName = folderPath.includes("/") ? folderPath.split("/")[0] : "已选择的素材";
  const existing = new Map(project.items.map(item => [item.relativePath, item]));
  let added = 0;
  let serialIndex = nextItemIndex();
  releasePreviews();
  fileMap.clear();
  for (const file of images) {
    const relativePath = relativePathFor(file);
    fileMap.set(relativePath, file);
    if (existing.has(relativePath)) continue;
    const item = Core.createItem({ fileName: file.name, relativePath }, serialIndex++);
    project.items.push(item);
    existing.set(relativePath, item);
    added++;
  }
  project.folderName = folderName;
  project.items.sort((a, b) => a.relativePath.localeCompare(b.relativePath, "zh-CN", { numeric: true }));
  if (!selectedUid && project.items.length) selectedUid = project.items[0].uid;
  currentPage = 1;
  scheduleSave();
  render();
  showToast(`已读取 ${images.length} 张图片${added ? `，新增 ${added} 个草稿` : "，已恢复图片预览"}`);
}

function updateCurrentField(target) {
  const item = currentItem();
  if (!item || !target.dataset.bind) return;
  const field = target.dataset.bind;
  const value = target.dataset.number === "integer"
    ? Math.max(0, Math.trunc(Number(target.value) || 0))
    : target.dataset.number === "number"
      ? Math.max(0, Number(target.value) || 0)
      : target.value;
  const previousValue = item[field];
  item[field] = value;
  const updatedReferences = field === "itemId" ? updateItemReferences(previousValue, value) : 0;
  item.reviewed = true;
  refs["editor-title"].textContent = item.name || "未命名物资";
  const area = Math.max(1, Core.normalizeCells(item.shape.cells).length);
  refs["density-readout"].textContent = `单格价值 ¥${Math.round(Number(item.value || 0) / area).toLocaleString("zh-CN")}`;
  scheduleSave();
  const result = validation();
  renderMetrics(result);
  renderList(result);
  renderValidation(item, result);
  if (updatedReferences) showToast(`物品 ID 已同步更新 ${updatedReferences} 处引用`);
}

function applyShapePreset(id) {
  const item = currentItem();
  const preset = Core.SHAPE_PRESETS.find(row => row.id === id);
  if (!item || !preset) return;
  item.shape = Core.clone(preset);
  item.reviewed = true;
  scheduleSave();
  render();
}

function applyRulePreset(id) {
  const item = currentItem();
  const preset = Core.RULE_PRESETS.find(row => row.id === id);
  if (!item || !preset) return;
  item.rule = Core.clone(preset);
  item.reviewed = true;
  scheduleSave();
  render();
}

function updateShapeDimensions() {
  const item = currentItem();
  if (!item) return;
  const width = Math.max(1, Math.min(6, Math.trunc(Number(refs["shape-width"].value) || 1)));
  const height = Math.max(1, Math.min(6, Math.trunc(Number(refs["shape-height"].value) || 1)));
  item.shape.width = width;
  item.shape.height = height;
  item.shape.cells = Core.normalizeCells(item.shape.cells).filter(([x, y]) => x < width && y < height);
  if (!item.shape.cells.length) item.shape.cells = [[0, 0]];
  syncShapeIdentity(item);
  item.reviewed = true;
  scheduleSave();
  render();
}

function toggleShapeCell(x, y) {
  const item = currentItem();
  if (!item) return;
  const key = `${x}:${y}`;
  const cells = new Map(Core.normalizeCells(item.shape.cells).map(cell => [cell.join(":"), cell]));
  if (cells.has(key)) {
    if (cells.size === 1) {
      showToast("形状至少需要保留一个格子", true);
      return;
    }
    cells.delete(key);
  } else cells.set(key, [x, y]);
  item.shape.cells = Core.normalizeCells([...cells.values()]);
  syncShapeIdentity(item);
  item.reviewed = true;
  scheduleSave();
  render();
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFileName(value) {
  return String(value || "物资配置").replace(/[\\/:*?"<>|]+/g, "_").trim() || "物资配置";
}

function timeStamp() {
  const now = new Date();
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
}

function saveProjectFile() {
  const payload = { ...project, savedAt: new Date().toISOString() };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  downloadBlob(blob, `${safeFileName(project.projectName)}-${timeStamp()}.inventory-project.json`);
  showToast("项目文件已保存，可用于继续编辑");
}

function exportConfig() {
  const check = validation();
  if (!check.valid) {
    refs["export-validation-list"].innerHTML = check.errors
      .map(message => `<li>${escapeHtml(message)}</li>`)
      .join("");
    refs["export-validation-dialog"].showModal();
    return;
  }
  try {
    const result = Core.buildExportFiles(project);
    const zipBytes = Core.createZip(result.files);
    downloadBlob(new Blob([zipBytes], { type: "application/zip" }), `${safeFileName(project.projectName)}-${timeStamp()}.zip`);
    showToast(`已导出 ${result.count} 个物品、${result.containerCount} 个容器和 ${result.mapCount} 张地图`);
  } catch (error) {
    showToast(error.message.split("\n")[0] || "配置导出失败", true);
  }
}

async function loadProjectFile(file) {
  try {
    const parsed = JSON.parse(await file.text());
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.items)) throw new Error("不是受支持的物资配置项目文件");
    project = sanitizeProject(parsed);
    selectedUid = project.items[0]?.uid || null;
    selectedContainerUid = project.lootContainers[0]?.uid || null;
    selectedMapUid = project.maps[0]?.uid || null;
    currentPage = 1;
    releasePreviews();
    fileMap.clear();
    scheduleSave();
    render();
    showToast(`已载入项目：${project.items.length} 个物资、${project.lootContainers.length} 个容器、${project.maps.length} 张地图`);
  } catch (error) {
    showToast(error.message || "项目文件载入失败", true);
  }
}

function resetCurrentItem() {
  const item = currentItem();
  if (!item || !window.confirm(`确认重置“${item.name}”的数值、形状和规则吗？`)) return;
  const index = project.items.indexOf(item);
  const fresh = Core.createItem({ fileName: item.fileName, relativePath: item.relativePath }, index);
  Object.assign(item, fresh, {
    uid: item.uid,
    enabled: item.enabled,
    itemId: item.itemId,
    nameKey: item.nameKey,
    assetId: item.assetId
  });
  scheduleSave();
  render();
  showToast("当前物品配置已重置");
}

refs["choose-folder"].addEventListener("click", () => refs["folder-input"].click());
refs["empty-choose-folder"].addEventListener("click", () => refs["folder-input"].click());
refs["folder-input"].addEventListener("change", event => {
  ingestFiles(event.target.files);
  event.target.value = "";
});
refs["load-project"].addEventListener("click", () => refs["project-input"].click());
refs["project-input"].addEventListener("change", event => {
  if (event.target.files[0]) loadProjectFile(event.target.files[0]);
  event.target.value = "";
});
refs["save-project"].addEventListener("click", saveProjectFile);
refs["export-config"].addEventListener("click", exportConfig);
refs["export-validation-close"].addEventListener("click", () => refs["export-validation-dialog"].close());
refs["export-validation-confirm"].addEventListener("click", () => refs["export-validation-dialog"].close());
document.querySelector(".config-tabs").addEventListener("click", event => {
  const button = event.target.closest("[data-config-page]");
  if (!button) return;
  activePage = button.dataset.configPage;
  renderPages();
});
refs["project-name"].addEventListener("input", event => {
  project.projectName = event.target.value;
  scheduleSave();
});
refs["asset-prefix"].addEventListener("input", event => {
  project.assetPrefix = event.target.value;
  scheduleSave();
  renderMetrics(validation());
});
refs["asset-search"].addEventListener("input", () => { currentPage = 1; renderList(validation()); });
refs["asset-filter"].addEventListener("change", () => { currentPage = 1; renderList(validation()); });
refs["page-prev"].addEventListener("click", () => { currentPage--; renderList(validation()); });
refs["page-next"].addEventListener("click", () => { currentPage++; renderList(validation()); });
refs["toggle-visible"].addEventListener("click", () => {
  const result = validation();
  const { pageItems } = visiblePage(result);
  const next = !pageItems.length || !pageItems.every(item => item.enabled);
  for (const item of pageItems) {
    item.enabled = next;
  }
  scheduleSave();
  render();
});

refs["item-enabled"].addEventListener("change", event => {
  const item = currentItem();
  if (!item) return;
  item.enabled = event.target.checked;
  scheduleSave();
  render();
});
refs["item-editor"].addEventListener("input", event => updateCurrentField(event.target));
refs["item-editor"].addEventListener("change", event => updateCurrentField(event.target));

refs["shape-presets"].addEventListener("click", event => {
  const button = event.target.closest("[data-shape-preset]");
  if (button) applyShapePreset(button.dataset.shapePreset);
});
refs["shape-grid"].addEventListener("click", event => {
  const button = event.target.closest(".shape-cell");
  if (button) toggleShapeCell(Number(button.dataset.x), Number(button.dataset.y));
});
refs["shape-width"].addEventListener("change", updateShapeDimensions);
refs["shape-height"].addEventListener("change", updateShapeDimensions);
refs["shape-rotate"].addEventListener("change", event => {
  const item = currentItem();
  if (!item) return;
  item.shape.allowRotate = event.target.checked && Core.hasDistinctRotation(item.shape.cells);
  item.reviewed = true;
  scheduleSave();
  render();
});
refs["shape-id"].addEventListener("input", event => {
  const item = currentItem();
  if (!item) return;
  item.shape.id = event.target.value;
  item.reviewed = true;
  scheduleSave();
  const result = validation();
  renderMetrics(result);
  renderList(result);
  renderValidation(item, result);
});

refs["rule-presets"].addEventListener("click", event => {
  const button = event.target.closest("[data-rule-preset]");
  if (button) applyRulePreset(button.dataset.rulePreset);
});
document.querySelectorAll("[data-rule]").forEach(input => input.addEventListener("change", event => {
  const item = currentItem();
  if (!item) return;
  item.rule[event.target.dataset.rule] = event.target.checked;
  syncRuleIdentity(item);
  item.reviewed = true;
  scheduleSave();
  render();
}));
refs["rule-id"].addEventListener("input", event => {
  const item = currentItem();
  if (!item) return;
  item.rule.id = event.target.value;
  item.reviewed = true;
  scheduleSave();
  const result = validation();
  renderMetrics(result);
  renderList(result);
  renderValidation(item, result);
});
refs["reset-item"].addEventListener("click", resetCurrentItem);

refs["add-loot-container"].addEventListener("click", () => {
  const container = Core.createLootContainer(project.lootContainers.length);
  project.lootContainers.push(container);
  for (const map of project.maps) {
    for (const spawn of map.spawns) {
      if (spawn.type === "container" && !spawn.refId) spawn.refId = container.id;
    }
  }
  selectedContainerUid = container.uid;
  containerPreviewObjectUrl = null;
  scheduleSave();
  render();
});
refs["loot-container-list"].addEventListener("click", event => {
  const button = event.target.closest("[data-container-uid]");
  if (!button) return;
  selectedContainerUid = button.dataset.containerUid;
  if (containerPreviewObjectUrl) URL.revokeObjectURL(containerPreviewObjectUrl);
  containerPreviewObjectUrl = null;
  renderLootContainers();
});
refs["delete-loot-container"].addEventListener("click", () => {
  const container = currentLootContainer();
  const affected = container ? project.maps.reduce((sum, map) =>
    sum + map.spawns.filter(spawn => spawn.type === "container" && spawn.refId === container.id).length, 0) : 0;
  const affectedText = affected ? `\n同时会删除地图中引用它的 ${affected} 个刷新点。` : "";
  if (!container || !window.confirm(`确认删除搜索容器“${container.name}”吗？${affectedText}`)) return;
  project.lootContainers = project.lootContainers.filter(candidate => candidate.uid !== container.uid);
  for (const map of project.maps) {
    map.spawns = map.spawns.filter(spawn => spawn.type !== "container" || spawn.refId !== container.id);
  }
  selectedContainerUid = project.lootContainers[0]?.uid || null;
  scheduleSave();
  render();
});
refs["container-editor"].addEventListener("input", event => {
  const container = currentLootContainer();
  const target = event.target;
  if (!container || !target.dataset.containerBind) return;
  const field = target.dataset.containerBind;
  const previousValue = container[field];
  container[field] = target.dataset.number === "integer" ? Math.max(0, Math.trunc(Number(target.value) || 0)) : target.value;
  const updatedReferences = field === "id" ? updateContainerReferences(previousValue, container[field]) : 0;
  refs["container-editor-title"].textContent = container.name || "未命名搜索容器";
  if (["width", "height"].includes(field)) {
    refs["container-grid-preview"].style.setProperty(`--preview-${field === "width" ? "cols" : "rows"}`, Math.max(1, Number(container[field]) || 1));
  }
  scheduleSave();
  if (updatedReferences) showToast(`容器 ID 已同步更新 ${updatedReferences} 个地图刷新点`);
});
refs["container-editor"].addEventListener("change", event => {
  if (event.target.matches("[data-container-bind]")) render();
});
refs["choose-container-image"].addEventListener("click", () => refs["container-image-input"].click());
refs["container-image-input"].addEventListener("change", event => {
  const file = event.target.files[0];
  const container = currentLootContainer();
  if (!file || !container) return;
  if (containerPreviewObjectUrl) URL.revokeObjectURL(containerPreviewObjectUrl);
  containerPreviewObjectUrl = URL.createObjectURL(file);
  container.assetUri = `../pic/容器/${file.name}`;
  refs["container-preview-image"].src = containerPreviewObjectUrl;
  scheduleSave();
  renderLootContainers();
  event.target.value = "";
});
refs["add-loot-row"].addEventListener("click", () => {
  const container = currentLootContainer();
  const item = project.items.find(candidate => candidate.enabled);
  if (!container || !item) {
    showToast("请先在物资页至少加入一个可导出物资", true);
    return;
  }
  container.loot.push({ itemId: item.itemId, weight: 100, minQuantity: 1, maxQuantity: 1 });
  scheduleSave();
  render();
});
refs["container-loot-body"].addEventListener("change", event => {
  const container = currentLootContainer();
  const index = Number(event.target.dataset.lootIndex);
  const field = event.target.dataset.lootField;
  if (!container || !Number.isInteger(index) || !field || !container.loot[index]) return;
  container.loot[index][field] = event.target.dataset.number === "integer"
    ? Math.max(1, Math.trunc(Number(event.target.value) || 1))
    : event.target.dataset.number === "number" ? Math.max(.01, Number(event.target.value) || .01) : event.target.value;
  scheduleSave();
  render();
});
refs["container-loot-body"].addEventListener("click", event => {
  const button = event.target.closest("[data-delete-loot]");
  const container = currentLootContainer();
  if (!button || !container) return;
  container.loot.splice(Number(button.dataset.deleteLoot), 1);
  scheduleSave();
  render();
});

refs["add-map"].addEventListener("click", () => {
  const map = Core.createMap(project.maps.length);
  if (project.maps.length) map.isDefault = false;
  project.maps.push(map);
  selectedMapUid = map.uid;
  scheduleSave();
  render();
});
refs["map-config-list"].addEventListener("click", event => {
  const button = event.target.closest("[data-map-uid]");
  if (!button) return;
  selectedMapUid = button.dataset.mapUid;
  renderMaps();
});
refs["delete-map"].addEventListener("click", () => {
  const map = currentMap();
  if (!map || !window.confirm(`确认删除地图“${map.name}”吗？`)) return;
  project.maps = project.maps.filter(candidate => candidate.uid !== map.uid);
  if (map.isDefault && project.maps[0]) project.maps[0].isDefault = true;
  selectedMapUid = project.maps[0]?.uid || null;
  scheduleSave();
  render();
});
refs["map-editor"].addEventListener("input", event => {
  const map = currentMap();
  const target = event.target;
  if (!map || !target.dataset.mapBind) return;
  const field = target.dataset.mapBind;
  if (target.type === "checkbox") map[field] = target.checked;
  else map[field] = target.dataset.number === "integer" ? Math.max(0, Math.trunc(Number(target.value) || 0)) : target.value;
  refs["map-editor-title"].textContent = map.name || "未命名地图";
  scheduleSave();
});
refs["map-editor"].addEventListener("change", event => {
  const map = currentMap();
  if (!map || !event.target.dataset.mapBind) return;
  if (event.target.dataset.mapBind === "isDefault" && event.target.checked) {
    project.maps.forEach(candidate => { candidate.isDefault = candidate.uid === map.uid; });
  }
  render();
});
refs["add-map-spawn"].addEventListener("click", () => {
  const map = currentMap();
  const item = project.items.find(candidate => candidate.enabled);
  const container = project.lootContainers[0];
  if (!map || (!item && !container)) {
    showToast("请先配置可引用的物资或搜索容器", true);
    return;
  }
  const index = map.spawns.length + 1;
  map.spawns.push({ id: `${map.id}_spawn_${String(index).padStart(2, "0")}`, type: item ? "outdoor" : "container", refId: item?.itemId || container.id, x: 0, y: 0, quantity: 1 });
  scheduleSave();
  render();
});
refs["map-spawn-body"].addEventListener("change", event => {
  const map = currentMap();
  const index = Number(event.target.dataset.spawnIndex);
  const field = event.target.dataset.spawnField;
  if (!map || !Number.isInteger(index) || !field || !map.spawns[index]) return;
  const spawn = map.spawns[index];
  spawn[field] = event.target.dataset.number === "integer" ? Math.max(0, Math.trunc(Number(event.target.value) || 0)) : event.target.value;
  if (field === "type") spawn.refId = spawn.type === "container" ? project.lootContainers[0]?.id || "" : project.items.find(item => item.enabled)?.itemId || "";
  if (field === "quantity") spawn.quantity = Math.max(1, spawn.quantity);
  scheduleSave();
  render();
});
refs["map-spawn-body"].addEventListener("click", event => {
  const button = event.target.closest("[data-delete-spawn]");
  const map = currentMap();
  if (!button || !map) return;
  map.spawns.splice(Number(button.dataset.deleteSpawn), 1);
  scheduleSave();
  render();
});

window.addEventListener("dragover", event => {
  if ([...event.dataTransfer.types].includes("Files")) event.preventDefault();
});
window.addEventListener("drop", event => {
  if (![...event.dataTransfer.types].includes("Files")) return;
  event.preventDefault();
  ingestFiles(event.dataTransfer.files);
});
window.addEventListener("beforeunload", releasePreviews);

populateStaticOptions();
if (project.items.length) selectedUid = project.items[0].uid;
render();
