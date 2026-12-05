/** The cancellation survey's answers. The ids are stored; the labels are shown in the app and the dashboard. */
export const CANCEL_REASONS: { id: string; label: string }[] = [
  { id: 'too-expensive', label: "It's too expensive" },
  { id: 'not-using', label: "I'm not using it enough" },
  { id: 'reached-goal', label: 'I reached my goal' },
  { id: 'tracking-effort', label: 'Tracking takes too much time' },
  { id: 'missing-foods', label: "Foods I eat aren't in it" },
  { id: 'missing-feature', label: "It's missing something I need" },
  { id: 'bugs', label: "Something didn't work right" },
  { id: 'other-app', label: "I'm switching to another app" },
  { id: 'diet-change', label: 'My diet changed' },
  { id: 'trial-only', label: 'I only wanted to try it' },
  { id: 'other', label: 'Something else' },
]
export const reasonLabel = (id: string) => CANCEL_REASONS.find((r) => r.id === id)?.label ?? id
