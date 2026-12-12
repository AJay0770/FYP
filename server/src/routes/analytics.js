const express = require('express');
const router = express.Router({ mergeParams: true });
const { authenticateToken } = require('../middleware/auth');
const { userHasProjectAccess } = require('../utils/projectAccess');
const { getProjectSummary } = require('../services/reportingService');
const { seesWorkers } = require('../utils/workerPrivacy');

// GET /api/projects/:id/analytics?startDate=&endDate= (role-scoped)
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { id: projectId } = req.params;

    const hasAccess = await userHasProjectAccess(projectId, req.user);
    if (!hasAccess) return res.status(404).json({ error: 'Project not found' });

    const summary = await getProjectSummary(projectId, {
      startDate: req.query.startDate,
      endDate: req.query.endDate,
    });

    if (!summary) return res.status(404).json({ error: 'Project not found' });

    // Who violated is company-internal; clients keep the identified/unidentified counts.
    if (!seesWorkers(req.user)) delete summary.safety.byWorker;
    res.json(summary);
  } catch (err) {
    // Bad startDate/endDate (raised on purpose, with a user-facing message).
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Get analytics error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
