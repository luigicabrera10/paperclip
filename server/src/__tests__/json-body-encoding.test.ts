import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { withWindowsAnsiJsonRecovery } from "../middleware/json-body-encoding.js";

function createApp() {
  const app = express();
  app.use(withWindowsAnsiJsonRecovery(express.json({
    verify: (req, _res, buf) => { (req as unknown as { rawBody: Buffer }).rawBody = buf; },
  })));
  app.post("/", (req, res) => {
    res.json({ body: req.body, raw: (req as unknown as { rawBody: Buffer }).rawBody.toString("hex") });
  });
  return app;
}

async function post(bytes: Buffer, contentType = "application/json") {
  const res = await request(createApp()).post("/").set("Content-Type", contentType)
    .serialize((value) => value as unknown as string).send(bytes);
  expect(res.status).toBe(200);
  expect(res.body.raw).toBe(bytes.toString("hex"));
  return res.body.body;
}

describe("Windows ANSI JSON bodies", () => {
  it.each(["application/json", "application/json; charset=utf-8"])("recovers accents sent as Windows-1252 with %s", async (contentType) => {
    const title = "¿Decisión del dueño? público, ñandú";
    expect(await post(Buffer.from(JSON.stringify({ title }), "latin1"), contentType)).toEqual({ title });
  });

  it("recovers the characters where Windows-1252 differs from Latin-1", async () => {
    const bytes = Buffer.concat([Buffer.from('{"t":"'), Buffer.from([0x80, 0x93, 0x94, 0x97]), Buffer.from('"}')]);
    expect(await post(bytes)).toEqual({ t: "€“”—" });
  });

  it("leaves valid UTF-8 unchanged", async () => {
    const body = { title: "público → “ñ” 🚀 日本語", mojibakeLookalike: "Ã±" };
    expect(await post(Buffer.from(JSON.stringify(body)))).toEqual(body);
  });

  it("does not garble intact UTF-8 text when one character is cut", async () => {
    const bytes = Buffer.concat([Buffer.from('{"t":"público '), Buffer.from([0xc3]), Buffer.from('"}')]);
    expect(await post(bytes)).toEqual({ t: "público \uFFFD" });
  });

  it("respects an explicit charset", async () => {
    const bytes = Buffer.from(JSON.stringify({ t: "ñ" }), "utf16le");
    expect(await post(bytes, "application/json; charset=utf-16le")).toEqual({ t: "ñ" });
  });
});
