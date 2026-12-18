import { Fragment, useState } from "react";
import { getReportUcaCandidates } from "../ucaCandidates";
import ControlActionUcaPanel from "./ControlActionUcaPanel";
import GenerateLossScenariosButton from "./GenerateLossScenariosButton";
import LossHazardEditor from "./LossHazardEditor";
import LossScenarioEditor from "./LossScenarioEditor";
import ManualArtifactForm from "./ManualArtifactForm";
import UcaExplorer from "./UcaExplorer";

export default function OverviewPanel({
  report,
    reportId,
    onReportUpdated,
  selectedOverview,
  setSelectedOverview,
  onCreateHazard,
  onDeleteHazard,
    onCreateLoss,
    onDeleteLoss,
    onUpdateLoss,
    onUpdateHazard,
    onUpdateUca,
    onUpdateLossScenario,
    onCreateArtifact,
    onGenerateUcas,
    generatingActionId,
    generationErrorActionId,
    generationError,
    onUpdateReview,
    reviewSaving,
}) {
    const ucas = getReportUcaCandidates(report);
    const [hazardFormOpen, setHazardFormOpen] = useState(false);
    const [hazardDraft, setHazardDraft] = useState({
        name: "",
        description: "",
        affected_component: "",
        related_losses: [],
    });
    const [hazardError, setHazardError] = useState("");
    const [isSavingHazard, setIsSavingHazard] = useState(false);
    const [lossFormOpen, setLossFormOpen] = useState(false);
    const [lossDraft, setLossDraft] = useState({ name: "", description: "" });
    const [lossError, setLossError] = useState("");
    const [isSavingLoss, setIsSavingLoss] = useState(false);
    const [editingLossId, setEditingLossId] = useState(null);
    const [editingHazardId, setEditingHazardId] = useState(null);
    const [editingScenarioId, setEditingScenarioId] = useState(null);

    async function submitHazard(event) {
        event.preventDefault();
        setIsSavingHazard(true);
        setHazardError("");
        try {
            await onCreateHazard({
                ...hazardDraft,
                name: hazardDraft.name.trim() || null,
                description: hazardDraft.description.trim(),
                affected_component: hazardDraft.affected_component.trim() || null,
            });
            setHazardDraft({
                name: "",
                description: "",
                affected_component: "",
                related_losses: [],
            });
            setHazardFormOpen(false);
        } catch (error) {
            setHazardError(error.message || "Could not add hazard.");
        } finally {
            setIsSavingHazard(false);
        }
    }

    async function removeHazard(hazard) {
        const confirmed = window.confirm(
            `Delete ${hazard.id}? UCAs linked to this hazard and their derived artifacts will also be deleted.`,
        );
        if (!confirmed) return;

        setHazardError("");
        try {
            await onDeleteHazard(hazard.id);
        } catch (error) {
            setHazardError(error.message || "Could not delete hazard.");
        }
    }

    async function submitLoss(event) {
        event.preventDefault();
        setIsSavingLoss(true);
        setLossError("");
        try {
            await onCreateLoss({
                name: lossDraft.name.trim() || null,
                description: lossDraft.description.trim(),
            });
            setLossDraft({ name: "", description: "" });
            setLossFormOpen(false);
        } catch (error) {
            setLossError(error.message || "Could not add loss.");
        } finally {
            setIsSavingLoss(false);
        }
    }

    async function removeLoss(loss) {
        const confirmed = window.confirm(
            `Delete ${loss.id}? Hazards linked only to this loss, their linked UCAs, and derived artifacts will also be deleted.`,
        );
        if (!confirmed) return;

        setLossError("");
        try {
            await onDeleteLoss(loss.id);
        } catch (error) {
            setLossError(error.message || "Could not delete loss.");
        }
    }

const overviewSteps = [
    {
        step: "Step 1",
        title: "Define losses, hazards, constraints, and operating phases",
        items: [
            { id: "losses", label: "Losses", count: report?.losses?.length || 0, style: "bg-red-50 text-red-700" },
            { id: "hazards", label: "Hazards", count: report?.hazards?.length || 0, style: "bg-green-50 text-green-700" },
            { id: "system_constraints", label: "System constraints", count: report?.system_constraints?.length || 0, style: "bg-cyan-50 text-cyan-700" },
            { id: "mission_phases", label: "Mission phases", count: report?.control_structure?.mission_phases?.length || 0, style: "bg-orange-50 text-orange-700" },
        ],
    },
    {
        step: "Step 2",
        title: "Build the control structure",
        items: [
            { id: "controllers", label: "Controllers", count: report?.control_structure?.controllers?.length || 0, style: "bg-blue-50 text-blue-700" },
            { id: "controlled_processes", label: "Controlled processes", count: report?.control_structure?.controlled_processes?.length || 0, style: "bg-emerald-50 text-emerald-700" },
            { id: "control_actions", label: "Control actions", count: report?.control_structure?.control_actions?.length || 0, style: "bg-pink-50 text-pink-800" },
            { id: "feedback", label: "Feedback", count: report?.control_structure?.feedback?.length || 0, style: "bg-indigo-50 text-indigo-700" },
        ],
    },
    {
        step: "Step 3",
        title: "Identify unsafe control actions and safety constraints",
        items: [
            { id: "unsafe_control_actions", label: "UCAs", count: ucas.length, style: "bg-yellow-50 text-yellow-800" },
            { id: "safety_constraints", label: "UCA safety constraints", count: report?.safety_constraints?.length || 0, style: "bg-sky-50 text-sky-700" },
        ],
    },
    {
        step: "Step 4",
        title: "Identify loss scenarios and mitigations",
        items: [
            { id: "loss_scenarios", label: "Loss scenarios & mitigations", count: report?.loss_scenarios?.length || 0, style: "bg-rose-50 text-rose-700" },
        ],
    },
];

  const selectedOverviewPanel = selectedOverview ? (
        <div className="rounded-3xl border border-slate-200 bg-slate-50 p-5">
            <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold capitalize">
                    {selectedOverview}
                </h3>

                <button
                    onClick={() =>
                        setSelectedOverview(null)
                    }
                    className="rounded-xl px-3 py-2 text-sm hover:bg-slate-200"
                    >
                    Close
                </button>

            </div>
            <div className="mt-5 space-y-3">

                {selectedOverview ===
                "controllers" &&

                (report?.control_structure
                ?.controllers || []).map(

                (controller, index) => {

                        
                // ✅ DEFINE HERE (inside map)

                const controlActions =
                report?.control_structure?.control_actions || [];

                
                const feedback =
                report?.control_structure?.feedback ||
                report?.control_structure?.feedback_paths ||
                [];


                const relatedActions =
                controlActions.filter((action) =>
                action.source_controller === controller.id ||
                action.controller_id === controller.id
                );

                
                const relatedFeedback =
                feedback.filter((fb) =>
                    fb.source === controller.id ||
                    fb.target === controller.id ||
                    fb.source_controller === controller.id ||
                    fb.target_controller === controller.id
                );

                return (

                <div
                    key={controller.id || index}
                    className="rounded-2xl border border-slate-200 bg-white p-4">
                        
                    <div className="font-semibold">
                        {controller.name}
                    </div>

                    {/* ✅ Control Actions */}
                    <div className="mt-4">

                        <div className="text-sm font-medium text-slate-500">
                                Control Actions
                        </div>

                        <div className="mt-2 space-y-2">

                            {relatedActions.map((action, i) => (

                            <div
                                key={i}
                                className="rounded-xl bg-indigo-50 p-3">
                                
                                <div className="flex items-center justify-between">

                                    <div>
                                        <div className="font-medium text-indigo-700">
                                            {action.name || action.control_action_name}
                                        </div>

                                        <div className="text-xs text-slate-500">
                                            {action.target_process || action.target || "Unknown"}
                                        </div>
                                    </div>

                                    <div className="text-xs font-mono text-slate-400">
                                        {action.id}
                                    </div>

                                </div>
                            </div>
                            ))}
                        </div>
                    </div>

                    {/* ✅ Feedback */}
                    <div className="mt-4" space-y-2>
                        {relatedFeedback.map((fb, i) => (

                        <div
                        key={i}
                        className="rounded-xl bg-gray-100 p-3">

                            <div className="flex items-center justify-between">

                                <div>
                                    <div className="font-medium">
                                        {fb.name ||
                                        fb.description ||
                                        fb.label ||
                                        "Feedback"}
                                    </div>

                                    <div className="text-xs text-slate-500">
                                        {fb.source} → {fb.target}
                                    </div>
                                </div>

                                <div className="text-xs font-mono text-slate-400">
                                    {fb.id || `fb-${i}`}
                                </div>

                            </div>
                        </div>
                        ))}
                    </div>
                </div>
                    );
                })}


                {selectedOverview === "losses" && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                            <h3 className="font-semibold text-slate-800">Losses</h3>
                            <button
                                type="button"
                                onClick={() => {
                                    setLossError("");
                                    setLossFormOpen((isOpen) => !isOpen);
                                }}
                                className="rounded-lg bg-amber-700 px-3 py-2 text-sm font-medium text-white hover:bg-amber-800"
                            >
                                {lossFormOpen ? "Cancel" : "Add loss"}
                            </button>
                        </div>

                        {lossError ? (
                            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                                {lossError}
                            </p>
                        ) : null}

                        {lossFormOpen ? (
                            <form
                                onSubmit={submitLoss}
                                className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4"
                            >
                                <div>
                                    <label htmlFor="loss-name" className="mb-1 block text-sm font-medium text-slate-700">
                                        Name
                                    </label>
                                    <input
                                        id="loss-name"
                                        value={lossDraft.name}
                                        onChange={(event) => setLossDraft({ ...lossDraft, name: event.target.value })}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="loss-description" className="mb-1 block text-sm font-medium text-slate-700">
                                        Description
                                    </label>
                                    <textarea
                                        id="loss-description"
                                        required
                                        rows={3}
                                        value={lossDraft.description}
                                        onChange={(event) => setLossDraft({ ...lossDraft, description: event.target.value })}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                    />
                                </div>
                                <div className="flex justify-end">
                                    <button
                                        type="submit"
                                        disabled={isSavingLoss}
                                        className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800 disabled:cursor-wait disabled:opacity-60"
                                    >
                                        {isSavingLoss ? "Adding..." : "Save loss"}
                                    </button>
                                </div>
                            </form>
                        ) : null}

                        {(report?.losses || []).map((loss, index) => (
                            <div
                                key={loss.id || index}
                                className="rounded-2xl border border-slate-200 bg-white p-4"
                            >
                                {editingLossId === loss.id ? (
                                    <LossHazardEditor
                                        key={`${reportId}-${loss.id}`}
                                        type="loss"
                                        item={loss}
                                        onSave={(changes) => onUpdateLoss(loss.id, changes)}
                                        onCancel={() => setEditingLossId(null)}
                                    />
                                ) : null}
                                <div className="flex items-start justify-between gap-4">
                                    <div>
                                        <div className="text-sm text-slate-500">{loss.id}</div>
                                        {loss.name ? (
                                            <div className="mt-2 font-medium text-slate-900">{loss.name}</div>
                                        ) : null}
                                        <div className="mt-1 text-slate-700">{loss.description}</div>
                                    </div>
                                    <div className="flex shrink-0 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setEditingLossId(
                                                editingLossId === loss.id ? null : loss.id
                                            )}
                                            className="rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                                        >
                                            {editingLossId === loss.id ? "Close editor" : "Edit"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => removeLoss(loss)}
                                            className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                                            aria-label={`Delete loss ${loss.id}`}
                                        >
                                            Delete
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {selectedOverview === "hazards" && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                            <h3 className="font-semibold text-slate-800">Hazards</h3>
                            <button
                                type="button"
                                onClick={() => {
                                    setHazardError("");
                                    setHazardFormOpen((isOpen) => !isOpen);
                                }}
                                className="rounded-lg bg-green-700 px-3 py-2 text-sm font-medium text-white hover:bg-green-800"
                            >
                                {hazardFormOpen ? "Cancel" : "Add hazard"}
                            </button>
                        </div>

                        {hazardError ? (
                            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                                {hazardError}
                            </p>
                        ) : null}

                        {hazardFormOpen ? (
                            <form
                                onSubmit={submitHazard}
                                className="space-y-4 rounded-xl border border-green-200 bg-green-50/50 p-4"
                            >
                                <div>
                                    <label htmlFor="hazard-name" className="mb-1 block text-sm font-medium text-slate-700">
                                        Name
                                    </label>
                                    <input
                                        id="hazard-name"
                                        value={hazardDraft.name}
                                        onChange={(event) => setHazardDraft({ ...hazardDraft, name: event.target.value })}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="hazard-description" className="mb-1 block text-sm font-medium text-slate-700">
                                        Description
                                    </label>
                                    <textarea
                                        id="hazard-description"
                                        required
                                        rows={3}
                                        value={hazardDraft.description}
                                        onChange={(event) => setHazardDraft({ ...hazardDraft, description: event.target.value })}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="hazard-component" className="mb-1 block text-sm font-medium text-slate-700">
                                        Affected component
                                    </label>
                                    <input
                                        id="hazard-component"
                                        value={hazardDraft.affected_component}
                                        onChange={(event) => setHazardDraft({ ...hazardDraft, affected_component: event.target.value })}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                    />
                                </div>
                                {(report?.losses || []).length > 0 ? (
                                    <fieldset>
                                        <legend className="mb-2 text-sm font-medium text-slate-700">Related losses</legend>
                                        <div className="grid gap-2 sm:grid-cols-2">
                                            {report.losses.map((loss) => {
                                                const lossId = String(loss.id);
                                                return (
                                                    <label key={lossId} className="flex items-start gap-2 text-sm text-slate-700">
                                                        <input
                                                            type="checkbox"
                                                            checked={hazardDraft.related_losses.includes(lossId)}
                                                            onChange={(event) => setHazardDraft({
                                                                ...hazardDraft,
                                                                related_losses: event.target.checked
                                                                    ? [...hazardDraft.related_losses, lossId]
                                                                    : hazardDraft.related_losses.filter((id) => id !== lossId),
                                                            })}
                                                            className="mt-0.5"
                                                        />
                                                        <span>{loss.id}: {loss.name || loss.description}</span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    </fieldset>
                                ) : null}
                                <div className="flex justify-end">
                                    <button
                                        type="submit"
                                        disabled={isSavingHazard}
                                        className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800 disabled:cursor-wait disabled:opacity-60"
                                    >
                                        {isSavingHazard ? "Adding..." : "Save hazard"}
                                    </button>
                                </div>
                            </form>
                        ) : null}

                        {(report?.hazards || []).map((hazard, index) => {
                        const relatedLossIds =
                            hazard.related_losses || [];

                        const relatedLosses =
                            (report?.losses || []).filter(
                            (loss) =>
                                relatedLossIds
                                .map(String)
                                .includes(String(loss.id))
                            );

                        return (
                        <div
                            key={hazard.id || index}
                            className="rounded-2xl border border-green-200 bg-white p-4"
                            >
                            {editingHazardId === hazard.id ? (
                                <LossHazardEditor
                                    key={`${reportId}-${hazard.id}`}
                                    type="hazard"
                                    item={hazard}
                                    losses={report?.losses || []}
                                    onSave={(changes) => onUpdateHazard(hazard.id, changes)}
                                    onCancel={() => setEditingHazardId(null)}
                                />
                            ) : null}
                            <div className="flex items-start justify-between gap-4">
                                <div>
                                    <div className="text-xs font-semibold text-green-700">
                                        {hazard.id || `H-${index + 1}`}
                                    </div>

                                    {hazard.name ? (
                                        <div className="mt-2 font-medium text-slate-900">
                                            {hazard.name}
                                        </div>
                                    ) : null}

                                    <div className="mt-2 font-medium text-slate-900">
                                        {hazard.description}
                                    </div>
                                    {hazard.affected_component ? (
                                        <div className="mt-2 text-sm text-slate-600">
                                            Affected component: {hazard.affected_component}
                                        </div>
                                    ) : null}
                                </div>

                                <div className="flex shrink-0 items-center gap-2">
                                    <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-medium text-red-700">
                                    {relatedLosses.length}{" "}
                                    {relatedLosses.length === 1 ? "loss" : "losses"}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setEditingHazardId(
                                            editingHazardId === hazard.id ? null : hazard.id
                                        )}
                                        className="rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                                    >
                                        {editingHazardId === hazard.id ? "Close editor" : "Edit"}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => removeHazard(hazard)}
                                        className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                                        aria-label={`Delete hazard ${hazard.id}`}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </div>

                            <div className="mt-4">
                                <div className="text-sm font-semibold text-slate-700">
                                    Related Losses
                                </div>

                                {relatedLosses.length === 0 ? (
                                <div className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-500">
                                    No related losses found.
                                </div>
                                ) : (
                                <div className="mt-2 space-y-2">
                                    {relatedLosses.map(
                                    (loss) => (
                                        <div
                                        key={`${hazard.id}-${loss.id}`}
                                        className="rounded-xl border border-red-100 bg-red-50 p-3"
                                        >
                                            <div className="text-xs font-semibold text-red-700">
                                                {loss.id}
                                            </div>

                                            <div className="mt-1 text-sm text-slate-700">
                                                {loss.description}
                                            </div>
                                        </div>
                                    )
                                    )}
                                </div>
                                )}
                            </div>

                            {relatedLosses.length === 0 &&
                                relatedLossIds.length > 0 && (
                                <div className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-700">
                                    Hazard references unknown loss IDs:{" "}
                                    {relatedLossIds.join(", ")}
                                </div>
                                )}
                        </div>
                        );
                        })}
                    </div>
                )}

                {selectedOverview ===
                "feedback" &&

                (report?.control_structure?.feedback || []).map(
                                (fb, index) => {
                                    const structure = report?.control_structure || {};
                                    const sourceType = fb.source_type?.value || fb.source_type || "controlled_process";
                                    const sourceId = String(fb.source_id || fb.source_process || fb.source || "");
                                    const targetControllerId = String(
                                        fb.target_controller || fb.target_controller_id || fb.target || ""
                                    );
                                    const sourceCollection = sourceType === "controller" || sourceType === "operator"
                                        ? structure.controllers || []
                                        : structure.controlled_processes || [];
                                    const sourceEntity = sourceCollection.find(
                                        (entity) => String(entity.id) === sourceId
                                    );
                                    const targetController = (structure.controllers || []).find(
                                        (controller) => String(controller.id) === targetControllerId
                                    );
                                    const sourceName = sourceEntity?.name || sourceId || "Not specified";
                                    const sourceLabel = sourceType.replaceAll("_", " ");

                                    return (
                  <div
                    key={
                      fb.id || index
                    }
                    className="rounded-2xl border border-slate-200 bg-white p-4"
                  >

                    <div className="text-sm text-slate-500">
                      {fb.id}
                    </div>
                    <div className="mt-1 font-medium">
                                            {fb.name || fb.description || "Feedback"}
                                        </div>
                                        {fb.description && fb.name ? (
                                            <div className="mt-1 text-sm text-slate-600">
                                                {fb.description}
                                            </div>
                                        ) : null}
                                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                            <div>
                                                <div className="text-xs font-medium text-slate-500">
                                                    Source ({sourceLabel})
                                                </div>
                                                <div className="mt-1 text-sm text-slate-700">
                                                    {sourceName}
                                                </div>
                                            </div>
                                            <div>
                                                <div className="text-xs font-medium text-slate-500">
                                                    Target controller
                                                </div>
                                                <div className="mt-1 text-sm text-slate-700">
                                                    {targetController?.name || targetControllerId || "Not specified"}
                                                </div>
                                            </div>
                    </div>
                  </div>
                                    );
                                })}

                {selectedOverview ===
                "controlled_processes" &&

                (report?.control_structure
                    ?.controlled_processes || []).map(
                    (process, index) => {
                    const controllers = report?.control_structure?.controllers || [];
                    const actions = report?.control_structure?.control_actions || [];
                    const relatedControllerIds = [...new Set(
                        [
                            ...(Array.isArray(process.source_controller_id)
                                ? process.source_controller_id
                                : process.source_controller_id
                                    ? [process.source_controller_id]
                                    : []),
                            ...actions
                            .filter((action) => {
                                const targetType = action.target_type?.value || action.target_type;
                                const targetId = action.target_id || action.target_process_id || action.target_process || action.target;
                                return (
                                    (!targetType || targetType === "controlled_process") &&
                                    String(targetId) === String(process.id)
                                );
                            })
                            .map((action) => String(
                                action.source_controller ||
                                action.source_controller_id ||
                                action.controller_id ||
                                action.source ||
                                ""
                            ))
                            .filter(Boolean),
                        ],
                    )];
                    const relatedControllers = relatedControllerIds.map((controllerId) =>
                        controllers.find((controller) => String(controller.id) === controllerId)
                    ).filter(Boolean);

                    return (
                    <div
                        key={process.id || index}
                        className="rounded-2xl border border-slate-200 bg-white p-4"
                    >

                        <div className="font-semibold">
                        {process.name ||
                            "Controlled Process"}
                        </div>
                        <div className="mt-3">
                            <div className="text-xs font-medium text-slate-500">
                                Related controllers
                            </div>
                            {relatedControllers.length > 0 ? (
                                <div className="mt-1 text-sm text-slate-700">
                                    {relatedControllers.map((controller) => controller.name || controller.id).join(", ")}
                                </div>
                            ) : (
                                <div className="mt-1 text-sm text-slate-500">
                                    No controller linked.
                                </div>
                            )}
                        </div>

                    </div>
                    );
                    })}

                {selectedOverview ===
                "mission_phases" &&

                (report?.control_structure
                    ?.mission_phases || []).map(
                    (phase, index) => (

                    <div
                        key={phase.id || index}
                        className="rounded-2xl border border-slate-200 bg-white p-4"
                    >

                        <div className="font-semibold">
                        {phase.name ||
                            phase.description ||
                            "Mission Phase"}
                        </div>

                    </div>
                    ))}

                {selectedOverview ===
                "control_actions" &&

                (report?.control_structure
                    ?.control_actions || []).map(
                    (action, index) => {
                    const controllers = report?.control_structure?.controllers || [];
                    const processes = report?.control_structure?.controlled_processes || [];
                    const sourceControllerId = String(
                        action.source_controller ||
                        action.source_controller_id ||
                        action.controller_id ||
                        action.source ||
                        ""
                    );
                    const sourceController = controllers.find(
                        (controller) => String(controller.id) === sourceControllerId
                    );
                    const targetType = action.target_type?.value || action.target_type;
                    const targetId = String(
                        action.target_id ||
                        action.target_controller_id ||
                        action.target_process_id ||
                        action.target_process ||
                        action.target ||
                        ""
                    );
                    const targetController = controllers.find(
                        (controller) => String(controller.id) === targetId
                    );
                    const targetProcess = processes.find(
                        (process) => String(process.id) === targetId
                    );
                    const targetEntity = targetType === "controller"
                        ? targetController || targetProcess
                        : targetProcess || targetController;
                    const resolvedTargetType = targetType === "controller" || (!targetType && targetController)
                        ? "Controller"
                        : "Controlled process";
                    const actionUcas = ucas.filter(
                        (uca) => String(uca.control_action_id) === String(action.id)
                    );

                    return (
                    <details
                        key={action.id || index}
                        className="rounded-2xl border border-slate-200 bg-white p-4"
                    >
                        <summary className="cursor-pointer font-semibold text-slate-900">
                            {action.name ||
                                action.control_action_name ||
                                "Control Action"}
                            <span className="ml-2 text-sm font-normal text-slate-500">
                                ({actionUcas.length} UCAs)
                            </span>
                        </summary>
                        <div className="mt-4 border-t border-slate-100 pt-4">
                            <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <div className="text-xs font-medium text-slate-500">
                                    Source controller
                                </div>
                                <div className="mt-1 text-sm text-slate-700">
                                    {sourceController?.name || action.source_controller_name || sourceControllerId || "Not specified"}
                                </div>
                            </div>
                            <div>
                                <div className="text-xs font-medium text-slate-500">
                                    Target {resolvedTargetType.toLowerCase()}
                                </div>
                                <div className="mt-1 text-sm text-slate-700">
                                    {targetEntity?.name || targetId || "Not specified"}
                                </div>
                            </div>
                            </div>
                            <ControlActionUcaPanel
                                controlAction={action}
                                ucas={actionUcas}
                                isGenerating={generatingActionId === String(action.id)}
                                error={
                                    generationErrorActionId === String(action.id)
                                        ? generationError
                                        : ""
                                }
                                onGenerate={(regenerate) =>
                                    onGenerateUcas?.(action.id, regenerate)
                                }
                                onReportUpdated={onReportUpdated}
                            />
                        </div>
                    </details>
                    );
                    })}

                {selectedOverview === "unsafe_control_actions" && (
                    <div className="space-y-4">
                        <ManualArtifactForm artifactType="uca" report={report} onCreate={onCreateArtifact} />
                        <UcaExplorer
                            ucas={ucas}
                            report={report}
                            onUpdateReview={onUpdateReview}
                            onUpdateUca={onUpdateUca}
                            reviewSaving={reviewSaving}
                        />
                    </div>
                    )}

                {selectedOverview === "system_constraints" && (
                    <div className="space-y-3">
                        <ManualArtifactForm artifactType="system_constraint" report={report} onCreate={onCreateArtifact} />
                        {(report?.system_constraints || []).length === 0 ? (
                            <div className="rounded-2xl bg-white p-4 text-sm text-slate-500">
                                No system safety constraints are available.
                            </div>
                        ) : (
                            (report?.system_constraints || []).map(
                                (constraint, index) => (
                                    <div
                                        key={constraint.id || index}
                                        className="rounded-2xl border border-cyan-200 bg-white p-4"
                                    >
                                        <div className="text-xs font-semibold text-cyan-700">
                                            {constraint.id || `SSC-${index + 1}`}
                                        </div>
                                        <p className="mt-2 text-sm font-medium text-slate-900">
                                            {constraint.description}
                                        </p>
                                        <div className="mt-3 rounded-xl bg-cyan-50 p-3">
                                            <div className="text-xs font-medium text-cyan-700">
                                                Related Hazards
                                            </div>
                                            <div className="mt-1 text-sm text-slate-700">
                                                {(constraint.related_hazards || []).join(", ") || "Not specified"}
                                            </div>
                                        </div>
                                    </div>
                                )
                            )
                        )}
                    </div>
                )}

                {selectedOverview === "safety_constraints" && (
                    <div className="space-y-3">
                        <ManualArtifactForm artifactType="safety_constraint" report={report} onCreate={onCreateArtifact} />
                        {(report?.safety_constraints || []).length === 0 ? (
                            <div className="rounded-2xl bg-white p-4 text-sm text-slate-500">
                                No UCA safety constraints are available.
                            </div>
                        ) : (
                            (report?.safety_constraints || []).map((constraint, index) => (
                                <div key={constraint.id || index} className="rounded-2xl border border-sky-200 bg-white p-4">
                                    <div className="text-xs font-semibold text-sky-700">{constraint.id || `SC-${index + 1}`}</div>
                                    <p className="mt-2 text-sm font-medium text-slate-900">
                                        {constraint.refined_constraint_text || constraint.constraint_text}
                                    </p>
                                    <div className="mt-3 text-sm text-slate-600">
                                        Source UCA: {constraint.source_uca_id}
                                    </div>
                                    {constraint.rationale || constraint.refined_rationale ? (
                                        <p className="mt-2 text-sm text-slate-600">
                                            {constraint.refined_rationale || constraint.rationale}
                                        </p>
                                    ) : null}
                                </div>
                            ))
                        )}
                    </div>
                )}

                {selectedOverview === "loss_scenarios" && (

                    <div className="space-y-3">

                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                            <div>
                                <h3 className="font-semibold text-slate-800">Loss Scenarios</h3>
                                <p className="mt-1 text-sm text-slate-500">
                                    Generate scenarios from all generated UCAs.
                                </p>
                            </div>
                            <GenerateLossScenariosButton
                                reportId={reportId}
                                report={report}
                                onReportUpdated={onReportUpdated}
                            />
                        </div>
                        <ManualArtifactForm artifactType="loss_scenario" report={report} onCreate={onCreateArtifact} />

                        {(report?.loss_scenarios || []).length === 0 ? (

                        <div className="rounded-2xl bg-white p-4 text-sm text-slate-500">
                            No loss scenarios are available.
                        </div>

                        ) : (

                        (report?.loss_scenarios || []).map(
                            (scenario, index) => {

                            const displayedDescription =
                                scenario.refined_scenario_description ||
                                scenario.scenario_description ||
                                scenario.description ||
                                "No scenario description available.";

                            const displayedCauses =
                                scenario.refined_possible_causes?.length
                                ? scenario.refined_possible_causes
                                : scenario.possible_causes || [];

                            const displayedMitigations =
                                scenario
                                .refined_suggested_mitigations
                                ?.length
                                ? scenario
                                    .refined_suggested_mitigations
                                : scenario.suggested_mitigations || [];

                            const displayedRationale =
                                scenario.refinement_rationale || "";

                            return (

                                <div
                                key={scenario.id || index}
                                className="rounded-2xl border border-rose-200 bg-white p-4"
                                >

                                <div className="flex items-start justify-between gap-4">

                                    <div>

                                    <div className="text-xs font-semibold text-rose-700">
                                        {scenario.id ||
                                        `CS-${index + 1}`}
                                    </div>

                                    <div className="mt-1 text-sm font-medium text-slate-500">
                                        {scenario.scenario_category ||
                                        "Loss Scenario"}
                                    </div>

                                    </div>

                                    <div className="flex items-center gap-2">
                                        <span className="shrink-0 rounded-full bg-rose-100 px-3 py-1 text-xs font-medium text-rose-700">
                                        {scenario.priority || "Medium"}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setEditingScenarioId(
                                                editingScenarioId === scenario.id ? null : scenario.id
                                            )}
                                            className="rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                                        >
                                            {editingScenarioId === scenario.id ? "Close editor" : "Edit"}
                                        </button>
                                    </div>

                                </div>

                                {editingScenarioId === scenario.id ? (
                                    <div className="mt-4">
                                        <LossScenarioEditor
                                            key={`${reportId}-${scenario.id}`}
                                            scenario={scenario}
                                            onSave={(changes) => onUpdateLossScenario(scenario.id, changes)}
                                            onCancel={() => setEditingScenarioId(null)}
                                        />
                                    </div>
                                ) : null}

                                <div className="mt-3 rounded-xl bg-rose-50 p-4">

                                    <div className="text-sm font-medium text-slate-900">
                                    {displayedDescription}
                                    </div>

                                    {scenario.refined_scenario_description && (

                                    <div className="mt-2 text-xs font-medium text-indigo-600">
                                        LLM-refined scenario
                                    </div>

                                    )}

                                </div>

                                <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">

                                    <div className="rounded-xl bg-slate-50 p-3">

                                    <div className="text-xs font-medium text-slate-500">
                                        Source UCA
                                    </div>

                                    <div className="mt-1">
                                        {scenario.source_uca_id ||
                                        "Not specified"}
                                    </div>

                                    </div>

                                    <div className="rounded-xl bg-slate-50 p-3">

                                    <div className="text-xs font-medium text-slate-500">
                                        Control Action
                                    </div>

                                    <div className="mt-1">
                                        {scenario.control_action_name ||
                                        scenario.control_action_id ||
                                        "Not specified"}
                                    </div>

                                    </div>

                                </div>

                                <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">

                                    <div className="rounded-xl bg-amber-50 p-3">

                                        <div className="text-xs font-medium text-amber-700">
                                        Related Hazard
                                        </div>

                                        <div className="mt-1 font-medium text-slate-800">
                                        {scenario.related_hazard_id ||
                                            "Not specified"}
                                        </div>

                                        {scenario.related_hazard_description && (
                                        <div className="mt-1 text-sm text-slate-600">
                                            {scenario.related_hazard_description}
                                        </div>
                                        )}

                                    </div>

                                    <div className="rounded-xl bg-red-50 p-3">

                                        <div className="text-xs font-medium text-red-700">
                                        Related Losses
                                        </div>

                                        {(scenario.related_loss_ids || []).length === 0 ? (

                                        <div className="mt-1 text-sm text-slate-500">
                                            No related losses found.
                                        </div>

                                        ) : (

                                        <div className="mt-2 space-y-2">

                                            {scenario.related_loss_ids.map(
                                            (lossId, lossIndex) => (

                                                <div
                                                key={`${scenario.id}-${lossId}`}
                                                className="rounded-lg bg-white p-2"
                                                >
                                                <div className="font-medium text-red-700">
                                                    {lossId}
                                                </div>

                                                <div className="text-sm text-slate-600">
                                                    {scenario
                                                    .related_loss_descriptions?.[
                                                        lossIndex
                                                    ] ||
                                                    "Description unavailable"}
                                                </div>
                                                </div>

                                            )
                                            )}

                                        </div>

                                        )}

                                    </div>

                                </div>

                                {displayedCauses.length > 0 && (

                                    <div className="mt-4">

                                    <div className="text-sm font-semibold text-slate-700">
                                        Possible Causes
                                    </div>

                                    <ul className="mt-2 space-y-2">

                                        {displayedCauses.map(
                                        (cause, causeIndex) => (

                                            <li
                                            key={causeIndex}
                                            className="rounded-xl bg-orange-50 p-3 text-sm text-slate-700"
                                            >
                                            {cause}
                                            </li>

                                        )
                                        )}

                                    </ul>

                                    </div>

                                )}

                                {displayedMitigations.length > 0 && (

                                    <div className="mt-4">

                                    <div className="text-sm font-semibold text-slate-700">
                                        Suggested Mitigations
                                    </div>

                                    <ul className="mt-2 space-y-2">

                                        {displayedMitigations.map(
                                        (
                                            mitigation,
                                            mitigationIndex
                                        ) => (

                                            <li
                                            key={mitigationIndex}
                                            className="rounded-xl bg-green-50 p-3 text-sm text-slate-700"
                                            >
                                            {mitigation}
                                            </li>

                                        )
                                        )}

                                    </ul>

                                    </div>

                                )}

                                {displayedRationale && (

                                    <div className="mt-4 rounded-xl bg-violet-50 p-3">

                                    <div className="text-xs font-medium text-violet-700">
                                        Refinement Rationale
                                    </div>

                                    <div className="mt-1 text-sm text-slate-700">
                                        {displayedRationale}
                                    </div>

                                    </div>

                                )}

                                {scenario.refined_scenario_description && (

                                    <details className="mt-4 rounded-xl bg-slate-100 p-3">

                                    <summary className="cursor-pointer text-sm font-medium text-slate-600">
                                        Show original scenario
                                    </summary>

                                    <div className="mt-3 text-sm text-slate-700">
                                        {scenario.scenario_description}
                                    </div>

                                    {(scenario.possible_causes || [])
                                        .length > 0 && (

                                        <div className="mt-3">

                                        <div className="text-xs font-semibold text-slate-500">
                                            Original Causes
                                        </div>

                                        <ul className="mt-1 list-disc pl-5">

                                            {scenario.possible_causes.map(
                                            (
                                                cause,
                                                causeIndex
                                            ) => (

                                                <li key={causeIndex}>
                                                {cause}
                                                </li>

                                            )
                                            )}

                                        </ul>

                                        </div>

                                    )}

                                    {(scenario.suggested_mitigations ||
                                        []).length > 0 && (

                                        <div className="mt-3">

                                        <div className="text-xs font-semibold text-slate-500">
                                            Original Mitigations
                                        </div>

                                        <ul className="mt-1 list-disc pl-5">

                                            {scenario
                                            .suggested_mitigations
                                            .map(
                                                (
                                                mitigation,
                                                mitigationIndex
                                                ) => (

                                                <li
                                                    key={
                                                    mitigationIndex
                                                    }
                                                >
                                                    {mitigation}
                                                </li>

                                                )
                                            )}

                                        </ul>

                                        </div>

                                    )}

                                    </details>

                                )}

                                </div>

                            );
                            }
                        )

                        )}

                    </div>

                )}
            </div>
        </div>
  ) : null;

  return (

    

    <div className="workspace-panel-content">

        <div className="space-y-5">
            {overviewSteps.map((step) => (
                <Fragment key={step.step}>
                <section className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h3 className="text-base font-bold text-slate-900">{step.step}</h3>
                        <p className="text-sm text-slate-600">{step.title}</p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        {step.items.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                aria-pressed={selectedOverview === item.id}
                                onClick={() => setSelectedOverview(item.id)}
                                className={`rounded-xl p-4 text-left transition hover:brightness-95 ${item.style} ${
                                    selectedOverview === item.id ? "ring-2 ring-blue-500" : ""
                                }`}
                            >
                                <span className="block text-sm font-medium">{item.label}</span>
                                <span className="mt-1 block text-2xl font-bold">{item.count}</span>
                            </button>
                        ))}
                    </div>
                </section>
                {step.items.some((item) => item.id === selectedOverview)
                    ? selectedOverviewPanel
                    : null}
                </Fragment>
            ))}
        </div>


    </div>
  );
}
