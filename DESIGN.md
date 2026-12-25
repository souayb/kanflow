# Kanflow web design

The board is the main workspace. Use subtle boundaries, contrasting actions and a neutral canvas so people can scan task titles, ownership and deadlines across columns. Keep actual project names, workflow stages and counts visible.

## Appearance

The sun or moon beside notifications switches the whole workspace between light and dark. Keep the same hierarchy, spacing and actions in both modes. Dark is the initial default. Restore the browser preference before first paint using the `kanflow:theme` key. The theme is independent of the selected project and account.

In light mode use a mist-gray canvas (`#f1f3f0`), a near-white sidebar (`#f8f9f7`), recessed lanes (`#e9ede8`) and white cards. Use dark ink (`#171b18`) for titles and muted ink (`#535d55`) for supporting copy. Primary actions and overdue labels use a charcoal gradient with white text. Retain the fine dot pattern behind the header.

## Dark mode surfaces and color

| Role | Value | Use |
| --- | --- | --- |
| Canvas | `#090b0a` | Main workspace with a fading 6px dot pattern behind the header |
| Navigation | `#0e100f` | Sidebar separated by a one-pixel rule |
| Column | `#121512` to `#0d0f0e` | Dark rounded container for one stage |
| Card | `#1c1e1c` to `#121412` | Slightly lighter surface with a `#282b28` edge |
| Primary text | `#f3f4f2` | Project names, task titles and selected navigation |
| Secondary text | `#a6aaa7` | Descriptions, dates and counts |
| Primary action | `#fafbf9` to `#d6d9d5` | Dark text on a light pill for New task and selected modes |
| Status | `#95d7ac`, `#e8c583`, `#ff9d97` | Success, warning and error feedback |

Keep avatars neutral. Use color sparingly in charts and status feedback. Pair status with words or icons. Overdue dates use a light pill with an explicit label. Blocked tasks keep their titles and descriptions readable.

## Typography

Use Inter with a system sans-serif fallback. Set the project heading at 38px on desktop and 28px on phones with tight tracking. Use 15px medium task titles, 13–14px navigation and column labels, and 11–12px supporting text. Use system monospace for filters, summary counts, short IDs and card previews. Reserve uppercase for small section labels and tags.

## Layout and behavior

- Place the account switcher above workspace navigation in a 224px sidebar. Group projects, team management and integrations below. Below 900px the menu opens over the workspace and closes after navigation.
- Keep global search, chat and notifications in the top bar. Below 680px of workspace width, open search from an icon. Place the project name and live totals beside the Board and List switch and New task action. Board search, filters, sorting and invitations share a second row.
- Use 32px desktop gutters, 24px tablet gutters and 16px phone gutters. Separate lanes by 14px. Give lanes a 22px radius and 10px inset, and cards a 16px radius with 15px padding.
- Size the default board to its available width. Show four, three, two or one column as space permits. Scroll additional stages horizontally and long task stacks vertically. List mode stacks stages and keeps filters intact.
- Size charts, matrix panels and task lists against the space left by the sidebar. On narrow screens, show labeled reporting rows and place the todo form and timer controls before the lists. Keep board filters and chat within the visible height in landscape.
- Lead each card with tags and the final six ID characters. Follow with the title, a two-line preview, due date, priority and dependency state. Put ownership and activity below a fine divider. Compact mode hides the preview.
- Keep dropdowns scrollable on small screens. Preserve visible keyboard focus, accessible icon names and touch access to actions revealed on hover. Dialogs sit above chat controls.

## Implementation

Shared theme values and board styles live in `frontend/src/index.css`. Existing utility names are retained for compatibility. Use `light-dark()` with the light value first. The legacy `kf-white` token represents a panel, `kf-charcoal` represents primary text and `kf-meta-blue` represents the action color. Check foreground and background pairs together when changing a component.

### Calendar
Use the board toolbar and panel colors in both themes. Start weeks on Monday. Mark today with a filled date and the selected day with an outline. Green marks task deadlines and blue marks external events. The agenda spells out the source and time. On compact screens, use dots and stack the agenda beneath the month.

Week and Day share a local-time grid with an all-day row, side-by-side overlapping events and a current-time marker. Below 700px, Week keeps all seven dates visible above the selected day’s timeline.

### Dialogs and drawers
Use the browser modal layer for new dialogs. Keep panels outside the workspace and sidebar stacking contexts. Constrain the panel to the dynamic viewport and allow long content to scroll vertically. Use compact padding on phones and short landscape windows. Check both the close control and the final form action at 320 × 568, 667 × 320 and 981 × 981.
