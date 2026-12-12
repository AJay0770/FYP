/**
 * Standard BOQ categories and how each rolls up into the estimate's headline
 * buckets. Users can add custom categories (any string); anything not listed
 * here is treated as a material.
 */
const MAIN_MATERIALS = ['BRICKS', 'CEMENT', 'SAND', 'CRUSH', 'STEEL', 'GRAVEL', 'CONCRETE', 'BLOCKS', 'MORTAR'];
const ADDITIONAL_MATERIALS = [
  'BINDING_WIRE', 'WATERPROOFING', 'PIPES', 'PLUMBING_FITTINGS', 'ELECTRICAL_WIRES', 'CONDUITS',
  'SWITCHES_SOCKETS', 'INSULATION', 'ROOFING', 'WOOD', 'GLASS', 'ALUMINUM', 'DOORS', 'WINDOWS',
  'TILES', 'PAINT', 'FIXTURES',
];
const NON_MATERIAL = ['LABOR', 'MACHINERY', 'TRANSPORT', 'EARTHWORK', 'OTHER'];
const STANDARD_CATEGORIES = [...MAIN_MATERIALS, ...ADDITIONAL_MATERIALS, ...NON_MATERIAL];

/** BOQ category -> estimate bucket. */
function bucketOfCategory(category) {
  switch (String(category || '').toUpperCase()) {
    case 'LABOR': return 'labor';
    case 'MACHINERY': return 'machinery';
    case 'TRANSPORT': return 'transport';
    case 'EARTHWORK':
    case 'OTHER': return 'other';
    default: return 'material';
  }
}

// Estimated other costs (ExpenseItem) -> bucket.
const TRANSPORT_EXPENSES = ['TRANSPORTATION', 'LOADING_UNLOADING', 'DELIVERY'];
const EXPENSE_CATEGORIES = [
  'TRANSPORTATION', 'LOADING_UNLOADING', 'DELIVERY', 'SITE_PREPARATION', 'UTILITIES', 'WASTE_DISPOSAL',
  'MISCELLANEOUS', 'DRAWINGS', 'SOIL_TESTING', 'SURVEY', 'CONSULTATION', 'DESIGN', 'OTHER',
];
const bucketOfExpense = (category) => (TRANSPORT_EXPENSES.includes(category) ? 'transport' : 'other');

const LABOR_TRADES = ['MASON', 'HELPER', 'CARPENTER', 'ELECTRICIAN', 'PLUMBER', 'PAINTER', 'STEEL_FIXER', 'TILE_INSTALLER', 'OTHER'];

const PHASE_TYPES = ['ARCHITECTURE_PLANNING', 'GREY_STRUCTURE', 'FINISHING'];

// Actual expense kinds (plus any BOQ category) -> bucket, for estimate vs actual.
function bucketOfActual(category) {
  const c = String(category || '').toUpperCase();
  if (c === 'MATERIAL') return 'material';
  if (c === 'MACHINERY' || c === 'EQUIPMENT') return 'machinery';
  if (c === 'TRANSPORT' || TRANSPORT_EXPENSES.includes(c)) return 'transport';
  if (c === 'LABOR') return 'labor';
  if (c === 'OTHER' || EXPENSE_CATEGORIES.includes(c) || c === 'EARTHWORK') return 'other';
  return 'material';
}

module.exports = {
  MAIN_MATERIALS, ADDITIONAL_MATERIALS, NON_MATERIAL, STANDARD_CATEGORIES, EXPENSE_CATEGORIES, TRANSPORT_EXPENSES,
  LABOR_TRADES, PHASE_TYPES, bucketOfCategory, bucketOfExpense, bucketOfActual,
};
