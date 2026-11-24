# 08 — UI/UX and design system

## Product direction
A desktop-first developer observability tool, not a university admin portal. Clear architecture visualization, status, data provenance, log details. Prioritize readability during projector demo. English technical labels with optional Vietnamese descriptions, consistent throughout. No login/onboarding or marketing pages.

## Navigation
- Overview: lab status, quick start, architecture explanation, recent runs.
- Academic: choose synthetic student/course; publish single event or batch into selected lab; show real confirmation and validation.
- Message Queue Lab: producer → direct exchange → shared queue → 3 workers. Run controls, queue stats, distribution bars, log stream, per-worker status.
- Pub/Sub Lab: producer → fanout → independent queue nodes → app nodes. Each queue depth, outcome count, event ID selection, LMS readiness.
- Event Explorer: searchable event ID, run filter, JSON payload, timeline by destination/attempt, business output, ACK status distinct.
- Fault Simulation: pause/resume allowed consumer; show pending/backlog and recovery; CLI instructions for hard failure. No arbitrary shell input.
- Comparison: select run pairs, actual metric tables/charts, configuration metadata and export.

## Main lab layout
```text
┌ CampusFlow | Lab mode | Broker health | Last updated ┐
│ Sidebar │ Run header, config and publish controls    │
│         │ Confirmed | Outcomes | Ready | Unacked     │
│         │ Topology (live queue/consumer state)       │
│         │ Worker distribution / Subscriber outcomes │
│         │ Recent events + inspector drawer          │
└─────────┴────────────────────────────────────────────┘
```

## Components
AppShell, LabSelector, RunToolbar, MetricCard, StatusDot, TopologyGraph, QueueNode, ConsumerNode, WorkerDistribution, EventTable, EventInspector, LogTimeline, FaultControls, ComparisonTable, EvidenceExport, EmptyState, StaleBanner. React Flow optional; SVG/CSS simpler for fixed topology. Do not animate packets as if exact live message movement unless animation directly follows observed event logs; label conceptual arrows clearly.

## Visual tokens
> Superseded by ADR 0003 (light antd theme, primary #256abf, success #237804, warning #874d00, error #a8071a). The dark palette below is kept as the original proposal.

Dark neutral primary dashboard, optional light theme later. Background #0F172A, panels #172235, borders #334155, text #F1F5F9, muted #94A3B8. Producer/primary #60A5FA; queue/pending #FBBF24; success #4ADE80; failure #F87171; subscriber accent #A78BFA. Use both text/icon and color for state. Font system sans, monospace for IDs/JSON/logs. 8px spacing baseline; 8–12px radius; avoid gratuitous gradients/glows. Use semantic headings and keyboard-focus styles.

## States and interaction
- Loading: skeleton only for loading, not fake values.
- No runs: clear CTA create run. Broker offline: banner with recovery instructions, disable publication.
- Consumer offline: preserve valid publish option if queue is bound, label waiting/backlog. Unknown or stale metrics: timestamp, no fake zero.
- Run busy: prevent duplicate start and conflicting topology changes. Pause/resume controls show pending command until response; do not mark successful prematurely.
- Event table pagination/virtualization for 1000 events; filters by service, event ID, status; copy JSON.
- Event Inspector groups Pub/Sub outcomes by destination. Display confirmed vs received vs committed vs ACK separately. Timestamps use UTC internally, display timezone labeled.
- Desktop 1280px target, functional at 768px and narrow widths with stacked panels/scrollable topology. Accessible controls and contrast. Avoid excessive modal nesting.

## Frontend implementation sequence
Build minimal usable lab forms and live tables first, then topology, explorer, fault controls, comparison. Mock UI fixtures allowed during development only with visible mock flag; final runtime no fallback to synthetic integration results. Synthetic students and course names are intended domain fixtures, not fake telemetry.
