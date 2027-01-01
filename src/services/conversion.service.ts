import { searchConfig } from "../config/search.config.ts";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { DocumentFormat } from "../models/document.model.ts";
import type { UploadedFile } from "../storage/upload.store.ts";
import { AppError } from "../utils/app-error.ts";
import { log, logError, toMiB } from "../utils/logger.ts";

export interface ConvertedEntry {
  body: string;
  locator: string;
  heading?: string;
}

function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/\0/g, "").trim();
}

function splitText(text: string): ConvertedEntry[] {
  const result: ConvertedEntry[] = [];
  let remaining = text;
  while (remaining.length > 0) {
    let end = Math.min(searchConfig.maxEntryChars, remaining.length);
    if (end < remaining.length) {
      const paragraph = remaining.lastIndexOf("\n\n", end);
      const whitespace = remaining.lastIndexOf(" ", end);
      const boundary = paragraph > end / 2 ? paragraph : whitespace;
      if (boundary > end / 2) end = boundary;
    }
    const body = remaining.slice(0, end).trim();
    if (body) result.push({ body, locator: `Section ${result.length + 1}` });
    remaining = remaining.slice(end).trimStart();
  }
  return result;
}

async function convertPdf(filePath: string): Promise<ConvertedEntry[]> {
  let pdfjs: typeof import("pdfjs-dist/legacy/build/pdf.mjs");
  try {
    pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  } catch (error) {
    logError("PDF", "Could not load PDF.js", error);
    throw new AppError(
      503,
      "PDF.js is unavailable. Install project dependencies first.",
    );
  }

  const task = pdfjs.getDocument({
    url: pathToFileURL(filePath).href,
    disableStream: true,
    disableAutoFetch: true,
    rangeChunkSize: 256 * 1024,
    isEvalSupported: false,
    useSystemFonts: true,
    disableFontFace: true,
  });

  try {
    log("PDF", "Opening local file (range reads)");
    const pdf = await task.promise;
    const entries: ConvertedEntry[] = [];
    let totalChars = 0;
    let emptyPages = 0;
    const started = Date.now();
    log("PDF", "Opened", { pages: pdf.numPages });

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const pageStarted = Date.now();
      log("PDF", "Reading page", {
        page: pageNumber,
        totalPages: pdf.numPages,
      });
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const body = normalizeText(
        content.items
          .map((item) => {
            if (!("str" in item)) return "";
            return item.str + (item.hasEOL ? "\n" : " ");
          })
          .join(""),
      );
      totalChars += body.length;
      if (totalChars > searchConfig.maxDocumentChars)
        throw new AppError(413, "Extracted text exceeds the document limit");
      if (body) entries.push({ body, locator: `Page ${pageNumber}` });
      else emptyPages += 1;
      page.cleanup();
      log("PDF", "Page completed", {
        page: pageNumber,
        totalPages: pdf.numPages,
        pageChars: body.length,
        textPages: entries.length,
        emptyPages,
        totalChars,
        pageMs: Date.now() - pageStarted,
        rssMiB: toMiB(process.memoryUsage().rss),
      });
    }
    log("PDF", "Extraction completed", {
      pages: pdf.numPages,
      textPages: entries.length,
      emptyPages,
      chars: totalChars,
      durationMs: Date.now() - started,
    });
    return entries;
  } catch (error) {
    logError("PDF", "Extraction failed", error);
    if (error instanceof AppError) throw error;
    throw new AppError(
      422,
      "Could not extract text from PDF. Check its format and password protection.",
    );
  } finally {
    await task.destroy();
  }
}

export async function convertDocument(
  file: UploadedFile,
  format: DocumentFormat,
): Promise<ConvertedEntry[]> {
  if (file.size === 0) throw new AppError(400, "Empty document");
  if (
    file.size >
    (format === "pdf"
      ? searchConfig.maxUploadBytes
      : searchConfig.maxTextUploadBytes)
  )
    throw new AppError(413, "File exceeds the upload limit");

  let entries: ConvertedEntry[];
  if (format === "pdf") {
    entries = await convertPdf(file.filePath);
  } else {
    let text: string;
    try {
      text = normalizeText(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await readFile(file.filePath),
        ),
      );
    } catch {
      throw new AppError(422, "Text files must use UTF-8 encoding");
    }
    if (text.length > searchConfig.maxDocumentChars)
      throw new AppError(413, "Extracted text exceeds the document limit");
    entries = splitText(text);
  }

  if (entries.length === 0) {
    throw new AppError(
      422,
      "No text found. Image-only scans require OCR, which is not included in this MVP.",
    );
  }
  return entries;
}
