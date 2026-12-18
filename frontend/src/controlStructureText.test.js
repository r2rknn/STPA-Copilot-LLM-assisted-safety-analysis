import assert from "node:assert/strict";
import test from "node:test";
import {
  formatControlStructureText,
  parseControlStructureText,
} from "./controlStructureText.js";

test("parses typed entities, actions, feedback, and subsystem membership", () => {
  const structure = parseControlStructureText([
    'C1 "Flight controller" [controller]',
    'P1 "Engine" [process]',
    'M1 "Cruise" [phase]',
    'S1 "Propulsion" [subsystem]',
    "S1 contains C1, P1",
    "C1 -> P1 : set thrust, cut thrust / RPM status",
  ].join("\n"));

  assert.deepEqual(structure.controllers, [{ id: "C1", name: "Flight controller" }]);
  assert.deepEqual(structure.controlled_processes, [{
    id: "P1",
    name: "Engine",
    source_controller_id: ["C1"],
  }]);
  assert.equal(structure.mission_phases[0].name, "Cruise");
  assert.deepEqual(structure.control_actions.map((item) => item.name), ["set thrust", "cut thrust"]);
  assert.deepEqual(structure.feedback.map((item) => item.name), ["RPM status"]);
  assert.deepEqual(structure.subsystems[0].controlled_process_ids, ["P1"]);
});

test("infers controller and process types for the reference page's untyped syntax", () => {
  const structure = parseControlStructureText([
    'A "Top controller"',
    'B "Middle controller"',
    'C "Controlled process"',
    "A -> B : set point / status",
    "B -> C : actuate / measurement",
  ].join("\n"));

  assert.deepEqual(structure.controllers.map((item) => item.id), ["A", "B"]);
  assert.deepEqual(structure.controlled_processes.map((item) => item.id), ["C"]);
  assert.deepEqual(structure.feedback.map((item) => item.source_id), ["B", "C"]);
});

test("formats a saved structure into editable text and parses it back", () => {
  const structure = {
    mission_phases: [{ id: "MP-1", name: 'Cruise "high"' }],
    controllers: [{ id: "C-1", name: "Controller" }],
    controlled_processes: [{
      id: "CP-1",
      name: "Process",
      source_controller_id: ["C-1"],
    }],
    control_actions: [{
      id: "CA-1",
      name: "Set speed",
      source_controller: "C-1",
      target_type: "controlled_process",
      target_id: "CP-1",
    }],
    feedback: [{
      id: "FB-1",
      name: "Measured speed",
      source_type: "controlled_process",
      source_id: "CP-1",
      target_controller: "C-1",
    }],
    subsystems: [{
      id: "S-1",
      name: "Drive",
      controller_ids: ["C-1"],
      controlled_process_ids: ["CP-1"],
    }],
  };
  const parsed = parseControlStructureText(formatControlStructureText(structure));

  assert.deepEqual(parsed.mission_phases, structure.mission_phases);
  assert.deepEqual(parsed.controllers, structure.controllers);
  assert.deepEqual(parsed.controlled_processes, structure.controlled_processes);
  assert.deepEqual(parsed.control_actions[0], {
    ...structure.control_actions[0],
  });
  assert.deepEqual(parsed.feedback[0], {
    ...structure.feedback[0],
  });
  assert.deepEqual(parsed.subsystems[0], {
    ...structure.subsystems[0],
  });
});

test("reports malformed connections and cyclic controller actions", () => {
  assert.throws(
    () => parseControlStructureText('C1 -> P1 : command / feedback'),
    /declare both connection endpoints/,
  );
  assert.throws(
    () => parseControlStructureText([
      'C1 "First" [controller]',
      'C2 "Second" [controller]',
      "C1 -> C2 : forward /",
      "C2 -> C1 : backward /",
    ].join("\n")),
    /form a cycle/,
  );
});
