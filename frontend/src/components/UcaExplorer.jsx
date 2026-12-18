import { useMemo, useState } from "react";
import { getUcaStatusLabel } from "../ucaCandidates";
import { REVIEW_CHOICES, reviewCounts, reviewLabel, reviewStatus } from "../ucaReview";
import UcaEditor from "./UcaEditor";

const UCA_TYPES = [
    { value: "Not Provided", label: "Not provided" },
    { value: "Provided", label: "Provided" },
    { value: "Wrong Timing or Order", label: "Wrong timing / order" },
    { value: "Applied Too Long or Stopped Too Soon", label: "Too long / too soon" },
];
const PRIORITY_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const PAGE_SIZE = 25;
const ALL = "all";

function actionName(uca) {
    return uca.control_action_name || "Control action not specified";
}

function description(uca) {
    return uca.refined_description || uca.description || "No UCA description available.";
}

function hazardIds(uca) {
    const ids = (uca.related_hazards || []).map((hazard) => hazard.id).filter(Boolean);
    if (ids.length === 0 && uca.related_hazard_id) ids.push(uca.related_hazard_id);
    return ids;
}

function priorityClass(priority) {
    if (priority === "Critical") return "bg-red-200 text-red-800";
    if (priority === "High") return "bg-orange-100 text-orange-800";
    if (priority === "Low") return "bg-green-100 text-green-700";
    return "bg-yellow-100 text-yellow-700";
}

function statusClass(status) {
    if (status === "Approve" || status === "Approved") return "bg-green-100 text-green-700";
    if (status === "Requires attention" || status === "Needs Human Input") return "bg-orange-100 text-orange-800";
    if (status === "Decline" || status === "Rejected") return "bg-red-100 text-red-700";
    return "bg-slate-100 text-slate-600";
}

function uniqueSorted(values) {
    return [...new Set(values.filter(Boolean))].sort((a, b) =>
        String(a).localeCompare(String(b), undefined, { numeric: true }),
    );
}

