import { useState } from "react";

const TYPES = {
  uca: {
    title: "UCA",
    button: "Add UCA manually",
    initial: {
      control_action_id: "",
      related_hazard_id: "",
      mission_phase_id: "",
      uca_type: "Not Provided",
      description: "",
      priority: "Medium",
    },
  },
  safety_constraint: {
    title: "Safety constraint",
    button: "Add safety constraint",
    initial: { source_uca_id: "", constraint_text: "", rationale: "", priority: "Medium" },
  },
  system_constraint: {
    title: "System safety constraint",
    button: "Add system safety constraint",
    initial: { description: "", related_hazards: [] },
  },
  loss_scenario: {
    title: "Loss scenario",
    button: "Add loss scenario",
    initial: {
      source_uca_id: "",
      scenario_category: "",
      scenario_description: "",
      possible_causes: "",
      suggested_mitigations: "",
      priority: "Medium",
    },
  },
};

const fieldClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

function SelectField({ id, label, value, options, onChange, required = true }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <select
        id={id}
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={fieldClass}
      >
        <option value="">Select {label.toLowerCase()}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name || option.description || option.id}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function ManualArtifactForm({ artifactType, report, onCreate }) {
  const config = TYPES[artifactType];
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState(config.initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const ucas = report?.unsafe_control_actions || [];
  const actions = report?.control_structure?.control_actions || [];
  const hazards = report?.hazards || [];
  const phases = report?.control_structure?.mission_phases || [];
  const hasPrerequisites = artifactType === "uca"
    ? actions.length > 0 && hazards.length > 0
    : artifactType === "system_constraint"
      ? hazards.length > 0
      : ucas.length > 0;

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const data = { ...draft };
    if (artifactType === "loss_scenario") {
      data.possible_causes = draft.possible_causes.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
      data.suggested_mitigations = draft.suggested_mitigations.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    }
    try {
      await onCreate(artifactType, data);
      setDraft(config.initial);
      setIsOpen(false);
    } catch (submitError) {
      setError(submitError.message || `Could not add ${config.title.toLowerCase()}.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="font-semibold text-slate-800">{config.title}</h4>
          {!hasPrerequisites ? (
            <p className="mt-1 text-sm text-slate-500">
              {artifactType === "uca"
                ? "Add a control action and a hazard before creating a UCA."
                : artifactType === "system_constraint"
                  ? "Add a hazard before creating a system safety constraint."
                  : "Add at least one UCA before creating this artifact."}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            setError("");
            setIsOpen((open) => !open);
          }}
          className="rounded-lg border border-blue-300 px-3 py-2 text-sm font-medium text-blue-800 hover:bg-blue-50"
        >
          {isOpen ? "Cancel" : config.button}
        </button>
      </div>

      {error ? <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

      {isOpen ? (
        <form onSubmit={submit} className="mt-4 space-y-4">
          {artifactType === "uca" ? (
            <>
              <SelectField id="manual-uca-action" label="Control action" value={draft.control_action_id} options={actions} onChange={(value) => setDraft({ ...draft, control_action_id: value })} />
              <SelectField id="manual-uca-hazard" label="Related hazard" value={draft.related_hazard_id} options={hazards} onChange={(value) => setDraft({ ...draft, related_hazard_id: value })} />
              <SelectField id="manual-uca-phase" label="Mission phase" required={false} value={draft.mission_phase_id} options={phases} onChange={(value) => setDraft({ ...draft, mission_phase_id: value })} />
              <div>
                <label htmlFor="manual-uca-type" className={labelClass}>UCA type</label>
                <select id="manual-uca-type" value={draft.uca_type} onChange={(event) => setDraft({ ...draft, uca_type: event.target.value })} className={fieldClass}>
                  {["Not Provided", "Provided", "Wrong Timing or Order", "Applied Too Long or Stopped Too Soon"].map((item) => <option key={item}>{item}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="manual-uca-description" className={labelClass}>Unsafe control action</label>
                <textarea id="manual-uca-description" required rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className={fieldClass} />
              </div>
            </>
          ) : null}

          {artifactType === "safety_constraint" ? (
            <>
              <SelectField id="manual-safety-uca" label="Source UCA" value={draft.source_uca_id} options={ucas} onChange={(value) => setDraft({ ...draft, source_uca_id: value })} />
              <div>
                <label htmlFor="manual-safety-text" className={labelClass}>Safety constraint</label>
                <textarea id="manual-safety-text" required rows={3} value={draft.constraint_text} onChange={(event) => setDraft({ ...draft, constraint_text: event.target.value })} className={fieldClass} />
              </div>
              <div>
                <label htmlFor="manual-safety-rationale" className={labelClass}>Rationale (optional)</label>
                <textarea id="manual-safety-rationale" rows={2} value={draft.rationale} onChange={(event) => setDraft({ ...draft, rationale: event.target.value })} className={fieldClass} />
              </div>
            </>
          ) : null}

          {artifactType === "system_constraint" ? (
            <>
              <div>
                <label htmlFor="manual-system-constraint" className={labelClass}>System safety constraint</label>
                <textarea id="manual-system-constraint" required rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className={fieldClass} />
              </div>
              {hazards.length ? (
                <fieldset>
                  <legend className={labelClass}>Related hazards</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {hazards.map((hazard) => {
                      const id = String(hazard.id);
                      return (
                        <label key={id} className="flex items-start gap-2 text-sm text-slate-700">
                          <input
                            type="checkbox"
                            checked={draft.related_hazards.includes(id)}
                            onChange={(event) => setDraft({
                              ...draft,
                              related_hazards: event.target.checked
                                ? [...draft.related_hazards, id]
                                : draft.related_hazards.filter((item) => item !== id),
                            })}
                          />
                          <span>{id}: {hazard.name || hazard.description}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              ) : null}
            </>
          ) : null}

          {artifactType === "loss_scenario" ? (
            <>
              <SelectField id="manual-scenario-uca" label="Source UCA" value={draft.source_uca_id} options={ucas} onChange={(value) => setDraft({ ...draft, source_uca_id: value })} />
              <div>
                <label htmlFor="manual-scenario-category" className={labelClass}>Scenario category</label>
                <input id="manual-scenario-category" required value={draft.scenario_category} onChange={(event) => setDraft({ ...draft, scenario_category: event.target.value })} className={fieldClass} />
              </div>
              <div>
                <label htmlFor="manual-scenario-description" className={labelClass}>Scenario description</label>
                <textarea id="manual-scenario-description" required rows={4} value={draft.scenario_description} onChange={(event) => setDraft({ ...draft, scenario_description: event.target.value })} className={fieldClass} />
              </div>
              <div>
                <label htmlFor="manual-scenario-causes" className={labelClass}>Possible causes (one per line)</label>
                <textarea id="manual-scenario-causes" rows={2} value={draft.possible_causes} onChange={(event) => setDraft({ ...draft, possible_causes: event.target.value })} className={fieldClass} />
              </div>
              <div>
                <label htmlFor="manual-scenario-mitigations" className={labelClass}>Suggested mitigations (one per line)</label>
                <textarea id="manual-scenario-mitigations" rows={2} value={draft.suggested_mitigations} onChange={(event) => setDraft({ ...draft, suggested_mitigations: event.target.value })} className={fieldClass} />
              </div>
            </>
          ) : null}

          {(artifactType === "uca" || artifactType === "safety_constraint" || artifactType === "loss_scenario") ? (
            <div>
              <label htmlFor={`manual-${artifactType}-priority`} className={labelClass}>Priority</label>
              <select id={`manual-${artifactType}-priority`} value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })} className={fieldClass}>
                {["Critical", "High", "Medium", "Low", "Unclassified"].map((priority) => <option key={priority}>{priority}</option>)}
              </select>
            </div>
          ) : null}

          <div className="flex justify-end">
            <button type="submit" disabled={saving || !hasPrerequisites} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60">
              {saving ? "Saving..." : `Save ${config.title.toLowerCase()}`}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
