import { PDFDocument, StandardFonts, rgb, PDFPage } from "pdf-lib";

interface TemplateSection {
  heading?: string;
  body?: string;
  fields?: { label: string; key: string }[];
}

interface TemplateContent {
  title: string;
  subtitle?: string;
  sections: TemplateSection[];
}

function replacePlaceholders(text: string, ctx: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => ctx[key] ?? `{{${key}}}`);
}

function wrapText(text: string, maxWidth: number, font: Awaited<ReturnType<PDFDocument["embedFont"]>>, size: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generatePdf(
  templateContent: string,
  ctx: Record<string, string>,
): Promise<Uint8Array> {
  const tpl: TemplateContent = JSON.parse(templateContent);

  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);

  const W = 595, H = 842; // A4 pts
  const margin = 60;
  const contentW = W - margin * 2;

  let page = doc.addPage([W, H]);
  let y = H - margin;

  function ensureSpace(needed: number) {
    if (y - needed < margin) {
      page = doc.addPage([W, H]);
      y = H - margin;
    }
  }

  function drawText(text: string, opts: { font: typeof fontReg; size: number; color?: ReturnType<typeof rgb>; indent?: number }) {
    const { font, size, color = rgb(0, 0, 0), indent = 0 } = opts;
    const lines = wrapText(text, contentW - indent, font, size);
    for (const line of lines) {
      ensureSpace(size + 4);
      page.drawText(line, { x: margin + indent, y, size, font, color });
      y -= size + 4;
    }
  }

  // Header rule
  page.drawLine({ start: { x: margin, y: H - 45 }, end: { x: W - margin, y: H - 45 }, thickness: 1, color: rgb(0.1, 0.1, 0.4) });

  // Logo text (institution name)
  page.drawText("Universidad María Auxiliadora · Portal de Convalidaciones", { x: margin, y: H - 38, size: 8, font: fontReg, color: rgb(0.3, 0.3, 0.5) });

  y = H - margin - 10;

  // Title
  drawText(replacePlaceholders(tpl.title, ctx), { font: fontBold, size: 16, color: rgb(0.05, 0.05, 0.3) });
  if (tpl.subtitle) {
    y -= 4;
    drawText(replacePlaceholders(tpl.subtitle, ctx), { font: fontReg, size: 11, color: rgb(0.3, 0.3, 0.3) });
  }
  y -= 12;

  // Sections
  for (const section of tpl.sections) {
    ensureSpace(30);
    if (section.heading) {
      y -= 8;
      drawText(replacePlaceholders(section.heading, ctx), { font: fontBold, size: 11, color: rgb(0.1, 0.1, 0.4) });
      // underline
      page.drawLine({ start: { x: margin, y: y + 2 }, end: { x: W - margin, y: y + 2 }, thickness: 0.5, color: rgb(0.7, 0.7, 0.9) });
      y -= 6;
    }
    if (section.fields) {
      for (const f of section.fields) {
        const val = ctx[f.key] ?? "—";
        const label = `${f.label}:`;
        ensureSpace(16);
        page.drawText(label, { x: margin, y, size: 9, font: fontBold, color: rgb(0.2, 0.2, 0.2) });
        const labelW = fontBold.widthOfTextAtSize(label, 9) + 6;
        const lines = wrapText(val, contentW - labelW, fontReg, 9);
        page.drawText(lines[0] ?? "", { x: margin + labelW, y, size: 9, font: fontReg });
        y -= 14;
        for (const extra of lines.slice(1)) {
          ensureSpace(14);
          page.drawText(extra, { x: margin + labelW, y, size: 9, font: fontReg });
          y -= 14;
        }
      }
      y -= 4;
    }
    if (section.body) {
      const text = replacePlaceholders(section.body, ctx).replace(/\n/g, " ");
      drawText(text, { font: fontReg, size: 10, indent: 0 });
      y -= 6;
    }
  }

  // Footer
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    p.drawLine({ start: { x: margin, y: margin - 10 }, end: { x: W - margin, y: margin - 10 }, thickness: 0.5, color: rgb(0.7, 0.7, 0.7) });
    p.drawText(`Página ${i + 1} de ${pages.length}  ·  Generado: ${ctx.date}`, { x: margin, y: margin - 22, size: 7, font: fontReg, color: rgb(0.5, 0.5, 0.5) });
    p.drawText(ctx.trackingCode ?? "", { x: W - margin - 120, y: margin - 22, size: 7, font: fontReg, color: rgb(0.5, 0.5, 0.5) });
  }

  return doc.save();
}
