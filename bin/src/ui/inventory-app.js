import {
  CONTAINER_LABELS,
  RARITIES,
  allowedContainerTypes,
  canPlace,
  canRotateItem,
  cellBounds,
  formatMoney,
  itemArea,
  itemAsset,
  itemCells,
  itemName
} from "../domain/inventory.js";
import {
  findFirstPlacement,
  optimizeLoadout,
  packAll,
  resolvePointerPlacement,
  resolveReplacementPlacement
} from "../packing/packer.js";
import { createRaidSeed, openLootContainer } from "../state/create-state.js";

const CELL = 44;
const SEARCH_TIME_BY_RARITY = {
  common: 400,
  uncommon: 550,
  rare: 700,
  epic: 900,
  legendary: 1150,
  mythic: 1450,
  prismatic: 1800
};
export class InventoryApp {
  constructor(config, state) {
    this.config = config;
    this.state = state;
    this.initialState = this.cloneState(state);
    this.refs = {};
    this.toastTimer = null;
    this.searchAnimations = new Map();
    this.searchGeneration = 0;
    this.searchSession = 0;
  }

  mount() {
    [
      "build-version", "build-status", "total-value", "safe-value", "used-cells", "gear-cost", "raid-timer",
      "rig-select", "backpack-select", "safe-select", "secure-threshold",
      "irregular-toggle", "rotate-button", "drop-button", "optimize-button", "selection-bar",
      "container-stack", "ground-grid", "ground-summary", "reset-button", "extract-button",
      "region-name", "map-select", "map-board", "map-summary", "loot-source-title", "loot-source-state",
      "open-container-button", "field-tip",
      "result-dialog", "dialog-close", "continue-button", "result-total", "result-secure",
      "result-net", "result-space", "result-grade", "toast"
    ].forEach(id => this.refs[id] = document.getElementById(id));
    this.refs["build-version"].textContent = `SCHEMA ${this.config.meta.schemaVersion} / ${this.config.meta.contentVersion}`;
    this.refs["build-status"].textContent = `${this.config.meta.sourceItemCount} ITEMS VALIDATED`;
    this.buildEquipmentSelects();
    this.buildMapSelect();
    this.bindControls();
    this.render();
    this.startTimer();
  }

  buildEquipmentSelects() {
    for (const type of ["rig", "backpack", "safe"]) {
      const select = this.refs[`${type}-select`];
      select.innerHTML = Object.values(this.config.containers)
        .filter(container => container.type === type)
        .map(container => `<option value="${container.id}">${container.name} · ${this.usableCells(container)}格 · ${formatMoney(container.value)}</option>`)
        .join("");
      select.value = this.state.equipment[type];
    }
  }

  buildMapSelect() {
    this.refs["map-select"].innerHTML = Object.values(this.config.maps)
      .map(map => `<option value="${map.id}">${this.escape(map.name)} · ${map.spawns.length}组刷新点</option>`)
      .join("");
    this.refs["map-select"].value = this.state.activeMapId;
  }

  bindControls() {
    for (const type of ["rig", "backpack", "safe"]) {
      this.refs[`${type}-select`].addEventListener("change", event => this.changeEquipment(type, event.target.value));
    }
    this.refs["secure-threshold"].addEventListener("input", event => {
      this.state.secureDensityThreshold = Math.max(0, Number(event.target.value) || 0);
    });
    this.refs["irregular-toggle"].addEventListener("change", event => this.changeShapeMode(event.target.checked));
    this.refs["rotate-button"].addEventListener("click", () => this.rotateSelected());
    this.refs["drop-button"].addEventListener("click", () => {
      const item = this.findItem(this.state.selectedId);
      if (item) this.dropToGround(item);
    });
    this.refs["optimize-button"].addEventListener("click", () => this.optimize());
    this.refs["reset-button"].addEventListener("click", () => this.resetState());
    this.refs["map-select"].addEventListener("change", event => this.selectMap(event.target.value));
    this.refs["open-container-button"].addEventListener("click", () => this.openActiveContainer());
    this.refs["extract-button"].addEventListener("click", () => this.showResult());
    this.refs["dialog-close"].addEventListener("click", () => this.refs["result-dialog"].close());
    this.refs["continue-button"].addEventListener("click", () => this.refs["result-dialog"].close());
    document.addEventListener("keydown", event => {
      if (event.key.toLowerCase() === "r" && !event.target.matches("input,select")) this.rotateSelected();
      if (event.key === "Escape") { this.state.selectedId = null; this.render(); }
    });
  }

  changeEquipment(type, containerId) {
    const previousEquipment = { ...this.state.equipment };
    const previousItems = this.state.items.map(item => ({ ...item }));
    const previousId = this.state.equipment[type];
    this.state.equipment[type] = containerId;
    const candidates = this.state.items.map(item => ({
      ...item,
      containerId: item.containerId === previousId ? containerId : item.containerId
    }));
    this.state.items = candidates;
    const requiredCells = candidates.reduce((sum, item) =>
      sum + itemArea(this.config, item, this.state.allowIrregular), 0);
    const availableCells = Object.values(this.state.equipment).reduce((sum, id) =>
      sum + this.usableCells(this.config.containers[id]), 0);
    const packed = requiredCells > availableCells
      ? null
      : packAll(this.config, this.state, candidates, { maxNodes: 120000, maxTimeMs: 300 });
    if (!packed) {
      this.state.equipment = previousEquipment;
      this.state.items = previousItems;
      this.message("新装备无法容纳当前物资", true);
    } else {
      this.state.items = packed;
      this.message(`已装备${this.config.containers[containerId].name}`);
    }
    this.buildEquipmentSelects();
    this.render();
  }

