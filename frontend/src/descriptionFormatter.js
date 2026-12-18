const formatList = (value) =>
  Array.isArray(value)
    ? value.filter(Boolean).join("; ")
    : value || "";

const formatSection = (heading, items, fields) => {
  if (!Array.isArray(items) || items.length === 0) return "";

  const lines = items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const name = item.name || "Unnamed item";
    const details = fields.flatMap(([key, label]) => {
      const value = formatList(item[key]);
      return value ? [`  ${label}: ${value}`] : [];
    });
    return [`- ${name}`, ...details];
  });

  return lines.length ? `## ${heading}\n${lines.join("\n")}` : "";
};

export const formatExtractedSystemDescription = (extraction) => {
  if (typeof extraction === "string") return extraction;
  if (!extraction || typeof extraction !== "object") return "";

  const sections = [
    extraction.brief_explanation || extraction.system_description || "",
    formatSection("Controllers", extraction.controllers, [
      ["id", "Controller ID"],
      ["responsibility", "Responsibility"],
    ]),
    formatSection("Controlled processes", extraction.controlled_processes, [
      ["id", "Controlled Process ID"],
      ["source_controller_id", "Source Controller ID"],
      ["description", "Description"],
    ]),
    formatSection("Control actions", extraction.control_actions, [
      ["id", "Control Action ID"],
      ["source_controller", "Source controller"],
      ["target_type", "Target type"],
      ["target_id", "Target ID"],
      ["target", "Target"],
      ["intended_effect", "Intended effect"],
      ["applicable_states", "Applicable states"],
      ["required_when", "Required when"],
      ["prohibited_when", "Prohibited when"],
      ["permitted_or_harmless_when", "Permitted or harmless when"],
    ]),
    formatSection("Feedback", extraction.feedback, [
      ["id", "Feedback ID"],
      ["source_type", "Source type"],
      ["source_id", "Source ID"],
      ["target_controller", "Target controller"],
      ["purpose", "Purpose"],
      ["observable_form", "Observable form"],
    ]),
    formatSection("System states", extraction.system_states, [
      ["description", "Description"],
      ["controller_authority", "Controller authority"],
      ["permitted_actions", "Permitted actions"],
      ["prohibited_actions", "Prohibited actions"],
      ["entry_condition", "Entry condition"],
      ["exit_condition", "Exit condition"],
    ]),
  ];

  if (Array.isArray(extraction.assumptions) && extraction.assumptions.length) {
    sections.push(
      `## Assumptions\n${extraction.assumptions
        .filter(Boolean)
        .map((item) => `- ${item}`)
        .join("\n")}`
    );
  }

  return sections.filter(Boolean).join("\n\n");
};
