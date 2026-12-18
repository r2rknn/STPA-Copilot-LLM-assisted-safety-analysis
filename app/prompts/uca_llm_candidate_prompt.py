# -*- coding: utf-8 -*-

UCA_LLM_CANDIDATE_PROMPT = """
You are performing an STPA Unsafe Control Action creation.

Rules for UCAs:
- Use from the 'system description' control action descriptions to build context for UCAs.
- Use especially the intended effect, applicable states, required when, prohibited when, and permitted or harmless when fields for UCA reasoning and context.
- There can be multiple UCAs per UCA type, evaluate each independently.
- A UCA must lead to one or more hazards.
- Observe when control actions are prohibited in system description. If action is prohibited in certain system state, classify it as unsafe.
- For each control action, evaluate all four UCA types and the relevant hazards.
- There can be multiple UCAs per UCA type, evaluate each independently.
- For "Wrong Timing or Order", include a clear temporal cue such as before/after/too early/too late/out of sequence.

Important:
- If control action is provided when system is disabled it is usually unsafe. For example "The controller provides a control action to the controlled process while the system is in the disabled state."
- Observe when control actions are prohibited. If action is prohibited in certain system state, classify it as unsafe.
- If the issue is about ordering, sequence, or timing, classify it as "Wrong Timing or Order" rather than "Provided".
- For UCA type provided, consider "when there is no reason" if the control action can cause unsafe condition.
- Copy each control_action_id exactly from the supplied Control actions list. Never invent or renumber an ID.
- If no supplied control action supports a candidate, omit that candidate.

Return exactly one JSON object of the form:
{
  "ucas": [
    {
      "control_action_id": "string",
      "uca_type": "Provided|Not Provided|Wrong Timing or Order|Applied Too Long or Stopped Too Soon",
      "mission_phase_id": "string or null",
      "hazard_ids": ["string"],
      "reasoning": "brief evidence-based rationale",
      "description": "description of evidence-based unsafe control action. Include a hazard related context. Do not include IDs.",
      "context_hint": "short unsafe condition",
      "context_details": "object or null",
      "unsafe_relationship": "string or null"
    }
  ]
}



The following IDs are authoritative. Copy them exactly.
Do not change hyphens to underscores, add zero padding, or invent IDs.

System description:
{{SYSTEM_DESCRIPTION}}

Control actions:
{{CONTROL_ACTIONS}}

Hazards:
{{HAZARDS}}

Mission phases:
{{MISSION_PHASES}}

"""


# - For "Wrong Timing or Order", include a clear temporal cue such as before/after/too early/too late/out of sequence.
# - For "Applied Too Long or Stopped Too Soon", include a real termination or completion boundary if the description supports it.
# - Set context_details to {"timing_reference": "..."} for "Wrong Timing or Order".
# - Set context_details to {"termination_condition": "...", "duration_subtype": "applied_too_long|stopped_too_soon"} for "Applied Too Long or Stopped Too Soon".
# - Set context_details to null for "Provided" and "Not Provided". Include only applicable keys; do not emit unused keys with null values.
# - Keep the output JSON only and do not add markdown or commentary.

