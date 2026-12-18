const ENTITY_TYPES = new Set(["controller", "process", "phase", "subsystem"]);

function splitNames(value) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseControlStructureText(source) {
  const entities = new Map();
  const connections = [];
  const subsystemMembers = new Map();
  const lines = String(source || "").split(/\r?\n/);

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;

    let match = line.match(
      /^([\w-]+)\s+"((?:\\.|[^"\\])*)"(?:\s+\[(controller|process|phase|subsystem)\])?$/,
    );
    if (match) {
      const [, id, labelText, declaredType] = match;
      if (entities.has(id)) {
        throw new Error(`Line ${index + 1}: duplicate ID "${id}".`);
      }
      let label;
      try {
        label = JSON.parse(`"${labelText}"`);
      } catch {
        throw new Error(`Line ${index + 1}: invalid quoted label.`);
      }
      const type = declaredType || null;
      if (type && !ENTITY_TYPES.has(type)) {
        throw new Error(`Line ${index + 1}: unsupported entity type "${type}".`);
      }
      entities.set(id, { id, name: label.trim(), type });
      return;
    }

    match = line.match(/^([\w-]+)\s+contains\s+(.+)$/i);
    if (match) {
      subsystemMembers.set(match[1], splitNames(match[2]));
      return;
    }

    match = line.match(/^([\w-]+)\s*->\s*([\w-]+)(?:\s*:(.*))?$/);
    if (match) {
      const [, from, to, labels = ""] = match;
      const [actionText = "", feedbackText = ""] = labels.split("/", 2);
      connections.push({
        from,
        to,
        actions: splitNames(actionText),
        feedback: splitNames(feedbackText),
        line: index + 1,
      });
      return;
    }

    throw new Error(
      `Line ${index + 1}: use ID "Label" [type], ID -> ID : actions / feedback, or ID contains ID, ID.`,
    );
  });

  const controlSources = new Set(connections.map((connection) => connection.from));
  for (const entity of entities.values()) {
    if (!entity.type) {
      entity.type = controlSources.has(entity.id) ? "controller" : "process";
    }
  }

  const controllers = [];
  const controlledProcesses = [];
  const missionPhases = [];
  const subsystems = [];
  for (const entity of entities.values()) {
    if (!entity.name) throw new Error(`Entity "${entity.id}" needs a label.`);
    if (entity.type === "controller") {
      controllers.push({ id: entity.id, name: entity.name });
    } else if (entity.type === "process") {
      controlledProcesses.push({
        id: entity.id,
        name: entity.name,
        source_controller_id: [],
      });
    } else if (entity.type === "phase") {
      missionPhases.push({ id: entity.id, name: entity.name });
    } else {
      subsystems.push({
        id: entity.id,
        name: entity.name,
        controller_ids: [],
        controlled_process_ids: [],
      });
    }
  }

  const controlActions = [];
  const feedback = [];
  connections.forEach((connection) => {
    const source = entities.get(connection.from);
    const target = entities.get(connection.to);
    if (!source || !target) {
      throw new Error(`Line ${connection.line}: declare both connection endpoints first.`);
    }
    if (source.type !== "controller") {
      throw new Error(`Line ${connection.line}: control actions must start at a controller.`);
    }
    if (!["controller", "process"].includes(target.type)) {
      throw new Error(`Line ${connection.line}: the target must be a controller or process.`);
    }
    connection.actions.forEach((name) => {
      controlActions.push({
        id: `CA-${controlActions.length + 1}`,
        name,
        source_controller: source.id,
        target_type: target.type === "controller" ? "controller" : "controlled_process",
        target_id: target.id,
      });
    });
    if (target.type === "process") {
      const process = controlledProcesses.find((item) => item.id === target.id);
      if (!process.source_controller_id.includes(source.id)) {
        process.source_controller_id.push(source.id);
      }
    }
    connection.feedback.forEach((name) => {
      feedback.push({
        id: `FB-${feedback.length + 1}`,
        name,
        source_type: target.type === "controller" ? "controller" : "controlled_process",
        source_id: target.id,
        target_controller: source.id,
      });
    });
  });

  for (const [subsystemId, memberIds] of subsystemMembers) {
    const subsystem = subsystems.find((item) => item.id === subsystemId);
    if (!subsystem) throw new Error(`"${subsystemId}" is not a declared subsystem.`);
    for (const memberId of memberIds) {
      const member = entities.get(memberId);
      if (!member || !["controller", "process"].includes(member.type)) {
        throw new Error(`Subsystem "${subsystemId}" has unknown component "${memberId}".`);
      }
      const field = member.type === "controller" ? "controller_ids" : "controlled_process_ids";
      subsystem[field].push(memberId);
    }
  }

  const levels = new Map(controllers.map((controller) => [controller.id, 0]));
  for (let pass = 0; pass <= controllers.length + controlledProcesses.length; pass += 1) {
    let changed = false;
    for (const action of controlActions) {
      if (levels.has(action.target_id)) {
        const nextLevel = levels.get(action.source_controller) + 1;
        if (levels.get(action.target_id) < nextLevel) {
          levels.set(action.target_id, nextLevel);
          changed = true;
        }
      }
    }
    if (!changed) break;
    if (pass === controllers.length + controlledProcesses.length) {
      throw new Error("Control actions form a cycle; the control structure must be hierarchical.");
    }
  }

  return {
    mission_phases: missionPhases,
    controllers,
    controlled_processes: controlledProcesses,
    control_actions: controlActions,
    feedback,
    subsystems,
  };
}

