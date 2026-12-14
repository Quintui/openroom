/** "Marcus · Friday", "Marcus", "Friday" or "": one rule for stickies, the Notes tab and the export. */
export function ownerDue(owner?: string | null, due?: string | null) {
  return [owner?.trim(), due?.trim()].filter(Boolean).join(' · ')
}
