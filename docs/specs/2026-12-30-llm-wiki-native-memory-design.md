# Architecture Spec: LLM Wiki as Native Memory Engine for CoreMindCode

- **Status**: Proposed / Design Specification
- **Target Repo**: `coremindcode` (`D:\coding\coremindcode`)
- **Author**: Akekapong (AkeEE) & CoreMindCode Agent
- **Date**: 2026-12-30

## 1. Executive Summary
CoreMindCode is an AI-powered coding agent CLI built on OpenCode tailored for PEA developers and enterprise workflows. Currently, long-term memory across sessions relies on static `AGENTS.md` / `CLAUDE.md` instructions, or external plugins.
Integrating **LLM Wiki (Karpathy-style hierarchical Markdown memory)** directly into CoreMindCode as a first-class citizen enables the agent to continuously learn user workflows, machine topologies, standing policies, and project file maps.

## 2. Problems with Current Memory Paradigms
1. **Vector DB / RAG Fragility**: Semantic similarity queries struggle with precise codebase paths, exact configuration policies, and structured cross-references.
2. **Context Bloat**: Ingesting entire instruction files or conversation dumps exhausts context windows and degrades model attention.
3. **Blackbox Storage**: Proprietary database formats prevent developers from inspecting, versioning, or collaborating on shared agent memory across multiple developer machines (e.g., Windows Main, macOS, Antigravity Cloud).

## 3. The LLM Wiki Solution
- **Hierarchical Markdown Structure**:
  - `wiki/index.md`: Catalog of all domain knowledge (policies, projects, entities, references).
  - `wiki/SCHEMA.md`: Governance rules and ingestion standards.
  - `raw/inbox/`: Ephemeral staging folder for new captures.
  - Git-backed synchronization for zero lock-in and seamless cross-machine replication.

## 4. Native CoreMindCode Integration Points
In CoreMindCode (`packages/core`), we integrate LLM Wiki into three core subsystems:

### A. Context Engine (`packages/core/src/session/context.ts` & `wiki-instructions.ts`)
- Automatically discover wiki workspace (`~/.claude/wiki`, `~/claude-skill/wiki`, or `.opencode/wiki`).
- Dynamically inject only `wiki/index.md` (Table of Contents) into the system prompt baseline.
- Keeps token footprint ultra-low (~300-500 tokens) while maintaining 100% awareness of available topics.

### B. Core Native Tools (`packages/core/src/tool/plugin/wiki.ts`)
- `wiki_query(topic/keyword)`: Search and list relevant wiki pages.
- `wiki_read(page)`: Read targeted documentation on demand.
- `wiki_capture(fact, domain)`: Write atomic notes into `raw/inbox/YYYY-MM-DD-<slug>.md` automatically during session events.

### C. Auto-Maintenance & Ingestion Hook
- Core lifecycle hook executing at session shutdown or daily background interval.
- Ingests pending `raw/inbox/` notes into authoritative `wiki/` pages.

## 5. Verification Plan
- Unit test suite for `WikiInstructions` and `WikiTools`.
- End-to-end verification inside CoreMindCode CLI session.
