# ADR 0003 — Dashboard stack and conventions

Date: 2026-11-24. Status: accepted (requested by the team for M5). Replaces ADR 0001 decision 7
and the Vite/Tailwind/shadcn proposal in docs/06 and docs/08.

| Topic | Decision |
|---|---|
| Framework | UmiJS Max 4.7.37: file routes in `config/routes.ts`, `useModel`, `useIntl`, ProLayout (`mix`) |
| Components | antd 5.29.3, `@ant-design/icons` 5.6.1, light theme, 4 px radius, dense tables |
| Charts | ApexCharts 4.7.0. Version 5 is no longer MIT licensed |
| HTTP | axios instance in `utils/axios.ts`; API errors shown once, background polling silent |
| Structure | `pages/X/index.tsx` + `components/`, `services/X/{index.ts,typing.d.ts,constant.ts}`, `models/`, `hooks/`, `locales/{vi-VN,en-US}`, Less |
| Style | Tabs, 120 columns, single quotes in JSX, for `apps/dashboard` only |

The conventions follow an existing Ant Design Pro style project the team knows. Only the
conventions are followed: no source, branding or assets were copied. Login, permissions, push
notifications, error reporting and analytics are out of scope here. Types stay strict (no `any`).

Cost: the dashboard's dependencies add several hundred MB to `node_modules` and it is the
slowest image to build. Service images do not contain them.

Rules the UI keeps:
1. Data only from the API. Unknown is "–", never 0; stale data says so.
2. The topology is drawn from live bindings. Arrows are conceptual; no message is animated.
3. Every state is icon + text + color. Status colors are darker than the antd defaults (4.5:1).
4. Live streams close while the tab is hidden and resume from the last log.
5. Event pages are paged by the server; at most 300 log rows are kept in the page.

Security: demo-api now serves a browser UI without login, so it answers only local Host and
Origin headers (`local-only.ts`): binding to 127.0.0.1 does not stop another website in the
same browser.
