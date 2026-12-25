import { defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watch, type PropType } from "vue";
import { createEditor, type Editor, type EditorOptions } from "kalami-editor";

/**
 * <KalamiEditor v-model="html" :options="{ locale: 'ka', extraPlugins: [mine] }" :editable="true" @ready="e => …" />
 * `options` is read once, on mount; change plugins later with `editor.use()` and `editor.remove()`.
 */
export const KalamiEditor = defineComponent({
  name: "KalamiEditor",
  props: {
    modelValue: { type: String, default: undefined },
    options: { type: Object as PropType<Partial<EditorOptions>>, default: () => ({}) },
    editable: { type: Boolean, default: true },
  },
  emits: {
    "update:modelValue": (_html: string) => true,
    ready: (_editor: Editor) => true,
  },
  setup(props, { emit, expose }) {
    const host = shallowRef<HTMLElement>();
    const editor = shallowRef<Editor>();

    onMounted(() => {
      const e = createEditor({
        editable: props.editable,
        ...props.options,
        element: host.value!,
        content: props.modelValue ?? props.options.content,
      });
      e.on("change", ({ html }) => emit("update:modelValue", html));
      e.on("ready", () => emit("ready", e));
      editor.value = e;
    });
    onBeforeUnmount(() => editor.value?.destroy());

    watch(() => props.modelValue, (html) => {
      const e = editor.value;
      if (e && html !== undefined && html !== e.getHTML()) e.setHTML(html, { silent: true });
    });
    watch(() => props.editable, (editable) => editor.value?.setEditable(editable));

    expose({ editor });
    return () => h("div", { ref: host });
  },
});
