import { useState } from "react";

const fieldClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";
const asLines = (items) => (items || []).join("\n");

export default function LossScenarioEditor({ scenario, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => ({
    scenario_category: scenario.scenario_category || "",
    scenario_description:
      scenario.refined_scenario_description || scenario.scenario_description || "",
    possible_causes: asLines(
      scenario.refined_possible_causes?.length
        ? scenario.refined_possible_causes
        : scenario.possible_causes,
    ),
    suggested_mitigations: asLines(
      scenario.refined_suggested_mitigations?.length
        ? scenario.refined_suggested_mitigations
        : scenario.suggested_mitigations,
    ),
    priority: scenario.priority || "Medium",
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave({
        scenario_category: draft.scenario_category.trim(),
        scenario_description: draft.scenario_description.trim(),
        possible_causes: draft.possible_causes.split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
        suggested_mitigations: draft.suggested_mitigations.split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
        priority: draft.priority,
      });
      onCancel();
    } catch (saveError) {
      setError(saveError.message || "Could not update the loss scenario.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
      <div>
        <label htmlFor={`scenario-${scenario.id}-category`} className={labelClass}>Scenario category</label>
        <input
          id={`scenario-${scenario.id}-category`}
          required
          value={draft.scenario_category}
          onChange={(event) => setDraft({ ...draft, scenario_category: event.target.value })}
          className={fieldClass}
        />
      </div>
      <div>
        <label htmlFor={`scenario-${scenario.id}-description`} className={labelClass}>Scenario description</label>
        <textarea
          id={`scenario-${scenario.id}-description`}
          required
          rows={4}
          value={draft.scenario_description}
          onChange={(event) => setDraft({ ...draft, scenario_description: event.target.value })}
          className={fieldClass}
        />
      </div>
      <div>
        <label htmlFor={`scenario-${scenario.id}-causes`} className={labelClass}>Possible causes (one per line)</label>
        <textarea
          id={`scenario-${scenario.id}-causes`}
          rows={3}
          value={draft.possible_causes}
          onChange={(event) => setDraft({ ...draft, possible_causes: event.target.value })}
          className={fieldClass}
        />
      </div>
      <div>
        <label htmlFor={`scenario-${scenario.id}-mitigations`} className={labelClass}>Mitigations (one per line)</label>
        <textarea
          id={`scenario-${scenario.id}-mitigations`}
          rows={3}
          value={draft.suggested_mitigations}
          onChange={(event) => setDraft({ ...draft, suggested_mitigations: event.target.value })}
          className={fieldClass}
        />
      </div>
      <div>
        <label htmlFor={`scenario-${scenario.id}-priority`} className={labelClass}>Priority</label>
        <select
          id={`scenario-${scenario.id}-priority`}
          value={draft.priority}
          onChange={(event) => setDraft({ ...draft, priority: event.target.value })}
          className={fieldClass}
        >
          {["Critical", "High", "Medium", "Low", "Unclassified"].map((priority) => (
            <option key={priority}>{priority}</option>
          ))}
        </select>
      </div>
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">
          Cancel
        </button>
        <button type="submit" disabled={saving} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60">
          {saving ? "Saving..." : "Save changes"}
        </button>
      </div>
    </form>
  );
}
