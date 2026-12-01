/**
 * Turns entered rooms, walls and structure into SUGGESTED BOQ lines. Nothing
 * here writes to the database: the user reviews each suggestion and
 * accepts, edits or discards it (see planSuggestions + the BOQ service).
 *
 * Lines are aggregated per material for the whole project (e.g. one
 * "Bricks - walls" line, not one per wall) with a breakdown in the notes, so
 * the BOQ stays readable. Each has a stable generationKey so regenerating
 * updates the same line instead of adding a duplicate.
 *
 * Source of quantities:
 *   - masonry: explicit Walls only (room perimeters would count every shared
 *     wall twice);
 *   - plaster, paint, ceiling and flooring: Rooms (+ external walls' outer face);
 *   - concrete, steel, excavation: explicit StructuralComponents. These are
 *     APPROXIMATE and labelled so - room dimensions can't give accurate
 *     structural quantities.
 */
const { d, qty, sum, ZERO } = require('./decimal');
const { rule } = require('./rules');
const { roomMetrics, wallMetrics, componentVolume } = require('./geometry');
const Q = require('./quantities');

const APPROX_NOTE = 'Approximate, verify with structural engineer.';

function line(key, { name, category, unit, quantity, phaseType, wastageRule, notes, approximate = false }, rules) {
  return {
    generationKey: key,
    name,
    category,
    unit,
    quantity: qty(quantity),
    wastagePct: rule(rules, wastageRule),
    phaseType,
    notes,
    isApproximate: approximate,
  };
}

