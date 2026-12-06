# RyansGym graphite visual refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the approved graphite and restrained red visual direction across the existing RyansGym screens.

**Architecture:** Keep the current React components and layout. Update the shared CSS tokens and component rules, then update browser theme metadata to match the new palette. Regenerate the CSS asset through the existing build command.

**Tech Stack:** React 19, TypeScript, CSS, esbuild.

**Spec:** `docs/superpowers/specs/2026-12-06-ryansgym-grafite-design.md`

## Global Constraints

- Keep the app in Portuguese and preserve current flows, navigation, features, and data.
- Use existing components and dependencies.
- Maintain readable contrast in both system color schemes and respect reduced transparency.
- Use a neutral graphite palette and deep red only for selected and primary actions.

## Review Focus

- Mobile bottom navigation: preserve four clear targets and the safe-area inset while reducing decoration.
- Desktop sidebar: keep active-section indication legible and restrained.
- Selected week day: maintain strong text contrast in both color schemes.
- Forms and dialogs: keep inputs, labels, focus rings, and errors readable against neutral surfaces.
- Charts and nutrition metrics: retain visible chart lines and distinct semantic metric colors alongside the red brand accent.

---

### Task 1: Apply the shared graphite design system

**Files:**
- Modify: `src/style.css`
- Modify: `public/index.html`
- Regenerate: `public/assets/ryansgym.css` via `npm run build`

**Interfaces:**
- Consumes: current CSS variables, responsive rules, and component class names used by the existing screens.
- Produces: graphite-neutral tokens, deep red selection/action styles, simpler surface treatment, and matching browser theme colors without changing React interfaces.

- [x] **Step 1: Update the palette and shared components** in `src/style.css`: use graphite neutrals, deep red `#AD2531` as the light-mode accent, system typography, smaller radii, and simpler surfaces; keep a legible adapted dark-mode palette and preserve chart/nutrition distinctions.
- [x] **Step 2: Update document theme colors** in `public/index.html` to match the graphite light and dark canvases.
- [x] **Step 3: Regenerate the browser CSS asset** with `npm run build` so the app served by Docker uses the updated source styles.
- [x] **Step 4: Review the changed CSS rules** against the five review-focus conditions above; make no behavior or data changes.

---

## Self-review

- Spec coverage: the single task updates the visual system throughout shared styles, preserves interactions and responsive layouts, and updates both color schemes and browser chrome.
- Step scan: each step is a bounded edit or review; no React interface or runtime behavior changes are planned.
- Type consistency: no TypeScript interfaces or functions change.
- Review focus: mobile/desktop navigation, selection contrast, forms, charts, and semantic metrics are explicitly named for review.
- Proportion: one CSS-centered task matches the small visual scope.
