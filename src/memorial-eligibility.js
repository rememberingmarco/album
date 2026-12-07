// Legacy public-form consent was stored separately from family imports.
export const LEGACY_PUBLIC_SUBMISSION = `c.submission_id IS NULL AND s.consent=1 AND s.token_hash<>'restored-closed'
  AND NOT EXISTS(SELECT 1 FROM family_import_sources i WHERE i.submission_id=s.id)
  AND NOT EXISTS(SELECT 1 FROM import_batches b WHERE b.submission_id=s.id)`;

export const FAMILY_PUBLIC_PHOTO = "EXISTS(SELECT 1 FROM family_public_photos fp WHERE fp.file_id=f.id)";

export const DEFAULT_PUBLIC_MEMORY = `s.status='submitted' AND COALESCE(p.granted,1)=1 AND
  ((c.kind='memory' AND c.hidden=0) OR (${LEGACY_PUBLIC_SUBMISSION}) OR (${FAMILY_PUBLIC_PHOTO}))`;
