export const CAP = 250_000_000_000; // owner-approved storage allowance
export const RESERVED_BYTES = "(SELECT COALESCE(SUM(reserved),0) FROM submissions)+(SELECT COALESCE(SUM(size),0) FROM photo_previews)+(SELECT COALESCE(SUM(size),0) FROM photo_edit_transfers)+(SELECT COALESCE(SUM(size),0) FROM memorial_display_assets)";
