import { useState } from "react";

const fieldClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

export default function LossHazardEditor({
  type,
  item,
  losses = [],
  onSave,
  onCancel,
}) {
  const [draft, setDraft] = useState(() => ({
    name: item.name || "",
    description: item.description || "",
    ...(type === "hazard"
      ? {
          affected_component: item.affected_component || "",
          related_losses: (item.related_losses || []).map(String),
        }
      : {}),
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave({
        ...draft,
        name: draft.name.trim() || null,
        description: draft.description.trim(),
        ...(type === "hazard"
          ? {
              affected_component: draft.affected_component.trim() || null,
            }
          : {}),
      });
      onCancel();
    } catch (saveError) {
      setError(saveError.message || `Could not update ${type}.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
      <div>
        <label htmlFor={`edit-${type}-${item.id}-name`} className={labelClass}>Name</label>
        <input
          id={`edit-${type}-${item.id}-name`}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          className={fieldClass}
        />
      </div>
      <div>
        <label htmlFor={`edit-${type}-${item.id}-description`} className={labelClass}>Description</label>
        <textarea
          id={`edit-${type}-${item.id}-description`}
          required
          rows={3}
          value={draft.description}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
          className={fieldClass}
        />
      </div>
      {type === "hazard" ? (
        <>
          <div>
            <label htmlFor={`edit-hazard-${item.id}-component`} className={labelClass}>Affected component</label>
            <input
              id={`edit-hazard-${item.id}-component`}
              value={draft.affected_component}
              onChange={(event) => setDraft({ ...draft, affected_component: event.target.value })}
              className={fieldClass}
            />
          </div>
          {losses.length > 0 ? (
            <fieldset>
              <legend className={labelClass}>Related losses</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {losses.map((loss) => {
                  const lossId = String(loss.id);
                  return (
                    <label key={lossId} className="flex items-start gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={draft.related_losses.includes(lossId)}
                        onChange={(event) => setDraft({
                          ...draft,
                          related_losses: event.target.checked
                            ? [...draft.related_losses, lossId]
                            : draft.related_losses.filter((id) => id !== lossId),
                        })}
                      />
                      <span>{lossId}: {loss.name || loss.description}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
        </>
      ) : null}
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