function generateSuggestions({ rooms = [], walls = [], structure = [] }, rules) {
  const out = [];

  // ---- Masonry from explicit walls ----
  const brickWalls = walls.filter((w) => w.masonryUnit !== 'BLOCK');
  const blockWalls = walls.filter((w) => w.masonryUnit === 'BLOCK');
  if (brickWalls.length) {
    const volume = sum(brickWalls.map((w) => wallMetrics(w).volume));
    const b = Q.brickwork(volume, rules);
    const note = `From ${brickWalls.length} brick wall(s), ${volume.toDecimalPlaces(2)} cft net of openings.`;
    out.push(line('gen:masonry:bricks', { name: 'Bricks - walls', category: 'BRICKS', unit: 'nos', quantity: b.bricks, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_BRICKS_PCT', notes: note }, rules));
    out.push(line('gen:masonry:cement', { name: 'Cement - masonry mortar', category: 'CEMENT', unit: 'bag', quantity: b.cementBags, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_CEMENT_PCT', notes: note }, rules));
    out.push(line('gen:masonry:sand', { name: 'Sand - masonry mortar', category: 'SAND', unit: 'cft', quantity: b.sandCft, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_SAND_PCT', notes: note }, rules));
  }
  if (blockWalls.length) {
    const netArea = sum(blockWalls.map((w) => wallMetrics(w).netArea));
    const b = Q.blockwork(netArea, rules);
    const note = `From ${blockWalls.length} block wall(s), ${netArea.toDecimalPlaces(2)} sq ft net of openings.`;
    out.push(line('gen:blockwork:blocks', { name: 'Blocks - walls', category: 'BLOCKS', unit: 'nos', quantity: b.blocks, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_BLOCKS_PCT', notes: note }, rules));
    out.push(line('gen:blockwork:cement', { name: 'Cement - block mortar', category: 'CEMENT', unit: 'bag', quantity: b.cementBags, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_CEMENT_PCT', notes: note }, rules));
    out.push(line('gen:blockwork:sand', { name: 'Sand - block mortar', category: 'SAND', unit: 'cft', quantity: b.sandCft, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_SAND_PCT', notes: note }, rules));
  }

  // ---- Finishes from rooms (+ outer face of external walls) ----
  const metrics = rooms.map((r) => ({ room: r, m: roomMetrics(r) }));
  const measured = metrics.filter(({ m }) => m.netWallArea !== null);
  const externalFace = sum(walls.filter((w) => w.kind === 'EXTERNAL').map((w) => wallMetrics(w).netArea));
  const roomWallArea = sum(measured.map(({ m }) => m.netWallArea));
  const ceilingArea = sum(measured.map(({ m }) => m.ceilingArea || ZERO));
  const plasterArea = roomWallArea.plus(ceilingArea).plus(externalFace);
  if (plasterArea.greaterThan(0)) {
    const p = Q.plaster(plasterArea, rules);
    const note = `${plasterArea.toDecimalPlaces(2)} sq ft: ${measured.length} room(s) walls + ceilings${externalFace.greaterThan(0) ? ' + external wall faces' : ''}.`;
    out.push(line('gen:plaster:cement', { name: 'Cement - plaster', category: 'CEMENT', unit: 'bag', quantity: p.cementBags, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_CEMENT_PCT', notes: note }, rules));
    out.push(line('gen:plaster:sand', { name: 'Sand - plaster', category: 'SAND', unit: 'cft', quantity: p.sandCft, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_SAND_PCT', notes: note }, rules));
  }
  const paintArea = sum(measured.map(({ m }) => m.paintArea || ZERO)).plus(externalFace);
  if (paintArea.greaterThan(0)) {
    out.push(line('gen:paint', {
      name: 'Paint - walls and ceilings', category: 'PAINT', unit: 'litre', quantity: Q.paint(paintArea, rules), phaseType: 'FINISHING', wastageRule: 'WASTAGE_PAINT_PCT',
      notes: `${paintArea.toDecimalPlaces(2)} sq ft x ${rule(rules, 'PAINT_COATS')} coat(s).`,
    }, rules));
  }
  const floorArea = sum(metrics.map(({ m }) => m.flooringArea || ZERO));
  if (floorArea.greaterThan(0)) {
    const f = Q.flooring(floorArea, rules);
    const note = `${floorArea.toDecimalPlaces(2)} sq ft of floor across ${metrics.filter(({ m }) => m.flooringArea).length} room(s).`;
    out.push(line('gen:flooring:tiles', { name: 'Floor tiles', category: 'TILES', unit: 'sqft', quantity: f.tilesSqft, phaseType: 'FINISHING', wastageRule: 'WASTAGE_TILES_PCT', notes: note }, rules));
    out.push(line('gen:flooring:cement', { name: 'Cement - floor bedding', category: 'CEMENT', unit: 'bag', quantity: f.cementBags, phaseType: 'FINISHING', wastageRule: 'WASTAGE_CEMENT_PCT', notes: note }, rules));
    out.push(line('gen:flooring:sand', { name: 'Sand - floor bedding', category: 'SAND', unit: 'cft', quantity: f.sandCft, phaseType: 'FINISHING', wastageRule: 'WASTAGE_SAND_PCT', notes: note }, rules));
  }

  // ---- Structure (approximate) ----
  const excavation = structure.filter((c) => c.type === 'EXCAVATION');
  const excavationVolume = sum(excavation.map((c) => componentVolume(c) || ZERO));
  if (excavationVolume.greaterThan(0)) {
    out.push(line('gen:excavation', {
      name: 'Excavation', category: 'EARTHWORK', unit: 'cft', quantity: excavationVolume, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_EXCAVATION_PCT',
      notes: `From ${excavation.length} excavation item(s).`,
    }, rules));
  }
  const concreteParts = structure.filter((c) => c.type !== 'EXCAVATION').map((c) => ({ c, volume: componentVolume(c) }));
  const concreteVolume = sum(concreteParts.map((p) => p.volume || ZERO));
  if (concreteVolume.greaterThan(0)) {
    const m = Q.concrete(concreteVolume, rules);
    const note = `${concreteVolume.toDecimalPlaces(2)} cft of concrete from ${concreteParts.filter((p) => p.volume).length} component(s). ${APPROX_NOTE}`;
    out.push(line('gen:concrete:cement', { name: 'Cement - structural concrete', category: 'CEMENT', unit: 'bag', quantity: m.cementBags, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_CEMENT_PCT', notes: note, approximate: true }, rules));
    out.push(line('gen:concrete:sand', { name: 'Sand - structural concrete', category: 'SAND', unit: 'cft', quantity: m.sandCft, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_SAND_PCT', notes: note, approximate: true }, rules));
    out.push(line('gen:concrete:crush', { name: 'Crush - structural concrete', category: 'CRUSH', unit: 'cft', quantity: m.crushCft, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_CRUSH_PCT', notes: note, approximate: true }, rules));
  }
  const steel = concreteParts
    .map(({ c, volume }) => ({ c, ...Q.reinforcement(c.type, volume, c.reinforcementKg, rules) }))
    .filter((s) => s.kg !== null);
  if (steel.length) {
    const kg = sum(steel.map((s) => s.kg));
    const explicit = steel.filter((s) => !s.approximate).length;
    out.push(line('gen:steel', {
      name: 'Steel reinforcement', category: 'STEEL', unit: 'kg', quantity: kg, phaseType: 'GREY_STRUCTURE', wastageRule: 'WASTAGE_STEEL_PCT',
      notes: `${steel.length} component(s)${explicit ? `, ${explicit} with entered reinforcement` : ''}. ${APPROX_NOTE}`,
      approximate: steel.some((s) => s.approximate),
    }, rules));
  }

  return out.filter((l) => l.quantity.greaterThan(0));
}

/**
 * Compares suggestions with the project's current BOQ lines and says what
 * accepting each would do. Overridden lines are never touched.
 *   NEW        - no line with this key yet
 *   UPDATE     - generated line exists, quantity would change
 *   UNCHANGED  - generated line exists with the same quantity
 *   KEPT       - line was edited by the user (isOverridden): left alone
 *   OBSOLETE   - a generated, non-overridden line the inputs no longer produce
 */
function planSuggestions(suggestions, existingLines) {
  const byKey = new Map(existingLines.filter((l) => l.generationKey).map((l) => [l.generationKey, l]));
  const plan = suggestions.map((s) => {
    const existing = byKey.get(s.generationKey);
    if (!existing) return { ...s, action: 'NEW', existingId: null, currentQuantity: null };
    if (existing.isOverridden) return { ...s, action: 'KEPT', existingId: existing.id, currentQuantity: d(existing.quantity) };
    const same = d(existing.quantity).equals(s.quantity);
    return { ...s, action: same ? 'UNCHANGED' : 'UPDATE', existingId: existing.id, currentQuantity: d(existing.quantity) };
  });
  const produced = new Set(suggestions.map((s) => s.generationKey));
  for (const l of existingLines) {
    if (l.generationKey && l.source === 'RULE_GENERATED' && !l.isOverridden && !produced.has(l.generationKey)) {
      plan.push({ generationKey: l.generationKey, name: l.name, category: l.category, unit: l.unit, quantity: d(0), action: 'OBSOLETE', existingId: l.id, currentQuantity: d(l.quantity) });
    }
  }
  return plan;
}

module.exports = { generateSuggestions, planSuggestions, APPROX_NOTE };
