---
name: Classight
description: TDesign React applications for the class workspace and its independent administration console.
---

# Classight interface

## Applications and navigation

The public application owns the particle homepage, class archive, authentication, setup and the member workspace at `/center`. Class applications come from the enabled plugin catalog filtered by the current account's permissions. Account extensions appear beside profile, security and display settings.

The independent administration application owns `/admin/` and its child routes. Use a normal document link when crossing between the two applications. The member application can offer the administration entrance to eligible users. The administration application builds its own navigation from its module registry and checks access at each protected destination. An anonymous visit to a management page resumes at that page after login, including its search parameters and fragment.

In the member workspace, the class name and mark identify the sidebar, the active location appears in the top bar, and sign-out and language controls stay accessible. At 900px and below the sidebar becomes a drawer with focus containment, Escape dismissal and an explicit close control. Both applications offer quick navigation with Ctrl+K or Cmd+K. Search results follow the current account's permissions. Use the arrow keys to select a result, Enter to follow it and Escape to close the dialog.

The workspace overview presents today's date, lessons and recent announcements when their plugins are available. Members can search the tool grid and pin their most used tools. Saved pins belong to the current account in this browser. The administration plugin list combines text search and status filters. Returning from an item should restore the list's previous query, filters and page.

## Surfaces and controls

Use TDesign React components and the semantic variables supplied by the TDesign theme. The implementation lives in `web/src/shared/ui`, `web/src/styles/tokens.css` and the application-specific shells. Plugins consume the host's shared controls through the plugin SDK, including the host React instance and common component styles.

| Use | Token |
| --- | --- |
| Page background | `--app-canvas` |
| Cards, navigation and reading surfaces | `--td-bg-color-container` |
| Secondary areas | `--td-bg-color-secondarycontainer` |
| Main and supporting text | `--td-text-color-primary`, `--td-text-color-secondary` |
| Primary actions, links and selection | `--td-brand-color`, `--td-brand-color-light` |
| Dividers and control borders | `--td-component-stroke`, `--td-component-border` |
| Validation and status | `--td-error-color`, `--td-warning-color`, `--td-success-color` |

Existing plugin styles can use the mapped `--bg-*`, `--fg-*`, `--accent` and status tokens. Keep shared colors theme-relative so both applications read consistently. A compact header identifies each task, followed by the controls needed to carry it out. On phones, group each administrative record with its field labels and actions. Keep scrolling within wide schedules and tables that require column alignment.

Use the shared button, form, dialog, loading and state components. Bind visible labels to fields and give icon-only controls accessible names. Preserve native form submission, focus indication, menu dismissal and keyboard navigation. The chessboard retains its square colors, piece contrast and move highlights.

## Type and rhythm

Use Geist Variable for Latin text, Noto Sans SC for Chinese text and system sans-serif fallbacks. Page titles use `--title-size` and weight 600. Body copy is 15px, supporting labels are 14px and captions are 12px. Tables, dates and counters use tabular numerals.

Use the shared spacing scale in multiples of 4px. The application shell owns the outer gutter. Inside it, use section gaps between tasks, panel gaps between related cards and control gaps within an action group. Give each surface one layer of inset padding. Keep the header and content aligned when filters wrap.

| Token | Default | Responsive behavior |
| --- | --- | --- |
| `--layout-width`, `--nav-width` | 1440px maximum, 240px sidebar | Sidebar moves into the drawer at 900px |
| `--header-height` | 64px | 56px at 900px and below |
| `--page-gutter` | 32px | 24px at 1200px, 16px at 900px, 12px at 380px |
| `--surface-inset` | 24px | 16px at 640px, 12px at 380px |
| `--surface-radius` | 16px | 14px at 640px and below |
| `--section-gap`, `--panel-gap` | 24px, 16px | 16px, 12px at 640px and below |
| `--control-gap` | 8px | Wrap actions as a group when space is limited |
| `--control-height`, `--control-height-sm` | 36px, 32px | 40px, 36px with a coarse pointer |

## Public homepage

The particle class name remains the visual focus. The header provides the site identity, class archive, language and account controls. Three shortcuts beneath the name open the class profile, members and timeline in the information sheet. The dock and sheet read the same overview data. When public access is disabled, show guests a sign-in action and wait until authentication before loading class details. Keep the pointer bracket, keyboard target, compact phone layout, static fallback and filing links available. Quality preferences live in account settings.

Load the 3D renderer only for animated quality tiers. The static title and recovery controls work independently of the renderer. The particle name follows a continuous curl field with damped spring return, velocity-driven pointer wakes, and a small loose outer cloud. Physics advances at a fixed 60 Hz with interpolated rendering. A slow moving light shades spherical particles and their letter contours. A soft offset particle projection grounds the name on white. Opening the info sheet strengthens the return and reduces drift. Low quality omits the projection. Hidden pages pause the particle simulation. Reduced motion keeps lighting still, removes autonomous motion and entrance delays, and softens pointer forces.
