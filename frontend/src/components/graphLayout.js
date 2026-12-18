export function graphNodeHeight(label, width, fontSize = 16) {
  const contentWidth = width - 48;
  const lineCount = String(label).split("\n").reduce(
    (total, line) => total + Math.max(1, Math.ceil((Array.from(line).length * fontSize) / contentWidth)),
    0,
  );
  return Math.max(54, lineCount * Math.ceil(fontSize * 1.25) + 24);
}

export function layoutControlStructure(nodes, links) {
  if (nodes.length === 0) return { nodes: [], links: [], width: 0 };

  const nodeById = new Map(nodes.map((node) => [String(node.id), node]));
  const levels = Object.fromEntries(nodes.map((node) => [String(node.id), 0]));

  for (let pass = 0; pass <= nodes.length; pass += 1) {
    let changed = false;
    for (const link of links) {
      const from = String(link.from);
      const to = String(link.to);
      if (levels[to] < levels[from] + 1) {
        levels[to] = levels[from] + 1;
        changed = true;
      }
    }
    if (!changed) break;
    if (pass === nodes.length) {
      throw new Error("Control actions form a cycle; the control structure must be hierarchical.");
    }
  }

  const items = nodes.map((node) => ({
    real: true,
    id: String(node.id),
    layer: levels[String(node.id)],
    width: node.style.width,
    height: node.style.height,
  }));
  const indexById = new Map(items.map((item, index) => [item.id, index]));
  links.forEach((link, index) => {
    link.index = index;
    link.leftWidth = link.actions.length
      ? Math.max(...link.actions.map((action) => Array.from(action.name).length * 6.6)) + 8
      : 4;
    link.rightWidth = link.feedback.length
      ? Math.max(...link.feedback.map((name) => Array.from(name).length * 6.6)) + 8
      : 4;
    link.chain = [indexById.get(String(link.from))];
    for (let layer = levels[String(link.from)] + 1; layer < levels[String(link.to)]; layer += 1) {
      link.chain.push(items.push({ real: false, layer }) - 1);
    }
    link.chain.push(indexById.get(String(link.to)));
  });

  const layerCount = Math.max(...items.map((item) => item.layer)) + 1;
  const layers = Array.from({ length: layerCount }, (_, layer) =>
    items.map((item, index) => (item.layer === layer ? index : -1)).filter((index) => index >= 0),
  );
  const segments = links.flatMap((link) =>
    link.chain.slice(0, -1).map((upper, index) => ({
      upper,
      lower: link.chain[index + 1],
      link: link.index,
      gap: items[upper].layer,
    })),
  );
  const left = (index) => index * 2;
  const right = (index) => index * 2 + 1;
  const lane = (index) => items.length * 2 + index;
  const nodeGap = 34;
  const laneGap = 14;
  const boxPadding = 16;
  const railGap = 24;

  function solve(order) {
    const positionInLayer = new Map();
    order.forEach((layer, layerIndex) =>
      layer.forEach((item, position) => positionInLayer.set(item, [layerIndex, position])),
    );
    const constraints = [];
    items.forEach((item, index) => {
      if (item.real) constraints.push([right(index), left(index), item.width]);
    });
    links.forEach((link) =>
      link.chain.forEach((itemIndex) => {
        const real = items[itemIndex].real;
        constraints.push([lane(link.index), left(itemIndex), real ? boxPadding : link.leftWidth]);
        constraints.push([right(itemIndex), lane(link.index), railGap + (real ? boxPadding : link.rightWidth)]);
      }),
    );
    order.forEach((layer) => {
      for (let index = 0; index + 1 < layer.length; index += 1) {
        constraints.push([left(layer[index + 1]), right(layer[index]), nodeGap]);
      }
    });
    for (let gap = 0; gap < layerCount - 1; gap += 1) {
      const gapSegments = segments
        .filter((segment) => segment.gap === gap)
        .sort((a, b) => {
          const upperA = positionInLayer.get(a.upper)?.[1] ?? 0;
          const upperB = positionInLayer.get(b.upper)?.[1] ?? 0;
          const lowerA = positionInLayer.get(a.lower)?.[1] ?? 0;
          const lowerB = positionInLayer.get(b.lower)?.[1] ?? 0;
          return upperA - upperB || lowerA - lowerB;
        });
      for (let index = 0; index + 1 < gapSegments.length; index += 1) {
        const first = links[gapSegments[index].link];
        const second = links[gapSegments[index + 1].link];
        constraints.push([lane(second.index), lane(first.index), railGap + first.rightWidth + second.leftWidth + laneGap]);
      }
    }

    const coordinates = new Array(items.length * 2 + links.length).fill(0);
    for (let pass = 0; pass <= coordinates.length; pass += 1) {
      let changed = false;
      for (const [target, source, distance] of constraints) {
        if (coordinates[target] < coordinates[source] + distance - 1e-9) {
          coordinates[target] = coordinates[source] + distance;
          changed = true;
        }
      }
      if (!changed) break;
      if (pass === coordinates.length) return null;
    }

    const width = Math.max(...items.map((_, index) => coordinates[right(index)]));
    return { coordinates, width };
  }

  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const shuffle = (values) => {
    for (let index = values.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(random() * (index + 1));
      [values[index], values[swap]] = [values[swap], values[index]];
    }
    return values;
  };

  let best = solve(layers);
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const result = solve(layers.map((layer) => shuffle(layer.slice())));
    if (result && (!best || result.width < best.width)) best = result;
  }
  if (!best) {
    throw new Error("No layout with strictly vertical lines exists for this structure; simplify or split the diagram.");
  }

  const layerHeights = Array.from({ length: layerCount }, (_, layer) =>
    Math.max(...nodes.filter((node) => levels[String(node.id)] === layer).map((node) => node.style.height), 54),
  );
  const maxLabelRows = Math.max(
    1,
    ...links.map((link) => Math.max(link.actions.length, link.feedback.length)),
  );
  const verticalGap = Math.max(72, 34 + 16 * maxLabelRows);
  const layerY = [];
  layerHeights.forEach((height, index) => {
    layerY[index] = index === 0 ? 24 : layerY[index - 1] + layerHeights[index - 1] + verticalGap;
  });

  const laidOutNodes = nodes.map((node) => {
    const index = indexById.get(String(node.id));
    return {
      ...node,
      style: {
        ...node.style,
        width: best.coordinates[right(index)] - best.coordinates[left(index)],
      },
      position: { x: best.coordinates[left(index)] + 24, y: layerY[levels[String(node.id)]] },
    };
  });
  const laidOutLinks = links.map((link) => ({
    ...link,
    x: best.coordinates[lane(link.index)] + 24,
    topY: layerY[levels[String(link.from)]] + nodeById.get(String(link.from)).style.height,
    bottomY: layerY[levels[String(link.to)]],
  }));

  return { nodes: laidOutNodes, links: laidOutLinks, width: best.width + 48 };
}

