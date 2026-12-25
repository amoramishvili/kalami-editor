// Angular (17+): copy this file into your app. Works with ngModel and reactive forms:
//   <kalami-angular [(ngModel)]="html" [options]="{ extraPlugins: [mine] }" (ready)="editor = $event" />
import {
  Component, ElementRef, EventEmitter, forwardRef, Input, NgZone, type OnDestroy, type OnInit, Output, inject,
} from "@angular/core";
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";
import { createEditor, type Editor, type EditorOptions } from "kalami-editor";

@Component({
  selector: "kalami-angular",
  standalone: true,
  template: "",
  styles: [":host { display: block }"],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => KalamiEditorComponent), multi: true }],
})
export class KalamiEditorComponent implements ControlValueAccessor, OnInit, OnDestroy {
  /** Read once, when the component starts. */
  @Input() options: Partial<EditorOptions> = {};
  @Output() ready = new EventEmitter<Editor>();

  editor?: Editor;
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private zone = inject(NgZone);
  private html: string | null = null;
  private disabled = false;
  private changed: (html: string) => void = () => {};
  private touched: () => void = () => {};

  ngOnInit() {
    // Outside the zone, so that moving the cursor does not trigger change detection.
    this.zone.runOutsideAngular(() => {
      this.editor = createEditor({
        ...this.options,
        element: this.host.nativeElement,
        content: this.html ?? this.options.content,
        editable: !this.disabled && this.options.editable !== false,
      });
      this.editor.on("change", ({ html }) => this.zone.run(() => this.changed(html)));
      this.editor.on("blur", () => this.zone.run(() => this.touched()));
      this.editor.on("ready", (e) => this.zone.run(() => this.ready.emit(e)));
    });
  }

  ngOnDestroy() {
    this.editor?.destroy();
  }

  writeValue(html: string | null) {
    this.html = html ?? "";
    if (this.editor && this.html !== this.editor.getHTML()) this.editor.setHTML(this.html, { silent: true });
  }

  registerOnChange(fn: (html: string) => void) {
    this.changed = fn;
  }

  registerOnTouched(fn: () => void) {
    this.touched = fn;
  }

  setDisabledState(disabled: boolean) {
    this.disabled = disabled;
    this.editor?.setEditable(!disabled);
  }
}
