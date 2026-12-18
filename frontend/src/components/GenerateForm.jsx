import { parseControlStructureText } from "../controlStructureText";
import { formatExtractedSystemDescription } from "../descriptionFormatter";

export default function GenerateForm({
  projectName,
  setProjectName,
  systemDescription,
  setSystemDescription,
  controlStructureText,
  setControlStructureText,
  onCreateManualProject,
  onSaveControlStructure,
  isCreatingManualProject,
  isSavingControlStructure,
  extractControlStructure,
  isExtracting,
  generateFullReport,
  isGeneratingFull,
  report,
  setReport,
  setReportId,
}) {
  const displayedDescription =
    typeof systemDescription === "string"
      ? systemDescription
      : formatExtractedSystemDescription(systemDescription);
  let structureError = "";
  try {
    parseControlStructureText(controlStructureText);
  } catch (error) {
    structureError = error.message;
  }

  const clearReport = () => {
    localStorage.removeItem("stpa_report_id");
    if (typeof setReport === "function") setReport(null);
    if (typeof setReportId === "function") setReportId(null);
  };

  return (

    <div className="workspace-panel-content">

      <div>

        <h3 className="text-xl font-bold tracking-tight text-slate-900">

          {isExtracting
            ? "Extracting Control Structure..."
            : report
            ? report.project_name
            : "Define your system"}

        </h3>

        <p className="mt-2 text-slate-600">
          Review, visualize, and validate AI-generated STPA analyses.
        </p>

      </div>

      <div className="mt-6 space-y-4">

        <input
          type="text"
          placeholder="Project name"
          value={projectName}
          onChange={(e) =>
            setProjectName(e.target.value)
          }
          className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm shadow-sm focus:border-blue-500 focus:outline-none"
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="system-description" className="mb-2 block text-sm font-medium text-slate-700">
              System description
            </label>
            <textarea
              id="system-description"
              placeholder="Enter detailed system description..."
              value={displayedDescription}
              onChange={(e) => setSystemDescription(e.target.value)}
              className="min-h-[20rem] w-full resize-y whitespace-pre-wrap rounded-2xl border border-slate-300 px-4 py-3 font-mono text-sm leading-6 shadow-sm focus:border-blue-500 focus:outline-none"
            />
            <div className="mt-1 text-right text-sm text-slate-500">
              {displayedDescription.length} characters
            </div>
          </div>
          <div>
            <label htmlFor="control-structure-text" className="mb-2 block text-sm font-medium text-slate-700">
              Control structure (editable text)
            </label>
            <textarea
              id="control-structure-text"
              aria-describedby="control-structure-help"
              spellCheck="false"
              placeholder={'C1 "Controller" [controller]\nP1 "Controlled process" [process]\nM1 "Cruise" [phase]\nC1 -> P1 : provide command / status feedback'}
              value={controlStructureText}
              onChange={(event) => setControlStructureText(event.target.value)}
              className="min-h-[20rem] w-full resize-y whitespace-pre-wrap rounded-2xl border border-slate-300 px-4 py-3 font-mono text-sm leading-6 shadow-sm focus:border-blue-500 focus:outline-none"
            />
            <p id="control-structure-help" className="mt-1 text-sm text-slate-500">
              One entity per line: <code>ID "Label" [controller|process|phase|subsystem]</code>;
              the type may be omitted and is inferred from connections.
              Connections use <code>Controller -&gt; Target : control actions / feedback</code>;
              subsystems can use <code>ID contains member IDs</code>.
            </p>
            {structureError ? (
              <p className="mt-2 text-sm text-red-700" role="alert">{structureError}</p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">

          <button
            onClick={extractControlStructure}
            disabled={
              isExtracting ||
              isGeneratingFull ||
              !projectName ||
              !displayedDescription
            }
            className="rounded-2xl bg-slate-900 px-6 py-3 text-sm font-medium text-white shadow transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >

            {isExtracting
              ? "Extracting..."
              : "Extract Control Structure"}

          </button>

          {!report ? (
            <button
              type="button"
              onClick={onCreateManualProject}
              disabled={!projectName.trim() || isCreatingManualProject || isExtracting || isGeneratingFull || structureError}
              className="rounded-2xl border border-blue-700 px-5 py-3 text-sm font-medium text-blue-800 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isCreatingManualProject ? "Creating..." : "Create project manually"}
            </button>
          ) : (
            <button
              type="button"
              onClick={onSaveControlStructure}
              disabled={isSavingControlStructure || structureError}
              className="rounded-2xl border border-blue-700 px-5 py-3 text-sm font-medium text-blue-800 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSavingControlStructure ? "Saving..." : "Save control structure"}
            </button>
          )}

          <button
            type="button"
            onClick={generateFullReport}
            disabled={
              isGeneratingFull ||
              isExtracting ||
              !projectName ||
              !displayedDescription
            }
            className="rounded-2xl bg-blue-700 px-6 py-3 text-sm font-medium text-white shadow transition hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
            title="Run the complete STPA workflow and generate UCAs from every extracted control action"
          >
            {isGeneratingFull
              ? "Generating Full Report..."
              : "Generate Full Report"}
          </button>

          <button
            onClick={clearReport}
            className="rounded-2xl border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100"
            >
            Clear Report
            </button>

        </div>

      </div>

    </div>

  );
}
