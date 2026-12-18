import { useState } from "react";
import { formatExtractedSystemDescription } from "../descriptionFormatter";

export default function PdfUpload({
  setProjectName,
  setSystemDescription,
  onExtractionComplete,
}) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");
  const [extraction, setExtraction] = useState(null);

  async function uploadPdf() {
    if (!selectedFile) {
      setError("Select a PDF file first.");
      return;
    }

    setIsUploading(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const response = await fetch(
        "http://127.0.0.1:8000/projects/extract-system-from-pdf",
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "PDF extraction failed.");
      }

      const result = data.extraction;

      setExtraction(result);

      setProjectName(
        result.system_name ||
          selectedFile.name.replace(/\.pdf$/i, "")
      );

      // 2. Format the entire extraction JSON object into Markdown text
      const formattedDescription = formatExtractedSystemDescription(result);
      setSystemDescription(formattedDescription);

      if (onExtractionComplete) {
        onExtractionComplete(result);
      }
    } catch (uploadError) {
      console.error("PDF extraction failed:", uploadError);
      setError(uploadError.message);
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="workspace-panel-content">
      <div>
        <p className="text-sm text-slate-600">
          Extract a draft system description and control-structure information
          from a PDF.
        </p>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          type="file"
          accept=".pdf,application/pdf"
          onChange={(event) => {
            const file = event.target.files?.[0];
            setSelectedFile(file || null);
            setError("");
          }}
          className="block w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm"
        />

        <button
          type="button"
          onClick={uploadPdf}
          disabled={!selectedFile || isUploading}
          className="shrink-0 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isUploading ? "Analyzing PDF..." : "Upload and Extract"}
        </button>
      </div>

      {selectedFile && (
        <div className="mt-3 text-sm text-slate-500">
          Selected: {selectedFile.name}
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-2xl bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {extraction && (
        <div className="mt-4 rounded-2xl bg-green-50 p-4">
          <div className="font-medium text-green-800">
            PDF extraction completed
          </div>
          <div className="mt-1 text-sm text-green-700">
            Review and edit the extracted system description before generating
            the STPA.
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-xl bg-white p-3">
              <div className="font-bold">
                {extraction.controllers?.length || 0}
              </div>
              <div className="text-xs text-slate-500">Controllers</div>
            </div>

            <div className="rounded-xl bg-white p-3">
              <div className="font-bold">
                {extraction.controlled_processes?.length || 0}
              </div>
              <div className="text-xs text-slate-500">Processes</div>
            </div>

            <div className="rounded-xl bg-white p-3">
              <div className="font-bold">
                {extraction.control_actions?.length || 0}
              </div>
              <div className="text-xs text-slate-500">Actions</div>
            </div>

            <div className="rounded-xl bg-white p-3">
              <div className="font-bold">
                {extraction.feedback?.length || 0}
              </div>
              <div className="text-xs text-slate-500">Feedback</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}