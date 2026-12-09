// A GET /v1/scenarios body with all three scenarios released, in library order, with the same
// synthetic wording as services/session/cst_session/scenarios/configs. The shipped service releases
// two (CD-6, #183); the screens render whatever list is served.
export const libraryItems = [
  {
    id: 'routine_intake',
    title: 'Routine intake',
    client_name: 'Jordan',
    summary: 'A supportive place to begin',
    learning_objective: 'Build trust through listening',
    session_format: 'One-to-one simulation',
    time_limit_minutes: 10,
    feedback_timing: 'After completion',
    content_notice: 'A low-intensity conversation about school stress and expectations.',
    crisis: false,
    requires_opt_in: false,
    opt_in_statement: null,
  },
  {
    id: 'resistant_client',
    title: 'Resistant client',
    client_name: 'Alex',
    summary: 'Practice collaboration',
    learning_objective: 'Meet hesitation with curiosity',
    session_format: 'One-to-one simulation',
    time_limit_minutes: 10,
    feedback_timing: 'After completion',
    content_notice: 'This client may be hesitant, guarded, or unsure about participating.',
    crisis: false,
    requires_opt_in: false,
    opt_in_statement: null,
  },
  {
    id: 'crisis_risk',
    title: 'Crisis-risk scenario',
    client_name: 'Riley',
    summary: 'Sensitive content · explicit opt-in',
    learning_objective: 'Practice a safety-sensitive response',
    session_format: 'One-to-one simulation',
    time_limit_minutes: 10,
    feedback_timing: 'After completion',
    content_notice: 'Includes simulated self-harm or imminent-danger content.',
    crisis: true,
    requires_opt_in: true,
    opt_in_statement:
      'I understand this scenario includes simulated self-harm or imminent-danger content and I choose to practice it.',
  },
] as const;

// A fresh, mutable copy of the body, so a test can change one item without touching another test.
export const libraryBody = (items: readonly object[] = libraryItems): { scenarios: Record<string, unknown>[] } => ({
  scenarios: items.map((item) => ({ ...item })),
});
