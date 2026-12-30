import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy } from "./csp-policy.mjs";

describe("buildContentSecurityPolicy", () => {
  it("includes Google origins when a client ID is configured", () => {
    const csp = buildContentSecurityPolicy({
      googleClientId: "123.apps.googleusercontent.com",
    });
    expect(csp).toContain("script-src 'self' https://accounts.google.com");
    expect(csp).toContain("frame-src https://accounts.google.com");
    expect(csp).toContain("connect-src 'self' https://accounts.google.com");
    expect(csp).toContain("https://*.googleusercontent.com");
  });

  it("omits every Google origin when no client ID is configured", () => {
    for (const googleClientId of ["", "   ", undefined]) {
      const csp = buildContentSecurityPolicy({ googleClientId });
      expect(csp).not.toContain("accounts.google.com");
      expect(csp).not.toContain("googleusercontent.com");
      expect(csp).toContain("frame-src 'none'");
      expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    }
  });

  it("allows unsafe-eval only in development", () => {
    expect(buildContentSecurityPolicy({ isDev: true })).toContain("'unsafe-eval'");
    expect(buildContentSecurityPolicy({ isDev: false })).not.toContain("'unsafe-eval'");
    expect(buildContentSecurityPolicy()).not.toContain("'unsafe-eval'");
  });

  it("uses the middleware nonce and drops unsafe-inline for scripts", () => {
    const csp = buildContentSecurityPolicy({ nonce: "abc123nonce" });
    const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";
    expect(scriptSrc).toContain("'nonce-abc123nonce'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    // Style-src may keep unsafe-inline (Next injects inline <style>); scripts may not.
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("worker-src 'self'");
  });

  it("always denies framing ancestors and object embedding", () => {
    const csp = buildContentSecurityPolicy({ googleClientId: "x" });
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("default-src 'self'");
  });
});
