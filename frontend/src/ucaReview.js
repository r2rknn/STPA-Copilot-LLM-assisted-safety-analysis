export const REVIEW_CHOICES = [
    { value: "Approve", label: "Approve", color: "green" },
    { value: "Requires attention", label: "Requires attention", color: "orange" },
    { value: "Decline", label: "Decline", color: "red" },
];

const LEGACY_REVIEW_LABELS = {
    Approved: "Approve",
    "Needs Human Input": "Requires attention",
    Rejected: "Decline",
};

export function reviewStatus(uca) {
    const status = uca.review_status || "Pending";
    return LEGACY_REVIEW_LABELS[status] || status;
}

export function reviewLabel(status) {
    return REVIEW_CHOICES.find((choice) => choice.value === status)?.label
        || LEGACY_REVIEW_LABELS[status]
        || status;
}

export function reviewCounts(ucas) {
    return ucas.reduce((counts, uca) => {
        const status = reviewStatus(uca);
        counts[status] = (counts[status] || 0) + 1;
        return counts;
    }, {});
}
