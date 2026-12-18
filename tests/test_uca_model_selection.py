import json
from types import SimpleNamespace

from app import llm_config
from app.schemas.stpa import (
    ControlAction,
    ControlActionTargetType,
    ControlStructure,
    ControlledProcess,
    Controller,
)
from app.services import (
    llm_json_service,
    pdf_extraction_service,
    uca_llm_candidate_service,
    uca_scoring_service,
)


def test_model_settings_are_read_from_dotenv_each_time(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    monkeypatch.setattr(llm_config, "ENV_FILE", env_file)
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    monkeypatch.delenv("OLLAMA_UCA_MODEL", raising=False)

    env_file.write_text("OLLAMA_MODEL=large-model\n", encoding="utf-8")
    assert llm_config.get_model_name() == "large-model"
    assert llm_config.get_uca_model_name() == "large-model"

    env_file.write_text(
        "OLLAMA_MODEL=large-model\nOLLAMA_UCA_MODEL=small-model\n",
        encoding="utf-8",
    )
    assert llm_config.get_model_name() == "large-model"
    assert llm_config.get_uca_model_name() == "small-model"

    env_file.write_text("OLLAMA_MODEL=updated-model\n", encoding="utf-8")
    assert llm_config.get_model_name() == "updated-model"
    assert llm_config.get_uca_model_name() == "updated-model"


def test_uca_candidate_generation_uses_configured_model(monkeypatch):
    monkeypatch.setattr(
        uca_llm_candidate_service,
        "get_uca_model_name",
        lambda: "small-model",
    )
    captured = {}

    def fake_ask_llm_for_json(**kwargs):
        captured.update(kwargs)
        return {"ucas": []}

    monkeypatch.setattr(
        uca_llm_candidate_service,
        "ask_llm_for_json",
        fake_ask_llm_for_json,
    )

    result = uca_llm_candidate_service.build_llm_uca_candidate_plan(
        system_description="Example system",
        control_structure=ControlStructure(),
        hazards=[],
    )

    assert result == []
    assert captured["model"] == "small-model"


def test_unknown_control_action_ids_are_skipped(capsys, monkeypatch):
    control_structure = ControlStructure(
        controllers=[Controller(id="C-1", name="Controller")],
        controlled_processes=[ControlledProcess(id="P-1", name="Process")],
        control_actions=[
            ControlAction(
                id="CA-8",
                name="Offer modernization options",
                source_controller="C-1",
                target_type=ControlActionTargetType.CONTROLLED_PROCESS,
                target_id="P-1",
            )
        ],
    )
    candidates = [
        {
            "control_action_id": "CA-1",
            "uca_type": "Provided",
            "description": "Candidate with an invented action ID",
        },
        {
            "control_action_id": "CA-8",
            "uca_type": "Provided",
            "description": "Valid candidate",
        },
    ]
    monkeypatch.setattr(
        uca_llm_candidate_service,
        "build_llm_uca_candidate_plan",
        lambda **kwargs: candidates,
    )

    result = uca_llm_candidate_service.generate_llm_ucs(
        system_description="Example system",
        control_structure=control_structure,
        hazards=[],
    )

    assert len(result) == 1
    assert result[0].control_action_id == "CA-8"
    assert "Skipped 1 LLM UCA candidate" in capsys.readouterr().out


def test_json_service_passes_selected_model_to_request(monkeypatch):
    captured = []
    responses = iter(("not JSON", '{"ucas": []}'))

    def fake_make_json_request(**kwargs):
        captured.append(kwargs)
        return next(responses)

    monkeypatch.setattr(
        llm_json_service,
        "make_json_request",
        fake_make_json_request,
    )

    result = llm_json_service.ask_llm_for_json(
        system_prompt="Return JSON",
        user_content="",
        model="small-model",
    )

    assert result == {"ucas": []}
    assert [call["model"] for call in captured] == [
        "small-model",
        "small-model",
    ]


def test_pdf_extraction_uses_shared_model_from_current_dotenv(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text("OLLAMA_MODEL=selected-model\n", encoding="utf-8")
    monkeypatch.setattr(llm_config, "ENV_FILE", env_file)
    captured = {}

    class StreamResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def raise_for_status(self):
            pass

        def iter_lines(self, decode_unicode=True):
            yield json.dumps({"message": {"content": "{}"}, "done": True})

    monkeypatch.setattr(
        pdf_extraction_service.requests,
        "post",
        lambda url, **kwargs: captured.update(kwargs) or StreamResponse(),
    )
    monkeypatch.setattr(
        pdf_extraction_service,
        "record_llm_call",
        lambda *args: None,
    )

    assert pdf_extraction_service.ollama_json("prompt", "text", [], "test") == {}
    assert captured["json"]["model"] == "selected-model"


def test_uca_scoring_uses_shared_model_from_current_dotenv(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text("OLLAMA_MODEL=selected-model\n", encoding="utf-8")
    monkeypatch.setattr(llm_config, "ENV_FILE", env_file)
    captured = {}

    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            return {
                "message": {
                    "content": json.dumps(
                        {"severity": 3, "likelihood": 2, "reasoning": "test"}
                    )
                }
            }

    monkeypatch.setattr(
        uca_scoring_service.requests,
        "post",
        lambda url, **kwargs: captured.update(kwargs) or Response(),
    )
    monkeypatch.setattr(
        uca_scoring_service,
        "record_llm_call",
        lambda *args: None,
    )
    uca = SimpleNamespace(
        id="UCA-1",
        description="unsafe",
        related_hazards=[],
        related_hazard_id="H-1",
        related_hazard_description="hazard",
        source_controller_name="Controller",
        control_action_name="Action",
        uca_type="provided",
        mission_phase_name="phase",
        refined_context=None,
        context_hint=None,
        refined_description=None,
        unsafe_relationship=None,
        timing_reference=None,
        termination_condition=None,
        duration_subtype=None,
    )

    result = uca_scoring_service.evaluate_uca_with_llm(uca)

    assert result["severity"] == 3
    assert captured["json"]["model"] == "selected-model"


def test_terminal_output_includes_selected_model(monkeypatch, capsys):
    class FakeResponse:
        def raise_for_status(self):
            pass

        def json(self):
            return {"message": {"content": '{"ok": true}'}}

    monkeypatch.setattr(
        llm_json_service.requests,
        "post",
        lambda *args, **kwargs: FakeResponse(),
    )
    monkeypatch.setattr(llm_json_service, "record_llm_call", lambda *args: None)

    llm_json_service.request_ollama_chat(
        system_prompt="Return JSON",
        user_content="",
        debug_label="Test request",
        thinking=False,
        model="selected-model",
    )

    assert "Test request: using Ollama model 'selected-model'." in capsys.readouterr().out
