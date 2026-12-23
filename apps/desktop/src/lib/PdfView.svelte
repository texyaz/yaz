<script lang="ts">
  import { t } from "./i18n";
  import {
    findOnPage,
    runsOf,
    sourceWords,
    spanOnPage,
    wordAt,
    wordInItems,
    wordList,
    type Box,
    type PdfPick,
    type PdfTextItem,
    type PdfWord,
    type TextRun,
  } from "./pdf/words";

  /**
   * pdf.js is loaded on first use, not at startup.
   *
   * It is the largest thing the frontend pulls in, and nothing can appear in
   * this pane until a compile has succeeded — which is never during boot, and
   * often not at all in a session spent writing. Paying for it up front buys
   * nothing.
   *
   * Cached after the first load, so switching documents does not re-import.
   */
  let pdfjs: typeof import("pdfjs-dist") | null = null;

  async function loadPdfjs() {
    if (pdfjs) return pdfjs;
    const [module, worker] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    // Bundled and served from our own origin. The CSP in tauri.conf.json
    // permits no external hosts, so the CDN default pdf.js would otherwise
    // reach for is not an option — which is correct, not a limitation.
    module.GlobalWorkerOptions.workerSrc = worker.default;
    pdfjs = module;
    return module;
  }

  interface Props {
    /** Raw PDF bytes, or null when nothing has been compiled yet. */
    data: Uint8Array | null;
    /**
     * Which file is being shown, when it is not the compile's own output.
     *
     * Named so the reader can tell: the same pane showing last term's version
     * of a document and showing this morning's compile of it are two very
     * different things, and they look identical.
     */
    name?: string | null;
    /**
     * The PDF is older than a source file: it was built before the last change
     * to the document, so it may not show what is written now.
     */
    stale?: boolean;
    /** A compile is running, which is what an empty pane is waiting for. */
    compiling?: boolean;
    /** Whether the compile running first fetches the TeX files it needs. */
    fetching?: boolean;
    /**
     * A page was clicked.
     *
     * `x` and `y` are PDF points from the top left of that page — the
     * coordinate system SyncTeX records in, converted here because this is the
     * only place that knows the page's size and the scale it was drawn at.
     */
    onclickpoint?:
      | ((page: number, x: number, y: number, margin: number | null) => void)
      | undefined;
    /**
     * A page was double-clicked on a word: the point as for `onclickpoint`,
     * and the word with its neighbours, so the source can be searched for it.
     * `margin` in both: set when the point is in the outer part of the page,
     * where a comment's mark is. It is the middle of the page
     * across, a place at the same height that does have text.
     */
    onwordpoint?:
      | ((page: number, x: number, y: number, word: PdfWord | null, margin: number | null) => void)
      | undefined;
    /**
     * Text was selected in the PDF and a purpose chosen for it: a note for
     * the agent, or a comment for colleagues (ADR-0042, ADR-0040).
     */
    onpick?: ((pick: PdfPick, purpose: "agent" | "comment") => void) | undefined;
    /** How many pages the document has, once it is known. */
    onpages?: ((pages: number) => void) | undefined;
  }

  let {
    data,
    name = null,
    stale = false,
    compiling = false,
    fetching = false,
    onclickpoint,
    onwordpoint,
    onpick,
    onpages,
  }: Props =
    $props();

  let container: HTMLDivElement;
  let scroller: HTMLDivElement;

  /** The document on screen, for reading a page's text on demand. */
  let shown: { getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }> } | null = null;
  /** Each page's text, read once when first asked for. */
  const texts = new Map<number, TextRun[]>();
  /** Each page's text layer: its items' strings and the spans they are in. */
  const layers = new Map<
    number,
    { done: Promise<unknown>; textDivs: HTMLElement[]; textContentItemsStr: string[] }
  >();

  /** The text node and character under a client point, as the browser places a caret. */
  function caretAt(x: number, y: number): { node: Node; offset: number } | null {
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    if (doc.caretPositionFromPoint) {
      const at = doc.caretPositionFromPoint(x, y);
      return at ? { node: at.offsetNode, offset: at.offset } : null;
    }
    const range = doc.caretRangeFromPoint?.(x, y);
    return range ? { node: range.startContainer, offset: range.startOffset } : null;
  }

  /**
   * The word under a double-click, read from the text layer: the exact
   * character the pointer is on, where the runs can only estimate it.
   */
  function layerWordAt(page: number, event: MouseEvent): PdfWord | null {
    const layer = layers.get(page);
    const caret = caretAt(event.clientX, event.clientY);
    if (!layer || !caret) return null;
    const span = caret.node.parentElement?.closest("span:not(.markedContent)");
    const index = span ? layer.textDivs.indexOf(span as HTMLElement) : -1;
    if (index === -1) return null;
    return wordInItems(layer.textContentItemsStr, index, caret.offset);
  }

  async function runsOn(page: number, height: number): Promise<TextRun[]> {
    const cached = texts.get(page);
    if (cached) return cached;
    if (!shown) return [];
    const content = await (await shown.getPage(page)).getTextContent();
    const runs = runsOf(content.items as PdfTextItem[], height);
    texts.set(page, runs);
    return runs;
  }

  /** The point on a page an event landed on, in PDF points. */
  function pointOf(event: MouseEvent) {
    const canvas = (event.target as HTMLElement | null)
      ?.closest?.(".pagebox")
      ?.querySelector("canvas.page");
    if (!(canvas instanceof HTMLCanvasElement)) return null;
    const page = Number(canvas.dataset.page);
    const width = Number(canvas.dataset.width);
    const height = Number(canvas.dataset.height);
    if (!page || !width || !height) return null;
    const box = canvas.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return null;
    return {
      page,
      width,
      height,
      x: ((event.clientX - box.left) / box.width) * width,
      y: ((event.clientY - box.top) / box.height) * height,
    };
  }

  /** The page's middle across, for a point in the outer part of the page. */
  function marginOf(point: { x: number; width: number }): number | null {
    const across = point.x / point.width;
    return across < 0.15 || across > 0.8 ? point.width / 2 : null;
  }

  async function onpagedblclick(event: MouseEvent) {
    clearTimeout(clickTimer);
    if (!onwordpoint) return;
    const point = pointOf(event);
    if (!point) return;
    let word: PdfWord | null = layerWordAt(point.page, event);
    const margin = marginOf(point);
    try {
      word ??= wordAt(await runsOn(point.page, point.height), point.x, point.y);
    } catch {
      // No text layer to read: the line is still worth going to.
    }
    onwordpoint(point.page, point.x, point.y, word, margin);
  }

  /** The marks left by the last `reveal`, taken away when the next one comes or on a click. */
  let marks: HTMLDivElement[] = [];

  function clearMarks() {
    for (const mark of marks) mark.remove();
    marks = [];
  }

  /**
   * The boxes, in PDF points, a source selection covers on a page: line by
   * line through the text layer, so the mark is the whole selection and
   * not only its first word. Empty when the words cannot be found there.
   */
  async function boxesOf(page: number, height: number, canvas: HTMLCanvasElement, text: string): Promise<Box[]> {
    const layer = layers.get(page);
    const words = sourceWords(text);
    if (!layer || words.length === 0) return [];
    await layer.done.catch(() => {});
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) return [];
    const scale = Number(canvas.dataset.width) / rect.width;
    const tops = layer.textDivs.map((div) =>
      div.isConnected ? (div.getBoundingClientRect().top - rect.top) * scale : -1e6,
    );
    // The nearest line SyncTeX gave, and the page height for the rest.
    const spot = nearSpot ?? { x: 0, y: height / 2, width: 0, height: 0 };
    const span = spanOnPage(layer.textContentItemsStr, tops, words, spot);
    if (!span) return [];
    const boxes: Box[] = [];
    for (let item = span.startItem; item <= span.endItem; item += 1) {
      const node = layer.textDivs[item]?.firstChild;
      if (!node || !node.isConnected) continue;
      // A line number in the margin (lineno) is not part of the text.
      if (/^[\s\p{N}]*$/u.test(node.textContent ?? "")) continue;
      const length = node.textContent?.length ?? 0;
      const range = document.createRange();
      range.setStart(node, item === span.startItem ? Math.min(span.startOffset, length) : 0);
      range.setEnd(node, item === span.endItem ? Math.min(span.endOffset, length) : length);
      for (const r of range.getClientRects()) {
        if (r.width < 1) continue;
        boxes.push({
          x: (r.left - rect.left) * scale,
          y: (r.top - rect.top) * scale,
          width: r.width * scale,
          height: r.height * scale,
        });
      }
    }
    return boxes;
  }

  /** SyncTeX's line for the reveal under way, which `boxesOf` measures nearness from. */
  let nearSpot: Box | null = null;

  /**
   * Scroll to a place in the PDF and mark it: the selected text itself when
   * it can be found on that page, its line otherwise. Forward search's other
   * half. The mark stays until the next click in the PDF.
   */
  export async function reveal(spot: Box & { page: number }, text: string | null = null) {
    const canvas = container?.querySelector<HTMLCanvasElement>(
      `.pagebox[data-page="${spot.page}"] canvas.page`,
    );
    if (!canvas) return;
    const width = Number(canvas.dataset.width);
    const height = Number(canvas.dataset.height);
    let targets: Box[] = [spot];
    if (text) {
      try {
        nearSpot = spot;
        const boxes = await boxesOf(spot.page, height, canvas, text);
        if (boxes.length > 0) targets = boxes;
        else {
          const first = sourceWords(text)[0];
          const one = first ? findOnPage(await runsOn(spot.page, height), first, spot) : null;
          if (one) targets = [one];
        }
      } catch {
        // Keep the line.
      } finally {
        nearSpot = null;
      }
    }
    const scale = canvas.clientWidth / width;
    clearMarks();
    for (const target of targets) {
      const mark = document.createElement("div");
      mark.className = "spot";
      mark.style.insetInlineStart = `${target.x * scale - 1}px`;
      mark.style.insetBlockStart = `${target.y * scale - 1}px`;
      mark.style.inlineSize = `${Math.max(target.width, 4) * scale + 2}px`;
      mark.style.blockSize = `${Math.max(target.height, 6) * scale + 2}px`;
      canvas.parentElement?.append(mark);
      marks.push(mark);
    }
    const top =
      scroller.scrollTop +
      canvas.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      targets[0]!.y * scale -
      scroller.clientHeight / 3;
    scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  let renderError = $state<string | null>(null);

  /**
   * Turn a click on a page into a point on that page.
   *
   * The canvas is drawn at a device scale and then laid out at whatever width
   * the pane gives it, so neither the bitmap's size nor the scale it was drawn
   * at is what the pointer landed on. The element's rendered box is, which is
   * why the ratio is taken from `getBoundingClientRect` and multiplied by the
   * page's size in points.
   */
  function onpageclick(event: MouseEvent) {
    if (!onclickpoint || dragged) return;
    clearTimeout(clickTimer);
    // The clicks of a double-click are not single clicks: going to the line
    // for them would land after, and undo, the double-click's jump to the word.
    if (event.detail > 1) return;
    const point = pointOf(event);
    if (!point) return;
    const margin = marginOf(point);
    clickTimer = setTimeout(
      () => onclickpoint?.(point.page, point.x, point.y, margin),
      280,
    );
  }

  /** A single click waits this long to be sure it is not the start of a double one. */
  let clickTimer: ReturnType<typeof setTimeout> | undefined;

  /** Where a press started, to tell a selection from a click. */
  let pressed: { x: number; y: number } | null = null;
  let dragged = false;
  /** The selection waiting for a purpose, and where its bar sits. */
  let picked = $state<{ pick: PdfPick; left: number; top: number } | null>(null);

  function onpagedown(event: MouseEvent) {
    clearMarks();
    pressed = { x: event.clientX, y: event.clientY };
    dragged = false;
  }

  /** A point on the page box a DOM node is in, from a client position. */
  function pagePointAt(node: Node | null, clientX: number, clientY: number) {
    const element = node instanceof Element ? node : node?.parentElement;
    const box = element?.closest(".pagebox");
    const canvas = box?.querySelector("canvas.page");
    if (!(canvas instanceof HTMLCanvasElement)) return null;
    const page = Number(canvas.dataset.page);
    const width = Number(canvas.dataset.width);
    const height = Number(canvas.dataset.height);
    const rect = canvas.getBoundingClientRect();
    if (!page || rect.width === 0) return null;
    return {
      page,
      x: ((clientX - rect.left) / rect.width) * width,
      y: ((clientY - rect.top) / rect.height) * height,
    };
  }

  function onpageup(event: MouseEvent) {
    dragged =
      pressed !== null && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 4;
    pressed = null;
    if (!dragged || !onpick) return;
    // After the browser has settled the selection.
    setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
      const range = selection.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) return;
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length === 0) return;
      const first = rects[0]!;
      const last = rects[rects.length - 1]!;
      const start = pagePointAt(range.startContainer, first.left + 1, first.top + first.height / 2);
      const end = pagePointAt(range.endContainer, last.right - 1, last.top + last.height / 2);
      const words = wordList(selection.toString());
      if (!start || !end || words.length === 0) return;
      const frame = container.getBoundingClientRect();
      picked = {
        pick: { start, end, words },
        left: Math.max(0, last.right - frame.left - 120),
        top: last.bottom - frame.top + container.offsetTop + 6,
      };
    }, 0);
  }

  function choose(purpose: "agent" | "comment") {
    const chosen = picked;
    picked = null;
    window.getSelection()?.removeAllRanges();
    if (chosen) onpick?.(chosen.pick, purpose);
  }

  /** pdf.js sizes its text layer by the scale the page is shown at. */
  function fitTextLayers() {
    for (const box of container?.querySelectorAll<HTMLElement>(".pagebox") ?? []) {
      const canvas = box.querySelector("canvas.page") as HTMLCanvasElement | null;
      const width = Number(canvas?.dataset.width);
      if (!canvas || !width || canvas.clientWidth === 0) continue;
      box.style.setProperty("--total-scale-factor", String(canvas.clientWidth / width));
    }
  }

  /**
   * How large the pages are shown, in percent of fitting the pane's width.
   *
   * The pane's own, like the editor's: Ctrl and the wheel over a PDF is a
   * request to look closer at the page, and letting it fall through to the
   * browser enlarges the ribbon and the source with it.
   */
  let zoom = $state(100);
  let hovered = false;

  /** Give every page its width for the current zoom. */
  function sizePages() {
    const room = scroller?.clientWidth ?? 0;
    for (const box of container?.querySelectorAll<HTMLElement>(".pagebox") ?? []) {
      const canvas = box.querySelector("canvas.page") as HTMLCanvasElement | null;
      if (!canvas) continue;
      // The width the page was first drawn at. The bitmap may since have been
      // redrawn larger for a zoom, so its own width no longer says.
      const base = Number(canvas.dataset.base) || canvas.width;
      if (zoom === 100 || room === 0) {
        // As wide as first drawn, never wider than the pane.
        canvas.style.inlineSize = `${base}px`;
        canvas.style.maxInlineSize = "";
        box.style.maxInlineSize = "";
        continue;
      }
      const fitted = Math.min(base, room);
      canvas.style.inlineSize = `${Math.round((fitted * zoom) / 100)}px`;
      canvas.style.maxInlineSize = "none";
      box.style.maxInlineSize = "none";
    }
    fitTextLayers();
    clearTimeout(sharpenTimer);
    sharpenTimer = setTimeout(() => void sharpen(), 200);
  }

  let sharpenTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Redraw the pages in view at the size they are now shown.
   *
   * A page is drawn once, a little larger than it is first shown. Enlarged
   * past that it is a stretched bitmap, and the reason to zoom in on a page is
   * to read it. Only the pages in view, and only once the zooming has paused:
   * forty pages at four times the pixels is memory nobody asked for.
   */
  async function sharpen() {
    const doc = shown as unknown as {
      getPage(n: number): Promise<{
        getViewport(o: { scale: number }): { width: number; height: number };
        render(o: object): { promise: Promise<void> };
      }>;
    } | null;
    if (!doc || !scroller) return;
    const view = scroller.getBoundingClientRect();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    for (const box of container?.querySelectorAll<HTMLElement>(".pagebox") ?? []) {
      const bounds = box.getBoundingClientRect();
      if (bounds.bottom < view.top - view.height || bounds.top > view.bottom + view.height) continue;
      const canvas = box.querySelector("canvas.page") as HTMLCanvasElement | null;
      const points = Number(canvas?.dataset.width);
      if (!canvas || !points) continue;
      const want = Math.min(5, (canvas.clientWidth * ratio) / points);
      const have = canvas.width / points;
      if (want <= have * 1.1) continue;
      const page = await doc.getPage(Number(box.dataset.page));
      const viewport = page.getViewport({ scale: want });
      // Drawn aside and swapped in, so the page never shows half-painted.
      const fresh = document.createElement("canvas");
      fresh.width = viewport.width;
      fresh.height = viewport.height;
      const ctx = fresh.getContext("2d");
      if (!ctx) continue;
      await page.render({ canvas: fresh, canvasContext: ctx, viewport }).promise;
      if (shown !== (doc as unknown)) return;
      canvas.width = fresh.width;
      canvas.height = fresh.height;
      canvas.getContext("2d")?.drawImage(fresh, 0, 0);
    }
  }

  /** Zoom, keeping what is under the pointer where it is. */
  function zoomTo(next: number, at?: { x: number; y: number }) {
    const clamped = Math.min(400, Math.max(25, Math.round(next)));
    if (clamped === zoom || !scroller) return;
    const ratio = clamped / zoom;
    const x = at?.x ?? scroller.clientWidth / 2;
    const y = at?.y ?? scroller.clientHeight / 2;
    const left = scroller.scrollLeft + x;
    const top = scroller.scrollTop + y;
    zoom = clamped;
    // A mark is placed in pixels of the size it was made at.
    clearMarks();
    picked = null;
    sizePages();
    scroller.scrollLeft = left * ratio - x;
    scroller.scrollTop = top * ratio - y;
  }

  $effect(() => {
    if (!scroller) return;
    const pane = scroller;
    // By hand and not passive: the browser's own zoom is the default action,
    // and only a listener that may cancel can stop it.
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const bounds = pane.getBoundingClientRect();
      zoomTo(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1), {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });
    };
    // Scrolled to pages that were out of view when the zoom settled.
    const scrolled = () => {
      if (zoom <= 100) return;
      clearTimeout(sharpenTimer);
      sharpenTimer = setTimeout(() => void sharpen(), 200);
    };
    pane.addEventListener("scroll", scrolled, { passive: true });
    const enter = () => (hovered = true);
    const leave = () => (hovered = false);
    // Ctrl+0 is the browser's "actual size"; over the PDF it is the PDF's.
    const key = (event: KeyboardEvent) => {
      if (!hovered || !(event.ctrlKey || event.metaKey) || event.key !== "0") return;
      event.preventDefault();
      zoomTo(100);
    };
    pane.addEventListener("wheel", wheel, { passive: false });
    pane.addEventListener("mouseenter", enter);
    pane.addEventListener("mouseleave", leave);
    window.addEventListener("keydown", key, true);
    return () => {
      pane.removeEventListener("wheel", wheel);
      pane.removeEventListener("scroll", scrolled);
      pane.removeEventListener("mouseenter", enter);
      pane.removeEventListener("mouseleave", leave);
      window.removeEventListener("keydown", key, true);
    };
  });

  $effect(() => {
    if (!container || !scroller) return;
    const observer = new ResizeObserver(() => sizePages());
    observer.observe(container);
    observer.observe(scroller);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (!container) return;
    const bytes = data;
    if (!bytes) {
      container.replaceChildren();
      return;
    }

    let cancelled = false;
    renderError = null;

    (async () => {
      try {
        const lib = await loadPdfjs();
        if (cancelled) return;
        // pdf.js takes ownership of the buffer it is handed, so a copy is passed
        // rather than the caller's array.
        const doc = await lib.getDocument({ data: bytes.slice() }).promise;
        if (cancelled) return;
        shown = doc as unknown as typeof shown;
        texts.clear();
        layers.clear();
        marks = [];

        const rendered: HTMLDivElement[] = [];
        const scale = Math.min(2, window.devicePixelRatio || 1) * 1.25;

        for (let n = 1; n <= doc.numPages; n += 1) {
          const page = await doc.getPage(n);
          if (cancelled) return;
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.className = "page";
          // The page's own size, which is what a click has to be expressed in.
          // Taken from the unscaled viewport rather than divided out of the
          // scaled one, so a change to how the page is drawn cannot silently
          // move where a click lands.
          const unscaled = page.getViewport({ scale: 1 });
          canvas.dataset.page = String(n);
          canvas.dataset.base = String(viewport.width);
          canvas.dataset.width = String(unscaled.width);
          canvas.dataset.height = String(unscaled.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          // pdf.js wants the canvas itself from 5.x onward, not only its 2D
          // context. On 4.x passing `canvas` was rejected as an unknown
          // property, so this argument flips with the major version.
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          if (cancelled) return;
          // The page in a box with its text over it, invisible but
          // selectable, so a passage can be marked as in any PDF reader.
          const box = document.createElement("div");
          box.className = "pagebox";
          box.dataset.page = String(n);
          const layer = document.createElement("div");
          layer.className = "textLayer";
          box.append(canvas, layer);
          rendered.push(box);
          try {
            const content = await page.getTextContent();
            texts.set(n, runsOf(content.items as PdfTextItem[], unscaled.height));
            const textLayer = new lib.TextLayer({
              textContentSource: content,
              container: layer,
              viewport: unscaled,
            });
            const done = textLayer.render();
            done.catch(() => {});
            layers.set(n, {
              done,
              get textDivs() {
                return textLayer.textDivs as HTMLElement[];
              },
              get textContentItemsStr() {
                return textLayer.textContentItemsStr as string[];
              },
            });
          } catch {
            // A page without text is still a page.
          }
        }

        container.replaceChildren(...rendered);
        requestAnimationFrame(sizePages);
        onpages?.(doc.numPages);
      } catch (error) {
        if (!cancelled) renderError = String(error);
      }
    })();

    return () => {
      cancelled = true;
    };
  });
</script>

<div class="pdf" bind:this={scroller}>
  <!--
    Named when it is not the compile's own output.

    The same pane showing last term's version of a document and showing this
    morning's compile of it look identical, and only one of them is what the
    author is about to submit — so the one that is not says which it is.
  -->
  {#if name}
    <p class="opened">{t("pdf-showing", { file: name })}</p>
  {/if}
  {#if stale && !name}
    <p class="opened">{t("pdf-stale")}</p>
  {/if}
  {#if renderError}
    <p class="notice error">{renderError}</p>
  {:else if !data}
    <p class="notice">
      {#if compiling}{t(fetching ? "compile-running-note" : "compile-running")}{:else}{t("pdf-empty")}{/if}
    </p>
  {/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="pages"
    bind:this={container}
    onclick={onpageclick}
    ondblclick={onpagedblclick}
    onmousedown={onpagedown}
    onmouseup={onpageup}
  ></div>
  {#if zoom !== 100}
    <button type="button" class="zoom" title={t("pdf-zoom-reset")} onclick={() => zoomTo(100)}>
      {zoom}%
    </button>
  {/if}
  {#if picked}
    <div
      class="pickbar"
      style:inset-inline-start="{picked.left}px"
      style:inset-block-start="{picked.top}px"
    >
      <button type="button" class="primary" onclick={() => choose("agent")}>
        ✦ {t("format-note-for-agent")}
      </button>
      <button type="button" onclick={() => choose("comment")}>{t("review-add-comment")}</button>
      <button type="button" aria-label={t("pdf-pick-cancel")} onclick={() => (picked = null)}>✕</button>
    </div>
  {/if}
</div>

<style>
  .pdf {
    block-size: 100%;
    overflow: auto;
    background: var(--yaz-pdf-bg);
    padding-block: var(--yaz-space-4);
  }

  .pages {
    position: relative;
    display: flex;
    flex-direction: column;
    /* `safe`: a page zoomed wider than the pane starts at its left edge, so
       all of it can be scrolled to. */
    align-items: safe center;
    gap: var(--yaz-space-4);
  }

  /* The pages answer a click by moving the cursor in the source, so they read
     as something to point at. */
  .pdf :global(.page) {
    display: block;
    cursor: pointer;
    max-inline-size: 100%;
    block-size: auto;
    box-shadow: 0 2px 12px var(--yaz-pdf-page-shadow);
    background: var(--yaz-bg-primary);
  }

  .pdf {
    position: relative;
  }

  .pages :global(.pagebox) {
    position: relative;
    max-inline-size: 100%;
    line-height: 0;
  }

  .pages :global(.textLayer) {
    position: absolute;
    inset: 0;
    overflow: clip;
    line-height: 1;
    text-size-adjust: none;
    forced-color-adjust: none;
    transform-origin: 0 0;
    z-index: 1;
    --min-font-size: 1;
    --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
    --min-font-size-inv: calc(1 / var(--min-font-size));
    --scale-round-x: 1px;
    --scale-round-y: 1px;
  }

  .pages :global(.textLayer :is(span, br)) {
    color: transparent;
    position: absolute;
    white-space: pre;
    cursor: text;
    transform-origin: 0% 0%;
    user-select: text;
  }

  .pages :global(.textLayer > :not(.markedContent)),
  .pages :global(.textLayer .markedContent span:not(.markedContent)) {
    z-index: 1;
    --font-height: 0;
    font-size: calc(var(--text-scale-factor) * var(--font-height));
    --scale-x: 1;
    --rotate: 0deg;
    transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
  }

  .pages :global(.textLayer .markedContent) {
    display: contents;
  }

  .pages :global(.textLayer ::selection) {
    background: color-mix(in srgb, var(--yaz-accent) 30%, transparent);
  }

  .pages :global(.textLayer .endOfContent) {
    display: block;
    position: absolute;
    inset: 100% 0 0;
    z-index: 0;
    cursor: default;
    user-select: none;
  }

  .zoom {
    position: sticky;
    inset-block-end: var(--yaz-space-2);
    inset-inline-start: calc(100% - 4.5rem);
    z-index: 3;
    padding-block: 2px;
    padding-inline: var(--yaz-space-2);
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-secondary);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    cursor: pointer;
  }

  .pickbar {
    position: absolute;
    z-index: 6;
    display: flex;
    gap: var(--yaz-space-1);
    padding: var(--yaz-space-1);
    background: var(--yaz-bg-secondary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-md, 6px);
    box-shadow: 0 4px 16px var(--yaz-pdf-page-shadow);
    font-family: var(--yaz-font-ui);
    font-size: var(--yaz-font-size-sm);
  }

  .pickbar button {
    font: inherit;
    cursor: pointer;
    background: none;
    border: 1px solid transparent;
    border-radius: var(--yaz-radius-sm);
    padding: 2px var(--yaz-space-2);
    color: var(--yaz-text-primary);
  }

  .pickbar button:hover {
    background: var(--yaz-bg-hover);
  }

  .pickbar .primary {
    color: var(--yaz-accent);
    font-weight: 600;
  }

  /* Where a forward search landed: drawn over the page, then faded. */
  .pages :global(.spot) {
    position: absolute;
    border: 2px solid var(--yaz-accent);
    border-radius: 3px;
    background: color-mix(in srgb, var(--yaz-accent) 22%, transparent);
    pointer-events: none;
    transition: opacity 1.5s;
  }

  .pages :global(.spot.fading) {
    opacity: 0;
  }

  .opened {
    margin: 0 0 var(--yaz-space-3);
    padding: var(--yaz-space-2) var(--yaz-space-4);
    background: var(--yaz-bg-secondary);
    border-block-end: 1px solid var(--yaz-border);
    color: var(--yaz-text-secondary);
    font-family: var(--yaz-font-ui);
    font-size: var(--yaz-font-size-sm);
    text-align: center;
  }

  .notice {
    color: var(--yaz-text-muted);
    text-align: center;
    font-family: var(--yaz-font-ui);
    padding: var(--yaz-space-6);
    margin: 0;
  }

  .notice.error {
    color: var(--yaz-error);
    font-family: var(--yaz-font-mono);
    text-align: start;
    white-space: pre-wrap;
  }
</style>
