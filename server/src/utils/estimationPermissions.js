/**
 * Who may do what with estimates and budgets - in ONE place so the defaults
 * are easy to change. Every check is role-based here AND project-scoped by
 * the route (userHasProjectAccess), as on every other project route.
 */
const { userHasProjectAccess } = require('./projectAccess');

const CAPABILITIES = {
  // Land, building, floors, rooms, walls, structure, BOQ lines, labor,
  // equipment, other estimated expenses, phase caps/status.
  editEstimate: ['ADMIN', 'ENGINEER'],
  // Global catalog prices and per-project price overrides.
  editPrices: ['ADMIN', 'ENGINEER'],
  // Generate / recompute the draft estimate version.
  generateEstimate: ['ADMIN', 'ENGINEER'],
  // Freeze a version (approve). Engineers and clients can't.
  finalizeEstimate: ['ADMIN'],
  // The client-assigned budget: the client of the project, or an admin.
  setClientBudget: ['ADMIN', 'CLIENT'],
  // Real spend.
  recordActuals: ['ADMIN', 'ENGINEER'],
  // EstimationRule coefficients.
  editRules: ['ADMIN'],
  // Read the estimate, BOQ, versions, comparison dashboard and warnings.
  viewEstimate: ['ADMIN', 'ENGINEER', 'CLIENT'],
};

const can = (user, capability) => Boolean(user && CAPABILITIES[capability]?.includes(user.role));

/** What the UI should offer this user (the server still checks every call). */
const capabilitiesFor = (user) => Object.fromEntries(Object.keys(CAPABILITIES).map((k) => [k, can(user, k)]));

/**
 * Express middleware: capability + project membership. 404 (not 403) for a
 * project the user can't see, matching the other project routes, so the
 * response doesn't confirm the project exists.
 */
function requireProjectCapability(capability) {
  return async (req, res, next) => {
    try {
      if (!(await userHasProjectAccess(req.params.id, req.user))) {
        return res.status(404).json({ error: 'Project not found' });
      }
      if (!can(req.user, capability)) {
        return res.status(403).json({ error: 'You do not have permission to do this' });
      }
      next();
    } catch (err) {
      console.error('Estimate permission check error:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  };
}

module.exports = { CAPABILITIES, can, capabilitiesFor, requireProjectCapability };
