import type { KalamiPlugin, MenuItem, PluginContext } from "../types.js";
import { safeUrl } from "../core/html.js";
import { markRange } from "./helpers.js";

// ---- Google Calendar ----

export interface CalendarEvent {
  id?: string;
  title: string;
  /** ISO date ("2026-05-01") for all-day events, or date and time. */
  start: string;
  location?: string;
  url?: string;
}

/**
 * Reads upcoming events from the Google Calendar API.
 * `apiKey` works for public calendars only; private ones need an OAuth access token.
 */
export function googleCalendarLoader(options: {
  calendarId: string; apiKey?: string; accessToken?: () => string | Promise<string>; maxResults?: number;
}): () => Promise<CalendarEvent[]> {
  return async () => {
    const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(options.calendarId)}/events`);
    // Sorting by start time requires singleEvents.
    url.search = String(new URLSearchParams({
      singleEvents: "true", orderBy: "startTime", timeMin: new Date().toISOString(), maxResults: String(options.maxResults ?? 50),
      ...(options.apiKey && { key: options.apiKey }),
    }));
    const headers: Record<string, string> = options.accessToken ? { Authorization: `Bearer ${await options.accessToken()}` } : {};
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Google Calendar answered ${response.status}`);
    const { items = [] } = await response.json();
    return items.filter((e: any) => e.start).map((e: any): CalendarEvent => ({
      id: e.id, title: e.summary ?? "", start: e.start.dateTime ?? e.start.date, location: e.location, url: e.htmlLink,
    }));
  };
}

/** A dropdown of calendar events; the chosen one becomes a card in the document. */
export function googleCalendar(options: { load(ctx: PluginContext): CalendarEvent[] | Promise<CalendarEvent[]> }): KalamiPlugin {
  const when = (start: string, locale: string) => {
    const allDay = /^\d{4}-\d\d-\d\d$/.test(start);
    // A bare date parses as UTC, which could show the day before.
    const date = new Date(allDay ? `${start}T00:00` : start);
    return Number.isNaN(+date) ? start : date.toLocaleString(locale, { dateStyle: "medium", ...(!allDay && { timeStyle: "short" }) });
  };
  return {
    name: "googleCalendar",
    nodes: {
      calendarEvent: {
        attrs: { id: { default: null }, title: { default: "" }, start: { default: "" }, when: { default: "" }, location: { default: null }, url: { default: null } },
        group: "block",
        draggable: true,
        parseDOM: [{
          tag: "div[data-calendar-event]",
          getAttrs: (el) => ({
            id: el.dataset.calendarEvent || null,
            title: el.querySelector("strong")?.textContent ?? "",
            start: el.querySelector("time")?.getAttribute("datetime") ?? "",
            when: el.querySelector("time")?.textContent ?? "",
            location: el.querySelector("span")?.textContent ?? null,
            url: safeUrl(el.querySelector("a")?.getAttribute("href")) || null,
          }),
        }],
        toDOM: ({ attrs }) => {
          const url = safeUrl(attrs.url);
          const title = ["strong", {}, attrs.title];
          return ["div", { "data-calendar-event": attrs.id ?? "", class: "kal-event" },
            url ? ["a", { href: url, target: "_blank", rel: "noopener noreferrer" }, title] : title,
            ["time", { datetime: attrs.start }, attrs.when],
            ...(attrs.location ? [["span", {}, attrs.location]] : [])] as any;
        },
      },
    },
    commands: ({ editor }) => ({
      calendarEvent: (event: CalendarEvent) => (state, dispatch) => {
        const node = state.schema.nodes.calendarEvent.create({ ...event, when: when(event.start, editor.locale) });
        dispatch?.(state.tr.replaceSelectionWith(node).scrollIntoView());
        return true;
      },
    }),
    toolbar: {
      googleCalendar: {
        label: "googleCalendar", icon: "calendar", group: "insert", search: true,
        menu: async (ctx) => (await options.load(ctx)).map((event): MenuItem => ({
          label: event.title,
          description: [when(event.start, ctx.editor.locale), event.location].filter(Boolean).join(" · "),
          command: ["calendarEvent", event],
        })),
      },
    },
    styles: `
.kal-event { display: grid; gap: 2px; margin: 0 0 .75em; padding: 12px 16px; border: 1px solid #c4cad6; border-inline-start: 5px solid #1a73e8; border-radius: 8px }
.kal-event :is(time, span) { font-size: .9em; opacity: .8 }`,
  };
}

// ---- Google Analytics ----