  changeShapeMode(enabled) {
    const previous = this.state.allowIrregular;
    this.state.allowIrregular = enabled;
    const packed = packAll(this.config, this.state, this.state.items, { maxNodes: 120000, maxTimeMs: 300 });
    if (!packed) {
      this.state.allowIrregular = previous;
      this.refs["irregular-toggle"].checked = previous;
      this.message("当前物资无法切换形状模式", true);
    } else {
      this.state.items = packed;
      this.message(enabled ? "异形物资已开启" : "物资已按矩形占格");
    }
    this.render();
  }

  render() {
    this.renderContainers();
    this.renderMap();
    this.renderGround();
    this.renderSummary();
    this.renderSelection();
  }

  renderContainers() {
    const stack = this.refs["container-stack"];
    stack.innerHTML = "";
    for (const type of ["rig", "pockets", "backpack", "safe"]) {
      const container = this.config.containers[this.state.equipment[type]];
      const section = document.createElement("section");
      section.className = `container-card ${type}`;
      const used = this.state.items.filter(item => item.containerId === container.id)
        .reduce((sum, item) => sum + itemArea(this.config, item, this.state.allowIrregular), 0);
      section.innerHTML = `
        <header><h3>${CONTAINER_LABELS[type]}<span>${container.name}</span></h3><b>${used}/${this.usableCells(container)}</b></header>
        <div class="grid-scroll"><div class="container-grid" data-container-id="${container.id}" style="--cols:${container.width};--rows:${container.height}"></div></div>
      `;
      const grid = section.querySelector(".container-grid");
      this.renderContainerCells(grid, container);
      this.state.items.filter(item => item.containerId === container.id).forEach(item => grid.appendChild(this.createItemElement(item)));
      stack.appendChild(section);
    }
  }

  activeLocation() {
    return this.state.worldLocations.find(location => location.id === this.state.activeSourceId) || null;
  }

  visibleGroundItems() {
    const sourceId = this.state.activeSourceId;
    return sourceId ? this.state.ground.filter(item => item.worldSourceId === sourceId) : [];
  }

  selectMap(mapId) {
    if (!this.config.maps[mapId]) return;
    this.interruptActiveSearch();
    this.state.activeMapId = mapId;
    this.state.activeSourceId = this.state.worldLocations.find(location => location.mapId === mapId)?.id || null;
    this.state.selectedId = null;
    this.render();
  }

  selectWorldSource(locationId) {
    const location = this.state.worldLocations.find(candidate => candidate.id === locationId);
    if (!location || location.mapId !== this.state.activeMapId) return;
    if (location.id !== this.state.activeSourceId) this.interruptActiveSearch();
    this.state.activeSourceId = location.id;
    this.state.selectedId = null;
    this.renderMap();
    this.renderGround();
    this.renderSelection();
  }

  async openActiveContainer() {
    const location = this.activeLocation();
    if (!location || location.type !== "container" || location.searched || location.searching) return;
    const generation = this.searchGeneration;
    const session = ++this.searchSession;
    const items = openLootContainer(this.config, this.state, location.id);
    const ordered = items.slice().sort((a, b) => a.y - b.y || a.x - b.x || a.instanceId.localeCompare(b.instanceId));
    const animation = this.searchAnimations.get(location.id) || { activeId: null, revealed: new Set(), total: ordered.length };
    location.searching = true;
    this.searchAnimations.set(location.id, animation);
    this.message(items.length ? (animation.revealed.size ? "继续搜索剩余物资" : "已确认占格，正在识别物资") : "容器内没有可用物资");
    this.renderMap();
    this.renderGround();
    await this.wait(450);
    for (const item of ordered.filter(item => !animation.revealed.has(item.instanceId))) {
      if (generation !== this.searchGeneration || session !== this.searchSession) return;
      animation.activeId = item.instanceId;
      this.renderGround();
      await this.wait(SEARCH_TIME_BY_RARITY[this.config.items[item.itemId].rarity]);
      if (generation !== this.searchGeneration || session !== this.searchSession) return;
      animation.revealed.add(item.instanceId);
      animation.activeId = null;
      this.renderGround();
    }
    if (generation !== this.searchGeneration || session !== this.searchSession) return;
    delete location.searching;
    location.searched = true;
    this.searchAnimations.delete(location.id);
    this.message(items.length ? `已搜索 ${this.config.lootContainers[location.refId].name}` : "容器内没有可用物资");
    this.renderMap();
    this.renderGround();
  }

  renderMap() {
    const map = this.config.maps[this.state.activeMapId];
    if (!map) return;
    this.refs["map-select"].value = map.id;
    this.refs["region-name"].textContent = map.name;
    const board = this.refs["map-board"];
    board.innerHTML = "";
    board.style.setProperty("--map-cols", map.width);
    board.style.setProperty("--map-rows", map.height);
    const locations = this.state.worldLocations.filter(location => location.mapId === map.id);
    for (const location of locations) {
      const button = document.createElement("button");
      const isContainer = location.type === "container";
      const definition = isContainer ? this.config.lootContainers[location.refId] : this.config.items[location.refId];
      const name = isContainer ? definition.name : itemName(this.config, { itemId: location.refId });
      const sourceItems = this.state.ground.filter(item => item.worldSourceId === location.id);
      const progress = this.searchAnimations.get(location.id);
      const depleted = location.searched && !sourceItems.length;
      button.type = "button";
      button.className = `map-point ${isContainer ? "container-point" : "outdoor-point"} ${location.searching ? "searching" : location.searched ? "opened" : location.opened ? "partial" : "sealed"} ${depleted ? "depleted" : ""} ${location.id === this.state.activeSourceId ? "active" : ""}`;
      button.style.cssText = `--mx:${location.mapX};--my:${location.mapY}`;
      button.dataset.locationId = location.id;
      button.setAttribute("aria-label", `${name}${isContainer && !location.opened ? "，内容未知" : progress ? `，已识别 ${progress.revealed.size}/${progress.total}` : ""}`);
      const image = document.createElement("img");
      image.src = isContainer ? definition.assetUri : itemAsset(this.config, { itemId: location.refId });
      image.alt = "";
      image.draggable = false;
      const label = document.createElement("span");
      label.textContent = location.searching
        ? `${name} · 搜索中`
        : progress ? `${name} · 待继续`
          : isContainer && !location.opened ? `${name} · 未搜索`
            : depleted ? `${name} · 已搜空` : name;
      button.append(image, label);
      button.addEventListener("click", () => this.selectWorldSource(location.id));
      board.appendChild(button);
    }
    const opened = locations.filter(location => location.type === "container" && location.searched).length;
    const containers = locations.filter(location => location.type === "container").length;
    const outdoors = locations.filter(location => location.type === "outdoor").length;
    this.refs["map-summary"].textContent = `${outdoors} 个露天点 · ${opened}/${containers} 个容器已搜索`;
  }

