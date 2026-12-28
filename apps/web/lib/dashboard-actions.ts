import type { DashboardApplicationItem } from './auth-client';

const actions = {
  REQUIRES_MANUAL_ACTION: ['Manual step required', 'View next steps', 'Open the application for instructions from the scholarship provider.'],
  SUBMISSION_FAILED: ['Submission failed', 'Check status', 'Check what happened before you try again. Confirm the status with the provider if you’re unsure.'],
  WAITING_FOR_INPUT: ['Information needed', 'Add details', 'Fill in the missing details so your draft can move forward.'],
  AWAITING_APPROVAL: ['Awaiting approval', 'Review draft', 'Check your answers and their sources before deciding whether to submit.'],
  READY_FOR_REVIEW: ['Ready for review', 'Review draft', 'Check the suggested answers and edit anything that needs changing.'],
  DRAFT: ['Draft in progress', 'Continue draft', 'Pick up where you left off. You can review your answers before submission.'],
} as const;

const passive: Record<string, string> = {
  PREPARING: 'Preparing draft',
  SUBMITTING: 'Submission in progress',
  SUBMITTED: 'Submitted',
};

export function applicationAction(item: DashboardApplicationItem) {
  if (item.scholarship?.verificationStatus === 'SUSPICIOUS' || !Object.hasOwn(actions, item.status)) return null;
  const [label, button, description] = actions[item.status as keyof typeof actions];
  return { label, button, description };
}

export function statusLabel(item: DashboardApplicationItem) {
  if (item.scholarship?.verificationStatus === 'SUSPICIOUS') return 'Suspicious link';
  return applicationAction(item)?.label ?? (Object.hasOwn(passive, item.status) ? passive[item.status] : 'Check status');
}

// The API returns the most recently updated application first within each priority.
export function nextApplication(items: DashboardApplicationItem[]) {
  for (const status of Object.keys(actions)) {
    const found = items.find(item => item.status === status && applicationAction(item));
    if (found) return found;
  }
  return null;
}