export interface AnalyticsEvent {
  name: string;
  /** Shown in the dropdown. Default: the name. */
  label?: string;
  params?: Record<string, unknown>;
}

const EVENTS: AnalyticsEvent[] = [
  { name: "generate_lead" }, { name: "sign_up" }, { name: "select_content" }, { name: "share" }, { name: "begin_checkout" },
];

const parseParams = (json: string | null): Record<string, unknown> | null => {
  try {
    const value = JSON.parse(json || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
};
const EVENT_NAME = /^[a-z][a-z0-9_]{0,39}$/i;

/**
 * Attaches a Google Analytics event to a link, as data-ga-event and data-ga-params.
 * The page that shows the content sends them with `trackGoogleEvents()`.
 */
export function googleAnalytics(options: { events?: AnalyticsEvent[] } = {}): KalamiPlugin {
  const events = options.events ?? EVENTS;
  const custom = async ({ editor }: PluginContext) => {
    const now = editor.getAttributes("link");
    const values = await editor.ui.modal({
      title: "googleAnalytics",
      fields: [
        { name: "name", label: "eventName", value: now?.gaEvent ?? "", placeholder: "generate_lead" },
        { name: "params", label: "eventParams", type: "textarea", value: now?.gaParams ?? "", placeholder: '{ "value": 10, "currency": "GEL" }' },
      ],
      validate: (v) => (!EVENT_NAME.test(v.name) ? "badEventName" : !parseParams(v.params) ? "badJson" : null),
    });
    if (values) editor.exec("analyticsEvent", values.name, parseParams(values.params));
  };
  return {
    name: "googleAnalytics",
    requires: ["link"],
    attributes: [{
      types: ["link"],
      attrs: {
        gaEvent: {
          parse: (el) => (EVENT_NAME.test(el.dataset.gaEvent ?? "") ? el.dataset.gaEvent : null),
          render: (value) => (value ? { "data-ga-event": value } : null),
        },
        gaParams: {
          parse: (el) => (parseParams(el.dataset.gaParams ?? null) && el.dataset.gaParams) || null,
          render: (value) => (value ? { "data-ga-params": value } : null),
        },
      },
    }],
    commands: {
      /** Applies to the link at the cursor. Without a name, removes the event. */
      analyticsEvent: (name: string | null, params?: Record<string, unknown> | null) => (state, dispatch) => {
        const type = state.schema.marks.link;
        const { $from, from, to, empty } = state.selection;
        const ranges: { from: number; to: number }[] = [];
        if (empty) {
          const range = markRange($from, type);
          if (range) ranges.push(range);
        } else ranges.push({ from, to });
        const { tr } = state;
        let found = false;
        for (const range of ranges) {
          state.doc.nodesBetween(range.from, range.to, (node, pos) => {
            const link = type.isInSet(node.marks);
            if (!link) return;
            found = true;
            const gaParams = name && params && Object.keys(params).length ? JSON.stringify(params) : null;
            tr.addMark(pos, pos + node.nodeSize, type.create({ ...link.attrs, gaEvent: name || null, gaParams }));
          });
        }
        if (found) dispatch?.(tr);
        return found;
      },
    },
    toolbar: {
      googleAnalytics: {
        label: "googleAnalytics", icon: "analytics", group: "insert",
        isActive: ({ editor }) => !!editor.getAttributes("link")?.gaEvent,
        isEnabled: ({ editor }) => editor.can("analyticsEvent", null),
        menu: [
          { label: "noEvent", command: ["analyticsEvent", null], isActive: ({ editor }) => !editor.getAttributes("link")?.gaEvent },
          ...events.map((e): MenuItem => ({
            label: e.label ?? e.name, description: e.label && e.name, command: ["analyticsEvent", e.name, e.params],
            isActive: ({ editor }) => editor.getAttributes("link")?.gaEvent === e.name,
          })),
          { label: "customEvent", onClick: custom },
        ],
      },
    },
    styles: ".kal-content a[data-ga-event] { text-decoration-style: dashed }",
  };
}

/** For the published page: sends the events of clicked links through gtag.js. Returns a function that stops it. */
export function trackGoogleEvents(root: HTMLElement | Document = document): () => void {
  const onClick = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-ga-event]");
    const { gtag } = window as { gtag?: (...args: unknown[]) => void };
    if (el && gtag) gtag("event", el.dataset.gaEvent, parseParams(el.dataset.gaParams ?? null) ?? {});
  };
  root.addEventListener("click", onClick);
  return () => root.removeEventListener("click", onClick);
}
