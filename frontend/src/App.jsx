import { useEffect, useState } from "react";
import OverviewPanel from "./components/OverviewPanel";
import GenerateForm from "./components/GenerateForm";
import ControlStructureGraph from "./components/ControlStructureGraph";
import ProjectSummaryCard from "./components/ProjectSummaryCard";
import PdfUpload from "./components/PdfUpload";
import ExportButtons from "./components/ExportButtons";
import {
  formatControlStructureText,
  parseControlStructureText,
} from "./controlStructureText";
import {
  createManualArtifact,
  createManualProject,
  extractControlStructure,
  generateFullAnalysis,
  generateUcasForControlAction,
  createHazard,
  deleteHazard,
  createLoss,
  deleteLoss,
  loadReport,
  listProjects,
  updateReview,
  updateControlStructure,
  updateHazard,
  updateLoss,
  updateLossScenario,
  updateUca,
} from "./api/stpaApi";

export default function STPAFrontendStarter() {
  const [report, setReport] = useState(null);
  const [selectedOverview, setSelectedOverview] = useState(null);
  const [projectName, setProjectName] = useState("");
  const [systemDescription, setSystemDescription] = useState("");
  const [controlStructureText, setControlStructureText] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [isGeneratingFull, setIsGeneratingFull] = useState(false);
  const [isCreatingManualProject, setIsCreatingManualProject] = useState(false);
  const [isSavingControlStructure, setIsSavingControlStructure] = useState(false);
  const [generatingActionId, setGeneratingActionId] = useState(null);
  const [generationErrorActionId, setGenerationErrorActionId] = useState(null);
  const [generationError, setGenerationError] = useState("");
  const [reportId, setReportId] = useState(null);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [savedProjects, setSavedProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectLoading, setProjectLoading] = useState(false);
  const [projectLoadError, setProjectLoadError] = useState("");

  useEffect(() => {
    let active = true;

    async function initializeProjects() {
      try {
        const projects = await listProjects();
        if (!active) return;
        setSavedProjects(projects);

        const rememberedReportId = localStorage.getItem("stpa_report_id");
        if (!rememberedReportId) return;

        if (!projects.some((project) => project.report_id === rememberedReportId)) {
          localStorage.removeItem("stpa_report_id");
          return;
        }

        const data = await loadReport(rememberedReportId);
        if (!active) return;
        setReportId(rememberedReportId);
        setReport(data);
        setProjectName(data.project_name || "");
        setSystemDescription(data.system_description || "");
        setControlStructureText(formatControlStructureText(data.control_structure));
      } catch (error) {
        if (!active) return;
        setProjectLoadError(error.message);
        console.error("Failed to load saved projects", error);
      } finally {
        if (active) setProjectsLoading(false);
      }
    }

    initializeProjects();
    return () => {
      active = false;
    };
  }, []);

  async function refreshSavedProjects() {
    try {
      const projects = await listProjects();
      setSavedProjects(projects);
      setProjectLoadError("");
    } catch (error) {
      setProjectLoadError(`Could not refresh saved projects: ${error.message}`);
      console.error("Failed to refresh saved projects", error);
    }
  }

  async function selectSavedProject(selectedReportId) {
    setProjectLoadError("");
    if (!selectedReportId) {
      localStorage.removeItem("stpa_report_id");
      setReportId(null);
      setReport(null);
      setProjectName("");
      setSystemDescription("");
      setControlStructureText("");
      setSelectedOverview(null);
      return;
    }

    setProjectLoading(true);
    try {
      const data = await loadReport(selectedReportId);
      setReportId(selectedReportId);
      localStorage.setItem("stpa_report_id", selectedReportId);
      setReport(data);
      setProjectName(data.project_name || "");
      setSystemDescription(data.system_description || "");
      setControlStructureText(formatControlStructureText(data.control_structure));
      setSelectedOverview(null);
    } catch (error) {
      setProjectLoadError(`Could not open project: ${error.message}`);
      console.error("Failed to open saved project", error);
    } finally {
      setProjectLoading(false);
    }
  }

  async function extractStructure() {
    setIsExtracting(true);
    setGenerationError("");
    try {
      const data = await extractControlStructure({
        id: crypto.randomUUID(),
        name: projectName,
        system_description: systemDescription,
      });
      setReportId(data.report_id);
      localStorage.setItem("stpa_report_id", data.report_id);
      setReport(data.report);
      setControlStructureText(formatControlStructureText(data.report.control_structure));
      await refreshSavedProjects();
    } catch (error) {
      setGenerationError(error.message);
      console.error("Control-structure extraction failed", error);
    } finally {
      setIsExtracting(false);
    }
  }

  async function generateFullReport() {
    setIsGeneratingFull(true);
    setGenerationError("");

    try {
      const data = await generateFullAnalysis({
        id: crypto.randomUUID(),
        name: projectName,
        system_description: systemDescription,
      });

      setReportId(data.report_id);
      localStorage.setItem("stpa_report_id", data.report_id);
      setReport(data.report);
      setControlStructureText(formatControlStructureText(data.report.control_structure));
      await refreshSavedProjects();
    } catch (error) {
      setGenerationError(error.message);
      console.error("Full report generation failed", error);
    } finally {
      setIsGeneratingFull(false);
    }
  }

async function generateUcas(
  controlActionId,
  regenerate = false
) {
  if (!reportId) return;

  setGeneratingActionId(String(controlActionId));
  setGenerationErrorActionId(null);
  setGenerationError("");

  try {
    const data =
      await generateUcasForControlAction(
        reportId,
        controlActionId,
        regenerate
      );

    setReport(data.report);
    setGenerationErrorActionId(null);
  } catch (error) {
    setGenerationErrorActionId(String(controlActionId));
    setGenerationError(
      error.message ||
        "UCA generation failed."
    );

    console.error(
      "UCA generation failed",
      error
    );
  } finally {
    setGeneratingActionId(null);
  }
}

  async function createProjectManually() {
    setIsCreatingManualProject(true);
    setGenerationError("");
    try {
      const data = await createManualProject({
        project: {
          id: crypto.randomUUID(),
          name: projectName.trim(),
          system_description: systemDescription.trim(),
        },
        control_structure: parseControlStructureText(controlStructureText),
      });
      setReportId(data.report_id);
      localStorage.setItem("stpa_report_id", data.report_id);
      setReport(data.report);
      setControlStructureText(formatControlStructureText(data.report.control_structure));
      await refreshSavedProjects();
    } catch (error) {
      setGenerationError(error.message);
      console.error("Manual project creation failed", error);
    } finally {
      setIsCreatingManualProject(false);
    }
  }

  async function saveControlStructure() {
    if (!reportId) return;
    setIsSavingControlStructure(true);
    setGenerationError("");
    try {
      const structure = parseControlStructureText(controlStructureText);
      const data = await updateControlStructure(reportId, structure);
      setReport(data.report);
      setControlStructureText(formatControlStructureText(data.report.control_structure));
    } catch (error) {
      setGenerationError(error.message);
      console.error("Control-structure update failed", error);
    } finally {
      setIsSavingControlStructure(false);
    }
  }

  async function addManualArtifact(type, artifact) {
    if (!reportId) throw new Error("Save or generate a report before adding artifacts.");
    const data = await createManualArtifact(reportId, type, artifact);
    setReport(data.report);
  }


  async function updateReviewStatus(itemId, status, comment) {
    if (!reportId) throw new Error("Save or generate a report before reviewing UCAs.");
    setReviewSaving(true);
    try {
      const data = await updateReview({
        report_id: reportId,
        item_id: itemId,
        status,
        reviewer: "Arttu",
        comment: comment.trim(),
      });
      setReport(data.report);
    } finally {
      setReviewSaving(false);
    }
  }

  async function addReportHazard(hazard) {
    if (!reportId) throw new Error("Save or generate a report before adding hazards.");
    const data = await createHazard(reportId, hazard);
    setReport(data.report);
  }

  async function removeReportHazard(hazardId) {
    if (!reportId) throw new Error("No saved report is loaded.");
    const data = await deleteHazard(reportId, hazardId);
    setReport(data.report);
  }

  async function addReportLoss(loss) {
    if (!reportId) throw new Error("Save or generate a report before adding losses.");
    const data = await createLoss(reportId, loss);
    setReport(data.report);
  }

  async function removeReportLoss(lossId) {
    if (!reportId) throw new Error("No saved report is loaded.");
    const data = await deleteLoss(reportId, lossId);
    setReport(data.report);
  }

  async function editReportLoss(lossId, loss) {
    if (!reportId) throw new Error("No saved report is loaded.");
    const data = await updateLoss(reportId, lossId, loss);
    setReport(data.report);
  }

  async function editReportHazard(hazardId, hazard) {
    if (!reportId) throw new Error("No saved report is loaded.");
    const data = await updateHazard(reportId, hazardId, hazard);
    setReport(data.report);
  }

  async function editReportUca(ucaId, uca) {
    if (!reportId) throw new Error("No saved report is loaded.");
    const data = await updateUca(reportId, ucaId, uca);
    setReport(data.report);
  }

  async function editReportLossScenario(scenarioId, scenario) {
    if (!reportId) throw new Error("No saved report is loaded.");
    const data = await updateLossScenario(reportId, scenarioId, scenario);
    setReport(data.report);
  }

  return (
    <div className="workspace min-h-screen">
      <header className="workspace-masthead">
        <div className="workspace-masthead-inner">
          <div>
            <p className="workspace-eyebrow">Systems-theoretic process analysis</p>
            <h1>STPA Copilot</h1>
          </div>
          <p className="workspace-masthead-note">A workspace for human-led safety analysis</p>
        </div>
      </header>

      <main className="workspace-main">
        <section className="workspace-panel" aria-labelledby="pdf-panel-title">
          <div className="workspace-panel-header workspace-panel-header-blue">
            <h2 id="pdf-panel-title">Import system from PDF</h2>
            <span>01 / Import</span>
          </div>
          <PdfUpload
            setProjectName={setProjectName}
            setSystemDescription={setSystemDescription}
            onExtractionComplete={(result) => console.log("PDF extraction:", result)}
          />
        </section>

        <div className="workspace-project-grid">
          <section className="workspace-panel min-w-0" aria-labelledby="project-panel-title">
            <div className="workspace-panel-header workspace-panel-header-blue">
              <h2 id="project-panel-title">Project workspace</h2>
              <span>02 / Define</span>
            </div>
          <div className="workspace-panel-content border-b border-slate-200">
            <label htmlFor="saved-project-select" className="block text-sm font-medium text-slate-700">
              Open a saved project
            </label>
            <select
              id="saved-project-select"
              value={reportId || ""}
              onChange={(event) => selectSavedProject(event.target.value)}
              disabled={projectsLoading || projectLoading}
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">
                {projectsLoading ? "Loading saved projects..." : "New project"}
              </option>
              {savedProjects.map((project) => (
                <option key={project.report_id} value={project.report_id}>
                  {project.project_name || "Untitled project"} ({project.report_id.slice(0, 8)})
                </option>
              ))}
            </select>
            {projectLoadError ? (
              <p className="mt-2 text-sm text-red-700" role="alert">{projectLoadError}</p>
            ) : null}
          </div>
          <GenerateForm
            projectName={projectName}
            setProjectName={setProjectName}
            systemDescription={systemDescription}
            setSystemDescription={setSystemDescription}
            controlStructureText={controlStructureText}
            setControlStructureText={setControlStructureText}
            onCreateManualProject={createProjectManually}
            onSaveControlStructure={saveControlStructure}
            isCreatingManualProject={isCreatingManualProject}
            isSavingControlStructure={isSavingControlStructure}
            extractControlStructure={extractStructure}
            isExtracting={isExtracting}
            generateFullReport={generateFullReport}
            isGeneratingFull={isGeneratingFull}
            report={report}
            setReport={setReport}
            setReportId={setReportId}
          />
          {generationError ? <p className="mt-3 text-sm text-red-700">{generationError}</p> : null}
          </section>
          <div className="workspace-sidebar">
            <section className="workspace-panel" aria-labelledby="summary-panel-title">
              <div className="workspace-panel-header workspace-panel-header-blue">
                <h2 id="summary-panel-title">Project summary</h2>
                <span>Overview</span>
              </div>
              <ProjectSummaryCard report={report} />
            </section>
            <section className="workspace-panel" aria-labelledby="export-panel-title">
              <div className="workspace-panel-header workspace-panel-header-blue">
                <h2 id="export-panel-title">Export report</h2>
                <span>Download</span>
              </div>
              <div className="workspace-panel-content">
                <p className="text-sm text-slate-600">Download the currently loaded STPA analysis.</p>
                <div className="mt-4 flex flex-wrap items-start gap-3">
                  <ExportButtons report={report} />
                </div>
              </div>
            </section>
          </div>
        </div>

        <section className="workspace-panel min-w-0" aria-labelledby="structure-panel-title">
          <div className="workspace-panel-header workspace-panel-header-peach">
            <h2 id="structure-panel-title">System structure visualization</h2>
            <span>03 / Explore</span>
          </div>
          <div className="workspace-panel-content">
            <ControlStructureGraph
              report={report}
              onGenerateUcas={generateUcas}
              generatingActionId={generatingActionId}
              generationError={generationError}
            />
          </div>
        </section>

        <section className="workspace-panel min-w-0" aria-labelledby="overview-panel-title">
          <div className="workspace-panel-header workspace-panel-header-yellow">
            <h2 id="overview-panel-title">System overview</h2>
            <span>04 / Review</span>
          </div>
          <OverviewPanel
            report={report}
            selectedOverview={selectedOverview}
            setSelectedOverview={setSelectedOverview}
            reportId={reportId}
            onReportUpdated={setReport}
            onCreateHazard={addReportHazard}
            onDeleteHazard={removeReportHazard}
            onCreateLoss={addReportLoss}
            onDeleteLoss={removeReportLoss}
            onUpdateLoss={editReportLoss}
            onUpdateHazard={editReportHazard}
            onUpdateUca={editReportUca}
            onUpdateLossScenario={editReportLossScenario}
            onCreateArtifact={addManualArtifact}
            onGenerateUcas={generateUcas}
            generatingActionId={generatingActionId}
            generationErrorActionId={generationErrorActionId}
            generationError={generationError}
            onUpdateReview={updateReviewStatus}
            reviewSaving={reviewSaving}
          />
        </section>
      </main>
    </div>
  );
}
