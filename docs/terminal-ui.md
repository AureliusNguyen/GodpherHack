# Terminal UI implementation and validation

The user requested a terminal experience similar to modern coding agents, prioritizing smooth interaction over the previous decorative header. The surface uses an operational layout: native scrollback for completed content, a compact composer, one activity line, and a restrained cyan accent with explicit error/success states.

## Rendering changes

The former Ink 5 UI kept the header and entire conversation in the live render tree. Once that tree exceeded the terminal height, Ink's renderer cleared the terminal before drawing the frame. Memoizing message components did not prevent that screen-level redraw.

The updated UI uses Ink 8 and React 19, with `Static` for immutable transcript entries and incremental rendering enabled at 30 FPS. The live region stays below the viewport height. Model/provider choices and the tool-output inspector are bounded by the current terminal dimensions. Full assistant messages remain in scrollback; tool results show compact previews with a separate scrollable inspector.

The input component adapts `ink-text-input` 6.0.0, retaining its MIT notice. Local changes add a width-bounded viewport, Unicode grapheme editing, multiline paste preservation, reserved application shortcuts, and common line/word editing commands. Prompt content is never truncated on submission. Keys entered in credential mode do not enter the transcript or prompt history.

## Session boundary

`AgentSession` owns conversation history, run identity, event logging, cancellation, and full tool-output preservation. The terminal UI consumes its events. Run IDs remain stable across turns, and truncated model output is not marked as a completed conversation. History is saved atomically, but restart/resume and exactly-once execution remain separate future milestones.

## Verification

The existing UI was observed emitting repeated full-screen clear sequences when its initial header/menu exceeded the viewport. A deterministic terminal fixture exercises the new renderer without API calls.

| Viewport | Workload | Observed full-screen clears |
| --- | --- | --- |
| 80×24 | 80-line response, 100-line tool output, inspector paging, cancellation, help, 3,000-character input, exit | 0 |
| 40×12 | Same workload | 0 |

Both sessions exited successfully. The terminal smoke script additionally asserts that completed output is printed once. These checks measure rendering behavior; they do not establish LLM inference latency or solve quality.

Run `python3 scripts/smoke-terminal.py` to reproduce the terminal checks. Unit/integration coverage also exercises model switching, task submission, cancellation and recovery, saved artifacts, Unicode editing, masked credentials, and long multiline input.
