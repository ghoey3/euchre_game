export const audit = {};

export function resetAudit() {
  Object.assign(audit, {
    calls: 0,
    positiveCalls: 0,
    plays: 0,
    trumpPlayed: 0
  });
}

resetAudit();
