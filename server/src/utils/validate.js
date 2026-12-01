/**
 * Declarative body validation for the estimation routes, where most fields
 * are optional numbers with units. Keeps every numeric check (finite, range,
 * integer) in one place so client-supplied junk never reaches Prisma.
 *
 *   const { data, error } = parseFields(req.body, {
 *     lengthFt: { type: 'decimal', min: 0, max: 10000 },
 *     name:     { type: 'string', required: true, maxLength: 120 },
 *   }, { partial: true })
 *
 * Decimals are returned as strings (exact; Prisma stores them as Decimal).
 * With `partial`, absent fields are skipped (PATCH); otherwise absent
 * optional fields become null and absent required ones are an error.
 * An explicit null/'' clears an optional field.
 */
function parseFields(body, spec, { partial = false } = {}) {
  const data = {};
  const src = body || {};
  for (const [field, rule] of Object.entries(spec)) {
    const label = rule.label || field;
    const present = Object.prototype.hasOwnProperty.call(src, field);
    if (!present) {
      if (partial) continue;
      if (rule.required) return { error: `${label} is required` };
      if (rule.default !== undefined) data[field] = rule.default;
      else if (rule.type !== 'bool') data[field] = null;
      continue;
    }
    const raw = src[field];
    const empty = raw === null || raw === '';
    if (empty) {
      if (rule.required) return { error: `${label} is required` };
      data[field] = rule.type === 'bool' ? false : rule.type === 'int' && rule.default !== undefined ? rule.default : null;
      continue;
    }
    switch (rule.type) {
      case 'decimal':
      case 'int': {
        const n = Number(raw);
        if (typeof raw === 'boolean' || !Number.isFinite(n)) return { error: `${label} must be a number` };
        if (rule.type === 'int' && !Number.isInteger(n)) return { error: `${label} must be a whole number` };
        if (rule.min !== undefined && n < rule.min) return { error: `${label} must be ${rule.min} or more` };
        if (rule.max !== undefined && n > rule.max) return { error: `${label} must be ${rule.max} or less` };
        data[field] = rule.type === 'int' ? n : String(raw).trim();
        break;
      }
      case 'string': {
        if (typeof raw !== 'string') return { error: `${label} must be text` };
        const v = raw.trim();
        if (rule.required && !v) return { error: `${label} is required` };
        if (rule.maxLength && v.length > rule.maxLength) return { error: `${label} must be ${rule.maxLength} characters or fewer` };
        data[field] = v || null;
        break;
      }
      case 'bool':
        if (typeof raw !== 'boolean') return { error: `${label} must be true or false` };
        data[field] = raw;
        break;
      case 'enum':
        if (!rule.values.includes(raw)) return { error: `${label} must be one of: ${rule.values.join(', ')}` };
        data[field] = raw;
        break;
      case 'json':
        data[field] = raw;
        break;
      default:
        throw new Error(`Unknown field type ${rule.type}`);
    }
  }
  return { data };
}

// Common ranges: dimensions in feet, small counts, money.
const DIM = { type: 'decimal', min: 0, max: 100000 };
const AREA = { type: 'decimal', min: 0, max: 100000000 };
const COUNT = { type: 'int', min: 0, max: 1000, default: 0 };
const MONEY = { type: 'decimal', min: 0, max: 99999999999999 };
const PCT = { type: 'decimal', min: 0, max: 100 };

module.exports = { parseFields, DIM, AREA, COUNT, MONEY, PCT };