  renderContainerCells(grid, container) {
    for (let y = 0; y < container.height; y++) {
      for (let x = 0; x < container.width; x++) {
        const zone = container.zones[y][x];
        const cell = document.createElement("div");
        cell.className = `grid-cell ${zone ? "" : "blocked"}`;
        cell.style.cssText = `--x:${x};--y:${y}`;
        grid.appendChild(cell);
        if (zone && x < container.width - 1 && container.zones[y][x + 1] && container.zones[y][x + 1] !== zone) {
          grid.appendChild(this.separator("vertical", x, y));
        }
        if (zone && y < container.height - 1 && container.zones[y + 1][x] && container.zones[y + 1][x] !== zone) {
          grid.appendChild(this.separator("horizontal", x, y));
        }
      }
    }
  }

  separator(direction, x, y) {
    const element = document.createElement("i");
    element.className = `zone-separator ${direction}`;
    element.style.cssText = `--x:${x};--y:${y}`;
    return element;
  }

  createItemElement(item, ghost = false) {
    const definition = this.config.items[item.itemId];
    const cells = itemCells(this.config, item, this.state.allowIrregular);
    const bounds = cellBounds(cells);
    const element = document.createElement("div");
    element.className = `grid-item rarity-${definition.rarity} ${this.state.selectedId === item.instanceId ? "selected" : ""} ${ghost ? "drag-ghost" : ""}`;
    element.dataset.instanceId = item.instanceId;
    element.style.cssText = `--x:${ghost ? 0 : item.x};--y:${ghost ? 0 : item.y};--w:${bounds.width};--h:${bounds.height};--rarity:${RARITIES[definition.rarity].color}`;
    cells.forEach(([x, y]) => {
      const cell = document.createElement("span");
      cell.className = "item-cell";
      cell.style.cssText = `--cx:${x};--cy:${y}`;
      element.appendChild(cell);
    });
    const asset = itemAsset(this.config, item);
    if (asset) {
      const visualRotation = canRotateItem(this.config, item, this.state.allowIrregular) ? item.rotation : 0;
      element.classList.add("has-image");
      if (visualRotation % 2) element.classList.add("image-rotated");
      const image = document.createElement("img");
      image.className = "item-image";
      image.src = asset;
      image.alt = itemName(this.config, item);
      image.draggable = false;
      image.style.setProperty("--image-rotation", `${visualRotation * 90}deg`);
      image.addEventListener("error", () => { image.remove(); element.classList.remove("has-image", "image-rotated"); });
      element.appendChild(image);
    }
    const text = document.createElement("div");
    text.className = "item-text";
    text.innerHTML = `<strong>${this.escape(itemName(this.config, item))}</strong><small>${formatMoney(definition.value)}</small>`;
    element.appendChild(text);
    if (!ghost) {
      element.addEventListener("click", event => {
        event.stopPropagation();
        if (event.detail === 2) {
          if (this.state.ground.some(candidate => candidate.instanceId === item.instanceId)) this.autoPickup(item);
          else this.dropToGround(item);
        } else {
          this.state.selectedId = item.instanceId;
          this.renderSelection();
          document.querySelectorAll(".grid-item.selected").forEach(node => node.classList.remove("selected"));
          document.querySelectorAll(`[data-instance-id="${CSS.escape(item.instanceId)}"]`).forEach(node => node.classList.add("selected"));
        }
      });
      element.addEventListener("pointerdown", event => this.beginDrag(event, item));
    }
    return element;
  }

