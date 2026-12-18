import { useState } from "react";

const UCA_TYPES = [
  "Not Provided",
  "Provided",
  "Wrong Timing or Order",
  "Applied Too Long or Stopped Too Soon",
];
const PRIORITIES = ["Critical", "High", "Medium", "Low", "Unclassified"];
const fieldClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

export default function UcaEditor({ uca, report, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => ({
    control_action_id: uca.control_action_id || "",
    related_hazard_ids: (uca.related_hazards || [])
      .map((hazard) => String(hazard.id))
      .filter(Boolean).length
      ? (uca.related_hazards || []).map((hazard) => String(hazard.id)).filter(Boolean)
      : uca.related_hazard_id
        ? [String(uca.related_hazard_id)]
        : [],
    mission_phase_id: uca.mission_phase_id || "",
    uca_type: uca.uca_type || UCA_TYPES[0],
    description: uca.refined_description || uca.description || "",
    priority: uca.priority || "Medium",
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const actions = report?.control_structure?.control_actions || [];
  const hazards = report?.hazards || [];
  const phases = report?.control_structure?.mission_phases || [];

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave({
        ...draft,
        description: draft.description.trim(),
        priority: draft.priority || "Medium",
      });
      onCancel();
    } catch (saveError) {
      setError(saveError.message || "Could not update the UCA.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
      <div>
        <label htmlFor={`uca-${uca.id}-action`} className={labelClass}>Control action</label>
        <select
          id={`uca-${uca.id}-action`}
          required
          value={draft.control_action_id}
          onChange={(event) => setDraft({ ...draft, control_action_id: event.target.value })}
          className={fieldClass}
        >
          <option value="">Select control action</option>
          {actions.map((action) => (
            <option key={action.id} value={action.id}>{action.name || action.id}</option>
          ))}
        </select>
      </div>
      <fieldset>
        <legend className={labelClass}>Related hazards</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {hazards.map((hazard) => {
            const hazardId = String(hazard.id);
            return (
              <label key={hazardId} className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={draft.related_hazard_ids.includes(hazardId)}
                  onChange={(event) => setDraft({
                    ...draft,
                    related_hazard_ids: event.target.checked
                      ? [...draft.related_hazard_ids, hazardId]
                      : draft.related_hazard_ids.filter((id) => id !== hazardId),
                  })}
                />
                <span>{hazardId}: {hazard.name || hazard.description}</span>
              </label>
            );
          })}
          {hazards.length === 0 ? <p className="text-sm text-slate-500">No hazards are available.</p> : null}
        </div>
      </fieldset>
      <div>
        <label htmlFor={`uca-${uca.id}-phase`} className={labelClass}>Mission phase</label>
        <select
          id={`uca-${uca.id}-phase`}
          value={draft.mission_phase_id}
          onChange={(event) => setDraft({ ...draft, mission_phase_id: event.target.value })}
          className={fieldClass}
        >
          <option value="">No specific phase</option>
          {phases.map((phase) => (
            <option key={phase.id} value={phase.id}>{phase.name || phase.id}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`uca-${uca.id}-type`} className={labelClass}>UCA type</label>
        <select
          id={`uca-${uca.id}-type`}
          value={draft.uca_type}
          onChange={(event) => setDraft({ ...draft, uca_type: event.target.value })}
          className={fieldClass}
        >
          {UCA_TYPES.map((type) => <option key={type}>{type}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`uca-${uca.id}-description`} className={labelClass}>UCA description</label>
        <textarea
          id={`uca-${uca.id}-description`}
          required
          rows={4}
          value={draft.description}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
          className={fieldClass}
        />
      </div>
      <div>
        <label htmlFor={`uca-${uca.id}-priority`} className={labelClass}>Priority</label>
        <select
          id={`uca-${uca.id}-priority`}
          value={draft.priority}
          onChange={(event) => setDraft({ ...draft, priority: event.target.value })}
          className={fieldClass}
        >
          {PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
        </select>
      </div>
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">
          Cancel
        </button>
        <button type="submit" disabled={saving || !actions.length} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60">
          {saving ? "Saving..." : "Save changes"}
        </button>
      </div>
    </form>
  );
}
