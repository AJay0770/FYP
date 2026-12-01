/**
 * Unit tests for the estimation calculation module (services/estimation).
 * Uses Node's built-in test runner - no extra dependency:
 *
 *   npm run test:unit      (from server/)
 *
 * The rule values used here are the seeded editable defaults, as a fixture.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/services/estimation');
const { DEFAULT_RULES } = require('../../src/services/estimation/defaults');

const rules = E.ruleMap(DEFAULT_RULES);
const eq = (actual, expected, msg) => assert.equal(E.d(actual).toString(), E.d(expected).toString(), msg);

test('unit conversion: marla/kanal/sqyd to sq ft and back', () => {
  eq(E.toSqft(10, 'MARLA', rules), '2722.5');
  eq(E.toSqft(1, 'KANAL', rules), '5445');
  eq(E.toSqft(100, 'SQYD', rules), '900');
  eq(E.toSqft(500, 'SQFT', rules), '500');
  eq(E.fromSqft('2722.5', 'MARLA', rules), '10');
  // Regional factor comes from the rule, not code.
  const lahore = E.ruleMap([...DEFAULT_RULES.filter((r) => r.key !== 'SQFT_PER_MARLA'), { key: 'SQFT_PER_MARLA', value: '225' }]);
  eq(E.toSqft(10, 'MARLA', lahore), '2250');
});

test('a missing rule is an error, never a silent default', () => {
  assert.throws(() => E.toSqft(1, 'MARLA', E.ruleMap([])), E.MissingRuleError);
  assert.throws(() => E.brickwork(10, E.ruleMap([])), /BRICKS_PER_CFT/);
});

test('BOQ line: wastage applied once, amount rounded to paisa', () => {
  const l = E.boqLine({ quantity: 100, wastagePct: 5, rate: 1400 });
  eq(l.totalQuantity, '105');
  eq(l.amount, '147000');
  // decimal-safe: no float drift
  eq(E.boqLine({ quantity: '0.1', wastagePct: 0, rate: 3 }).amount, '0.3');
  eq(E.boqLine({ quantity: 3, wastagePct: 0, rate: '0.335' }).amount, '1.01');
  eq(E.boqLine({ quantity: 0, wastagePct: 10, rate: 99 }).amount, '0');
});

test('labor and equipment totals', () => {
  eq(E.laborTotal({ workers: 4, dailyWage: 1500, days: '12.5' }), '75000');
  eq(E.equipmentTotal({ mode: 'RENTAL', quantity: 2, durationDays: 10, dailyRate: 3500 }), '70000');
  eq(E.equipmentTotal({ mode: 'PURCHASE', quantity: 3, fixedPrice: 12000 }), '36000');
});

test('room metrics: areas, openings deduction, volume, paint area', () => {
  const m = E.roomMetrics({ lengthFt: 12, widthFt: 10, heightFt: 10, doorCount: 1, doorWidthFt: 3, doorHeightFt: 7, windowCount: 2, windowWidthFt: 4, windowHeightFt: 4, wallThicknessIn: 9 });
  eq(m.floorArea, '120');
  eq(m.perimeter, '44');
  eq(m.grossWallArea, '440');
  eq(m.openingsArea, '53');
  eq(m.netWallArea, '387');
  eq(m.ceilingArea, '120');
  eq(m.volume, '1200');
  eq(m.paintArea, '507');
  eq(m.flooringArea, '120');
  eq(m.wallVolume, '290.25');
});

test('room metrics: overrides win; missing dimensions are null, not zero', () => {
  const m = E.roomMetrics({ lengthFt: 12, widthFt: 10, heightFt: 10, floorAreaSqft: 100, ceilingAreaSqft: 90 });
  eq(m.floorArea, '100');
  eq(m.ceilingArea, '90');
  const blank = E.roomMetrics({ name: 'Store' });
  assert.equal(blank.floorArea, null);
  assert.equal(blank.netWallArea, null);
  assert.equal(blank.paintArea, null);
});

test('wall metrics: opening deduction and volume', () => {
  const w = E.wallMetrics({ lengthFt: 20, heightFt: 10, thicknessIn: 9, openingsAreaSqft: 21 });
  eq(w.grossArea, '200');
  eq(w.openingsArea, '21');
  eq(w.netArea, '179');
  eq(w.volume, '134.25');
  // openings larger than the wall never go negative
  eq(E.wallMetrics({ lengthFt: 2, heightFt: 2, thicknessIn: 9, openingsAreaSqft: 10 }).netArea, '0');
});

test('brickwork and blockwork quantities from rules', () => {
  const b = E.brickwork(100, rules);
  eq(b.bricks, '1350');
  eq(b.mortarCft, '25');
  eq(b.cementBags, '3.8'); // 25 x 1.33 = 33.25 dry; /7 = 4.75 cft; /1.25
  eq(b.sandCft, '28.5');
  const k = E.blockwork(200, rules);
  eq(k.blocks, '225');
  eq(k.mortarCft, '3');
});

test('plaster, paint, flooring and concrete quantities', () => {
  const p = E.plaster(240, rules); // 240 x 0.5/12 = 10 cft wet; 13.3 dry; 1:4
  eq(p.wetCft, '10');
  eq(p.cementBags, '2.128');
  eq(p.sandCft, '10.64');
  eq(E.paint(220, rules), '4');
  const f = E.flooring(120, rules);
  eq(f.tilesSqft, '120');
  const c = E.concrete(100, rules); // 154 dry, 1:2:4
  eq(c.cementBags, '17.6');
  eq(c.sandCft, '44');
  eq(c.crushCft, '88');
});

test('reinforcement: explicit kg wins; otherwise approximate from rule density', () => {
  assert.deepEqual(E.reinforcement('COLUMN', E.d(10), '120', rules).approximate, false);
  eq(E.reinforcement('COLUMN', E.d(10), '120', rules).kg, '120');
  const approx = E.reinforcement('COLUMN', E.d(10), null, rules);
  eq(approx.kg, '45');
  assert.equal(approx.approximate, true);
  assert.equal(E.reinforcement('OTHER', E.d(10), null, rules).kg, null);
});

const PHASES = [
  { id: 'p1', type: 'ARCHITECTURE_PLANNING', name: 'Architecture', allocatedBudget: null },
  { id: 'p2', type: 'GREY_STRUCTURE', name: 'Grey', allocatedBudget: '200000' },
  { id: 'p3', type: 'FINISHING', name: 'Finishing', allocatedBudget: null },
];

test('estimate totals: buckets, phases, categories; contingency and tax applied once', () => {
  const t = E.summarize({
    phases: PHASES,
    items: [
      { id: 'a', phaseId: 'p2', category: 'CEMENT', quantity: 100, wastagePct: 5, rate: 1400 }, // 147000
      { id: 'b', phaseId: 'p2', category: 'BRICKS', quantity: 1000, wastagePct: 0, rate: 17 }, // 17000
      { id: 'c', phaseId: 'p3', category: 'LABOR', quantity: 10, wastagePct: 0, rate: 1000 }, // 10000 labor
      { id: 'd', phaseId: 'p3', category: 'TRANSPORT', quantity: 1, wastagePct: 0, rate: 5000 }, // 5000 transport
    ],
    labor: [{ id: 'l', phaseId: 'p2', trade: 'MASON', workers: 2, dailyWage: 2000, days: 10 }], // 40000
    equipment: [{ id: 'e', phaseId: 'p2', mode: 'RENTAL', quantity: 1, durationDays: 5, dailyRate: 4000 }], // 20000
    expenses: [
      { id: 'x1', phaseId: 'p1', category: 'DRAWINGS', amount: 60000 }, // other
      { id: 'x2', phaseId: 'p2', category: 'DELIVERY', amount: 3000 }, // transport
    ],
    contingencyPct: 5,
    taxPct: 10,
  });
  eq(t.materialTotal, '164000');
  eq(t.laborTotal, '50000');
  eq(t.machineryTotal, '20000');
  eq(t.transportTotal, '8000');
  eq(t.otherTotal, '60000');
  eq(t.subtotal, '302000');
  eq(t.contingencyAmount, '15100'); // 5% of subtotal
  eq(t.taxAmount, '31710'); // 10% of (subtotal + contingency)
  eq(t.grandTotal, '348810');
  const grey = t.byPhase.find((p) => p.type === 'GREY_STRUCTURE');
  eq(grey.total, '227000');
  eq(grey.allocatedBudget, '200000');
  eq(t.byPhase.find((p) => p.type === 'ARCHITECTURE_PLANNING').total, '60000');
  assert.equal(t.byCategory[0].category, 'CEMENT'); // ranked by amount
  eq(t.byLaborTrade.find((r) => r.trade === 'MASON').amount, '40000');
  eq(t.byExpenseCategory.find((r) => r.category === 'DRAWINGS').amount, '60000');
});

test('estimate totals: subtotal equals the sum of line amounts (no second wastage)', () => {
  const items = [
    { id: 'a', phaseId: 'p2', category: 'SAND', quantity: '33.33', wastagePct: '5', rate: '90' },
    { id: 'b', phaseId: 'p2', category: 'STEEL', quantity: '1234.5', wastagePct: '3', rate: '270' },
  ];
  const t = E.summarize({ phases: PHASES, items });
  const lineSum = items.map((i) => E.boqLine(i).amount).reduce((a, b) => a.plus(b), E.d(0));
  eq(t.subtotal, lineSum);
  eq(t.contingencyAmount, '0');
  eq(t.grandTotal, lineSum);
});

test('budget comparison figures', () => {
  const c = E.compareBudgets({ estimatedTotal: 1000, clientBudget: 900, actualTotal: 450 });
  eq(c.difference, '-100');
  eq(c.utilizationPct, '50');
  eq(c.estimateUtilizationPct, '45');
  eq(c.remaining, '450');
  eq(c.potentialOverBudget, '100');
  const none = E.compareBudgets({ estimatedTotal: null, clientBudget: null, actualTotal: 0 });
  assert.equal(none.difference, null);
  assert.equal(none.utilizationPct, null);
});

test('budget warnings at 80% / 100% thresholds, phases and price impact', () => {
  const codes = (input) => E.budgetWarnings(input, rules).map((w) => w.code).sort();
  assert.deepEqual(codes({ estimatedTotal: 1000, clientBudget: 2000, actualTotal: 700 }), []);
  assert.deepEqual(codes({ estimatedTotal: 1000, clientBudget: 2000, actualTotal: 800 }), ['ACTUAL_APPROACHING_ESTIMATE']);
  assert.deepEqual(codes({ estimatedTotal: 1000, clientBudget: 1050, actualTotal: 1000 }), ['ACTUAL_EXCEEDS_ESTIMATE', 'CLIENT_BUDGET_APPROACHING']);
  assert.deepEqual(codes({ estimatedTotal: 5000, clientBudget: 900, actualTotal: 950 }), ['CLIENT_BUDGET_EXCEEDED']);
  assert.deepEqual(codes({ estimatedTotal: null, clientBudget: null, actualTotal: 500, phases: [{ name: 'Grey', allocatedBudget: 400, actual: 500 }] }), ['PHASE_OVER_ALLOCATION']);
  assert.deepEqual(codes({ estimatedTotal: null, clientBudget: null, actualTotal: 0, priceImpactPct: '2.5' }), ['PRICE_CHANGE_IMPACT']);
  assert.deepEqual(codes({ estimatedTotal: null, clientBudget: null, actualTotal: 0, priceImpactPct: '1.9' }), []);
});

test('estimate diff: cement price change is the top-ranked, rate-caused change', () => {
  const v1 = {
    items: [
      { key: 'boq:cement', name: 'Cement', category: 'CEMENT', totalQuantity: '102', rate: '1400', amount: '142800' },
      { key: 'boq:bricks', name: 'Bricks', category: 'BRICKS', totalQuantity: '1000', rate: '17', amount: '17000' },
      { key: 'boq:old', name: 'Gravel', category: 'GRAVEL', totalQuantity: '10', rate: '100', amount: '1000' },
    ],
  };
  const v2 = {
    items: [
      { key: 'boq:cement', name: 'Cement', category: 'CEMENT', totalQuantity: '102', rate: '1500', amount: '153000' },
      { key: 'boq:bricks', name: 'Bricks', category: 'BRICKS', totalQuantity: '1100', rate: '17', amount: '18700' },
      { key: 'boq:new', name: 'Paint', category: 'PAINT', totalQuantity: '4', rate: '950', amount: '3800' },
    ],
  };
  const diff = E.diffSnapshots(v1, v2, { previousTotal: '160800', revisedTotal: '175500' });
  eq(diff.difference, '14700');
  assert.equal(diff.items[0].key, 'boq:cement');
  assert.equal(diff.items[0].cause, 'RATE');
  eq(diff.items[0].delta, '10200');
  assert.equal(diff.items.find((i) => i.key === 'boq:bricks').cause, 'QUANTITY');
  assert.equal(diff.items.find((i) => i.key === 'boq:new').cause, 'ADDED');
  assert.equal(diff.items.find((i) => i.key === 'boq:old').cause, 'REMOVED');
  assert.equal(diff.categories[0].category, 'CEMENT');
});

test('suggested BOQ from walls, rooms and structure', () => {
  const s = E.generateSuggestions({
    walls: [{ id: 'w1', lengthFt: 20, heightFt: 10, thicknessIn: 9, openingsAreaSqft: 21, kind: 'EXTERNAL', masonryUnit: 'BRICK' }],
    rooms: [{ id: 'r1', lengthFt: 12, widthFt: 10, heightFt: 10 }],
    structure: [
      { id: 's1', type: 'COLUMN', count: 4, lengthFt: 1, widthFt: 1, depthFt: 10 }, // 40 cft
      { id: 's2', type: 'EXCAVATION', count: 1, lengthFt: 10, widthFt: 10, depthFt: 5 },
    ],
  }, rules);
  const byKey = Object.fromEntries(s.map((l) => [l.generationKey, l]));
  eq(byKey['gen:masonry:bricks'].quantity, E.brickwork('134.25', rules).bricks);
  eq(byKey['gen:masonry:bricks'].wastagePct, '5');
  assert.ok(byKey['gen:paint'] && byKey['gen:flooring:tiles'] && byKey['gen:plaster:cement']);
  eq(byKey['gen:excavation'].quantity, '500');
  eq(byKey['gen:steel'].quantity, '180'); // 40 cft x 4.5
  assert.equal(byKey['gen:steel'].isApproximate, true);
  assert.match(byKey['gen:concrete:cement'].notes, /verify with structural engineer/);
  assert.equal(byKey['gen:paint'].phaseType, 'FINISHING');
  // No inputs, no suggestions (never invented from area alone).
  assert.deepEqual(E.generateSuggestions({}, rules), []);
});

test('regeneration plan never touches overridden lines and flags obsolete ones', () => {
  const suggestions = E.generateSuggestions({ rooms: [{ id: 'r1', lengthFt: 10, widthFt: 10, heightFt: 10 }] }, rules);
  const tilesQty = suggestions.find((x) => x.generationKey === 'gen:flooring:tiles').quantity;
  const existing = [
    { id: 'L1', generationKey: 'gen:paint', source: 'RULE_GENERATED', isOverridden: true, quantity: '999', name: 'Paint', category: 'PAINT', unit: 'litre' },
    { id: 'L2', generationKey: 'gen:flooring:tiles', source: 'RULE_GENERATED', isOverridden: false, quantity: tilesQty, name: 'Tiles', category: 'TILES', unit: 'sqft' },
    { id: 'L3', generationKey: 'gen:masonry:bricks', source: 'RULE_GENERATED', isOverridden: false, quantity: '500', name: 'Bricks', category: 'BRICKS', unit: 'nos' },
    { id: 'L4', generationKey: null, source: 'MANUAL', isOverridden: false, quantity: '1', name: 'Manual', category: 'OTHER', unit: 'lot' },
  ];
  const plan = Object.fromEntries(E.planSuggestions(suggestions, existing).map((p) => [p.generationKey, p.action]));
  assert.equal(plan['gen:paint'], 'KEPT');
  assert.equal(plan['gen:flooring:tiles'], 'UNCHANGED');
  assert.equal(plan['gen:plaster:cement'], 'NEW');
  assert.equal(plan['gen:masonry:bricks'], 'OBSOLETE');
  assert.equal(Object.keys(plan).includes('null'), false); // manual lines never appear
});

test('benchmark is a comparison only', () => {
  const b = E.benchmarkComparison({ subtotal: '5000000', coveredAreaSqft: '2000', benchmarkCostPerSqft: '2000' });
  eq(b.benchmarkTotal, '4000000');
  eq(b.boqCostPerSqft, '2500');
  eq(b.differencePct, '25');
  assert.equal(E.benchmarkComparison({ subtotal: 1, coveredAreaSqft: null, benchmarkCostPerSqft: 5 }), null);
});
