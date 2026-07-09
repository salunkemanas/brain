---
id: 3
title: Brain — personal AI orchestrator
headline: An AI "chief of staff" that routes work to specialist agents over a single SQLite knowledge base.
kicker: AI · Multi-agent · Local-first
role: PM + Design engineer
timeframe: Jul 2026 — ongoing
status_label: Live
year: 2026
featured: true
cover: teal
stack: SQLite · Python · vanilla JS
outcome: A working multi-agent system over personal data — one orchestrator coordinating specialists — doubling as an AI-PM portfolio case study with a full decision log.
tags: AI, Multi-agent, Local-first, SQLite
collaborators: Edith (orchestrator), Mira (design engineer), Marcus (PM coach), Nolan (head of people)
links: Decision log :: Project/decision-log.md ;; The app :: App/ ;; Design explorations :: Owner's Inbox/
---
## Overview

The workspace itself, treated as a product: a personal AI orchestrator — **Edith** — that routes work to a small team of specialist subagents over a single SQLite knowledge base (`brain.db`), with a local, read-only UI. The bet behind it: an AI "chief of staff" that *coordinates* specialists beats one generalist assistant trying to do everything.

## The problem

A single general assistant blurs every job together and holds no durable memory of what was decided or why. I wanted something closer to how real teams work: one coordinator who knows who does what, a shared source of truth everyone reads from, and a calm interface to see it all — without a stack of cloud services or a build step to maintain.

## Key decisions

**Read-only, zero-dependency UI.** I wanted a polished, glanceable interface over `brain.db` with no build tooling — and Node/Bun weren't even installed on the machine. The answer: a Python-stdlib server (`http.server` + `sqlite3`) that opens the DB read-only per request, a vanilla-JS SPA, and design tokens for automatic light/dark. Zero install, zero build. *Principle: local-first, zero-setup; the interface is the product.*

**Single-writer database.** Multiple agents touching one DB risks clobbered writes and inconsistent state. Edith is the sole writer; specialists read and *propose* changes she commits. *Principle: one source of truth, one writer — concurrency discipline over convenience.*

**Activity log kept separate from the journal.** I wanted an objective "what happened, when, from where" history without polluting the subjective, mood-tagged personal journal. So the two are different products by construction: an append-only `activity_log` of frozen event sentences, and a first-person journal. *Principle: system record and personal reflection should never blur.*

**Hybrid coaching model.** A subagent can't hold a live back-and-forth — it's spawned, answers once, and dies — so it can't be a daily conversational partner, but the orchestrator shouldn't become a full coach either. The split: Friday owns deep, bounded coaching sessions; Edith stays the everyday go-to and pulls Friday in for the heavy lifts. *Principle: design each role around what the architecture is actually good at, not org-chart neatness.*

## Where it stands

Live and in daily use. The design system, plus Home, Tasks, Activity, Goals, and Journal views, are built on a Linear-tuned token layer; the Journal page and its activity heatmap shipped most recently. This Projects portfolio is the newest surface. The running decision log doubles as raw material for an AI-PM case study.
