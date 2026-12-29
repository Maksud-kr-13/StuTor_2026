import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { CSSProperties } from "react";
import { Platform, StyleSheet, type StyleProp, type TextStyle } from "react-native";
import { getPendingTextFormatStyles, resolveInlineTextFormatState, toggleInlineTextFormat, type PendingTextFormat } from "@/lib/note-formatting";

export type WebEditorFormat = "bold" | "italic";
export type WebEditorSelection = { bold: boolean; italic: boolean; bulletList: boolean; fontSize: number; textColor: string };
export type WebRichEditorHandle = { focus: () => void; toggle: (format: WebEditorFormat) => void; setFontSize: (fontSize: number) => void; setTextColor: (color: string) => void; toggleBullets: () => void };

type WebRichEditorProps = { value: string; placeholder: string; onChange?: (html: string) => void; onSelectionChange?: (selection: WebEditorSelection) => void; readOnly?: boolean; style?: StyleProp<TextStyle> };

const FONT_COMMAND_VALUES: Record<number, string> = { 17: "3", 24: "5", 30: "6", 36: "7" };
const FONT_PIXEL_VALUES: Record<string, string> = { "1": "10px", "2": "13px", "3": "17px", "4": "20px", "5": "24px", "6": "30px", "7": "36px" };
type PendingFormat = PendingTextFormat;

function normalizeCommandMarkup(root: HTMLDivElement) {
  root.querySelectorAll("font[size], font[color]").forEach((font) => {
    const element = font as HTMLElement;
    const size = font.getAttribute("size");
    const color = font.getAttribute("color");
    if (size) element.style.fontSize = FONT_PIXEL_VALUES[size] || "17px";
    if (color) element.style.color = color;
    font.removeAttribute("size");
    font.removeAttribute("color");
  });
}

function normalizeListMarkup(root: HTMLDivElement) {
  root.querySelectorAll("ul").forEach((list) => {
    const element = list as HTMLElement;
    element.style.listStyleType = "disc";
    element.style.listStylePosition = "outside";
    element.style.paddingLeft = "30px";
    element.style.marginTop = "8px";
    element.style.marginBottom = "8px";
  });
  root.querySelectorAll("ol").forEach((list) => {
    const element = list as HTMLElement;
    element.style.listStylePosition = "outside";
    element.style.paddingLeft = "30px";
  });
  root.querySelectorAll("li").forEach((item) => {
    (item as HTMLElement).style.display = "list-item";
  });
}

