import { describe, expect, it } from "vitest";
import { parseClickTarget, TRACKING_PIXEL_GIF } from "../tracking.js";
import { rewriteTrackedLinks, stripHtml } from "../html.js";

describe("parseClickTarget", () => {
  it("accepts absolute http(s) URLs, encoded or not", () => {
    expect(parseClickTarget("https://example.com/a")).toBe("https://example.com/a");
    expect(parseClickTarget(encodeURIComponent("https://example.com/a?b=c"))).toBe(
      "https://example.com/a?b=c",
    );
  });

  it("refuses anything that is not http(s) — this feeds a redirect", () => {
    expect(parseClickTarget("javascript:alert(1)")).toBeNull();
    expect(parseClickTarget("data:text/html,<script>")).toBeNull();
    expect(parseClickTarget("file:///etc/passwd")).toBeNull();
    expect(parseClickTarget("/relative/path")).toBeNull();
    expect(parseClickTarget("")).toBeNull();
    expect(parseClickTarget(null)).toBeNull();
  });

  it("refuses a malformed percent-encoding instead of throwing", () => {
    expect(parseClickTarget("%E0%A4%A")).toBeNull();
  });
});

describe("rewriteTrackedLinks", () => {
  it("routes every absolute href through the tracker", () => {
    const html = '<a href="https://example.com/a">A</a> <a href="http://x.dev">B</a>';
    const out = rewriteTrackedLinks(html, "https://brand.com/api/t/click?delivery=1&token=2");

    expect(out).toContain(
      'href="https://brand.com/api/t/click?delivery=1&token=2&url=https%3A%2F%2Fexample.com%2Fa"',
    );
    expect(out).toContain("url=http%3A%2F%2Fx.dev");
  });

  it("leaves relative and mailto links alone", () => {
    const html = '<a href="/about">A</a><a href="mailto:a@b.co">B</a>';

    expect(rewriteTrackedLinks(html, "https://brand.com/t?")).toBe(html);
  });
});

describe("stripHtml", () => {
  it("produces a readable plain-text part", () => {
    const text = stripHtml(
      "<style>a{}</style><h1>Title</h1><p>One &amp; two</p><ul><li>Item</li></ul>",
    );

    expect(text).toContain("Title");
    expect(text).toContain("One & two");
    expect(text).toContain("- Item");
    expect(text).not.toContain("<");
  });

  it("drops script contents rather than inlining them", () => {
    expect(stripHtml("<script>alert(1)</script><p>Hi</p>")).toBe("Hi");
  });
});

describe("TRACKING_PIXEL_GIF", () => {
  it("is a valid GIF89a header", () => {
    expect([...TRACKING_PIXEL_GIF.slice(0, 6)]).toEqual([71, 73, 70, 56, 57, 97]);
  });
});
