// Corner radii from the reference. Circles (avatars, the score ring, icon circles) use half their
// own size instead of a token.
export const radii = {
  // Category letters, the brand mark.
  badge: 10,
  // Buttons, fields, options, file rows.
  control: 12,
  // Notices, inline states, history rows.
  notice: 16,
  // Insights, the keep-your-report card, account and settings.
  medium: 20,
  // Scenario, setup, chat and dialog cards, the safety banner, the profile.
  card: 24,
  // Welcome art, the objective card, the score hero, the top of a bottom sheet.
  hero: 28,
  // Timer, badges, status pill, report label.
  pill: 99,
} as const;