export function formatControlStructureText(structure = {}) {
  const lines = [];
  const entities = [
    ...(structure.mission_phases || []).map((item) => ({ ...item, type: "phase" })),
    ...(structure.controllers || []).map((item) => ({ ...item, type: "controller" })),
    ...(structure.controlled_processes || []).map((item) => ({ ...item, type: "process" })),
    ...(structure.subsystems || []).map((item) => ({ ...item, type: "subsystem" })),
  ];
  entities.forEach((item) => {
    lines.push(`${item.id} ${JSON.stringify(item.name || item.id)} [${item.type}]`);
    if (item.type === "subsystem") {
      const members = [
        ...(item.controller_ids || []),
        ...(item.controlled_process_ids || []),
      ];
      if (members.length) lines.push(`${item.id} contains ${members.join(", ")}`);
    }
  });

  const controllers = new Map(
    (structure.controllers || []).map((item) => [String(item.id), item]),
  );
  const processes = new Map(
    (structure.controlled_processes || []).map((item) => [String(item.id), item]),
  );
  const connectionMap = new Map();
  (structure.control_actions || []).forEach((action) => {
    const key = `${action.source_controller}\u0000${action.target_id}`;
    if (!connectionMap.has(key)) {
      connectionMap.set(key, { from: action.source_controller, to: action.target_id, actions: [], feedback: [] });
    }
    connectionMap.get(key).actions.push(action.name || action.id);
  });
  (structure.feedback || []).forEach((item) => {
    const key = `${item.target_controller}\u0000${item.source_id}`;
    if (!connectionMap.has(key)) {
      connectionMap.set(key, { from: item.target_controller, to: item.source_id, actions: [], feedback: [] });
    }
    connectionMap.get(key).feedback.push(item.name || item.id);
  });
  for (const connection of connectionMap.values()) {
    if (!controllers.has(String(connection.from))) continue;
    if (
      !controllers.has(String(connection.to)) &&
      !processes.has(String(connection.to))
    ) continue;
    const actions = connection.actions.join(", ");
    const feedback = connection.feedback.join(", ");
    lines.push(`${connection.from} -> ${connection.to} : ${actions} / ${feedback}`);
  }
  return lines.join("\n");
}
