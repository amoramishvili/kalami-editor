import { createElement, forwardRef, useEffect, useImperativeHandle, useRef, type HTMLAttributes } from "react";
import { createEditor, type Editor, type EditorOptions } from "kalami-editor";

export interface KalamiEditorProps
  extends Omit<EditorOptions, "element" | "content" | "onChange">,
    Pick<HTMLAttributes<HTMLDivElement>, "className" | "style" | "id"> {
  /** Controlled content. */
  value?: string;
  /** Initial content, when `value` is not used. */
  defaultValue?: string;
  onChange?(html: string, editor: Editor): void;
  onReady?(editor: Editor): void;
}

/**
 * The ref gives the Editor. `plugins`, `toolbar`, `locale` and the like are read once, on mount:
 * change plugins later with `editor.use()` and `editor.remove()`, or give the component a new `key`.
 */
export const KalamiEditor = forwardRef<Editor | null, KalamiEditorProps>(function KalamiEditor(props, ref) {
  const { value, defaultValue, onChange, onReady, className, style, id, ...options } = props;
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const e = createEditor({
      ...options,
      element: host.current!,
      content: latest.current.value ?? defaultValue,
      onChange: (html, ed) => latest.current.onChange?.(html, ed),
    });
    editor.current = e;
    e.on("ready", () => latest.current.onReady?.(e));
    return () => {
      editor.current = null;
      e.destroy();
    };
  }, []);

  useEffect(() => {
    const e = editor.current;
    if (e && value !== undefined && value !== e.getHTML()) e.setHTML(value, { silent: true });
  }, [value]);

  useEffect(() => {
    const e = editor.current;
    const editable = props.editable !== false;
    if (e && e.editable !== editable) e.setEditable(editable);
  }, [props.editable]);

  useImperativeHandle(ref, () => editor.current!, []);
  return createElement("div", { ref: host, className, style, id });
});
