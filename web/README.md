# Classight web

The public site and the administration console are independent React, TypeScript and TDesign applications. They share the Classight API, same-origin sign-in cookie, language preference and UI components. Set `VITE_API_MODE=http` for a real server or `mock` for a local demo.

## Run

```bash
pnpm install
pnpm dev          # http://localhost:5173/ and http://localhost:5173/admin/
pnpm test         # unit tests (mock API contract, motion)
pnpm build        # typecheck both apps, build dist/ with admin/ inside
pnpm build:site   # independent site output in dist-site/
pnpm build:admin  # independent admin output in dist-admin/
```

Demo accounts (mock only): `admin / Admin123!` (SuperAdmin), `teacher / Teacher123!` (Admin), `student / Student123!` (Member). Invite code for registration: `CLASS2026`.
Mock data lives in `localStorage` (`classight.mock.db.v1`); clear it to reset.

## Talk to the real backend

Copy `.env.example` to `.env.local` and set `VITE_API_MODE=http`. Requests go to `VITE_API_BASE` (default `/api/v1`, proxied to `localhost:5080` by `vite.config.ts`). No feature code changes: only the transport in `src/shared/api` is swapped.

## Structure

The admin entry is `admin/index.html`. To deploy independently, serve `dist-admin/` at `/admin/` on the same origin and rewrite its client-side routes to `/admin/index.html`. Serve `dist-site/` at `/` and forward `/api/` to the daemon. Keep missing asset requests as 404s. A combined deployment can copy `dist/` to the daemon's `wwwroot/` or use the release scripts.

```
src/
  app/                 routes, shared workspace shell and public page shell
  shared/
    api/               types (mirror the contract), client (401 → refresh → retry), endpoints, mock/
    ui/                buttons, fields, dialog, toasts, tables, icons, page rhythm
    motion/            springs + easing tokens (the only place motion numbers live)
    i18n/              zh / en dictionaries, error-code → message mapping
  features/
    home/              stage (state machine), cursor (bracket + magnets), scene (GPGPU particles)
    class-info/        the class story (sheet on home, full page at /class)
    auth/              store, guards, login/register, account menu
    console/           profile and account security forms
    class-center/      workspace overview, account settings and plugin routes
    queue/             class meetings and courseware
    timetable/         timetable plugin
    setup/             first-run setup
    admin/             management route registry; pages are modules in admin/modules/
```

Class-center plugins register their routes and optional home entry in `class-center/plugins/`. Management presentation and configuration are registered separately in `admin/plugin-config/`. See [the plugin guide](../docs/class-center-plugins.md) for the server-side state, dependency and authorization rules.

## Workspace navigation

Signed-in pages share `app/WorkspaceShell.tsx`: `/center` is the workspace overview and `/admin` switches the same shell into management mode. The shell owns navigation, page context, language and sign-out controls. Desktop uses a sidebar; narrow screens use a keyboard-accessible navigation drawer.

Profile and security are grouped under `/center/account` and `/center/account/security`. Plugins with `category: 'account'` appear as account settings tabs; other plugins appear in the class app navigation and workspace tool list. Route components render content inside the shared shell and must not add another `PageShell`, global navigation or `main` element.

Existing `/console`, `/console/profile` and `/console/security` links redirect to the workspace and corresponding account settings pages, preserving query strings and fragments. Plugin legacy routes such as `/queue` remain available through the plugin registry. Known restricted management routes show permission feedback; unknown routes show the missing-page state.

## Home page

- `?quality=high|medium|low|static` pins the particle tier (QA, or an escape hatch for odd GPUs). Without it the tier comes from the site setting, capped by device hints, and drops automatically if frames run slow.
- Stage flow: `intro → idle → locked → transitioning → info`. Wheel only advances while the bracket is locked on the name; touch uses swipe; keyboard uses Tab to the name, Enter / ↓ to open, Esc / ↑ to close.
- No WebGL2, float render targets or `?quality=static` gives a static name with the same flow.
- `data-magnet` on any element makes the bracket snap to it (`data-magnet-radius`, `-priority`, `-pad` tune it).

## Replace before launch

All class content (names, motto, intro, timeline) is **synthetic demo data** in `src/shared/api/mock/db.ts`. The real content comes from the backend / the admin back office.