function rgbToHex(value: string): string {
  const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!match) return value.startsWith("#") ? value.toUpperCase() : "#232735";
  return `#${[match[1], match[2], match[3]].map((channel) => Number(channel).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

function closestBlock(node: Node, root: HTMLElement): HTMLElement | null {
  let current: Node | null = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  while (current && current !== root) {
    if (current instanceof HTMLElement && /^(P|DIV|LI|H1|H2|H3|H4|H5|H6)$/.test(current.tagName)) return current;
    current = current.parentNode;
  }
  return null;
}

function sameRangePosition(left: Range | null, right: Range | null): boolean {
  return left === right || Boolean(left && right && left.startContainer === right.startContainer && left.startOffset === right.startOffset && left.endContainer === right.endContainer && left.endOffset === right.endOffset);
}

const PENDING_FORMAT_ATTRIBUTE = "data-stutor-pending-format";

function pendingFormatKey(format: PendingFormat): string {
  return JSON.stringify({ bold: format.bold ?? null, italic: format.italic ?? null, fontSize: format.fontSize ?? null, color: format.color ?? null });
}

function createPendingFormatSpan(format: PendingFormat): HTMLSpanElement {
  const span = document.createElement("span");
  span.setAttribute(PENDING_FORMAT_ATTRIBUTE, pendingFormatKey(format));
  Object.assign(span.style, getPendingTextFormatStyles(format));
  return span;
}

function caretContextElement(selection: Selection | null, root: HTMLElement): HTMLElement {
  const anchor = selection?.anchorNode;
  if (!anchor || !root.contains(anchor)) return root;
  if (anchor.nodeType === Node.TEXT_NODE) return (anchor as Text).parentElement ?? root;
  if (anchor.nodeType !== Node.ELEMENT_NODE) return root;
  const element = anchor as HTMLElement;
  const before = element.childNodes[(selection?.anchorOffset ?? 0) - 1] ?? null;
  const after = element.childNodes[selection?.anchorOffset ?? 0] ?? null;
  let candidate = before || after;
  if (!candidate) return element;
  const preferLastChild = Boolean(before);
  while (candidate.firstChild) candidate = preferLastChild ? candidate.lastChild! : candidate.firstChild!;
  if (candidate.nodeType === Node.TEXT_NODE) return (candidate as Text).parentElement ?? element;
  return candidate.nodeType === Node.ELEMENT_NODE ? candidate as HTMLElement : element;
}

function inlineFormatAtCaret(selection: Selection | null, root: HTMLElement): { bold: boolean; italic: boolean } {
  const computed = window.getComputedStyle(caretContextElement(selection, root));
  const weight = Number.parseInt(computed.fontWeight, 10);
  return {
    bold: computed.fontWeight === "bold" || computed.fontWeight === "bolder" || (Number.isFinite(weight) && weight >= 600),
    italic: computed.fontStyle === "italic" || computed.fontStyle === "oblique",
  };
}

export const WebRichEditor = forwardRef<WebRichEditorHandle, WebRichEditorProps>(function WebRichEditor({ value, placeholder, onChange, onSelectionChange, readOnly = false, style }, ref) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const savedRange = useRef<Range | null>(null);
  const pendingFormat = useRef<PendingFormat | null>(null);
  const compositionActive = useRef(false);
  const beforeInputHandler = useRef<((event: InputEvent) => void) | null>(null);
  const flattenedStyle = StyleSheet.flatten(style) as CSSProperties;

  const captureSelection = () => {
    if (typeof window === "undefined" || !editorRef.current) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !editorRef.current.contains(selection.anchorNode)) return;
    savedRange.current = selection.getRangeAt(0).cloneRange();
  };
  const restoreSelection = () => {
    if (typeof window === "undefined" || !editorRef.current) return;
    editorRef.current.focus();
    const selection = window.getSelection();
    if (!selection || !savedRange.current) return;
    selection.removeAllRanges();
    selection.addRange(savedRange.current);
  };
  const getCollapsedEditorRange = () => {
    if (typeof window === "undefined" || !editorRef.current) return null;
    restoreSelection();
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed || !selection.anchorNode || !editorRef.current.contains(selection.anchorNode)) return null;
    return selection.getRangeAt(0).cloneRange();
  };
  const publishSelection = (forcedFormat?: PendingFormat) => {
    if (typeof document === "undefined" || !editorRef.current) return;
    const selection = window.getSelection();
    const node = selection?.anchorNode?.nodeType === Node.TEXT_NODE ? selection.anchorNode.parentElement : selection?.anchorNode as HTMLElement | null;
    const context = selection?.isCollapsed ? caretContextElement(selection, editorRef.current) : node ?? editorRef.current;
    const computed = window.getComputedStyle(context);
    const insideEditor = Boolean(selection?.anchorNode && editorRef.current.contains(selection.anchorNode));
    const pending = insideEditor && (selection?.isCollapsed || compositionActive.current) ? pendingFormat.current : null;
    const documentFormats = selection?.isCollapsed ? inlineFormatAtCaret(selection, editorRef.current) : { bold: document.queryCommandState("bold"), italic: document.queryCommandState("italic") };
    const formats = resolveInlineTextFormatState(documentFormats, pending ?? undefined, forcedFormat);
    onSelectionChange?.({ ...formats, bulletList: Boolean((node?.closest("li") || node?.closest("ul"))), fontSize: forcedFormat?.fontSize ?? pending?.fontSize ?? (Math.round(Number.parseFloat(computed.fontSize || "17")) || 17), textColor: rgbToHex(forcedFormat?.color ?? pending?.color ?? computed.color ?? "#232735") });
  };
  const emitInput = () => {
    if (!editorRef.current) return;
    normalizeCommandMarkup(editorRef.current);
    normalizeListMarkup(editorRef.current);
    onChange?.(editorRef.current.innerHTML);
    captureSelection();
    const pending = pendingFormat.current;
    publishSelection(pending ? { bold: pending.bold, italic: pending.italic } : undefined);
  };
  const placeCaret = (range: Range) => {
    const selection = window.getSelection();
    if (!selection) return;
    selection.removeAllRanges();
    selection.addRange(range);
    savedRange.current = range.cloneRange();
  };
  const armNextTextFormat = (format: PendingFormat) => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return false;
    pendingFormat.current = { ...pendingFormat.current, ...format };
    captureSelection();
    editorRef.current?.focus();
    return true;
  };
  const insertPendingTextAtRange = (range: Range, text: string, format: PendingFormat) => {
    const editor = editorRef.current;
    if (!editor || !text) return false;
    const startContainer = range.startContainer;
    const startElement = startContainer.nodeType === Node.TEXT_NODE ? (startContainer as Text).parentElement : startContainer.nodeType === Node.ELEMENT_NODE ? startContainer as HTMLElement : null;
    const existingSpan = startElement?.closest(`span[${PENDING_FORMAT_ATTRIBUTE}]`);
    const formatKey = pendingFormatKey(format);
    if (startContainer.nodeType === Node.TEXT_NODE && existingSpan && editor.contains(existingSpan) && existingSpan.getAttribute(PENDING_FORMAT_ATTRIBUTE) === formatKey) {
      const textNode = startContainer as Text;
      const offset = range.startOffset;
      textNode.insertData(offset, text);
      const caret = document.createRange();
      caret.setStart(textNode, offset + text.length);
      caret.collapse(true);
      placeCaret(caret);
      return true;
    }
    const span = createPendingFormatSpan(format);
    const textNode = document.createTextNode(text);
    span.appendChild(textNode);
    range.insertNode(span);
    const caret = document.createRange();
    caret.setStart(textNode, textNode.length);
    caret.collapse(true);
    placeCaret(caret);
    return true;
  };
  const applyPendingFormatForComposition = (format: PendingFormat) => {
    if (format.fontSize !== undefined) document.execCommand("fontSize", false, FONT_COMMAND_VALUES[format.fontSize] || "3");
    if (format.color) document.execCommand("foreColor", false, format.color);
    (["bold", "italic"] as const).forEach((command) => {
      const target = format[command];
      if (target !== undefined && document.queryCommandState(command) !== target) document.execCommand(command, false);
    });
  };
  const handleBeforeInput = (nativeEvent: InputEvent) => {
    const format = pendingFormat.current;
    if (!format || nativeEvent.inputType !== "insertText" || nativeEvent.data === null || nativeEvent.data === "" || nativeEvent.isComposing || !nativeEvent.cancelable) return;
    const range = getCollapsedEditorRange();
    if (!range) return;
    nativeEvent.preventDefault();
    if (insertPendingTextAtRange(range, nativeEvent.data, format)) emitInput();
  };
  beforeInputHandler.current = handleBeforeInput;
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const onBeforeInput = (event: InputEvent) => beforeInputHandler.current?.(event);
    editor.addEventListener("beforeinput", onBeforeInput, true);
    return () => editor.removeEventListener("beforeinput", onBeforeInput, true);
  }, []);
  const handleCompositionStart = () => {
    compositionActive.current = true;
    const format = pendingFormat.current;
    if (!format || !getCollapsedEditorRange()) return;
    applyPendingFormatForComposition(format);
  };
  const handleCompositionEnd = () => {
    window.requestAnimationFrame(() => {
      compositionActive.current = false;
      captureSelection();
      emitInput();
    });
  };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Backspace" && editorRef.current) {
      const selection = window.getSelection();
      const node = selection?.anchorNode;
        const item = node && (node.nodeType === Node.TEXT_NODE ? node.parentElement : node as HTMLElement)?.closest("li");
        if (selection?.isCollapsed && item && !item.textContent?.trim()) {
          event.preventDefault();
          const list = item.parentElement;
          item.remove();
        if (list && !list.children.length) list.remove();
        const paragraph = document.createElement("p");
        paragraph.appendChild(document.createElement("br"));
        (list?.parentElement || editorRef.current).appendChild(paragraph);
        const next = document.createRange();
        next.selectNodeContents(paragraph);
        next.collapse(true);
        placeCaret(next);
        emitInput();
        return;
      }
    }
  };
  const insertNextBullet = () => {
    if (!editorRef.current) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    if (!selection.anchorNode) return;
    const block = closestBlock(selection.anchorNode, editorRef.current);
    const item = document.createElement("li");
    item.appendChild(document.createElement("br"));
    if (block?.tagName === "LI") {
      block.parentElement?.insertBefore(item, block.nextSibling);
    } else if (block && block !== editorRef.current) {
      const list = document.createElement("ul");
      list.appendChild(item);
      block.parentElement?.insertBefore(list, block.nextSibling);
    } else {
      const list = document.createElement("ul");
      list.appendChild(item);
      editorRef.current.appendChild(list);
    }
    const next = document.createRange();
    next.selectNodeContents(item);
    next.collapse(true);
    placeCaret(next);
    emitInput();
  };
  const runCommand = (command: string, valueArg?: string) => {
    if (readOnly || typeof document === "undefined") return;
    restoreSelection();
    const selection = window.getSelection();
    if (selection?.isCollapsed) {
      if (command === "fontSize") { const fontSize = Number.parseInt(FONT_PIXEL_VALUES[valueArg || "3"] || "17", 10); if (armNextTextFormat({ fontSize })) { publishSelection({ fontSize }); return; } }
      if (command === "foreColor") { if (armNextTextFormat({ color: valueArg })) { publishSelection({ color: valueArg }); return; } }
      if (command === "bold" || command === "italic") {
        const active = pendingFormat.current;
        const documentState = editorRef.current ? inlineFormatAtCaret(selection, editorRef.current) : { bold: document.queryCommandState("bold"), italic: document.queryCommandState("italic") };
        const current = resolveInlineTextFormatState(documentState, active ?? undefined);
        const next = toggleInlineTextFormat(current, command);
        if (armNextTextFormat({ ...active, ...next })) {
          publishSelection(next);
          return;
        }
      }
    }
    if (selection && !selection.isCollapsed) pendingFormat.current = null;
    document.execCommand(command, false, valueArg);
    normalizeCommandMarkup(editorRef.current as HTMLDivElement);
    emitInput();
    if (command === "bold" || command === "italic") {
      publishSelection({ [command]: document.queryCommandState(command) });
    }
    requestAnimationFrame(() => { captureSelection(); restoreSelection(); });
  };

  const syncEditorSelection = () => {
    const editor = editorRef.current;
    if (!editor || typeof window === "undefined") return;
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const previousRange = savedRange.current;
    const insideEditor = Boolean(selection?.anchorNode && editor.contains(selection.anchorNode));
    const caretMoved = Boolean(previousRange && range && !sameRangePosition(previousRange, range));
    if (pendingFormat.current && !compositionActive.current && (!insideEditor || !selection?.isCollapsed || caretMoved)) pendingFormat.current = null;
    captureSelection();
    publishSelection();
  };

  useImperativeHandle(ref, () => ({
    focus: () => { if (!readOnly) editorRef.current?.focus(); },
    toggle: (format) => runCommand(format),
    setFontSize: (fontSize) => runCommand("fontSize", FONT_COMMAND_VALUES[fontSize] || "3"),
    setTextColor: (color) => runCommand("foreColor", color),
    toggleBullets: () => {
      if (readOnly || typeof document === "undefined" || !editorRef.current) return;
      restoreSelection();
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      const anchor = selection.anchorNode;
      const anchorElement = anchor?.nodeType === Node.TEXT_NODE ? anchor.parentElement : anchor as HTMLElement | null;
      const currentList = anchorElement?.closest("ul, ol");
      if (selection.isCollapsed && !currentList) {
        insertNextBullet();
        return;
      }
      document.execCommand("insertUnorderedList");
      normalizeListMarkup(editorRef.current);
      emitInput();
      requestAnimationFrame(() => { captureSelection(); restoreSelection(); });
    },
  }));

  useEffect(() => {
    if (!editorRef.current) return;
    if (editorRef.current.innerHTML !== value) editorRef.current.innerHTML = value || "<p><br></p>";
    normalizeListMarkup(editorRef.current);
  }, [value]);
  if (Platform.OS !== "web") return null;
  return <div ref={editorRef} contentEditable={!readOnly} suppressContentEditableWarning role="textbox" aria-label={placeholder} aria-multiline="true" data-placeholder={placeholder} onCompositionStart={handleCompositionStart} onCompositionEnd={handleCompositionEnd} onKeyDown={handleKeyDown} onInput={emitInput} onSelect={syncEditorSelection} onKeyUp={syncEditorSelection} onMouseUp={syncEditorSelection} onBlur={captureSelection} style={{ ...flattenedStyle, width: "100%", maxWidth: "100%", boxSizing: "border-box", overflowWrap: "anywhere", wordBreak: "break-word", outline: "none", whiteSpace: "pre-wrap", overflowY: "auto", color: "#232735", fontSize: "17px", lineHeight: 1.6, minHeight: 0, maxHeight: "100%", padding: 18, cursor: readOnly ? "default" : "text", position: "relative", zIndex: 2, pointerEvents: readOnly ? "none" : "auto", userSelect: readOnly ? "none" : "text", touchAction: readOnly ? "auto" : "manipulation" }} />;
});

WebRichEditor.displayName = "WebRichEditor";
