/**
 * Who a safety alert is about, as a label. Staff get the worker's name; for a
 * client the API leaves the worker out (server/src/utils/workerPrivacy.js) but
 * says whether the person was identified.
 */
export function whoLabel(alert) {
  if (alert?.worker) return alert.worker.employeeId ? `${alert.worker.name} (${alert.worker.employeeId})` : alert.worker.name
  if (alert?.identified) return 'Matched worker'
  return 'Unidentified person'
}

export const violationText = (type = '') => type.replace('_', ' ')