  renderGround() {
    const grid = this.refs["ground-grid"];
    grid.innerHTML = "";
    const location = this.activeLocation();
    const openButton = this.refs["open-container-button"];
    if (!location) {
      this.refs["loot-source-title"].textContent = "未选择搜索点";
      this.refs["loot-source-state"].textContent = "等待选择";
      this.refs["ground-summary"].textContent = "0 件物资";
      this.refs["field-tip"].textContent = "在地图上选择露天物资或搜索容器。";
      openButton.hidden = true;
      grid.className = "ground-grid empty-source";
      grid.style.height = "220px";
      return;
    }

    const isContainer = location.type === "container";
    const searchAnimation = this.searchAnimations.get(location.id);
    const definition = isContainer ? this.config.lootContainers[location.refId] : this.config.items[location.refId];
    const sourceName = isContainer ? definition.name : `${itemName(this.config, { itemId: location.refId })} · 露天点`;
    this.refs["loot-source-title"].textContent = sourceName;
    this.refs["loot-source-state"].textContent = location.searching
      ? `搜索中 ${searchAnimation?.revealed.size || 0}/${searchAnimation?.total || 0}`
      : searchAnimation ? `已识别 ${searchAnimation.revealed.size}/${searchAnimation.total}`
        : isContainer ? (location.searched ? "已开启" : "内容未知") : "露天物资";
    this.refs["loot-source-state"].className = `source-state ${location.searching ? "searching" : searchAnimation ? "partial" : location.searched ? "opened" : "sealed"}`;
    openButton.hidden = !isContainer || location.searched || location.searching;
    openButton.querySelector("span").textContent = searchAnimation ? "继续搜索" : "搜索容器";
    if (isContainer && !location.opened) {
      grid.className = "ground-grid sealed-grid";
      grid.style.height = "220px";
      grid.style.removeProperty("--ground-cols");
      grid.style.removeProperty("--ground-rows");
      this.refs["ground-summary"].textContent = "容器尚未搜索，内部物资不可见";
      this.refs["field-tip"].textContent = "搜索后将按掉落池生成本局内容，开启前不会显示物资信息。";
      return;
    }

    const dimensions = this.groundDimensions();
    const cols = dimensions.cols;
    const sourceItems = this.visibleGroundItems();
    grid.className = `ground-grid ${dimensions.fixed ? "fixed-source" : "infinite-source"}`;
    grid.style.setProperty("--ground-cols", cols);
    if (dimensions.fixed) grid.style.setProperty("--ground-rows", dimensions.rows);
    else grid.style.removeProperty("--ground-rows");
    const occupied = new Set();
    let maxRow = dimensions.fixed ? dimensions.rows : 10;
    for (const item of sourceItems) {
      const preferred = { x: item.x, y: item.y, rotation: item.rotation };
      const placement = this.canPlaceOnGround(item, preferred, cols, occupied)
        ? preferred
        : this.findGroundPlacement(item, cols, occupied);
      if (!placement) continue;
      Object.assign(item, placement);
      for (const [dx, dy] of itemCells(this.config, item, this.state.allowIrregular)) occupied.add(`${placement.x + dx},${placement.y + dy}`);
      const element = this.createItemElement(item);
      if (searchAnimation && !searchAnimation.revealed.has(item.instanceId)) {
        element.classList.add("search-concealed");
        if (searchAnimation.activeId === item.instanceId) {
          element.classList.add("search-active");
          const scanner = document.createElement("span");
          scanner.className = "item-search-spinner";
          scanner.innerHTML = "<i></i><b>搜索中</b>";
          element.appendChild(scanner);
        }
      }
      grid.appendChild(element);
      maxRow = Math.max(maxRow, placement.y + cellBounds(itemCells(this.config, item, this.state.allowIrregular)).height + 4);
    }
    grid.style.height = `${maxRow * CELL}px`;
    const value = sourceItems.reduce((sum, item) => sum + this.config.items[item.itemId].value, 0);
    this.refs["ground-summary"].textContent = searchAnimation
      ? `${sourceItems.length} 个占格轮廓 · 已识别 ${searchAnimation.revealed.size}/${searchAnimation.total}`
      : `${sourceItems.length} 件 · 当前搜索点估值 ${formatMoney(value)}`;
    this.refs["field-tip"].textContent = searchAnimation
      ? location.searching
        ? "正在按容器位置逐行搜索，可随时切换资源点中断。"
        : "搜索已中断，已识别物资保持可见，继续搜索会从当前未完成物资重新开始。"
      : dimensions.fixed
        ? `${definition.width}×${definition.height} 固定容器空间，可双击拾取或拖入携行区。`
      : "露天物资点使用开放地面空间，可双击拾取或拖入携行区。";
  }

  groundDimensions() {
    const location = this.activeLocation();
    if (location?.type === "container" && location.opened) {
      const definition = this.config.lootContainers[location.refId];
      return { cols: definition.width, rows: definition.height, fixed: true };
    }
    return {
      cols: Math.max(7, Math.floor((this.refs["ground-grid"].clientWidth || 360) / CELL)),
      rows: Infinity,
      fixed: false
    };
  }

  findGroundPlacement(item, cols, occupied) {
    const dimensions = this.groundDimensions();
    const maxRows = dimensions.fixed ? dimensions.rows : Infinity;
    for (const rotation of [item.rotation, (item.rotation + 1) % 4]) {
      const bounds = cellBounds(itemCells(this.config, item, this.state.allowIrregular, rotation));
      for (let y = 0; y <= maxRows - bounds.height; y++) {
        for (let x = 0; x <= cols - bounds.width; x++) {
          const pose = { x, y, rotation };
          if (this.canPlaceOnGround(item, pose, cols, occupied)) return pose;
        }
      }
    }
    return null;
  }

  canPlaceOnGround(item, pose, cols, occupied = this.groundOccupancy(item.instanceId)) {
    if (!Number.isInteger(pose.x) || !Number.isInteger(pose.y) || pose.x < 0 || pose.y < 0) return false;
    const dimensions = this.groundDimensions();
    return itemCells(this.config, item, this.state.allowIrregular, pose.rotation).every(([dx, dy]) => {
      const x = pose.x + dx;
      const y = pose.y + dy;
      return x >= 0 && x < cols && y >= 0 && y < dimensions.rows && !occupied.has(`${x},${y}`);
    });
  }

  groundOccupancy(excludeIds = null) {
    const excluded = excludeIds instanceof Set
      ? excludeIds
      : new Set(Array.isArray(excludeIds) ? excludeIds : [excludeIds].filter(Boolean));
    const occupied = new Set();
    for (const item of this.visibleGroundItems()) {
      if (excluded.has(item.instanceId) || !Number.isInteger(item.x) || !Number.isInteger(item.y)) continue;
      for (const [dx, dy] of itemCells(this.config, item, this.state.allowIrregular)) {
        occupied.add(`${item.x + dx},${item.y + dy}`);
      }
    }
    return occupied;
  }

