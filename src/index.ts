import { Editor, setDefaultPlugins } from "./core/editor.js";
import { align, blockquote, codeBlock, heading, horizontalRule, lists } from "./plugins/blocks.js";
import { image, link, table } from "./plugins/insert.js";
import { bold, clearFormat, code, color, cursors, font, history, italic, strike, subscript, superscript, underline } from "./plugins/text.js";
import { googleAnalytics, googleCalendar, googleCalendarLoader, trackGoogleEvents } from "./plugins/google.js";
import { contentIcons, dropdown } from "./plugins/custom.js";
import { markdown } from "./plugins/markdown.js";
import { fullscreen, placeholder, source, sourceView, wordCount } from "./plugins/tools.js";
import type { EditorOptions, KalamiPlugin } from "./types.js";

/** Every built-in feature. Filter or replace entries to taste. */
export function defaultPlugins(): KalamiPlugin[] {
  return [
    history, cursors, placeholder,
    heading(), blockquote, codeBlock,
    link, font(), color(), bold, italic, underline, strike, superscript, subscript, code, clearFormat,
    align, image, contentIcons(), table, horizontalRule, lists,
    wordCount, markdown, source, fullscreen,
  ];
}
setDefaultPlugins(defaultPlugins);

export function createEditor(options: EditorOptions): Editor {
  return new Editor(options);
}

/** Gives plugin objects type checking and completion; returns them unchanged. */
export function definePlugin(plugin: KalamiPlugin): KalamiPlugin {
  return plugin;
}

export { Editor };
export {
  align, blockquote, bold, clearFormat, code, codeBlock, color, contentIcons, cursors, dropdown, font, fullscreen, heading, history, horizontalRule,
  image, italic, link, lists, markdown, placeholder, source, sourceView, strike, subscript, superscript, table, underline, wordCount,
  googleAnalytics, googleCalendar, googleCalendarLoader, trackGoogleEvents,
};
export { canMark, markInputRule, markRange, setMark, styleMarkSpec, toggleMarkPlugin } from "./plugins/helpers.js";
export { safeCss, safeUrl } from "./core/html.js";
export { icons } from "./ui/icons.js";
export { DEFAULT_GROUPS, h, type FormField, type FormOptions, type ModalButton, type ModalOptions, type SelectOption } from "./ui/ui.js";
export type { AnalyticsEvent, CalendarEvent } from "./plugins/google.js";
export type { DropdownItem, DropdownOptions } from "./plugins/custom.js";
export type { UploadImage } from "./plugins/insert.js";
export type * from "./types.js";
/** The engine, for advanced plugins. Import it from here to be sure there is only one copy. */
export * as pm from "./pm.js";
