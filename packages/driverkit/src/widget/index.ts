// `COMMIT_ASK_ABOVE` as well as `mountWidget`, because a host overriding
// `commitAskAbove` is making a judgement about its own undo and should be able
// to see — and name in its own help text — the number it is replacing.
// `PANEL_TITLE` alongside, for a host that wants to name the default header
// word in its own help text or reuse it — the same reason `COMMIT_ASK_ABOVE`
// is out here rather than buried.
export { COMMIT_ASK_ABOVE, PANEL_TITLE, mountWidget } from "./widget.ts";
export type { RunControlsFactory, Widget, WidgetOptions } from "./widget.ts";
export { CSS, SPOT_CSS } from "./css.ts";
// `settingsKey` for the same reason as `storageKey`: a host app offering a
// "reset the panel" button needs to know what to clear, and guessing at
// somebody else's localStorage key is how that button goes stale. `SPEEDS` so
// a host can name the same speeds in its own help text.
// `THEMES` alongside `SPEEDS`, for the same reason and with one more: `Theme`
// is a field of the exported `Settings`, so it HAS to be out here or the
// declaration this package publishes names a type a consumer cannot resolve.
export { SPEEDS, THEMES, settingsKey } from "./settings.ts";
export type { Settings, Theme } from "./settings.ts";
// The two halves of link safety, exported because a host app that renders the
// model's prose anywhere of its own — a toast, an email, its own activity log
// — faces exactly the question `safeHref` answers, and a second allowlist
// written from memory is how the second one ends up with `data:` in it.
// `renderMarkdown` goes beside it so that formatting the model's words is one
// function call rather than an invitation to reach for a parser and a
// sanitiser; `markdown.ts` is the argument for why that pair is the thing to
// avoid.
// `tryCopy` for the same reason one step on: a host that passes `copy` to
// `renderMarkdown` faces the two shapes a clipboard failure comes in -- a
// throw and a REJECTION -- and the version written from memory catches the
// first and reports success for the second, which is a panel that says
// "Copied" over a clipboard that did not move.
export { LINK_SCHEMES, renderMarkdown, safeHref, tryCopy } from "./markdown.ts";
export type { MarkdownOptions } from "./markdown.ts";
// `storageKey` is exported because a host app that offers a "reset the panel"
// button needs to know what to clear, and guessing at somebody else's
// localStorage key is how that button goes stale. The rest of `position.ts` is
// internal: `describe` and `nearestCorner` are too generically named to put in
// a package's public surface.
export { storageKey } from "./position.ts";
export type { Corner, Fraction, Position } from "./position.ts";
// And the size's key for the same reason — a "reset the panel" button that
// cleared the position and left a 900px width behind has not reset the panel.
// `MIN_W` and the rest of `size.ts` stay internal: a host that wants a
// different default panel sets `--dk-panel-w` in its own stylesheet, which is
// the hook that already exists, and the floor is not negotiable from outside.
export { sizeKey } from "./size.ts";
export type { Size } from "./size.ts";
export type {
  AbortControllerCtor, AbortControllerLike, DocumentLike, ElementLike, EventLike,
  Listener, NodeLike, RectLike, StorageLike, StyleLike, WindowLike,
} from "./dom.ts";
