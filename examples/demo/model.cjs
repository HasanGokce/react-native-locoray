// Readiness is based on native state and OS permission, not notification grant.
function controls(snapshot, busy) {
  const canStart = ['stopped', 'blocked'].includes(snapshot.status) && snapshot.permissions?.location === 'granted';
  return {
    start: !busy && canStart,
    stop: !busy && ['starting', 'tracking'].includes(snapshot.status),
  };
}
module.exports = { controls };
