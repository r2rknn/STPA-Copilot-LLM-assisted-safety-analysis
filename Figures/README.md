
# STPA Copilot 

## An LLM-Assisted Tool for System-Theoretic Process Analysis

## What is this?

STPA Copilot is an experimental tool that uses local large language models such as Gemma, Qwen, and Llama to help with System-Theoretic Process Analysis (STPA).

Doing STPA properly can involve identifying a substantial number of controllers, controlled processes, control actions, feedback paths, hazards, unsafe control actions, safety constraints, and loss scenarios. The learning curve can also be rather steep.

STPA Copilot attempts to make this process less painful.

Give the application a description of the system and it will attempt to:

- identify losses and hazards,
- extract the control structure,
- identify controllers and controlled processes,
- identify control actions and feedback,
- generate Unsafe Control Actions (UCAs),
- associate UCAs with relevant hazards,
- generate safety constraints,
- generate loss scenarios,
- visualize the control structure,
- and provide an interface for reviewing the results.

The workflow also supports manual authoring: create a report without running an LLM, edit its control structure as text, and add losses, hazards, UCAs, system and UCA safety constraints, and loss scenarios from the System Overview.

**Important**: this tool does not replace an STPA analyst.

The LLM proposes an analysis. A human reviews it and supplements it.

Or, put another way:

> If the AI says something confidently enough, that does not magically make it correct.

The quality of the generated analysis is heavily dependent on the quality of the system description. Missing components, unclear relationships, or ambiguous control logic can result in an equally confused analysis.

Fortunately, running the analysis again is considerably easier than arguing with a spreadsheet for hours.

The intended workflow is shown below along with application snippet.

![Intended workflow](/Figures/LLM%20STPA%20workflow.PNG)

![Application UI](/Figures/Application_Snippet.PNG)

![New control structure diagram](/Figures/new%20control%20structure%20diagram.png)

## Manual authoring

Use **Create project manually** to save a report without calling the LLM. Enter the control structure in the editor beside the system description. Its syntax is one entity per line followed by optional connections:

```text
C1 "Flight controller" [controller]
P1 "Engine" [process]
M1 "Cruise" [phase]
S1 "Propulsion" [subsystem]
S1 contains C1, P1
C1 -> P1 : set thrust, cut thrust / RPM status
```

Entity types may be omitted and are inferred from connections. A connection is written as `Controller -> Target : control actions / feedback`; separate multiple names with commas. Save the edited text to update a report's control structure. In System Overview, use the manual add forms for losses, hazards, UCAs, system safety constraints, UCA safety constraints, and loss scenarios. Manually entered UCAs and scenarios are stored in the same report collections and review flow as generated artifacts.

The System Overview groups artifacts by the four STPA steps: losses, hazards, system constraints, and mission phases; control structure; UCAs and UCA safety constraints; then loss scenarios and mitigations. Use **Edit** on a loss, hazard, UCA, or loss scenario to update that item and save its changes.

## Installation

The application is heavily vibe coded.

This means that although considerable effort has gone into the STPA methodology and application workflow, some parts of the software architecture may cause experienced software engineers to stare silently into the distance.

The backend is primarily Python and FastAPI. The frontend uses JavaScript/React. The application is developed and tested primarily using Visual Studio Code on Windows.

Other environments may work.

They may also provide opportunities for personal growth.

## Requirements

- **Visual studio code** (highly recommended)
- **Python 3.x** (tested with python 3.14.5)
- **Node.js**
- **Ollama**
- **a reasonably capable local LLM** (tested with Gemma 4 26 B)
- **enough RAM/VRAM**
- **patience**

The application has been developed on desktop computer with following specifications:

- 64 Gb GGDR5 RAM
- GPU RTX 5070 12 Gb VRAM
- CPU Intel 265k

With this setup PDF extraction takes 400 - 600 seconds, depending if it's a graph, pictures or text. Text can be notable faster.

## Backend setup

