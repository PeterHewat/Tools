import { getState, setState, mutateDocument, selectOnly } from "./state.js";
import { pushUndo } from "./undo.js";
import { createImage } from "./model.js";
import { escapeAttr, escapeXml } from "./utils.js";
import { type EditorState, type ReferenceImage } from "./types.js";
import { setSectionOpen } from "./layout.js";
import {
  cachedList,
  accHeaderHtml,
  wireAccRow,
  setField,
  reorder,
  towardFront,
} from "./accordion.js";
import { byId, pickFiles, showProblems } from "@tools/ui";

const imageListEl = byId("image-list");

/* ---------- Reference images list ---------- */

function imageListKeyOf(state: EditorState): string {
  const meta = state.images.map((i) => `${i.id}:${i.fileName || i.name}:${i.visible}`).join(",");
  return `${meta}|${state.ui.expandedImageId}`;
}

function imageBodyHtml(img: ReferenceImage): string {
  return `<div class="acc-body">
      <label class="field-row"><span>X</span><input type="number" data-field="x" step="1" value="${img.x}" /></label>
      <label class="field-row"><span>Y</span><input type="number" data-field="y" step="1" value="${img.y}" /></label>
      <label class="field-row"><span>Scale</span><input type="number" data-field="scale" min="0.01" step="0.01" value="${img.scaleX}" /></label>
      <label class="field-row"><span>Rotation°</span><input type="number" data-field="rotation" step="1" value="${img.rotation}" /></label>
      <label class="field-row"><span>Opacity</span><input type="number" data-field="opacity" min="0" max="1" step="0.05" value="${img.opacity}" /></label>
    </div>`;
}

function buildImageList(state: EditorState): void {
  imageListEl.innerHTML = "";
  const count = state.images.length;
  // Back to front, like Primitives: the image drawn on top heads the list.
  [...state.images].reverse().forEach((img, row) => {
    const index = count - 1 - row;
    const visible = img.visible;
    const li = document.createElement("li");
    li.className = `acc-item${state.ui.expandedImageId === img.id ? " expanded" : ""}${visible ? "" : " acc-item--hidden"}`;
    li.dataset.imageId = img.id;
    li.innerHTML =
      accHeaderHtml({
        eye: { visible, title: visible ? "Hide overlay" : "Show overlay" },
        // A reference image is the file it came from, so the row says which file and lets you
        // swap it. There is nothing to rename: a name of its own would only be a second,
        // less true label for the same thing.
        titleHtml: `<button type="button" class="file-chip acc-title-file" data-action="replace-file" title="${escapeAttr(img.fileName || img.name)} — click to trace a different file">${escapeXml(img.fileName || img.name)}</button>`,
        index: row,
        count,
        canUp: index < count - 1,
        canDown: index > 0,
      }) + imageBodyHtml(img);
    wireAccRow(li, {
      onExpand: () => toggleImageExpanded(img.id),
      onEye: () => toggleImageVisible(img.id),
      onDelete: () => deleteImage(img.id),
      onMove: (dir, toEnd) => reorder("images", img.id, towardFront(dir), toEnd),
    });
    li.querySelector('[data-action="replace-file"]')!.addEventListener("click", async () => {
      const [file] = await pickFiles(IMAGE_TYPES);
      if (file) await replaceImageFile(img.id, file);
    });
    imageListEl.appendChild(li);
  });
}

function updateImageListValues(state: EditorState): void {
  for (const img of state.images) {
    const li = imageListEl.querySelector<HTMLElement>(`[data-image-id="${img.id}"]`);
    if (!li) continue;
    const fileChip = li.querySelector<HTMLElement>(".file-chip");
    if (fileChip) fileChip.textContent = img.fileName || img.name;
    if (!li.classList.contains("expanded")) continue;
    setField(li, "x", img.x);
    setField(li, "y", img.y);
    setField(li, "scale", img.scaleX);
    setField(li, "rotation", img.rotation);
    setField(li, "opacity", img.opacity);
  }
}

export const imageList = cachedList(imageListKeyOf, buildImageList, updateImageListValues);

function toggleImageVisible(id: string): void {
  pushUndo();
  setState((s) => ({
    ...s,
    images: s.images.map((img) => (img.id === id ? { ...img, visible: !img.visible } : img)),
  }));
}