  resolveGroundPlacement(item, pointerCell, grabCell, excludeIds = [item.instanceId]) {
    const cols = this.groundDimensions().cols;
    const occupied = this.groundOccupancy(excludeIds);
    for (const rotation of [item.rotation, (item.rotation + 1) % 4]) {
      let best = null;
      for (const [anchorX, anchorY] of itemCells(this.config, item, this.state.allowIrregular, rotation)) {
        for (const [offsetX, offsetY] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const pose = {
            x: pointerCell.x - anchorX + offsetX,
            y: pointerCell.y - anchorY + offsetY,
            rotation
          };
          if (!this.canPlaceOnGround(item, pose, cols, occupied)) continue;
          const score = (Math.abs(offsetX) + Math.abs(offsetY)) * 4 +
            Math.abs(anchorX - grabCell.x) + Math.abs(anchorY - grabCell.y);
          if (!best || score < best.score) best = { ...pose, rotated: rotation !== item.rotation, score };
        }
      }
      if (best) return best;
    }
    return null;
  }

  resolveSwapGroundPlacement(item, preferredCell, excludeIds) {
    const nearby = this.resolveGroundPlacement(item, preferredCell, { x: 0, y: 0 }, excludeIds);
    if (nearby) return nearby;

    const dimensions = this.groundDimensions();
    const cols = dimensions.cols;
    const occupied = this.groundOccupancy(excludeIds);
    const rotations = [item.rotation, (item.rotation + 1) % 4];
    const maxOccupiedY = this.visibleGroundItems().reduce((max, groundItem) => {
      if (excludeIds.includes(groundItem.instanceId) || !Number.isInteger(groundItem.y)) return max;
      const bounds = cellBounds(itemCells(this.config, groundItem, this.state.allowIrregular));
      return Math.max(max, groundItem.y + bounds.height);
    }, 0);
    const searchRows = dimensions.fixed ? dimensions.rows - 1 : Math.max(preferredCell.y + 8, maxOccupiedY + 8);
    let best = null;
    for (const rotation of rotations) {
      const bounds = cellBounds(itemCells(this.config, item, this.state.allowIrregular, rotation));
      for (let y = 0; y <= searchRows; y++) {
        for (let x = 0; x <= cols - bounds.width; x++) {
          const pose = { x, y, rotation };
          if (!this.canPlaceOnGround(item, pose, cols, occupied)) continue;
          const score = Math.abs(x - preferredCell.x) + Math.abs(y - preferredCell.y) +
            (rotation === item.rotation ? 0 : 0.25);
          if (!best || score < best.score) best = { ...pose, rotated: rotation !== item.rotation, score };
        }
      }
    }
    return best;
  }

  renderSummary() {
    const total = this.state.items.reduce((sum, item) => sum + this.config.items[item.itemId].value, 0);
    const safeId = this.state.equipment.safe;
    const safe = this.state.items.filter(item => item.containerId === safeId).reduce((sum, item) => sum + this.config.items[item.itemId].value, 0);
    const used = this.state.items.reduce((sum, item) => sum + itemArea(this.config, item, this.state.allowIrregular), 0);
    const capacity = Object.values(this.state.equipment).reduce((sum, id) => sum + this.usableCells(this.config.containers[id]), 0);
    const gear = ["rig", "backpack", "safe"]
      .reduce((sum, type) => sum + this.config.containers[this.state.equipment[type]].value, 0);
    this.refs["total-value"].textContent = formatMoney(total);
    this.refs["safe-value"].textContent = formatMoney(safe);
    this.refs["used-cells"].textContent = `${used} / ${capacity}`;
    this.refs["gear-cost"].textContent = formatMoney(gear);
    const minutes = Math.floor(this.state.raidSeconds / 60).toString().padStart(2, "0");
    const seconds = (this.state.raidSeconds % 60).toString().padStart(2, "0");
    this.refs["raid-timer"].textContent = `${minutes}:${seconds}`;
    this.refs["secure-threshold"].value = this.state.secureDensityThreshold;
    this.refs["irregular-toggle"].checked = this.state.allowIrregular;
  }

  renderSelection() {
    const item = this.findItem(this.state.selectedId);
    this.refs["rotate-button"].disabled = !item || !canRotateItem(this.config, item, this.state.allowIrregular);
    this.refs["drop-button"].disabled = !item || this.state.ground.includes(item);
    if (!item) {
      this.refs["selection-bar"].textContent = "选择物资查看详情";
      return;
    }
    const definition = this.config.items[item.itemId];
    const allowed = allowedContainerTypes(this.config, item).map(type => CONTAINER_LABELS[type]).join(" / ");
    this.refs["selection-bar"].innerHTML = `<b style="color:${RARITIES[definition.rarity].color}">${this.escape(itemName(this.config, item))}</b><span>${RARITIES[definition.rarity].label} · ${itemArea(this.config, item, this.state.allowIrregular)}格 · ${formatMoney(definition.value)} · ${definition.weight}kg · 可放 ${allowed}</span>`;
  }