Clone repository:

    git clone <repository-url>
    cd STPA_AI

Create virtual environment:

    python -m venv .venv

Activate on Windows powershell:

    .venv\Scripts\activate

Install Python dependencies:

    pip install -r requirements.txt

Create local environment configuration:

    Copy-Item app\.env.example .env

Install Ollama model, for example Gemma4 12b or similar:

    ollama pull gemma4:12b

Start backend:

    python -m uvicorn app.main:app --reload

FastAPI documentation:

    http://127.0.0.1:8000/docs

If everything works, congratulations. The backend has survived initialization.

## Frontend setup

Open another terminal:

    cd frontend
    npm install
    npm run dev

Open the URL printed by Vite in the visual studio/browser (browser not recommended).

**Note** Add node.js to path!

## Configuration

Runtime settings are read from `.env` in the repository root. Start with
[`app/.env.example`](app/.env.example), then change only the settings you need.
Model selections are read for each LLM request, so model changes take effect
without restarting the backend. Restart the backend for changes to other
settings.

### Ollama and UCA generation

| Variable | Default | Description |
| --- | --- | --- |
| `OLLAMA_NATIVE_URL` | `http://127.0.0.1:11434` | Base URL for Ollama's native API. |
| `OLLAMA_MODEL` | `gemma4:26b` | Default model used for analysis, scoring, and PDF extraction. Pull the model with `ollama pull <model>`. |
| `OLLAMA_UCA_MODEL` | `OLLAMA_MODEL` | Optional model used only for LLM UCA candidate generation. Set this to an installed Ollama model to try a smaller model for UCAs while keeping the default model for other stages. Pull it with `ollama pull <model>`. |
| `OLLAMA_USE_THINKING` | `false` | Default thinking-mode setting for LLM requests that do not specify a mode themselves. Some extraction stages explicitly enable or disable thinking. |
| `OLLAMA_THINKING_REPEAT_PENALTY` | `1.1` | Repetition penalty for thinking requests made through the shared LLM service; values below `1` are treated as `1`. |
| `UCA_LLM_TEMPERATURE` | `0.9` | Sampling temperature for LLM UCA candidate generation, clamped to `0`–`2`. |
| `USE_LLM_UCA_CANDIDATES` | `true` | Use the LLM to generate UCA candidates. Set to `false` to use the deterministic generator; if LLM generation fails or returns no candidates, the deterministic generator is used as a fallback. |
| `UCA_MAX_CANDIDATES_PER_ACTION` | `16` | Maximum candidates per control action in the deterministic generator. |
| `UCA_MAX_HAZARDS_PER_ACTION` | `3` | Maximum associated hazards per control action in the deterministic generator. |
| `UCA_MAX_PHASES_PER_HAZARD` | `2` | Maximum applicable phases per hazard in the deterministic generator. |

The three deterministic-generator limits apply to its fallback path, not to
LLM-generated candidates.

To use a different model only for UCA candidate generation, set
`OLLAMA_UCA_MODEL` to an installed Ollama model name (for example,
`OLLAMA_UCA_MODEL=qwen3:4b`). Leave it unset or empty to use `OLLAMA_MODEL`.
Pull the model first with `ollama pull <model>`, then restart the backend.

### Optional analysis stages

| Variable | Default | Description |
| --- | --- | --- |
| `USE_LLM_UCA_SCORING` | `false` | Score generated UCAs for prioritization. Scoring does not accept or reject candidates. |
| `MAX_UCAS_TO_SCORE` | `0` | Maximum UCAs to score; `0` means score all available UCAs. |
| `USE_LLM_LOSS_SCENARIO_REFINEMENT` | `false` | Enable LLM refinement of generated loss scenarios. |
| `MAX_LOSS_SCENARIOS_TO_REFINE` | `30` | Maximum scenarios to refine when loss-scenario refinement is enabled. |

### PDF extraction

