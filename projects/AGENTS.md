# AGENTS.md — projects/

Create a project only at the user's explicit request. Follow the workflow in
https://static.senaev.com/project-workflow.md for the folder name, the layout, `README.md`
and `project-worklog.md`. Fetch it before you create or continue work on a project.
Apply it only to new projects; do not rename or restructure existing project folders.

The rules below are additions for this repository.

## Folder naming

The slug is 3–5 words. For example: `2026-10-11-08-35-add-task-creation-time/`.
For an incident, name the symptom, not the cause (the cause is not known yet).

## Files

Link other files from `README.md` by relative path. Give the files names without spaces.

Keep sources as text whenever possible: paste logs, command output and config into the
documents or into text files in `sources/`, and transcribe what a screenshot shows instead of
adding the image. Add an image or another binary file only when its content cannot be written
as text, such as a diagram.

## `README.md`

Keep it current: when the plan or the facts change, update the section — the history is
in `project-worklog.md`. Structure:

1. `# YYYY-MM-DD — <title>`, then a blank line and a Markdown checkbox with a one-line goal.
   Keep this checkbox current in every project README. Start with `- [ ] <goal>` and
   change it to `- [x] <goal>` when the agreed scope is complete and required verification
   has passed. When a project is canceled, check the box and strike through everything
   after it. Use `- [x] ~~<goal> **Canceled on YYYY-MM-DD.**~~`.
2. `## Goal` — what we want, or what is wrong. Paste errors and logs verbatim.
3. `## Context` — only the facts needed for this task. Link files by path; do not copy them.
4. `## Plan` — the steps, or for an incident the ranked hypotheses
   (each with the signal that confirms it and the fix).
5. `## Verification` — how to confirm the result end-to-end, from the user's side.
6. `## Result` — added at the end: what was done, the root cause if any, open points.

Skip a section when it does not apply. Keep each one short.

## `project-worklog.md`

- Write the record header time in UTC: `## YYYY-MM-DD HH:MM UTC — <title>`.
- Paste the output that supports the record verbatim (cut long output with `...`), and add
  1–2 sentences on what it shows.
- When the user pastes output that leads to a decision or finishes a step, write the record
  first, then reply in chat.

## Rules

- **Read-only first** for cluster work and incidents: diagnose before any write, restart,
  or config change. Give exact, copy-pasteable commands; the user runs commands that
  change cluster state.
