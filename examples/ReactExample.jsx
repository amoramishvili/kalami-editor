import { useRef, useState } from "react";
import { KalamiEditor } from "kalami-editor/react";
import { callout } from "./callout-plugin.js";

const extraPlugins = [callout];

export function ReactExample() {
  const [html, setHtml] = useState("<p>Hello from React</p>");
  const editor = useRef(null);
  return (
    <>
      <KalamiEditor ref={editor} value={html} onChange={setHtml} extraPlugins={extraPlugins} />
      <button onClick={() => editor.current.exec("callout", "warning")}>Callout</button>
      <pre>{html}</pre>
    </>
  );
}
