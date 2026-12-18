import assert from "node:assert/strict";
import test from "node:test";
import { graphNodeHeight, layoutControlStructure } from "./graphLayout.js";

test("layout places actors in separate levels with vertical signal lanes", () => {
  const nodes = ["controller-a", "controller-b", "process-a", "process-b"].map((id) => ({
    id,
    style: { width: 120, height: 54 },
  }));
  const links = [
    { from: "controller-a", to: "controller-b", actions: [{ name: "handoff" }], feedback: ["status"] },
    { from: "controller-a", to: "process-a", actions: [{ name: "set point" }], feedback: ["measurement"] },
    { from: "controller-b", to: "process-b", actions: [{ name: "actuate" }], feedback: [] },
  ];
  const layout = layoutControlStructure(nodes, links);

  assert.ok(graphNodeHeight("A long label that wraps over multiple lines", 120) > 75);
  for (const link of layout.links) {
    assert.ok(link.x > 0);
    assert.ok(link.bottomY > link.topY);
  }
  for (const [index, first] of layout.nodes.entries()) {
    for (const second of layout.nodes.slice(index + 1)) {
      if (first.position.y === second.position.y) {
        const separated =
          first.position.x + first.style.width <= second.position.x ||
          second.position.x + second.style.width <= first.position.x;
        assert.equal(separated, true, `${first.id} overlaps ${second.id}`);
      }
    }
  }
});

test("shared controllers and processes expand to contain their connection lanes", () => {
  const nodes = ["controller", "controller-b", "process-a", "process-b"].map((id) => ({
    id,
    style: { width: 120, height: 54 },
  }));
  const links = [
    { from: "controller", to: "process-a", actions: [{ name: "brake" }], feedback: ["speed"] },
    { from: "controller", to: "process-b", actions: [{ name: "accelerate" }], feedback: ["status"] },
    { from: "controller-b", to: "process-a", actions: [{ name: "release" }], feedback: ["pressure"] },
  ];
  const layout = layoutControlStructure(nodes, links);
  const nodeById = new Map(layout.nodes.map((node) => [node.id, node]));
  const controller = nodeById.get("controller");
  const process = nodeById.get("process-a");

  assert.ok(controller.style.width > 120);
  assert.ok(process.style.width > 120);
  for (const link of layout.links) {
    for (const nodeId of [link.from, link.to]) {
      const node = nodeById.get(nodeId);
      assert.ok(link.x >= node.position.x);
      assert.ok(link.x + 24 <= node.position.x + node.style.width);
    }
  }
});

test("layout rejects cyclic control actions", () => {
  const nodes = ["a", "b"].map((id) => ({ id, style: { width: 120, height: 54 } }));
  const links = [
    { from: "a", to: "b", actions: [{ name: "forward" }], feedback: [] },
    { from: "b", to: "a", actions: [{ name: "backward" }], feedback: [] },
  ];

  assert.throws(() => layoutControlStructure(nodes, links), /form a cycle/);
});

test("layout returns an empty graph when no actors exist", () => {
  assert.deepEqual(layoutControlStructure([], []), { nodes: [], links: [], width: 0 });
});
