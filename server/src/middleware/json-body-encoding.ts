import { isUtf8 } from "node:buffer";
import type { Request, RequestHandler } from "express";

const REPLACEMENT_CHARACTER = "\uFFFD";

function declaresOtherCharset(contentType: string | undefined) {
  const charset = /;\s*charset\s*=\s*"?([^\s;"]+)/i.exec(contentType ?? "")?.[1];
  return charset !== undefined && charset.toLowerCase() !== "utf-8";
}

/**
 * Recover JSON text that a Windows client sent in the ANSI code page.
 *
 * Git Bash converts the arguments of native programs, so
 * `curl -d '{"title":"público"}'` sends `ú` as the single byte 0xFA. Windows
 * PowerShell 5.1 does the same for string bodies. JSON is UTF-8, so the parser
 * replaces each such byte with U+FFFD and the character is lost on save.
 *
 * Returns null when the bytes must keep the parser's result. A body that also
 * holds intact multibyte characters is damaged UTF-8 (for example a string cut
 * in the middle of a character); a new decode would garble its intact text.
 */
export function decodeWindowsAnsiJson(bytes: Buffer): string | null {
  if (isUtf8(bytes)) return null;
  for (const character of bytes.toString("utf8")) {
    if (character > "\u007F" && character !== REPLACEMENT_CHARACTER) return null;
  }
  return new TextDecoder("windows-1252").decode(bytes);
}

/**
 * Run `parser`, then repair the parsed body from the captured request bytes.
 * `rawBody` keeps the original bytes because webhook signatures cover them.
 */
export function withWindowsAnsiJsonRecovery(parser: RequestHandler): RequestHandler {
  return (req, res, next) => parser(req, res, (error?: unknown) => {
    if (error) return next(error);
    const { rawBody } = req as Request & { rawBody?: unknown };
    if (Buffer.isBuffer(rawBody) && !declaresOtherCharset(req.headers["content-type"])) {
      const text = decodeWindowsAnsiJson(rawBody);
      if (text !== null) req.body = JSON.parse(text);
    }
    next();
  });
}
