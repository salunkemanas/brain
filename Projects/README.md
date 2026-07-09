# Projects — portfolio

Each project in `brain.db` can have a folder here holding its **case study** — the story the app's Projects gallery and detail views render.

- **The DB stays canonical** for the structured index: name, status, dates, and every `project_id` relation (tasks, goals, journal, meetings).
- **This folder holds curation + narrative**: `Projects/<folder>/case-study.md` — a markdown file with a small frontmatter block for curation, and prose for the story.

The app reads these **read-only**. Mapping is by the frontmatter `id:` field (the project's id in `brain.db`), so a folder can be named anything.

## Frontmatter fields

```
---
id: 3                       # required — the project's id in brain.db
title: Brain — …            # display title (defaults to the DB name)
headline: one-line pitch    # shown as the tagline
kicker: AI · Multi-agent    # small label on the generated cover
role: PM + Design engineer
timeframe: Jul 2026 — ongoing
status_label: Live          # a marker, never a progress bar
year: 2026
featured: true              # leads the gallery
cover: teal                 # teal | indigo | amber | violet | green | rose
stack: SQLite · Python · vanilla JS
outcome: the result, front and centre
tags: AI, Multi-agent, Local-first
collaborators: Edith (orchestrator), Mira (design engineer)
links: Decision log :: Project/decision-log.md ;; The app :: App/
---
Prose case study goes here — Overview, the problem, key decisions, where it stands…
```

Everything below the closing `---` is the case-study body, rendered as markdown. Most projects are completed, so there is deliberately **no progress metric**: the gallery leads with outcome + story, and the case study pulls real evidence (shipped work, collaborators, how it unfolded) from the project's relations in `brain.db`.
