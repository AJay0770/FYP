/**
 * Financial audit trail: who changed what, when, from what to what.
 * Pass the transaction client when the change itself is in a transaction,
 * so the audit row commits (or rolls back) with it.
 */
const { Prisma } = require('@prisma/client');

// Decimals/Dates -> strings so the JSON column stores exact values.
function jsonSafe(value) {
  if (value === undefined) return Prisma.JsonNull;
  return JSON.parse(JSON.stringify(value, (_k, v) => (Prisma.Decimal.isDecimal(v) ? v.toString() : v)));
}

function audit(db, { projectId = null, entityType, entityId = null, action, field = null, oldValue, newValue, userId = null }) {
  return db.auditLog.create({
    data: {
      projectId,
      entityType,
      entityId,
      action,
      field,
      oldValue: oldValue === undefined ? Prisma.JsonNull : jsonSafe(oldValue),
      newValue: newValue === undefined ? Prisma.JsonNull : jsonSafe(newValue),
      userId,
    },
  });
}

module.exports = { audit, jsonSafe };