| Variable | Default | Description |
| --- | --- | --- |
| `MAX_PDF_PAGES` | `15` | Maximum PDF pages processed. |
| `MAX_PDF_TEXT_CHARACTERS` | `50000` | Maximum extracted PDF text characters sent for processing. |
| `MAX_PDF_SECTION_TOKENS` | `4096` | Output-token limit for PDF sections without a dedicated limit. |
| `MAX_PDF_BRIEF_EXPLANATION_TOKENS` | `32768` | Output-token limit for the PDF brief explanation. |
| `MAX_PDF_SYSTEM_STATES_TOKENS` | `32768` | Output-token limit for system-state extraction. |
| `MAX_PDF_CONTROL_ACTIONS_TOKENS` | `32768` | Output-token limit for control-action extraction. |
| `MAX_PDF_CONTEXT_TOKENS` | `32768` | Ollama context window used for PDF extraction. |
| `PDF_REPEAT_PENALTY` | `1.1` | Repetition penalty for PDF extraction; values below `1` are treated as `1`. |

Increase PDF token limits if extraction is cut off, bearing in mind that larger
limits can increase generation time and memory use.

### Optional LLM metrics

Set `LLM_METRICS_FILE` to a file path (for example,
`exports/llm_metrics.jsonl`) to append per-run LLM timing and token metrics as
JSON lines. It is unset by default.

Boolean settings accept `true`/`false` (also `1`, `yes`, or `on` for true).
Some variables still present in the example environment file are no longer
read by the application and have no effect.

## Usage

### 1. Describe the system

Enter:

a project name,
a system description.

The description should explain the system's important:

controllers,
controlled processes,
control actions,
feedback,
operating states,
system boundaries,
safety-relevant interactions.

The better the description, the better the analysis. 

Garbage in, confidently structured JSON out.

The documents folder have couple of system examples. The application has been validated in limited cases by capable people of systems engineering. However if you want to validate the performance further https://psas.scripts.mit.edu/home/publications/ has multiple examples of STPA.

### 2. Import from PDF

A PDF can also be uploaded.

The PDF may contain:

written system documentation,
system architecture diagrams,
control diagrams,
combinations of text and diagrams.

The selected LLM extracts a preliminary system description from the document and places the result into the description field for review.

PDF extraction checks whether the selected Ollama model supports vision. A text-only model can still extract embedded PDF text, but page images and diagrams are skipped and this is recorded in the extraction assumptions. Scanned PDFs without embedded text require a vision-capable model or OCR before upload.

PDF extraction can sometimes fail when it reaches its output-token limit. Gemma thinking mode can use considerably more tokens and may enter long reasoning loops, so PDF system-state extraction uses non-thinking mode by default.

**Review this text before generating the STPA.**

The PDF extraction is intended to accelerate system understanding, not establish unquestionable engineering truth.

### 3. Generate the STPA

When the description looks reasonable, click:

Generate STPA

The backend performs the analysis in stages.

Progress can be followed in the Uvicorn terminal.

Depending on the configuration, the workflow includes:

1. Control-structure extraction
2. Validation of control-structure 
3. Loss extraction
4. Hazard extraction
5. UCA candidate generation
6. Hazard association
7. UCA scoring
8. Safety constraints
9. Loss scenarios

## 4. Reviewing the analysis

Once generation finishes, the report can be reviewed from several perspectives.

### 4.1 Control structure graph

The React Flow visualization shows:

controllers,
control actions,
controlled processes,
control paths,
feedback paths.

![Control Structure Graph](/Figures/System%20chart.PNG)

Selecting a component highlights related connections and can display associated UCAs. It is recommended to create UCAs from the control structure graph for each CA, since when trying to extract full report, the LLM usually fails.

![Path highlighted and related UCAs shown](/Figures/Highlight%20and%20UCAs.PNG)

Some lines may overlap.

If you discover an elegant general solution for automatically arranging arbitrary cyclic STPA control structures, contributions are welcome.

The graph is particularly useful for identifying:

