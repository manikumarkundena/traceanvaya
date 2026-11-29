import { test, expect } from "@playwright/test";

test.describe("P0 Evidence Grounding & Demo Mode Integrity", () => {
  test("Pasted Spring Boot HikariCP logs during cold-start/offline never leak synthetic scenario-1", async ({
    page,
  }) => {
    await page.route("**/api/health", (route) => route.abort());
    await page.route("**/api/sessions/init", (route) => route.abort());
    await page.route("**/api/scenarios/**", (route) => route.abort());

    await page.goto("/workspace", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('textarea[aria-label="Message input"]');
    await expect(page.locator("text=Backend Offline")).toBeVisible({ timeout: 10000 });

    const springBootLogs = [
      "2026-11-29 10:15:42.891 ERROR 12345 --- [nio-8080-exec-4] com.zaxxer.hikari.pool.HikariPool : HikariPool-1 - Connection is not available, request timed out after 30000ms.",
      "2026-11-29 10:15:43.012 ERROR 12345 --- [nio-8080-exec-4] c.campusos.booking.BookingService : Failed to acquire DB connection for pool campusos-db; please propose a fix plan",
    ].join("\n");

    await page.fill('textarea[aria-label="Message input"]', springBootLogs);
    await page.click('button[aria-label="Send message"]');

    await expect(page.locator("text=Pasted Application Logs Detected")).toBeVisible();
    await expect(page.locator("button:has-text('Ingest into New Custom Investigation')")).toBeVisible();
    await expect(page.locator("text=order-billing-service")).toHaveCount(0);
    await expect(page.locator("text=[ev-104]")).toHaveCount(0);
  });

  test("Cold-start retry recovers Live AI mode after initial health timeout/failure", async ({
    page,
  }) => {
    let healthCalls = 0;
    await page.route("**/api/health", async (route) => {
      healthCalls++;
      if (healthCalls === 1) {
        await route.abort();
      } else {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            status: "healthy",
            ai_configured: true,
            ai_provider: "gemini",
            ai_model: "gemini-3.5-flash-lite",
            ai_mode: "live",
          }),
        });
      }
    });

    await page.goto("/workspace?scenario=scenario-1", { waitUntil: "domcontentloaded" });
    await expect(page.locator("text=Live AI")).toBeVisible({ timeout: 10000 });
  });

  test("Custom investigation in Demo Mode gives truthful status with zero synthetic contamination", async ({
    page,
  }) => {
    await page.route("**/api/health", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          status: "healthy",
          ai_configured: false,
          ai_provider: "demo",
          ai_model: "deterministic-demo",
          ai_mode: "demo",
        }),
      })
    );

    await page.goto("/workspace?new=1", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[placeholder*="Checkout"]', { timeout: 10000 }).catch(() => {});
    // Close modal to test empty custom workspace in demo mode
    const closeBtn = page.locator('button[aria-label="Close modal"], button:has-text("Cancel")').first();
    if (await closeBtn.count()) await closeBtn.click();

    await page.fill(
      'textarea[aria-label="Message input"]',
      "Analyze the pool timeout and propose a fix plan."
    );
    await page.click('button[aria-label="Send message"]');

    await expect(page.locator("text=Custom Investigation in Demo Mode (Live AI Unavailable)")).toBeVisible();
    await expect(page.locator("text=order-billing-service")).toHaveCount(0);
    await expect(page.locator("text=[ev-104]")).toHaveCount(0);
    await expect(page.locator("button:has-text('Load example')")).toHaveCount(0);
  });

  test("Live AI provider failure never falls back silently to deterministic demo mode", async ({
    page,
  }) => {
    await page.route("**/api/health", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          status: "healthy",
          ai_configured: true,
          ai_provider: "gemini",
          ai_model: "gemini-3.5-flash-lite",
          ai_mode: "live",
        }),
      })
    );
    await page.route("**/api/copilotkit", async (route) => {
      const post = route.request().postData() || "";
      if (post.includes("agent/run")) {
        await route.fulfill({ status: 503, body: "Upstream AI provider unavailable" });
      } else {
        await route.continue();
      }
    });

    await page.goto("/workspace?scenario=scenario-1", { waitUntil: "domcontentloaded" });
    await expect(page.locator("text=Live AI")).toBeVisible({ timeout: 10000 });

    await page.fill('textarea[aria-label="Message input"]', "Analyze the pool timeout and propose a fix plan.");
    await page.click('button[aria-label="Send message"]');

    await expect(page.locator("text=Live AI Provider Error")).toBeVisible();
    await expect(page.locator("text=Working Hypothesis")).toHaveCount(0);
  });

  test("Pasted Spring Boot logs can be ingested into a clean custom investigation with zero synthetic data", async ({
    page,
  }) => {
    await page.goto("/workspace?scenario=scenario-1", { waitUntil: "domcontentloaded" });
    await expect(page.locator("button:visible:has-text('Evidence (14)')").first()).toBeVisible({ timeout: 10000 });

    const hikariLogs = [
      "2026-11-29 10:15:01.234 INFO 12345 --- [main] o.s.b.w.embedded.tomcat.TomcatWebServer : Tomcat started on port 8080",
      "2026-11-29 10:15:42.891 ERROR 12345 --- [nio-8080-exec-4] com.zaxxer.hikari.pool.HikariPool : HikariPool-1 - Connection is not available, request timed out after 30000ms.",
    ].join("\n");

    await page.fill('textarea[aria-label="Message input"]', hikariLogs);
    await page.click('button[aria-label="Send message"]');
    await page.click("button:has-text('Ingest into New Custom Investigation')");

    await expect(page.locator("button:visible:has-text('Evidence (2)')").first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator("text=order-billing-service")).toHaveCount(0);
  });
});
