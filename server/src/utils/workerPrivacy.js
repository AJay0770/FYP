/**
 * Worker identity is company-internal: clients follow progress and safety on
 * their project, but who the individual labourers are (names, employee IDs,
 * which person committed which violation) is not theirs to see. This is a
 * product decision (2026-12-13), enforced here on the server - hiding it in the
 * UI alone would leave it one API call away.
 *
 * Everything that returns or pushes worker identity routes through these
 * helpers, so the rule lives in one place.
 */

const seesWorkers = (user) => Boolean(user) && user.role !== 'CLIENT';

/** A safety alert as a client may see it: identified or not, but not by whom. */
function redactAlert(alert) {
  if (!alert) return alert;
  const { worker, workerId, reviewedBy, reviewedById, ...rest } = alert;
  return { ...rest, workerId: null, worker: null, identified: Boolean(workerId) };
}

const alertFor = (user, alert) => (seesWorkers(user) ? { ...alert, identified: Boolean(alert.workerId) } : redactAlert(alert));

/** Live detection boxes without the matched worker. */
const redactDetections = (detections = []) => detections.map(({ workerId, workerName, ...d }) => ({ ...d, workerId: null, workerName: null }));

// Socket rooms. Every member joins project:<id> (chat, budget warnings) plus
// exactly one of these, so identity-bearing events go only to staff.
const staffRoom = (projectId) => `project:${projectId}:staff`;
const clientRoom = (projectId) => `project:${projectId}:clients`;
const roleRoom = (projectId, user) => (seesWorkers(user) ? staffRoom(projectId) : clientRoom(projectId));

/**
 * Emit an event that carries worker identity: the full payload to staff, the
 * redacted one to clients. `redact` may return null to send clients nothing.
 */
function emitSplit(io, projectId, event, payload, redact) {
  if (!io) return;
  io.to(staffRoom(projectId)).emit(event, payload);
  const forClients = redact(payload);
  if (forClients) io.to(clientRoom(projectId)).emit(event, forClients);
}

module.exports = { seesWorkers, redactAlert, alertFor, redactDetections, staffRoom, clientRoom, roleRoom, emitSplit };