- missing connections
- questionable controllers
- disconnected processes
- missing feedback
- strange control-action relationships

If something looks wrong, update the system description and generate the analysis again.

### 4.2 System Overview

![System overview](/Figures/System%20overview.PNG)

The System Overview provides lists of extracted and generated artifacts including:

- controllers
- controlled processes
- control actions
- feedback
- losses
- hazards
- safety constraints
- loss scenarios
- unsafe control actions

Selecting an item provides additional information and traceability.

![Controller card selected](/Figures/Controllers.PNG)

### 4.3 UCA Review

When select **UCAs and Candidates** in the overview it shows UCA-table, where status is shown.

![Example UCA table](/Figures/UCA_table.PNG)

Currently UCA has four status/qualities:
- Correct and useful
- Correct but requires revision
- Incorrect
- Pending

The review interface provides information including:

- control action
- UCA type
- associated hazard
- generated description
- LLM-reasoning for UCA
- priority and scoring information
- review status
- reviewer comments

Review each UCA as **Correct and useful** (green), **Correct but requires
revision** (orange), or **Incorrect** (red), and optionally save a review
comment. Existing Approved and Rejected reviews appear as Correct and useful
and Incorrect, respectively. JSON exports retain the stored status values
`Approved`, `Needs Human Input`, and `Rejected` for compatibility.

The application generates candidates. The engineer gets the final word.

### 4.4 Export

The report can be exported to markdown or JSON format. Export includes raw data created, which can be further analysed by AI or human. In future export to SySML v2 format would be nice addition.

### 4.5 Saving and reopening projects

Generated reports are saved in the local SQLite database `stpa.db` in the
backend's working directory. The project workspace lists saved reports so you
can reopen an earlier analysis; review updates and other report edits are
written back to that database. The browser remembers the last opened report,
but the saved reports themselves are stored on the computer running the
backend. Use the JSON or Markdown export buttons when you want a separate
downloadable copy. Keep a backup of `stpa.db` if you need to preserve the
project library.

## Troubleshooting

### Ollama connection fails 

Check:
    
    ollama list

Then verify:

    http://127.0.0.1:11434

is available.

### Frontend cannot reach backend

Make sure Uvicorn is running:

    python -m uvicorn app.main:app --reload

and that the frontend and backend addresses match the configured CORS settings.

### The model generates nonsense

Possible causes:

1. insufficient system description,
2. unsuitable model,
3. ambiguous system architecture,
4. extraction prompt problems,
5. legitimate software bug,
6. Propablistic behavior of LLM.
7. interaction between all of the above.

Check the Uvicorn terminal output first.

## Import limitations

STPA Copilot is an experimental, **research-oriented tool.**

Do not treat generated results as validated safety analysis without professional review.

The application can:

- miss relevant hazards,
- create unnecessary artifacts,
- misunderstand system relationships,
- associate the wrong hazard with a UCA,
- misunderstand diagrams,
- produce plausible but unsupported engineering statements.

Human review is therefore part of the workflow, not an optional inconvenience.

## Support

If something breaks, asking your preferred AI assistant is currently a surprisingly effective debugging strategy.

There is currently no dedicated support email.

This has the additional benefit of greatly reducing spam.

## Contributing

Contributions, bug reports, ideas, and improvements are welcome.

Especially welcome:

- better STPA prompts
- improved UCA generation
- better action-to-hazard association
- better control-structure layout
- evaluation datasets
- bug fixes
- software engineering improvements that make the code look slightly less vibe coded

## Authors and acknowledgment
E.I., Doctoral researcher at University of Oulu.

**Disclaimer**: I'm by no means an expert in STPA, and I made this tool to help myself to create reports and overcome the initial learning curve.

## License
MIT License. See [LICENSE](LICENSE).

## Project status
This project has been funded as a part of TEKU project. The TEKU-project is funded from EU regional fund. After the project ends in 6/2027, updates will be limited. Until then suggest upgrades, and I'll see what can be done.
