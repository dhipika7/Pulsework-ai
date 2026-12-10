export const normalizeTaskStatus = (status) => {
    const lower = status?.toLowerCase();

    return lower === "complete" || lower === "completed"
        ? "Complete"
        : "To do";
};
