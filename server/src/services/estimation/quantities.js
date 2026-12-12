/**
 * Material quantities from geometry, using EstimationRule coefficients only.
 * Every function returns REQUIRED quantities; wastage is applied once, on the
 * BOQ line (see lines.js), never here.
 */
const { d, qty } = require('./decimal');
const { rule } = require('./rules');

/**
 * Splits a wet mortar/plaster volume into cement bags and sand cft.
 * dry volume = wet x dry-volume factor; split by the mix ratio.
 */
function mortarMaterials(wetCft, cementParts, sandParts, rules) {
  const dry = d(wetCft).times(rule(rules, 'MORTAR_DRY_VOLUME_FACTOR'));
  const parts = d(cementParts).plus(d(sandParts));
  const cementCft = dry.times(d(cementParts)).dividedBy(parts);
  const sandCft = dry.times(d(sandParts)).dividedBy(parts);
  return { cementBags: qty(cementCft.dividedBy(rule(rules, 'CEMENT_BAG_CFT'))), sandCft: qty(sandCft) };
}

/** Brickwork for a wall volume (cft, net of openings). */
function brickwork(volumeCft, rules) {
  const bricks = d(volumeCft).times(rule(rules, 'BRICKS_PER_CFT'));
  const wetMortar = d(volumeCft).times(rule(rules, 'MORTAR_CFT_PER_CFT_BRICKWORK'));
  const m = mortarMaterials(wetMortar, rule(rules, 'MASONRY_MORTAR_CEMENT_PARTS'), rule(rules, 'MASONRY_MORTAR_SAND_PARTS'), rules);
  return { bricks: qty(bricks), mortarCft: qty(wetMortar), ...m };
}

/** Blockwork for a net wall face area (sq ft). */
function blockwork(netAreaSqft, rules) {
  const blocks = d(netAreaSqft).times(rule(rules, 'BLOCKS_PER_SQFT'));
  const wetMortar = d(netAreaSqft).times(rule(rules, 'BLOCK_MORTAR_CFT_PER_SQFT'));
  const m = mortarMaterials(wetMortar, rule(rules, 'MASONRY_MORTAR_CEMENT_PARTS'), rule(rules, 'MASONRY_MORTAR_SAND_PARTS'), rules);
  return { blocks: qty(blocks), mortarCft: qty(wetMortar), ...m };
}

/** Cement plaster on an area (sq ft). */
function plaster(areaSqft, rules) {
  const wet = d(areaSqft).times(rule(rules, 'PLASTER_THICKNESS_IN')).dividedBy(12);
  return { wetCft: qty(wet), ...mortarMaterials(wet, rule(rules, 'PLASTER_CEMENT_PARTS'), rule(rules, 'PLASTER_SAND_PARTS'), rules) };
}

/** Paint litres for an area: area x coats / coverage per litre. */
function paint(areaSqft, rules) {
  return qty(d(areaSqft).times(rule(rules, 'PAINT_COATS')).dividedBy(rule(rules, 'PAINT_COVERAGE_SQFT_PER_LITRE')));
}

/** Floor tiles (sq ft) plus the mortar bed beneath them. */
function flooring(areaSqft, rules) {
  const wet = d(areaSqft).times(rule(rules, 'FLOOR_BED_THICKNESS_IN')).dividedBy(12);
  const m = mortarMaterials(wet, rule(rules, 'FLOOR_BED_CEMENT_PARTS'), rule(rules, 'FLOOR_BED_SAND_PARTS'), rules);
  return { tilesSqft: qty(areaSqft), ...m };
}

/**
 * Concrete materials for a volume (cft): cement bags, sand, crush, by the
 * nominal mix and dry-volume factor. APPROXIMATE - see suggest.js.
 */
function concrete(volumeCft, rules) {
  const dry = d(volumeCft).times(rule(rules, 'CONCRETE_DRY_VOLUME_FACTOR'));
  const c = rule(rules, 'CONCRETE_CEMENT_PARTS');
  const sP = rule(rules, 'CONCRETE_SAND_PARTS');
  const a = rule(rules, 'CONCRETE_CRUSH_PARTS');
  const parts = c.plus(sP).plus(a);
  return {
    cementBags: qty(dry.times(c).dividedBy(parts).dividedBy(rule(rules, 'CEMENT_BAG_CFT'))),
    sandCft: qty(dry.times(sP).dividedBy(parts)),
    crushCft: qty(dry.times(a).dividedBy(parts)),
  };
}

// Structural types that carry reinforcement, and the rule holding each one's
// approximate steel density.
const STEEL_RULE_BY_TYPE = {
  FOUNDATION: 'STEEL_KG_PER_CFT_FOUNDATION',
  FOOTING: 'STEEL_KG_PER_CFT_FOOTING',
  COLUMN: 'STEEL_KG_PER_CFT_COLUMN',
  BEAM: 'STEEL_KG_PER_CFT_BEAM',
  SLAB: 'STEEL_KG_PER_CFT_SLAB',
  ROOF: 'STEEL_KG_PER_CFT_SLAB',
  STAIRCASE: 'STEEL_KG_PER_CFT_STAIRCASE',
};

/** Steel kg: the explicit figure when entered, else volume x rule density (approximate). */
function reinforcement(type, volumeCft, explicitKg, rules) {
  if (explicitKg !== null && explicitKg !== undefined && explicitKg !== '') return { kg: qty(explicitKg), approximate: false };
  const key = STEEL_RULE_BY_TYPE[type];
  if (!key || volumeCft === null) return { kg: null, approximate: true };
  return { kg: qty(d(volumeCft).times(rule(rules, key))), approximate: true };
}

module.exports = { mortarMaterials, brickwork, blockwork, plaster, paint, flooring, concrete, reinforcement, STEEL_RULE_BY_TYPE };
