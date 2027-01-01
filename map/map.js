(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const LABEL_FONT_SIZE = 12;
  const FOCUS_LABEL_FONT_SIZE = 14;
  const LABEL_MAX_CHARS = 10;
  const LABEL_GAP_ABOVE = 4;
  const LABEL_PADDING_X = 3;
  const LABEL_PADDING_Y = 3;
  const VIEW_PADDING = 24;

  const RADIUS_MIN = 2.4;
  const RADIUS_MAX = 9;
  const RADIUS_NEUTRAL = 4;
  const FOCUS_RADIUS = 14;
  const LABEL_OPACITY_MIN = 0.38;
  const LABEL_OPACITY_MAX = 1;
  const LABEL_OPACITY_NEUTRAL = 0.55;

  const SIM_ITERATIONS = 500;
  const SIM_DT = 0.4;
  const SIM_DAMPING = 0.86;
  const SIM_REPULSION = 2;
  const SIM_COLLISION = 10;
  const SIM_CENTER_GRAVITY = 0.002;
  const SIM_SPRING = 0.02;
  const SIM_MAX_SPEED = 40;
  const FOCUS_SPRING_EXTRA = 95;
  const SECOND_SPRING_EXTRA = 55;

  const svg = document.getElementById("map-svg");
  const titleElement = document.getElementById("focus-title");
  const noteElement = document.getElementById("map-note");
  const noticeElement = document.getElementById("map-notice");
  const secondHopToggle = document.getElementById("show-second-hop");

  const state = {
    nodes: [],
    adjacency: [],
    index: new Map(),
    threshold: 0.95,
    defaultIndex: 0,
    currentIndex: -1,
    showSecondHop: true,
    collator: new Intl.Collator("zh-Hans", { numeric: true }),
  };

  let canvasContext = null;
  let fontFamily = "serif";

  function svgElement(name, attributes) {
    const element = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attributes || {})) {
      element.setAttribute(key, String(value));
    }
    return element;
  }

  function displayTitle(title) {
    const characters = Array.from(title);
    if (characters.length <= LABEL_MAX_CHARS) {
      return title;
    }
    return characters.slice(0, LABEL_MAX_CHARS - 1).join("") + "…";
  }

  function isHub(node) {
    return typeof node.value === "number" && node.value >= state.threshold;
  }

  function compareNodes(first, second) {
    const firstNode = state.nodes[first];
    const secondNode = state.nodes[second];
    return (
      state.collator.compare(firstNode.title, secondNode.title) ||
      state.collator.compare(firstNode.id, secondNode.id)
    );
  }

  function nodeRadius(node) {
    if (typeof node.value !== "number") {
      return RADIUS_NEUTRAL;
    }
    const value = Math.max(0, Math.min(1, node.value));
    return RADIUS_MIN + (RADIUS_MAX - RADIUS_MIN) * value;
  }

  function labelOpacity(node) {
    if (typeof node.value !== "number") {
      return LABEL_OPACITY_NEUTRAL;
    }
    const value = Math.max(0, Math.min(1, node.value));
    return LABEL_OPACITY_MIN + (LABEL_OPACITY_MAX - LABEL_OPACITY_MIN) * value;
  }

  function categoryClass(node) {
    if (node.tag === "百科") {
      return "baike";
    }
    if (node.tag === "meta") {
      return "meta";
    }
    if (node.tag === "观念") {
      return "notion";
    }
    return "other";
  }

  function measureLabel(text, node, fontSize = LABEL_FONT_SIZE, fontWeight = null) {
    if (!canvasContext) {
      return {
        width: text.length * fontSize,
        ascent: fontSize,
        descent: 3,
      };
    }
    const weight = fontWeight ?? (isHub(node) ? 600 : 400);
    canvasContext.font = `${weight} ${fontSize}px ${fontFamily}`;
    const metrics = canvasContext.measureText(text);
    return {
      width: metrics.width,
      ascent: Math.ceil(metrics.actualBoundingBoxAscent || fontSize),
      descent: Math.ceil(metrics.actualBoundingBoxDescent || 3),
    };
  }

  function boxesOverlap(first, second) {
    return (
      first.left < second.right &&
      first.right > second.left &&
      first.top < second.bottom &&
      first.bottom > second.top
    );
  }

  function showNotice(message) {
    if (!noticeElement) {
      return;
    }
    noticeElement.textContent = message;
    noticeElement.hidden = false;
  }

  function hideNotice() {
    if (!noticeElement) {
      return;
    }
    noticeElement.hidden = true;
    noticeElement.textContent = "";
  }

  function readNodeFromUrl() {
    const query = new URLSearchParams(window.location.search);
    const requested = query.get("node");
    if (!requested) {
      return { index: state.defaultIndex, missing: null };
    }
    const index = state.index.get(requested);
    if (index === undefined) {
      return { index: state.defaultIndex, missing: requested };
    }
    return { index, missing: null };
  }

  function updateHeader(node) {
    titleElement.textContent = node.title;
    titleElement.href = node.url;
    titleElement.title = `${node.title} [${node.id}]`;
    document.title = `${node.title} · 线路图`;
  }

  function focusNode(index, options = {}) {
    if (index === state.currentIndex) {
      return;
    }
    if (options.updateUrl !== false) {
      const url = new URL(window.location.href);
      url.searchParams.set("node", state.nodes[index].id);
      window.history.pushState({ node: state.nodes[index].id }, "", url.toString());
    }
    render(index);
  }

  function simulateLayout(allIndices, radii, firstHop, orderedSecondHop, parentOf, localOf) {
    const count = allIndices.length;
    const x = new Float64Array(count);
    const y = new Float64Array(count);
    const vx = new Float64Array(count);
    const vy = new Float64Array(count);

    const firstHopCount = firstHop.length;
    const secondHopCount = orderedSecondHop.length;

    let firstDiameterSum = 0;
    for (let index = 1; index <= firstHopCount; index += 1) {
      firstDiameterSum += 2 * radii[index] + 6;
    }
    const initialFirstRadius = firstHopCount
      ? Math.max(120, (firstDiameterSum / (2 * Math.PI)) * 1.15)
      : 0;
    const initialSecondRadius = initialFirstRadius + 90;

    for (let index = 1; index <= firstHopCount; index += 1) {
      const angle = -Math.PI / 2 + (2 * Math.PI * (index - 1)) / firstHopCount;
      x[index] = Math.cos(angle) * initialFirstRadius;
      y[index] = Math.sin(angle) * initialFirstRadius;
    }
    for (let index = 1 + firstHopCount; index < count; index += 1) {
      const order = index - 1 - firstHopCount;
      const angle = -Math.PI / 2 + (2 * Math.PI * order) / secondHopCount;
      x[index] = Math.cos(angle) * initialSecondRadius;
      y[index] = Math.sin(angle) * initialSecondRadius;
    }

    const springs = [];
    for (let index = 1; index <= firstHopCount; index += 1) {
      springs.push({
        first: 0,
        second: index,
        rest: radii[0] + radii[index] + FOCUS_SPRING_EXTRA,
      });
    }
    for (const childGlobal of orderedSecondHop) {
      const parentGlobal = parentOf.get(childGlobal);
      if (parentGlobal === undefined) {
        continue;
      }
      const parentIndex = localOf.get(parentGlobal);
      const childIndex = localOf.get(childGlobal);
      springs.push({
        first: parentIndex,
        second: childIndex,
        rest: radii[parentIndex] + radii[childIndex] + SECOND_SPRING_EXTRA,
      });
    }

    const forceX = new Float64Array(count);
    const forceY = new Float64Array(count);

    for (let iteration = 0; iteration < SIM_ITERATIONS; iteration += 1) {
      forceX.fill(0);
      forceY.fill(0);

      for (let first = 0; first < count; first += 1) {
        const firstX = x[first];
        const firstY = y[first];
        const firstRadius = radii[first];
        for (let second = first + 1; second < count; second += 1) {
          let dx = firstX - x[second];
          let dy = firstY - y[second];
          let distanceSquared = dx * dx + dy * dy;
          if (distanceSquared < 1e-8) {
            const angle = first * 2.399963 + second * 0.7;
            dx = Math.cos(angle);
            dy = Math.sin(angle);
            distanceSquared = 1e-8;
          }
          const distance = Math.sqrt(distanceSquared);
          const radiusSum = firstRadius + radii[second];
          let magnitude = (SIM_REPULSION * radiusSum * radiusSum) / distanceSquared;
          const overlap = radiusSum + 1.5 - distance;
          if (overlap > 0) {
            magnitude += (SIM_COLLISION * overlap) / distance;
          }
          const unitX = dx / distance;
          const unitY = dy / distance;
          forceX[first] += magnitude * unitX;
          forceY[first] += magnitude * unitY;
          forceX[second] -= magnitude * unitX;
          forceY[second] -= magnitude * unitY;
        }
      }

      for (let index = 1; index < count; index += 1) {
        forceX[index] -= SIM_CENTER_GRAVITY * x[index];
        forceY[index] -= SIM_CENTER_GRAVITY * y[index];
      }

      for (const spring of springs) {
        const dx = x[spring.second] - x[spring.first];
        const dy = y[spring.second] - y[spring.first];
        const distance = Math.hypot(dx, dy) || 1e-8;
        const magnitude = SIM_SPRING * (distance - spring.rest);
        const unitX = dx / distance;
        const unitY = dy / distance;
        forceX[spring.second] -= magnitude * unitX;
        forceY[spring.second] -= magnitude * unitY;
        forceX[spring.first] += magnitude * unitX;
        forceY[spring.first] += magnitude * unitY;
      }

      for (let index = 1; index < count; index += 1) {
        vx[index] = (vx[index] + forceX[index] * SIM_DT) * SIM_DAMPING;
        vy[index] = (vy[index] + forceY[index] * SIM_DT) * SIM_DAMPING;
        const speed = Math.hypot(vx[index], vy[index]);
        if (speed > SIM_MAX_SPEED) {
          const scale = SIM_MAX_SPEED / speed;
          vx[index] *= scale;
          vy[index] *= scale;
        }
        x[index] += vx[index] * SIM_DT;
        y[index] += vy[index] * SIM_DT;
      }
    }

    for (let pass = 0; pass < 3; pass += 1) {
      for (let first = 0; first < count; first += 1) {
        for (let second = first + 1; second < count; second += 1) {
          const dx = x[second] - x[first];
          const dy = y[second] - y[first];
          const distance = Math.hypot(dx, dy) || 1e-8;
          const minimum = radii[first] + radii[second] + 1;
          if (distance >= minimum) {
            continue;
          }
          const push = (minimum - distance) / 2;
          const unitX = dx / distance;
          const unitY = dy / distance;
          if (first === 0) {
            x[second] += 2 * push * unitX;
            y[second] += 2 * push * unitY;
          } else {
            x[first] -= push * unitX;
            y[first] -= push * unitY;
            x[second] += push * unitX;
            y[second] += push * unitY;
          }
        }
      }
    }

    return { x, y };
  }

  function render(focusIndex) {
    state.currentIndex = focusIndex;
    const focusNodeData = state.nodes[focusIndex];
    updateHeader(focusNodeData);
    hideNotice();

    const firstHop = Array.from(state.adjacency[focusIndex]).sort(compareNodes);
    const firstHopSet = new Set(firstHop);

    let orderedSecondHop = [];
    let parentOf = new Map();
    if (state.showSecondHop) {
      const secondHopSet = new Set();
      for (const parent of firstHop) {
        for (const candidate of state.adjacency[parent]) {
          if (candidate !== focusIndex && !firstHopSet.has(candidate)) {
            secondHopSet.add(candidate);
          }
        }
      }
      const secondHop = Array.from(secondHopSet);

      const firstHopOrder = new Map(firstHop.map((index, order) => [index, order]));
      for (const candidate of secondHop) {
        let bestParent = -1;
        let bestValue = -Infinity;
        let bestOrder = Infinity;
        for (const neighbour of state.adjacency[candidate]) {
          if (!firstHopSet.has(neighbour)) {
            continue;
          }
          const value =
            typeof state.nodes[neighbour].value === "number" ? state.nodes[neighbour].value : -1;
          const order = firstHopOrder.get(neighbour);
          if (value > bestValue || (value === bestValue && order < bestOrder)) {
            bestParent = neighbour;
            bestValue = value;
            bestOrder = order;
          }
        }
        if (bestParent !== -1) {
          parentOf.set(candidate, bestParent);
        }
      }

      const children = new Map(firstHop.map((parent) => [parent, []]));
      for (const candidate of secondHop) {
        const parent = parentOf.get(candidate);
        if (parent !== undefined) {
          children.get(parent).push(candidate);
        }
      }
      for (const list of children.values()) {
        list.sort(compareNodes);
      }
      orderedSecondHop = firstHop.flatMap((parent) => children.get(parent));
    }

    const allIndices = [focusIndex, ...firstHop, ...orderedSecondHop];
    const localOf = new Map(allIndices.map((globalIndex, localIndex) => [globalIndex, localIndex]));
    const radii = allIndices.map((globalIndex, localIndex) =>
      localIndex === 0 ? FOCUS_RADIUS : nodeRadius(state.nodes[globalIndex]),
    );
    const positions = simulateLayout(
      allIndices,
      radii,
      firstHop,
      orderedSecondHop,
      parentOf,
      localOf,
    );

    const labelInfos = new Map();
    for (let localIndex = 0; localIndex < allIndices.length; localIndex += 1) {
      const globalIndex = allIndices[localIndex];
      const node = state.nodes[globalIndex];
      const fullText = node.title;
      const isFocus = localIndex === 0;
      const fontSize = isFocus ? FOCUS_LABEL_FONT_SIZE : LABEL_FONT_SIZE;
      const fontWeight = isFocus ? 600 : isHub(node) ? 600 : 400;
      const text = isFocus ? fullText : displayTitle(fullText);
      const metrics = measureLabel(text, node, fontSize, fontWeight);
      const fullMetrics = measureLabel(fullText, node, fontSize, fontWeight);
      labelInfos.set(globalIndex, {
        text,
        fullText,
        fontSize,
        isFocus,
        width: metrics.width,
        ascent: metrics.ascent,
        descent: metrics.descent,
        fullWidth: fullMetrics.width,
        fullAscent: fullMetrics.ascent,
        fullDescent: fullMetrics.descent,
        opacity: isFocus ? 1 : labelOpacity(node),
        hub: isHub(node),
        priority: isFocus ? Infinity : typeof node.value === "number" ? node.value : -1,
        localIndex,
      });
    }

    const candidates = [focusIndex];
    for (let localIndex = 1; localIndex < allIndices.length; localIndex += 1) {
      const globalIndex = allIndices[localIndex];
      const node = state.nodes[globalIndex];
      const isFirstHop = localIndex <= firstHop.length;
      if (isFirstHop || isHub(node)) {
        candidates.push(globalIndex);
      }
    }
    candidates.sort((first, second) => {
      const firstInfo = labelInfos.get(first);
      const secondInfo = labelInfos.get(second);
      return (
        secondInfo.priority - firstInfo.priority ||
        state.collator.compare(firstInfo.text, secondInfo.text)
      );
    });

    const placedLabels = new Map();
    const placedBoxes = [];
    for (const globalIndex of candidates) {
      const info = labelInfos.get(globalIndex);
      const localIndex = info.localIndex;
      const baselineY = positions.y[localIndex] - radii[localIndex] - LABEL_GAP_ABOVE;
      const box = {
        left: positions.x[localIndex] - info.width / 2 - LABEL_PADDING_X,
        right: positions.x[localIndex] + info.width / 2 + LABEL_PADDING_X,
        top: baselineY - info.ascent - LABEL_PADDING_Y,
        bottom: baselineY + info.descent + LABEL_PADDING_Y,
      };
      if (placedBoxes.some((placed) => boxesOverlap(placed, box))) {
        continue;
      }
      placedBoxes.push(box);
      placedLabels.set(globalIndex, { baselineY });
    }

    let extent = 36;
    for (let localIndex = 0; localIndex < allIndices.length; localIndex += 1) {
      const globalIndex = allIndices[localIndex];
      const info = labelInfos.get(globalIndex);
      const radius = radii[localIndex];
      const x = positions.x[localIndex];
      const y = positions.y[localIndex];
      const baselineY = y - radius - LABEL_GAP_ABOVE;
      const fullWidth = info.fullWidth;
      extent = Math.max(
        extent,
        Math.abs(x) + radius,
        Math.abs(y) + radius,
        Math.abs(x - fullWidth / 2 - LABEL_PADDING_X),
        Math.abs(x + fullWidth / 2 + LABEL_PADDING_X),
        Math.abs(baselineY - info.fullAscent - LABEL_PADDING_Y),
        Math.abs(baselineY + info.fullDescent + LABEL_PADDING_Y),
      );
    }
    const viewRadius = extent + VIEW_PADDING;

    while (svg.firstChild) {
      svg.removeChild(svg.firstChild);
    }
    svg.setAttribute("viewBox", `${-viewRadius} ${-viewRadius} ${2 * viewRadius} ${2 * viewRadius}`);

    const edgesLayer = svgElement("g", { class: "map-edges" });
    const secondHopLayer = svgElement("g", { class: "map-layer" });
    const firstHopLayer = svgElement("g", { class: "map-layer" });
    const focusLayer = svgElement("g", { class: "map-layer" });
    const labelLayer = svgElement("g", { class: "map-layer map-label-layer", "aria-hidden": "true" });
    const hoverLayer = svgElement("g", {
      class: "map-layer map-hover-layer",
      "aria-hidden": "true",
    });

    const addEdge = (from, to, classes) => {
      edgesLayer.appendChild(
        svgElement("line", {
          class: classes.join(" "),
          x1: from.x.toFixed(2),
          y1: from.y.toFixed(2),
          x2: to.x.toFixed(2),
          y2: to.y.toFixed(2),
        }),
      );
    };

    const focusPoint = { x: positions.x[0], y: positions.y[0] };
    for (const globalIndex of firstHop) {
      const localIndex = localOf.get(globalIndex);
      addEdge(
        focusPoint,
        { x: positions.x[localIndex], y: positions.y[localIndex] },
        ["map-edge", "map-edge--focus"],
      );
    }

    for (const first of firstHop) {
      const firstLocal = localOf.get(first);
      for (const second of state.adjacency[first]) {
        if (!firstHopSet.has(second) || first >= second) {
          continue;
        }
        const secondLocal = localOf.get(second);
        addEdge(
          { x: positions.x[firstLocal], y: positions.y[firstLocal] },
          { x: positions.x[secondLocal], y: positions.y[secondLocal] },
          ["map-edge", "map-edge--inner"],
        );
      }
    }

    for (const childGlobal of orderedSecondHop) {
      const parentGlobal = parentOf.get(childGlobal);
      if (parentGlobal === undefined) {
        continue;
      }
      const parentLocal = localOf.get(parentGlobal);
      const childLocal = localOf.get(childGlobal);
      const classes = ["map-edge", "map-edge--outer"];
      if (isHub(state.nodes[childGlobal])) {
        classes.push("map-edge--outer-hub");
      }
      addEdge(
        { x: positions.x[parentLocal], y: positions.y[parentLocal] },
        { x: positions.x[childLocal], y: positions.y[childLocal] },
        classes,
      );
    }

    const hoverText = svgElement("text", {
      class: "map-label map-hover-label",
      "text-anchor": "middle",
      opacity: 0,
    });
    const staticLabelElements = new Map();
    let hoveredGlobalIndex = -1;

    const hideHoverLabel = () => {
      hoverText.setAttribute("opacity", "0");
      if (hoveredGlobalIndex >= 0) {
        const staticLabel = staticLabelElements.get(hoveredGlobalIndex);
        if (staticLabel) {
          staticLabel.setAttribute(
            "opacity",
            labelInfos.get(hoveredGlobalIndex).opacity.toFixed(3),
          );
        }
        hoveredGlobalIndex = -1;
      }
    };

    const showHoverLabel = (globalIndex) => {
      if (globalIndex === focusIndex) {
        return;
      }
      if (hoveredGlobalIndex === globalIndex) {
        return;
      }
      hideHoverLabel();
      const info = labelInfos.get(globalIndex);
      if (!info) {
        return;
      }
      const localIndex = info.localIndex;
      hoverText.textContent = info.fullText;
      hoverText.setAttribute("x", positions.x[localIndex].toFixed(2));
      hoverText.setAttribute(
        "y",
        (positions.y[localIndex] - radii[localIndex] - LABEL_GAP_ABOVE).toFixed(2),
      );
      hoverText.setAttribute("class", `map-label map-hover-label${info.hub ? " is-hub" : ""}`);
      hoverText.setAttribute("opacity", "1");
      const staticLabel = staticLabelElements.get(globalIndex);
      if (staticLabel) {
        staticLabel.setAttribute("opacity", "0");
      }
      hoveredGlobalIndex = globalIndex;
    };

    const addNode = (layer, globalIndex, role) => {
      const node = state.nodes[globalIndex];
      const localIndex = localOf.get(globalIndex);
      const group = svgElement("g", {
        class: `map-node map-node--${role} map-node--${categoryClass(node)}`,
        "aria-label": `${node.title} [${node.id}]`,
        transform: `translate(${positions.x[localIndex].toFixed(2)} ${positions.y[localIndex].toFixed(2)})`,
      });
      group.appendChild(
        svgElement("circle", {
          class: "map-hit",
          r: Math.max(radii[localIndex] + 2, 5),
        }),
      );
      group.appendChild(
        svgElement("circle", {
          class: "map-dot",
          r: radii[localIndex],
        }),
      );
      if (role === "focus") {
        group.setAttribute("role", "link");
        group.appendChild(
          svgElement("path", {
            class: "map-focus-arrow",
            d: "M -5 0 H 5 M 1 -3.5 L 5 0 L 1 3.5",
            "aria-hidden": "true",
          }),
        );
        group.addEventListener("click", () => {
          window.location.href = node.url;
        });
      } else {
        group.setAttribute("role", "button");
        group.addEventListener("click", () => focusNode(globalIndex));
      }
      group.addEventListener("pointerenter", () => showHoverLabel(globalIndex));
      group.addEventListener("pointerleave", hideHoverLabel);
      layer.appendChild(group);
    };

    for (const globalIndex of orderedSecondHop) {
      addNode(secondHopLayer, globalIndex, "d2");
    }
    for (const globalIndex of firstHop) {
      addNode(firstHopLayer, globalIndex, "d1");
    }
    addNode(focusLayer, focusIndex, "focus");

    const staticLabels = Array.from(placedLabels.keys()).sort((first, second) => {
      const firstInfo = labelInfos.get(first);
      const secondInfo = labelInfos.get(second);
      return firstInfo.priority - secondInfo.priority;
    });
    for (const globalIndex of staticLabels) {
      const info = labelInfos.get(globalIndex);
      const localIndex = info.localIndex;
      const classes = ["map-label"];
      if (info.hub) {
        classes.push("is-hub");
      }
      if (info.isFocus) {
        classes.push("is-focus");
      }
      const text = svgElement("text", {
        class: classes.join(" "),
        x: positions.x[localIndex].toFixed(2),
        y: placedLabels.get(globalIndex).baselineY.toFixed(2),
        "text-anchor": "middle",
        opacity: info.opacity.toFixed(3),
      });
      text.textContent = info.text;
      labelLayer.appendChild(text);
      staticLabelElements.set(globalIndex, text);
    }

    hoverLayer.appendChild(hoverText);
    svg.appendChild(edgesLayer);
    svg.appendChild(secondHopLayer);
    svg.appendChild(firstHopLayer);
    svg.appendChild(focusLayer);
    svg.appendChild(labelLayer);
    svg.appendChild(hoverLayer);

    if (firstHop.length === 0) {
      noteElement.textContent = "此页面没有正文链接";
    } else {
      noteElement.textContent = "点击中心进入页面，点击其它圆盘重新聚焦";
    }
  }

  function handlePopState() {
    const parsed = readNodeFromUrl();
    render(parsed.index);
    if (parsed.missing) {
      showNotice(`找不到页面「${parsed.missing}」，已显示 ${state.nodes[parsed.index].title}。`);
    }
  }

  async function initialise() {
    try {
      canvasContext = document.createElement("canvas").getContext("2d");
      fontFamily = window.getComputedStyle(document.body).fontFamily || "serif";
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      const response = await fetch("./graph.json");
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      state.nodes = data.nodes;
      state.threshold = typeof data.hub_threshold === "number" ? data.hub_threshold : 0.95;
      state.index = new Map(state.nodes.map((node, index) => [node.id, index]));
      state.defaultIndex = state.index.get(data.default) ?? 0;
      state.adjacency = state.nodes.map(() => new Set());
      for (const [source, target] of data.edges) {
        if (source === target) {
          continue;
        }
        state.adjacency[source].add(target);
        state.adjacency[target].add(source);
      }
      state.showSecondHop = secondHopToggle ? secondHopToggle.checked : true;
      if (secondHopToggle) {
        secondHopToggle.addEventListener("change", () => {
          state.showSecondHop = secondHopToggle.checked;
          if (state.currentIndex >= 0) {
            render(state.currentIndex);
          }
        });
      }

      const initial = readNodeFromUrl();
      if (initial.missing) {
        const fallback = state.nodes[initial.index];
        const url = new URL(window.location.href);
        url.searchParams.set("node", fallback.id);
        window.history.replaceState({ node: fallback.id }, "", url.toString());
        render(initial.index);
        showNotice(`找不到页面「${initial.missing}」，已显示 ${fallback.title}。`);
      } else {
        render(initial.index);
      }

      window.addEventListener("popstate", handlePopState);
    } catch (error) {
      console.error(error);
      if (titleElement) {
        titleElement.textContent = "线路图";
        titleElement.href = "../index.html";
      }
      if (noteElement) {
        noteElement.textContent = "地图数据加载失败。";
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialise, { once: true });
  } else {
    initialise();
  }
})();