  beginDrag(event, item) {
    if (event.button !== 0) return;
    event.preventDefault();
    this.state.selectedId = item.instanceId;
    const source = event.target.closest(".grid-item");
    const rect = source.getBoundingClientRect();
    const grabCell = {
      x: Math.max(0, Math.floor((event.clientX - rect.left) / CELL)),
      y: Math.max(0, Math.floor((event.clientY - rect.top) / CELL))
    };
    const start = { x: event.clientX, y: event.clientY };
    let dragging = false;
    let ghost = null;
    let candidate = null;
    let groundCandidate = null;
    let swapCandidate = null;

    const cleanup = () => {
      ghost?.remove();
      document.querySelectorAll(".drop-preview").forEach(node => node.remove());
      document.querySelectorAll(".drop-valid,.drop-invalid").forEach(node => node.classList.remove("drop-valid", "drop-invalid"));
      document.querySelectorAll(".swap-target").forEach(node => node.classList.remove("swap-target"));
    };

    const move = pointer => {
      if (!dragging && Math.hypot(pointer.clientX - start.x, pointer.clientY - start.y) < 5) return;
      if (!dragging) {
        dragging = true;
        ghost = this.createItemElement(item, true);
        document.body.appendChild(ghost);
      }
      ghost.style.left = `${pointer.clientX}px`;
      ghost.style.top = `${pointer.clientY}px`;
      cleanupTargets();
      candidate = null;
      groundCandidate = null;
      swapCandidate = null;
      const target = this.itemAtPoint(pointer.clientX, pointer.clientY, item);
      if (target && this.state.ground.includes(target) !== this.state.ground.includes(item)) {
        swapCandidate = this.resolveCrossSwap(item, target);
      }
      const grid = this.containerGridAt(pointer.clientX, pointer.clientY);
      if (swapCandidate) {
        document.querySelectorAll(`[data-instance-id="${CSS.escape(target.instanceId)}"]`)
          .forEach(node => node.classList.add("swap-target"));
        this.renderSwapPreviews(swapCandidate);
        const destination = this.state.ground.includes(item) ? grid : this.refs["ground-grid"];
        destination?.classList.add("drop-valid");
        ghost.style.opacity = ".18";
      } else if (grid) {
        const pointerCell = this.pointerCell(pointer.clientX, pointer.clientY, grid);
        candidate = resolvePointerPlacement(this.config, this.state, item, grid.dataset.containerId, pointerCell, grabCell);
        grid.classList.add(candidate ? "drop-valid" : "drop-invalid");
        ghost.style.opacity = candidate ? ".18" : ".88";
        if (candidate) grid.appendChild(this.createDropPreview(item, candidate));
      } else if (this.groundAt(pointer.clientX, pointer.clientY)) {
        const pointerCell = this.pointerCell(pointer.clientX, pointer.clientY, this.refs["ground-grid"]);
        groundCandidate = this.resolveGroundPlacement(item, pointerCell, grabCell);
        this.refs["ground-grid"].classList.add(groundCandidate ? "drop-valid" : "drop-invalid");
        ghost.style.opacity = groundCandidate ? ".2" : ".88";
        if (groundCandidate) this.refs["ground-grid"].appendChild(this.createDropPreview(item, groundCandidate));
      } else {
        ghost.style.opacity = ".88";
      }
    };

    const cleanupTargets = () => {
      document.querySelectorAll(".drop-preview").forEach(node => node.remove());
      document.querySelectorAll(".drop-valid,.drop-invalid").forEach(node => node.classList.remove("drop-valid", "drop-invalid"));
      document.querySelectorAll(".swap-target").forEach(node => node.classList.remove("swap-target"));
    };

    const up = pointer => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      if (!dragging) return;
      const grid = this.containerGridAt(pointer.clientX, pointer.clientY);
      const onGround = this.groundAt(pointer.clientX, pointer.clientY);
      const target = this.itemAtPoint(pointer.clientX, pointer.clientY, item);
      const shouldSwap = swapCandidate && target?.instanceId === swapCandidate.target.instanceId;
      cleanup();
      if (shouldSwap) this.performCrossSwap(swapCandidate);
      else if (onGround && groundCandidate) {
        if (this.state.ground.includes(item)) this.moveGroundItem(item, groundCandidate);
        else this.dropToGround(item, groundCandidate);
      }
      else if (grid && candidate) this.moveItem(item, candidate);
    };

    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up, { once: true });
  }

  itemAtPoint(x, y, sourceItem) {
    for (const node of document.elementsFromPoint(x, y)) {
      const element = node.closest?.(".grid-item[data-instance-id]");
      if (!element || element.classList.contains("drag-ghost") || element.classList.contains("drop-preview")) continue;
      const target = this.findItem(element.dataset.instanceId);
      if (target && target.instanceId !== sourceItem.instanceId) return target;
    }
    return null;
  }

  resolveCrossSwap(source, target) {
    const sourceOnGround = this.state.ground.includes(source);
    const targetOnGround = this.state.ground.includes(target);
    if (sourceOnGround === targetOnGround) return null;

    if (sourceOnGround) {
      const sourcePose = resolveReplacementPlacement(
        this.config,
        this.state,
        source,
        target,
        { x: target.x, y: target.y },
        { x: 0, y: 0 }
      );
      const targetPose = this.resolveSwapGroundPlacement(
        target,
        { x: source.x, y: source.y },
        [source.instanceId]
      );
      return sourcePose && targetPose ? { source, target, sourcePose, targetPose, sourceOnGround } : null;
    }

    const targetPose = resolveReplacementPlacement(
      this.config,
      this.state,
      target,
      source,
      { x: source.x, y: source.y },
      { x: 0, y: 0 }
    );
    const sourcePose = this.resolveSwapGroundPlacement(
      source,
      { x: target.x, y: target.y },
      [target.instanceId]
    );
    return sourcePose && targetPose ? { source, target, sourcePose, targetPose, sourceOnGround } : null;
  }

  renderSwapPreviews(swap) {
    const sourceDestination = swap.sourceOnGround
      ? document.querySelector(`.container-grid[data-container-id="${CSS.escape(swap.sourcePose.containerId)}"]`)
      : this.refs["ground-grid"];
    const targetDestination = swap.sourceOnGround
      ? this.refs["ground-grid"]
      : document.querySelector(`.container-grid[data-container-id="${CSS.escape(swap.targetPose.containerId)}"]`);
    sourceDestination?.appendChild(this.createDropPreview(swap.source, swap.sourcePose));
    targetDestination?.appendChild(this.createDropPreview(swap.target, swap.targetPose));
  }

  performCrossSwap({ source, target, sourcePose, targetPose, sourceOnGround }) {
    if (sourceOnGround) {
      const worldSourceId = source.worldSourceId;
      this.state.ground = this.state.ground.filter(item => item.instanceId !== source.instanceId);
      this.state.items = this.state.items.filter(item => item.instanceId !== target.instanceId);
      this.state.items.push(Object.assign(source, sourcePose, { source: "carried", worldSourceId: null }));
      this.state.ground.push(Object.assign(target, targetPose, { source: "ground", containerId: null, worldSourceId }));
    } else {
      const worldSourceId = target.worldSourceId;
      this.state.items = this.state.items.filter(item => item.instanceId !== source.instanceId);
      this.state.ground = this.state.ground.filter(item => item.instanceId !== target.instanceId);
      this.state.ground.push(Object.assign(source, sourcePose, { source: "ground", containerId: null, worldSourceId }));
      this.state.items.push(Object.assign(target, targetPose, { source: "carried", worldSourceId: null }));
    }
    this.state.selectedId = source.instanceId;
    this.message(`已交换 ${itemName(this.config, source)} 与 ${itemName(this.config, target)}`);
    this.render();
  }

  createDropPreview(item, pose) {
    const preview = this.createItemElement({ ...item, ...pose }, true);
    preview.classList.remove("drag-ghost");
    preview.classList.add("drop-preview");
    if (pose.rotated) preview.classList.add("auto-rotated");
    preview.style.setProperty("--x", pose.x);
    preview.style.setProperty("--y", pose.y);
    return preview;
  }

  containerGridAt(x, y) {
    return document.elementsFromPoint(x, y).map(node => node.closest?.(".container-grid")).find(Boolean) || null;
  }

  groundAt(x, y) {
    return document.elementsFromPoint(x, y).some(node => node.closest?.("#ground-grid"));
  }

  pointerCell(x, y, grid) {
    const rect = grid.getBoundingClientRect();
    return { x: Math.floor((x - rect.left) / CELL), y: Math.floor((y - rect.top) / CELL) };
  }

  moveItem(item, pose) {
    if (!canPlace(this.config, this.state, item, pose)) {
      this.message("该位置无法放置", true);
      return;
    }
    if (this.state.ground.includes(item)) {
      this.state.ground = this.state.ground.filter(candidate => candidate.instanceId !== item.instanceId);
      this.state.items.push(item);
    }
    Object.assign(item, pose, { source: "carried", worldSourceId: null });
    this.message(`已放入${this.config.containers[pose.containerId].name}`);
    this.render();
  }

  autoPickup(item) {
    if (!this.state.ground.includes(item)) return;
    const definition = this.config.items[item.itemId];
    const density = definition.value / itemArea(this.config, item, this.state.allowIrregular);
    const preferences = density > this.state.secureDensityThreshold && allowedContainerTypes(this.config, item).includes("safe")
      ? ["safe", "backpack", "rig", "pockets"]
      : ["backpack", "rig", "pockets", "safe"];
    const direct = findFirstPlacement(this.config, this.state, item, preferences);
    if (direct) {
      this.state.ground = this.state.ground.filter(candidate => candidate.instanceId !== item.instanceId);
      this.state.items.push(Object.assign(item, direct, { source: "carried", worldSourceId: null }));
      this.message(`已拾取 ${itemName(this.config, item)}`);
      this.render();
      return;
    }
    const packed = packAll(this.config, this.state, [...this.state.items, item], {
      requiredPickupId: item.instanceId,
      pickupPreferences: preferences,
      maxNodes: 160000,
      maxTimeMs: 350
    });
    if (!packed) {
      this.message("整理后仍没有足够空间", true);
      return;
    }
    this.state.items = packed.map(candidate => ({ ...candidate, source: "carried", worldSourceId: null }));
    this.state.ground = this.state.ground.filter(candidate => candidate.instanceId !== item.instanceId);
    this.message(`已整理并拾取 ${itemName(this.config, item)}`);
    this.render();
  }

  dropToGround(item, pose = null) {
    if (!this.state.items.includes(item)) return;
    const location = this.activeLocation();
    if (!location || (location.type === "container" && !location.opened)) {
      this.message("请先选择可用的露天点或已开启容器", true);
      return;
    }
    const placement = pose || this.findGroundPlacement(
      item,
      this.groundDimensions().cols,
      this.groundOccupancy(item.instanceId)
    );
    if (!placement) {
      this.message("当前搜索容器没有足够空间", true);
      return;
    }
    this.state.items = this.state.items.filter(candidate => candidate.instanceId !== item.instanceId);
    this.state.ground.push(Object.assign(item, {
      source: "ground",
      containerId: null,
      worldSourceId: location.id,
      x: placement.x,
      y: placement.y,
      rotation: placement.rotation
    }));
    this.state.selectedId = null;
    this.message(`已将 ${itemName(this.config, item)} 放到地面`);
    this.render();
  }

  moveGroundItem(item, pose) {
    if (!this.state.ground.includes(item)) return;
    Object.assign(item, pose, { source: "ground", containerId: null });
    this.state.selectedId = item.instanceId;
    this.message(`已移动 ${itemName(this.config, item)}`);
    this.render();
  }

  rotateSelected() {
    const item = this.findItem(this.state.selectedId);
    if (!item) return;
    if (!canRotateItem(this.config, item, this.state.allowIrregular)) {
      this.message("该物资旋转后占格不变，无需旋转");
      return;
    }
    const rotation = (item.rotation + 1) % 4;
    if (this.state.ground.includes(item)) {
      const currentPose = { x: item.x, y: item.y, rotation };
      if (this.canPlaceOnGround(item, currentPose, this.groundDimensions().cols)) {
        item.rotation = rotation;
        this.render();
        return;
      }
      this.message("当前搜索点无法完成旋转", true);
      return;
    }
    const currentPose = { containerId: item.containerId, x: item.x, y: item.y, rotation };
    if (canPlace(this.config, this.state, item, currentPose)) {
      item.rotation = rotation;
      this.render();
      return;
    }
    const type = this.config.containers[item.containerId].type;
    const copy = { ...item, rotation };
    const pose = findFirstPlacement(this.config, this.state, copy, [type]);
    if (!pose) {
      this.message("当前携行空间无法完成旋转", true);
      return;
    }
    Object.assign(item, pose);
    this.render();
  }

  async optimize() {
    const button = this.refs["optimize-button"];
    if (button.disabled) return;
    if (this.searchInProgress()) {
      this.message("请等待当前容器搜索完成", true);
      return;
    }
    button.disabled = true;
    button.classList.add("processing");
    button.setAttribute("aria-busy", "true");
    await new Promise(resolve => requestAnimationFrame(resolve));
    try {
      const searchAnimation = this.searchAnimations.get(this.state.activeSourceId);
      const visibleGround = searchAnimation
        ? this.visibleGroundItems().filter(item => searchAnimation.revealed.has(item.instanceId))
        : this.visibleGroundItems();
      const visibleIds = new Set(visibleGround.map(item => item.instanceId));
      const hiddenGround = this.state.ground.filter(item => !visibleIds.has(item.instanceId));
      const all = [...this.state.items, ...visibleGround];
      const placed = optimizeLoadout(this.config, { ...this.state, ground: visibleGround });
      const kept = new Set(placed.map(item => item.instanceId));
      this.state.items = placed.map(item => ({ ...item, source: "carried", worldSourceId: null }));
      this.state.ground = [
        ...hiddenGround,
        ...all.filter(item => !kept.has(item.instanceId)).map(item => ({
          ...item,
          source: "ground",
          containerId: null,
          worldSourceId: this.state.activeSourceId,
          x: null,
          y: null
        }))
      ];
      this.state.selectedId = null;
      this.message("已按价值与单格收益完成整理");
      this.render();
    } finally {
      button.disabled = false;
      button.classList.remove("processing");
      button.removeAttribute("aria-busy");
    }
  }

  resetState() {
    this.searchGeneration++;
    this.searchSession++;
    this.searchAnimations.clear();
    this.state = this.cloneState(this.initialState);
    this.state.raidSeed = createRaidSeed();
    if (this.refs["result-dialog"].open) this.refs["result-dialog"].close();
    this.buildEquipmentSelects();
    this.buildMapSelect();
    this.render();
    this.message("已恢复初始装备与物资状态");
  }

  showResult() {
    const total = this.state.items.reduce((sum, item) => sum + this.config.items[item.itemId].value, 0);
    const secure = this.state.items
      .filter(item => item.containerId === this.state.equipment.safe)
      .reduce((sum, item) => sum + this.config.items[item.itemId].value, 0);
    const gear = ["rig", "backpack", "safe"]
      .reduce((sum, type) => sum + this.config.containers[this.state.equipment[type]].value, 0);
    const used = this.state.items.reduce((sum, item) => sum + itemArea(this.config, item, this.state.allowIrregular), 0);
    const capacity = Object.values(this.state.equipment)
      .reduce((sum, id) => sum + this.usableCells(this.config.containers[id]), 0);
    const net = total - Math.round(gear * 0.08);
    this.refs["result-total"].textContent = formatMoney(total);
    this.refs["result-secure"].textContent = formatMoney(secure);
    this.refs["result-net"].textContent = formatMoney(net);
    this.refs["result-space"].textContent = `${Math.round(used / capacity * 100)}%`;
    this.refs["result-grade"].textContent = net >= 1000000 ? "S+" : net >= 700000 ? "S" : net >= 400000 ? "A" : "B";
    this.refs["result-dialog"].showModal();
  }

  startTimer() {
    window.setInterval(() => {
      this.state.raidSeconds = Math.max(0, this.state.raidSeconds - 1);
      const minutes = Math.floor(this.state.raidSeconds / 60).toString().padStart(2, "0");
      const seconds = (this.state.raidSeconds % 60).toString().padStart(2, "0");
      this.refs["raid-timer"].textContent = `${minutes}:${seconds}`;
    }, 1000);
  }

  usableCells(container) {
    return container.zones.flat().filter(Boolean).length;
  }

  searchInProgress() {
    return this.state.worldLocations.some(location => location.searching);
  }

  interruptActiveSearch() {
    const location = this.state.worldLocations.find(candidate => candidate.searching);
    if (!location) return;
    delete location.searching;
    const animation = this.searchAnimations.get(location.id);
    if (animation) animation.activeId = null;
    this.searchSession++;
  }

  wait(milliseconds) {
    return new Promise(resolve => window.setTimeout(resolve, milliseconds));
  }

  findItem(instanceId) {
    return this.state.items.find(item => item.instanceId === instanceId) ||
      this.state.ground.find(item => item.instanceId === instanceId);
  }

  message(text, error = false) {
    clearTimeout(this.toastTimer);
    this.refs.toast.textContent = text;
    this.refs.toast.className = `toast visible ${error ? "error" : ""}`;
    this.toastTimer = setTimeout(() => this.refs.toast.classList.remove("visible"), 2200);
  }

  cloneState(state) {
    return typeof structuredClone === "function"
      ? structuredClone(state)
      : JSON.parse(JSON.stringify(state));
  }

  escape(value) {
    return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }
}
