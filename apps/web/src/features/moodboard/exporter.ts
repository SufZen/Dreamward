/* ============================================================================
 * Moodboard exporter — renders the board to PNG at multiple aspect ratios
 * using an off-screen Konva stage. Fit/letterbox mode (always safe), or
 * reflow-to-template when the board has a template applied.
 * ========================================================================= */
import Konva from 'konva';
import { EXPORT_FORMATS, getTemplate, type ExportFormatId, type MoodboardText } from '@dreamward/shared';
import { downloadZip } from 'client-zip';
import { loadImage } from './useImage';
import type { Asset, BoardItem, BoardWithItems } from './hooks';

export type ExportMode = 'fit' | 'reflow';

export function boardLayers(items: BoardItem[], texts: MoodboardText[] = []) {
  return [...items, ...texts].sort((a, b) => a.zIndex - b.zIndex);
}

export function textProps(item: MoodboardText) {
  const { x, y, width, height, rotation, fontSize, text } = item;
  const rtl = /^[^a-zA-Z\u0590-\u08ff]*[\u0590-\u08ff]/.test(text);
  const align = item.align === 'start' ? (rtl ? 'right' : 'left') : item.align;
  return { x, y, width, height, rotation, fontSize, text, align, fill: item.color ?? '#ffffff', direction: rtl ? 'rtl' : 'ltr' };
}

async function renderBoard(
  board: BoardWithItems,
  assetsById: Map<string, Asset>,
  targetW: number,
  targetH: number,
  mode: ExportMode,
): Promise<Blob> {
  const container = document.createElement('div');
  const stage = new Konva.Stage({ container, width: targetW, height: targetH });
  const layer = new Konva.Layer();
  stage.add(layer);

  // background
  const bg = (board.background as { color?: string } | null)?.color ?? '#0a0a0f';
  layer.add(new Konva.Rect({ x: 0, y: 0, width: targetW, height: targetH, fill: bg }));

  // Text has canvas coordinates. Preserve that composition instead of
  // reflowing just the images, and keep off-canvas content out of the bars.
  const items = boardLayers(board.items, board.textItems);
  const template = mode === 'reflow' && !board.textItems?.length && board.templateId ? getTemplate(board.templateId) : undefined;
  const slots = template?.layout(items.length, targetW, targetH);
  const scale = Math.min(targetW / board.canvasWidth, targetH / board.canvasHeight);
  const group = new Konva.Group(template ? {} : {
    x: (targetW - board.canvasWidth * scale) / 2, y: (targetH - board.canvasHeight * scale) / 2,
    scaleX: scale, scaleY: scale,
    clip: { x: 0, y: 0, width: board.canvasWidth, height: board.canvasHeight },
  });
  layer.add(group);
  for (const [index, item] of items.entries()) {
    if ('text' in item) {
      group.add(new Konva.Text(textProps(item)));
      continue;
    }
    const asset = assetsById.get(item.assetId);
    if (!asset) continue;
    const img = await loadImage(`/media/${asset.webPath}`);
    const crop = item.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const { x, y, width, height } = slots?.[index] ?? slots?.at(-1) ?? item;
    group.add(
      new Konva.Image({
        image: img,
        x, y, width, height,
        rotation: template ? 0 : item.rotation,
        opacity: item.opacity,
        cornerRadius: item.cornerRadius,
        crop: {
          x: crop.x * img.naturalWidth,
          y: crop.y * img.naturalHeight,
          width: crop.w * img.naturalWidth,
          height: crop.h * img.naturalHeight,
        },
      }),
    );
  }

  layer.draw();
  const dataUrl = stage.toDataURL({ mimeType: 'image/png', pixelRatio: 1 });
  stage.destroy();

  const res = await fetch(dataUrl);
  return res.blob();
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportBoard(
  board: BoardWithItems,
  assets: Asset[],
  formatId: ExportFormatId,
  mode: ExportMode = 'fit',
): Promise<void> {
  const format = EXPORT_FORMATS.find((f) => f.id === formatId)!;
  const assetsById = new Map(assets.map((a) => [a.id, a]));
  const blob = await renderBoard(board, assetsById, format.width, format.height, mode);
  const safe = board.title.replace(/[^\w֐-׿-]+/g, '_').slice(0, 40);
  download(blob, `${safe}_${format.id}_${format.width}x${format.height}.png`);
}

export async function exportAllFormats(
  board: BoardWithItems,
  assets: Asset[],
  mode: ExportMode = 'fit',
): Promise<void> {
  const assetsById = new Map(assets.map((a) => [a.id, a]));
  const safe = board.title.replace(/[^\w֐-׿-]+/g, '_').slice(0, 40);
  const files: { name: string; input: Blob }[] = [];
  for (const format of EXPORT_FORMATS) {
    const blob = await renderBoard(board, assetsById, format.width, format.height, mode);
    files.push({ name: `${safe}_${format.id}_${format.width}x${format.height}.png`, input: blob });
  }
  const zip = await downloadZip(files).blob();
  download(zip, `${safe}_all_formats.zip`);
}