function toggleImageExpanded(id: string): void {
  setState((s) => ({
    ...s,
    ui: { ...s.ui, expandedImageId: s.ui.expandedImageId === id ? null : id },
    selection: selectOnly(),
  }));
}

function deleteImage(id: string): void {
  pushUndo();
  setState((s) => ({
    ...s,
    images: s.images.filter((i) => i.id !== id),
    ui: { ...s.ui, expandedImageId: s.ui.expandedImageId === id ? null : s.ui.expandedImageId },
  }));
}

imageListEl.addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  if (!(input instanceof HTMLInputElement) || !input.dataset.field) return;
  const li = input.closest<HTMLElement>("[data-image-id]");
  const imgId = li?.dataset.imageId;
  if (!imgId) return;
  const field = input.dataset.field;
  const val = input.valueAsNumber;
  const usable =
    Number.isFinite(val) &&
    (field === "scale" ? val > 0 : field !== "opacity" || (val >= 0 && val <= 1));
  if (!usable) {
    // Emptied, or out of range: back to what the image has.
    const img = getState().images.find((i) => i.id === imgId);
    if (img) input.value = String(field === "scale" ? img.scaleX : img[field as "x"]);
    return;
  }
  pushUndo();
  setState((s) => ({
    ...s,
    images: s.images.map((img) => {
      if (img.id !== imgId) return img;
      if (field === "scale") return { ...img, scaleX: val, scaleY: val };
      return { ...img, [field]: val };
    }),
  }));
});

/* ---------- Reference image files ---------- */

const IMAGE_TYPES = "image/*";

byId("btn-add-image").addEventListener("click", async () => {
  await addImageFiles(await pickFiles(IMAGE_TYPES, true));
});

/** Adds each of `files` to the document as a reference image, in order. */
export async function addImageFiles(files: readonly File[]): Promise<void> {
  const refused: string[] = [];
  for (const file of files) if (!(await addImageFile(file))) refused.push(file.name);
  if (refused.length) await unreadable(refused);
}

/** Says which files this browser cannot show (a HEIC photo, say). */
const unreadable = (names: readonly string[]) =>
  showProblems("Not added", "This browser cannot read these as images. Try PNG or JPEG.", names);

/** Puts the pixels of `file` in place of a reference image's, keeping where it sits. */
async function replaceImageFile(targetId: string, file: File): Promise<void> {
  const dataUrl = await readFileAsDataURL(file);
  const size = await loadImageDimensions(dataUrl);
  if (!size) return unreadable([file.name]);
  const { naturalWidth, naturalHeight } = size;
  pushUndo();
  setState((s) => ({
    ...s,
    images: s.images.map((img) =>
      img.id === targetId
        ? { ...img, dataUrl, fileName: file.name, naturalWidth, naturalHeight }
        : img
    ),
  }));
}

/** An image's size in pixels, or null when the browser cannot decode it. */
function loadImageDimensions(
  dataUrl: string
): Promise<{ naturalWidth?: number; naturalHeight?: number } | null> {
  return new Promise((resolve) => {
    const imageEl = new Image();
    imageEl.onload = () => {
      const { naturalWidth, naturalHeight } = imageEl;
      // An SVG may have no size of its own: it is drawn at the default one.
      resolve(naturalWidth && naturalHeight ? { naturalWidth, naturalHeight } : {});
    };
    imageEl.onerror = () => resolve(null);
    imageEl.src = dataUrl;
  });
}

/** False when the browser cannot read the file as an image; nothing is added then. */
async function addImageFile(file: File): Promise<boolean> {
  const dataUrl = await readFileAsDataURL(file);
  const size = await loadImageDimensions(dataUrl);
  if (!size) return false;
  const img = createImage(dataUrl, file.name);
  Object.assign(img, size);
  pushUndo();
  setSectionOpen("images", true);
  setState((s) => ({
    ...s,
    images: [...s.images, img],
    ui: { ...s.ui, expandedImageId: img.id },
    selection: selectOnly(),
  }));
  return true;
}

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

/** Reads the sizes a document lacks. One that has them all is not touched, nor saved again. */
export async function hydrateImageDimensions(images: ReferenceImage[]): Promise<void> {
  for (const img of images) {
    if (img.naturalWidth && img.naturalHeight) continue;
    const dims = await loadImageDimensions(img.dataUrl);
    if (dims?.naturalWidth) mutateDocument(() => Object.assign(img, dims));
  }
}
