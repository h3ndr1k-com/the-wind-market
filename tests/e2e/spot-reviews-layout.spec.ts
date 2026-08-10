import { expect, test } from "@playwright/test";

const SPOT_PATH = "/spots/tarifa";

test.describe("spot reviews placement", () => {
  test("desktop: reviews appear after related spots", async ({ page }) => {
    await page.goto(SPOT_PATH);
    await expect(page.getByRole("heading", { name: /spot reviews/i })).toBeVisible({
      timeout: 60_000,
    });

    const related = page.getByRole("heading", { name: /related spots/i });
    const reviews = page.getByRole("heading", { name: /spot reviews/i });
    const writeReview = page.getByRole("button", { name: /write a review/i });

    await related.scrollIntoViewIfNeeded();
    await expect(related).toBeVisible();
    await reviews.scrollIntoViewIfNeeded();
    await expect(reviews).toBeVisible();
    await expect(writeReview).toBeVisible();

    const relatedBox = await related.boundingBox();
    const reviewsBox = await reviews.boundingBox();
    expect(relatedBox).not.toBeNull();
    expect(reviewsBox).not.toBeNull();
    expect(reviewsBox!.y).toBeGreaterThan(relatedBox!.y);
  });

  test("mobile: reviews CTAs fit viewport and sit below related spots", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(SPOT_PATH);
    await expect(page.getByRole("button", { name: /write a review/i })).toBeVisible({
      timeout: 60_000,
    });

    const related = page.getByRole("heading", { name: /related spots/i });
    const writeReview = page.getByRole("button", { name: /write a review/i });
    const beenHere = page.getByRole("link", { name: /been here/i });

    await writeReview.scrollIntoViewIfNeeded();
    await expect(writeReview).toBeVisible();
    await expect(beenHere).toBeVisible();

    const writeBox = await writeReview.boundingBox();
    expect(writeBox).not.toBeNull();
    expect(writeBox!.x).toBeGreaterThanOrEqual(0);
    expect(writeBox!.x + writeBox!.width).toBeLessThanOrEqual(390 + 1);

    const relatedBox = await related.boundingBox();
    const reviewsHeading = page.getByRole("heading", { name: /spot reviews/i });
    const reviewsBox = await reviewsHeading.boundingBox();
    expect(relatedBox).not.toBeNull();
    expect(reviewsBox).not.toBeNull();
    expect(reviewsBox!.y).toBeGreaterThan(relatedBox!.y);
  });
});
