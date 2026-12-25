import { Schema, type MarkSpec, type NodeSpec } from "prosemirror-model";
import type { AttributeSpec, KalamiPlugin } from "../types.js";

export const touchesSchema = (p: KalamiPlugin) => !!(p.nodes || p.marks || p.attributes || p.extend);

export function buildSchema(plugins: KalamiPlugin[]): Schema {
  const nodes: Record<string, NodeSpec> = {};
  const marks: Record<string, MarkSpec> = {};
  for (const p of plugins) {
    Object.assign(nodes, p.nodes);
    Object.assign(marks, p.marks);
  }
  for (const p of plugins) {
    for (const [name, fn] of Object.entries(p.extend ?? {})) {
      // A missing target is fine: the plugin that defines it may not be installed.
      if (nodes[name]) nodes[name] = fn(nodes[name]);
      else if (marks[name]) marks[name] = fn(marks[name]);
    }
    for (const { types, attrs } of p.attributes ?? []) {
      for (const type of types) {
        if (nodes[type]) nodes[type] = addAttributes(nodes[type], attrs);
        else if (marks[type]) marks[type] = addAttributes(marks[type], attrs);
      }
    }
  }
  return new Schema({ nodes, marks });
}

function addAttributes<S extends NodeSpec | MarkSpec>(spec: S, defs: Record<string, AttributeSpec>): S {
  const attrs: Record<string, any> = { ...spec.attrs };
  for (const [name, def] of Object.entries(defs)) attrs[name] = { default: def.default ?? null };

  const parseDOM = (spec.parseDOM as any[] | undefined)?.map((rule) => {
    if (!rule.tag) return rule;
    return {
      ...rule,
      getAttrs(el: HTMLElement) {
        const base = rule.getAttrs ? rule.getAttrs(el) : rule.attrs;
        if (base === false) return false;
        const extra: Record<string, unknown> = {};
        for (const [name, def] of Object.entries(defs)) extra[name] = def.parse(el) ?? def.default ?? null;
        return { ...base, ...extra };
      },
    };
  });

  const original = spec.toDOM as ((x: any, inline?: any) => any) | undefined;
  const toDOM = original && ((x: any, inline: any) => {
    const added: Record<string, string>[] = [];
    for (const [name, def] of Object.entries(defs)) {
      const out = def.render(x.attrs[name]);
      if (out) added.push(out);
    }
    const dom = original(x, inline);
    return added.length ? mergeDOM(dom, added) : dom;
  });
  return { ...spec, attrs, parseDOM, ...(toDOM && { toDOM }) };
}

function mergeDOM(dom: any, added: Record<string, string>[]): any {
  if (!Array.isArray(dom)) return dom;
  const hasAttrs = dom[1] && typeof dom[1] === "object" && !Array.isArray(dom[1]) && !dom[1].nodeType;
  const attrs: Record<string, any> = hasAttrs ? { ...dom[1] } : {};
  for (const extra of added) {
    for (const [k, v] of Object.entries(extra)) {
      if (attrs[k] && k === "class") attrs[k] += " " + v;
      else if (attrs[k] && k === "style") attrs[k] = attrs[k].replace(/;?\s*$/, "; ") + v;
      else attrs[k] = v;
    }
  }
  return [dom[0], attrs, ...dom.slice(hasAttrs ? 2 : 1)];
}
