import { describe, it, expect } from "vitest";
import { validateFalInputSchema } from "./falClient";

describe("validateFalInputSchema", () => {
  it("rejects nano-banana edit when image_url is used", () => {
    expect(() =>
      validateFalInputSchema("fal-ai/nano-banana-pro/edit", {
        prompt: "x",
        image_url: "https://example.com/a.png",
      })
    ).toThrowError(/image_urls:string\[\] required/i);
  });

  it("accepts nano-banana edit with image_urls[]", () => {
    expect(() =>
      validateFalInputSchema("fal-ai/nano-banana-pro/edit", {
        prompt: "x",
        image_urls: ["https://example.com/a.png"],
      })
    ).not.toThrow();
  });

  it("rejects flux fill when mask_url is missing", () => {
    expect(() =>
      validateFalInputSchema("fal-ai/flux-pro/v1/fill", {
        prompt: "fill",
        image_url: "https://example.com/a.png",
      })
    ).toThrowError(/mask_url:string required/i);
  });

  it("rejects birefnet without image_url", () => {
    expect(() =>
      validateFalInputSchema("fal-ai/birefnet/v2", {})
    ).toThrowError(/image_url:string required/i);
  });

  it("rejects flux-2-pro edit when image_url is used", () => {
    expect(() =>
      validateFalInputSchema("fal-ai/flux-2-pro/edit", {
        prompt: "x",
        image_url: "https://example.com/a.png",
      })
    ).toThrowError(/image_urls:string\[\] required/i);
  });

  it("accepts flux-2-pro edit with image_urls[]", () => {
    expect(() =>
      validateFalInputSchema("fal-ai/flux-2-pro/edit", {
        prompt: "x",
        image_urls: ["https://example.com/a.png"],
      })
    ).not.toThrow();
  });
});
