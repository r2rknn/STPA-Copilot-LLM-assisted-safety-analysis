import test from "node:test";
import assert from "node:assert/strict";
import { REVIEW_CHOICES, reviewCounts, reviewLabel, reviewStatus } from "./ucaReview.js";

test("UCA review choices use the requested labels and normalize legacy statuses", () => {
    assert.deepEqual(REVIEW_CHOICES.map((choice) => choice.label), [
        "Approve",
        "Requires attention",
        "Decline",
    ]);
    assert.equal(reviewLabel("Approve"), "Approve");
    assert.equal(reviewLabel("Requires attention"), "Requires attention");
    assert.equal(reviewLabel("Decline"), "Decline");
    assert.equal(reviewLabel("Approved"), "Approve");
    assert.equal(reviewLabel("Needs Human Input"), "Requires attention");
    assert.equal(reviewLabel("Rejected"), "Decline");
    assert.equal(reviewStatus({ review_status: "Approved" }), "Approve");
    assert.equal(reviewStatus({}), "Pending");
});

test("mixed heatmap cells retain counts for every outcome", () => {
    assert.deepEqual(reviewCounts([
        { review_status: "Approve" },
        { review_status: "Approved" },
        { review_status: "Requires attention" },
        { review_status: "Rejected" },
        {},
    ]), { Approve: 2, "Requires attention": 1, Decline: 1, Pending: 1 });
});