function FilterSelect({ label, value, onChange, options, labelFor = (option) => option }) {
    return (
        <label className="text-xs font-medium text-slate-500">
            {label}
            <select
                value={value}
                onChange={(event) => onChange(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"
            >
                <option value={ALL}>All</option>
                {options.map((option) => (
                    <option key={option} value={option}>
                        {labelFor(option)}
                    </option>
                ))}
            </select>
        </label>
    );
}

function UcaReview({ uca, onUpdateReview, reviewSaving }) {
    const [comment, setComment] = useState(uca.review_comment || "");
    const [error, setError] = useState("");

    async function save(status) {
        setError("");
        try {
            await onUpdateReview(uca.id, status, comment);
        } catch (saveError) {
            setError(saveError.message || "Could not save the review.");
        }
    }

    const buttonColors = {
        green: "bg-green-700 hover:bg-green-800",
        orange: "bg-orange-700 hover:bg-orange-800",
        red: "bg-red-700 hover:bg-red-800",
    };

    return (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
            <h4 className="text-sm font-semibold text-slate-800">Review UCA</h4>
            <p className="mt-1 text-xs text-slate-500">
                Reviewed by: {uca.reviewed_by || "Not reviewed"}
            </p>
            <label className="mt-3 block text-sm font-medium text-slate-700">
                Review comment
                <textarea
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="Add review notes or required human input"
                    rows={2}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
                {REVIEW_CHOICES.map((choice) => (
                    <button
                        key={choice.value}
                        type="button"
                        disabled={reviewSaving}
                        aria-pressed={reviewStatus(uca) === choice.value}
                        onClick={() => save(choice.value)}
                        className={`rounded-lg px-3 py-2 text-sm font-medium text-white disabled:opacity-50 ${buttonColors[choice.color]}`}
                    >
                        {choice.label}
                    </button>
                ))}
                <button
                    type="button"
                    disabled={reviewSaving}
                    onClick={() => save(reviewStatus(uca))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                    Save comment
                </button>
            </div>
            {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        </div>
    );
}

function DetailBlock({ title, tone, children }) {
    return (
        <div className={`rounded-xl p-3 ${tone}`}>
            <div className="text-xs font-medium text-slate-600">{title}</div>
            <div className="mt-1 text-sm text-slate-700">{children}</div>
        </div>
    );
}

function UcaDetails({ uca }) {
    const hazards = uca.related_hazards || [];
    const scores = [
        ["LLM severity", uca.llm_severity],
        ["LLM likelihood", uca.llm_likelihood],
        ["Relevance score", uca.relevance_score],
    ];
    const hasScores = scores.some(([, value]) => value != null);

    return (
        <div className="grid gap-3 sm:grid-cols-2">
            <DetailBlock title="Source controller" tone="bg-slate-50">
                {uca.source_controller_name || uca.source_controller_id || "Not specified"}
            </DetailBlock>
            <DetailBlock title="Operational mode / phase" tone="bg-slate-50">
                {uca.mission_phase_name || "No specific mode or phase"}
            </DetailBlock>
            <div className="sm:col-span-2">
                <DetailBlock title="Related hazards" tone="bg-green-50">
                    {hazards.length > 0 ? (
                        <div className="space-y-2">
                            {hazards.map((hazard) => (
                                <div key={`${uca.id}-${hazard.id}`} className="rounded-lg bg-white p-2">
                                    <span className="text-xs font-semibold text-green-700">
                                        {hazard.id}
                                    </span>{" "}
                                    {hazard.descriptionfin || hazard.description}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <>
                            <div className="font-medium">
                                {uca.related_hazard_id || "Not specified"}
                            </div>
                            {uca.related_hazard_description}
                        </>
                    )}
                </DetailBlock>
            </div>
            {uca.refined_context && (
                <div className="sm:col-span-2">
                    <DetailBlock title="Refined unsafe context" tone="bg-indigo-50">
                        {uca.refined_context}
                    </DetailBlock>
                </div>
            )}
            {hasScores && (
                <div className="grid grid-cols-3 gap-3 sm:col-span-2">
                    {scores.map(([label, value]) => (
                        <DetailBlock key={label} title={label} tone="bg-slate-50">
                            <span className="font-semibold">{value ?? "N/A"}</span>
                        </DetailBlock>
                    ))}
                </div>
            )}
            {uca.llm_reasoning && (
                <div className="sm:col-span-2">
                    <DetailBlock title="LLM reasoning" tone="bg-violet-50">
                        {uca.llm_reasoning}
                    </DetailBlock>
                </div>
            )}
            {uca.filter_reason && (
                <div className="sm:col-span-2">
                    <DetailBlock title="Filtering / scoring explanation" tone="bg-indigo-50">
                        {uca.filter_reason}
                    </DetailBlock>
                </div>
            )}
            {uca.refinement_rationale && (
                <div className="sm:col-span-2">
                    <DetailBlock title="Refinement rationale" tone="bg-blue-50">
                        {uca.refinement_rationale}
                    </DetailBlock>
                </div>
            )}
            {uca.refined_description && (
                <div className="sm:col-span-2">
                    <DetailBlock title="Original UCA" tone="bg-slate-100">
                        {uca.description}
                    </DetailBlock>
                </div>
            )}
        </div>
    );
}

export default function UcaExplorer({
    ucas,
    report,
    onUpdateReview,
    onUpdateUca,
    reviewSaving,
}) {
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState({
        action: ALL,
        type: ALL,
        priority: ALL,
        status: ALL,
        hazard: ALL,
        phase: ALL,
    });
    const [sortBy, setSortBy] = useState("id");
    const [pendingOnly, setPendingOnly] = useState(false);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [expanded, setExpanded] = useState(() => new Set());
    const [editingId, setEditingId] = useState(null);

    function setFilter(key, value) {
        setFilters((current) => ({ ...current, [key]: value }));
        setVisibleCount(PAGE_SIZE);
    }

    function resetFilters() {
        setSearch("");
        setPendingOnly(false);
        setFilters({
            action: ALL,
            type: ALL,
            priority: ALL,
            status: ALL,
            hazard: ALL,
            phase: ALL,
        });
        setVisibleCount(PAGE_SIZE);
    }

    function toggleExpanded(id) {
        setExpanded((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    const options = useMemo(
        () => ({
            actions: uniqueSorted(ucas.map(actionName)),
            priorities: ["Critical", "High", "Medium", "Low"],
            statuses: uniqueSorted(ucas.map(reviewStatus)),
            hazards: uniqueSorted(ucas.flatMap(hazardIds)),
            phases: uniqueSorted(ucas.map((uca) => uca.mission_phase_name)),
        }),
        [ucas],
    );

    const matrix = useMemo(() => {
        const rows = new Map();
        for (const uca of ucas) {
            const name = actionName(uca);
            if (!rows.has(name)) rows.set(name, {});
            const cells = rows.get(name);
            const type = uca.uca_type || "";
            (cells[type] ||= []).push(uca);
        }
        return [...rows.entries()].sort(([a], [b]) =>
            a.localeCompare(b, undefined, { numeric: true }),
        );
    }, [ucas]);

    const filtered = useMemo(() => {
        const query = search.trim().toLowerCase();
        const result = ucas.filter((uca) => {
            if (filters.action !== ALL && actionName(uca) !== filters.action) return false;
            if (filters.type !== ALL && uca.uca_type !== filters.type) return false;
            if (filters.priority !== ALL && (uca.priority || "Medium") !== filters.priority) return false;
            if (filters.status !== ALL && reviewStatus(uca) !== filters.status) return false;
            if (pendingOnly && reviewStatus(uca) !== "Pending") return false;
            if (filters.hazard !== ALL && !hazardIds(uca).includes(filters.hazard)) return false;
            if (filters.phase !== ALL && uca.mission_phase_name !== filters.phase) return false;
            if (!query) return true;
            return [uca.id, description(uca), uca.refined_context, actionName(uca), uca.llm_reasoning]
                .join(" ")
                .toLowerCase()
                .includes(query);
        });

        const compare = {
            id: (a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }),
            priority: (a, b) =>
                (PRIORITY_RANK[a.priority || "Medium"] ?? 2) - (PRIORITY_RANK[b.priority || "Medium"] ?? 2),
            relevance: (a, b) => (b.relevance_score ?? -1) - (a.relevance_score ?? -1),
            action: (a, b) => actionName(a).localeCompare(actionName(b), undefined, { numeric: true }),
        }[sortBy];
        return [...result].sort(compare);
    }, [ucas, filters, search, pendingOnly, sortBy]);

    function selectCell(action, type) {
        const active = filters.action === action && filters.type === type;
        setFilters((current) => ({
            ...current,
            action: active ? ALL : action,
            type: active ? ALL : type,
        }));
        setVisibleCount(PAGE_SIZE);
    }

    if (ucas.length === 0) {
        return (
            <div className="rounded-2xl bg-white p-4 text-sm text-slate-500">
                No UCA candidates are available.
            </div>
        );
    }

    const hasActiveFilter =
        search !== "" || pendingOnly || Object.values(filters).some((value) => value !== ALL);
    const visible = filtered.slice(0, visibleCount);

    return (
        <div className="space-y-4">
            <div className="overflow-x-auto rounded-2xl border border-yellow-200 bg-white p-4">
                <div className="mb-2 text-sm font-semibold text-slate-800">
                    Coverage: control action × UCA type
                </div>
                <table className="w-full min-w-[32rem] border-separate border-spacing-1 text-sm">
                    <thead>
                        <tr>
                            <th className="text-left text-xs font-medium text-slate-500">
                                Control action
                            </th>
                            {UCA_TYPES.map((type) => (
                                <th key={type.value} className="text-xs font-medium text-slate-500">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setFilter("type", filters.type === type.value ? ALL : type.value)
                                        }
                                        className={`rounded px-1 ${filters.type === type.value ? "bg-yellow-200" : "hover:bg-slate-100"}`}
                                    >
                                        {type.label}
                                    </button>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {matrix.map(([action, cells]) => (
                            <tr key={action}>
                                <td className="max-w-[16rem] truncate text-left text-slate-800">
                                    <button
                                        type="button"
                                        title={action}
                                        onClick={() =>
                                            setFilter("action", filters.action === action ? ALL : action)
                                        }
                                        className={`max-w-full truncate rounded px-1 text-left ${filters.action === action ? "bg-yellow-200" : "hover:bg-slate-100"}`}
                                    >
                                        {action}
                                    </button>
                                </td>
                                {UCA_TYPES.map((type) => {
                                    const cell = cells[type.value];
                                    const counts = cell ? reviewCounts(cell) : {};
                                    const statuses = [
                                        ...REVIEW_CHOICES.map((choice) => choice.value),
                                        "Pending",
                                        ...Object.keys(counts).filter(
                                            (status) => status !== "Pending" &&
                                                !REVIEW_CHOICES.some((choice) => choice.value === status),
                                        ),
                                    ].filter((status) => counts[status]);
                                    const label = cell
                                        ? `${cell.length} UCA(s): ${statuses.map(
                                            (status) => `${counts[status]} ${reviewLabel(status)}`,
                                        ).join(", ")}`
                                        : "No UCA for this combination";
                                    const selected =
                                        filters.action === action && filters.type === type.value;
                                    return (
                                        <td key={type.value} className="text-center">
                                            <button
                                                type="button"
                                                disabled={!cell}
                                                onClick={() => selectCell(action, type.value)}
                                                title={label}
                                                aria-label={`${action}, ${type.label}: ${label}`}
                                                className={`flex min-h-8 w-full items-stretch overflow-hidden rounded-lg font-semibold ${selected ? "ring-2 ring-yellow-500" : ""}`}
                                            >
                                                {cell ? statuses.map((status) => (
                                                    <span
                                                        key={status}
                                                        className={`flex flex-1 items-center justify-center px-1 ${statusClass(status)}`}
                                                    >
                                                        {counts[status]}
                                                    </span>
                                                )) : <span className="w-full bg-slate-50 text-slate-300">–</span>}
                                            </button>
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
                    <span className="rounded bg-green-100 px-2 py-0.5">Approve</span>
                    <span className="rounded bg-orange-100 px-2 py-0.5">Requires attention</span>
                    <span className="rounded bg-red-100 px-2 py-0.5">Decline</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5">Pending / other</span>
                    <span className="rounded bg-slate-50 px-2 py-0.5">Gap (– no UCA)</span>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                    Each coloured segment shows the number of UCAs with that review status.
                </p>
            </div>

            <div className="uca-filters sticky top-0 z-10 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-xs font-medium text-slate-500 sm:col-span-2">
                        Search
                        <input
                            type="search"
                            value={search}
                            onChange={(event) => {
                                setSearch(event.target.value);
                                setVisibleCount(PAGE_SIZE);
                            }}
                            placeholder="ID, description, context, reasoning..."
                            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-800"
                        />
                    </label>
                    <FilterSelect label="Control action" value={filters.action} onChange={(v) => setFilter("action", v)} options={options.actions} />
                    <FilterSelect label="UCA type" value={filters.type} onChange={(v) => setFilter("type", v)} options={UCA_TYPES.map((type) => type.value)} />
                    <FilterSelect label="Priority" value={filters.priority} onChange={(v) => setFilter("priority", v)} options={options.priorities} />
                    <FilterSelect label="Review status" value={filters.status} onChange={(v) => setFilter("status", v)} options={options.statuses} labelFor={reviewLabel} />
                    <FilterSelect label="Hazard" value={filters.hazard} onChange={(v) => setFilter("hazard", v)} options={options.hazards} />
                    <FilterSelect label="Mode / phase" value={filters.phase} onChange={(v) => setFilter("phase", v)} options={options.phases} />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                    <div className="flex flex-wrap items-center gap-4">
                        <span className="font-medium text-slate-700">
                            {filtered.length} of {ucas.length} UCAs
                        </span>
                        <label className="flex items-center gap-2 text-slate-600">
                            <input
                                type="checkbox"
                                checked={pendingOnly}
                                onChange={(event) => {
                                    setPendingOnly(event.target.checked);
                                    setVisibleCount(PAGE_SIZE);
                                }}
                            />
                            Pending only
                        </label>
                        <label className="flex items-center gap-2 text-slate-600">
                            Sort by
                            <select
                                value={sortBy}
                                onChange={(event) => setSortBy(event.target.value)}
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm"
                            >
                                <option value="id">ID</option>
                                <option value="priority">Priority</option>
                                <option value="relevance">Relevance score</option>
                                <option value="action">Control action</option>
                            </select>
                        </label>
                    </div>
                    {hasActiveFilter && (
                        <button
                            type="button"
                            onClick={resetFilters}
                            className="rounded-lg border border-slate-300 px-3 py-1 text-slate-600 hover:bg-slate-50"
                        >
                            Clear filters
                        </button>
                    )}
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="rounded-2xl bg-white p-4 text-sm text-slate-500">
                    No UCAs match the current filters.
                </div>
            ) : (
                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-yellow-200 bg-white">
                    {visible.map((uca, index) => {
                        const id = uca.id || `UCA-${index + 1}`;
                        const isOpen = expanded.has(id);
                        const status = reviewStatus(uca);
                        return (
                            <div key={id}>
                                <div
                                    onClick={() => {
                                        if (!window.getSelection()?.toString()) toggleExpanded(id);
                                    }}
                                    className="flex w-full cursor-pointer flex-wrap items-start gap-3 px-4 py-2.5 text-left hover:bg-yellow-50 sm:flex-nowrap"
                                >
                                    <button
                                        type="button"
                                        aria-expanded={isOpen}
                                        aria-label={isOpen ? `Collapse ${id}` : `Expand ${id}`}
                                        className="flex shrink-0 items-start gap-3"
                                    >
                                        <span className="w-4 text-slate-400">{isOpen ? "▾" : "▸"}</span>
                                        <span className="w-16 text-left text-xs font-semibold text-yellow-700">{id}</span>
                                    </button>
                                    <span className="min-w-0 flex-1 basis-full sm:basis-auto">
                                        <span
                                            onClick={isOpen ? (event) => event.stopPropagation() : undefined}
                                            className={`block text-base text-slate-900 ${isOpen ? "cursor-text select-text whitespace-pre-wrap" : "truncate"}`}
                                        >
                                            {description(uca)}
                                        </span>
                                        <span className="block truncate text-sm text-slate-500">
                                            {actionName(uca)} · {uca.uca_type || "UCA type not specified"} · {getUcaStatusLabel(uca)}
                                        </span>
                                    </span>
                                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${priorityClass(uca.priority)}`}>
                                        {uca.priority || "Medium"}
                                    </span>
                                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${statusClass(status)}`}>
                                        {reviewLabel(status)}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setEditingId(id);
                                            setExpanded((current) => new Set(current).add(id));
                                        }}
                                        className="shrink-0 rounded-lg border border-blue-200 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                                    >
                                        Edit
                                    </button>
                                </div>
                                {isOpen && (
                                    <div className="cursor-text select-text bg-yellow-50/40 px-4 pb-4 pt-1">
                                        {editingId === id ? (
                                            <UcaEditor
                                                key={`${report?.project_id}-${uca.id}`}
                                                uca={uca}
                                                report={report}
                                                onSave={(changes) => onUpdateUca(uca.id, changes)}
                                                onCancel={() => setEditingId(null)}
                                            />
                                        ) : (
                                            <>
                                                <UcaDetails uca={uca} />
                                                <UcaReview uca={uca} onUpdateReview={onUpdateReview} reviewSaving={reviewSaving} />
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {filtered.length > visible.length && (
                <button
                    type="button"
                    onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                    className="w-full rounded-2xl border border-slate-300 bg-white py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                    Show more ({filtered.length - visible.length} remaining)
                </button>
            )}
        </div>
    );
}
