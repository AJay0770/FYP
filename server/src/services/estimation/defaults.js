/**
 * EDITABLE DEFAULTS, loaded by the seed scripts (scripts/seed-estimation.js).
 *
 * These are starting values, not truths: an ADMIN edits rules under
 * Estimation rules, and anyone with access edits catalog prices. The
 * calculation module never reads this file - it reads the database - so
 * changing a value here only affects freshly seeded databases.
 *
 * Catalog prices are SAMPLE PKR figures for demonstration only. Replace them
 * with current local market rates before relying on any estimate.
 */

// [key, category, label, value, unit, description]
const DEFAULT_RULES = [
  // Area conversions (regional - check your local marla size)
  ['SQFT_PER_MARLA', 'CONVERSION', 'Square feet per marla', '272.25', 'sq ft', 'Varies by region (225 or 272.25 are common).'],
  ['MARLA_PER_KANAL', 'CONVERSION', 'Marla per kanal', '20', 'marla', null],
  ['SQFT_PER_SQYD', 'CONVERSION', 'Square feet per square yard', '9', 'sq ft', null],
  // Masonry (standard 9" x 4.5" x 3" bricks)
  ['BRICKS_PER_CFT', 'MASONRY', 'Bricks per cubic foot of brickwork', '13.5', 'nos/cft', 'Including mortar joints.'],
  ['MORTAR_CFT_PER_CFT_BRICKWORK', 'MASONRY', 'Wet mortar per cubic foot of brickwork', '0.25', 'cft/cft', null],
  ['BLOCKS_PER_SQFT', 'MASONRY', 'Blocks per square foot of wall face', '1.125', 'nos/sq ft', '8" x 16" block face.'],
  ['BLOCK_MORTAR_CFT_PER_SQFT', 'MASONRY', 'Wet mortar per square foot of blockwork', '0.015', 'cft/sq ft', null],
  ['MASONRY_MORTAR_CEMENT_PARTS', 'MASONRY', 'Masonry mortar: cement parts', '1', 'parts', 'Mix ratio cement : sand.'],
  ['MASONRY_MORTAR_SAND_PARTS', 'MASONRY', 'Masonry mortar: sand parts', '6', 'parts', null],
  ['MORTAR_DRY_VOLUME_FACTOR', 'MASONRY', 'Mortar dry-volume factor', '1.33', 'x', 'Dry materials needed per unit of wet mortar.'],
  ['CEMENT_BAG_CFT', 'MASONRY', 'Cubic feet per cement bag (50 kg)', '1.25', 'cft/bag', null],
  // Plaster & finishes
  ['PLASTER_THICKNESS_IN', 'FINISHING', 'Plaster thickness', '0.5', 'in', null],
  ['PLASTER_CEMENT_PARTS', 'FINISHING', 'Plaster: cement parts', '1', 'parts', null],
  ['PLASTER_SAND_PARTS', 'FINISHING', 'Plaster: sand parts', '4', 'parts', null],
  ['PAINT_COVERAGE_SQFT_PER_LITRE', 'FINISHING', 'Paint coverage per litre per coat', '110', 'sq ft/L', null],
  ['PAINT_COATS', 'FINISHING', 'Paint coats', '2', 'coats', null],
  ['FLOOR_BED_THICKNESS_IN', 'FINISHING', 'Floor tile mortar bed thickness', '1', 'in', null],
  ['FLOOR_BED_CEMENT_PARTS', 'FINISHING', 'Floor bed: cement parts', '1', 'parts', null],
  ['FLOOR_BED_SAND_PARTS', 'FINISHING', 'Floor bed: sand parts', '4', 'parts', null],
  // Structure (approximate - verify with a structural engineer)
  ['CONCRETE_DRY_VOLUME_FACTOR', 'STRUCTURE', 'Concrete dry-volume factor', '1.54', 'x', null],
  ['CONCRETE_CEMENT_PARTS', 'STRUCTURE', 'Concrete: cement parts', '1', 'parts', 'Nominal mix 1:2:4.'],
  ['CONCRETE_SAND_PARTS', 'STRUCTURE', 'Concrete: sand parts', '2', 'parts', null],
  ['CONCRETE_CRUSH_PARTS', 'STRUCTURE', 'Concrete: crush parts', '4', 'parts', null],
  ['STEEL_KG_PER_CFT_FOUNDATION', 'STRUCTURE', 'Steel per cft: foundation', '2.0', 'kg/cft', 'Approximate.'],
  ['STEEL_KG_PER_CFT_FOOTING', 'STRUCTURE', 'Steel per cft: footing', '2.3', 'kg/cft', 'Approximate.'],
  ['STEEL_KG_PER_CFT_COLUMN', 'STRUCTURE', 'Steel per cft: column', '4.5', 'kg/cft', 'Approximate.'],
  ['STEEL_KG_PER_CFT_BEAM', 'STRUCTURE', 'Steel per cft: beam', '3.7', 'kg/cft', 'Approximate.'],
  ['STEEL_KG_PER_CFT_SLAB', 'STRUCTURE', 'Steel per cft: slab / roof', '2.5', 'kg/cft', 'Approximate.'],
  ['STEEL_KG_PER_CFT_STAIRCASE', 'STRUCTURE', 'Steel per cft: staircase', '2.8', 'kg/cft', 'Approximate.'],
  // Default line wastage (applied once per BOQ line; editable per line)
  ['WASTAGE_BRICKS_PCT', 'WASTAGE', 'Wastage: bricks', '5', '%', null],
  ['WASTAGE_BLOCKS_PCT', 'WASTAGE', 'Wastage: blocks', '3', '%', null],
  ['WASTAGE_CEMENT_PCT', 'WASTAGE', 'Wastage: cement', '2', '%', null],
  ['WASTAGE_SAND_PCT', 'WASTAGE', 'Wastage: sand', '5', '%', null],
  ['WASTAGE_CRUSH_PCT', 'WASTAGE', 'Wastage: crush', '5', '%', null],
  ['WASTAGE_STEEL_PCT', 'WASTAGE', 'Wastage: steel', '3', '%', null],
  ['WASTAGE_TILES_PCT', 'WASTAGE', 'Wastage: floor tiles', '7', '%', null],
  ['WASTAGE_PAINT_PCT', 'WASTAGE', 'Wastage: paint', '5', '%', null],
  ['WASTAGE_EXCAVATION_PCT', 'WASTAGE', 'Allowance: excavation', '0', '%', null],
  // Estimate-level percentages (applied once)
  ['DEFAULT_CONTINGENCY_PCT', 'ESTIMATE', 'Default contingency', '5', '%', 'Applied once to the subtotal; editable per project.'],
  ['DEFAULT_TAX_PCT', 'ESTIMATE', 'Default tax', '0', '%', 'Optional; applied once after contingency.'],
  // Warnings
  ['WARN_APPROACHING_PCT', 'WARNING', 'Warn when spend reaches', '80', '%', 'Of the estimate, client budget or phase allocation.'],
  ['WARN_EXCEEDED_PCT', 'WARNING', 'Alert when spend reaches', '100', '%', null],
  ['WARN_PRICE_CHANGE_PCT', 'WARNING', 'Warn when price changes move the estimate by more than', '2', '%', null],
].map(([key, category, label, value, unit, description]) => ({ key, category, label, value, unit, description }));

// SAMPLE PRICES (PKR) - demonstration only, edit to current market rates.
// [name, category, unit, price]
const DEFAULT_CATALOG = [
  ['Bricks (A-class, 9x4.5x3)', 'BRICKS', 'nos', '17'],
  ['Cement (50 kg bag)', 'CEMENT', 'bag', '1400'],
  ['Sand', 'SAND', 'cft', '90'],
  ['Crush (3/4")', 'CRUSH', 'cft', '160'],
  ['Steel rebar (Grade 60)', 'STEEL', 'kg', '270'],
  ['Gravel', 'GRAVEL', 'cft', '100'],
  ['Ready-mix concrete', 'CONCRETE', 'cft', '650'],
  ['Concrete blocks (8")', 'BLOCKS', 'nos', '85'],
  ['Binding wire', 'BINDING_WIRE', 'kg', '400'],
  ['Waterproofing chemical', 'WATERPROOFING', 'litre', '900'],
  ['PVC pipe (4")', 'PIPES', 'ft', '180'],
  ['Plumbing fittings (per bathroom)', 'PLUMBING_FITTINGS', 'set', '25000'],
  ['Electrical wire (3/29, 90 m coil)', 'ELECTRICAL_WIRES', 'coil', '9500'],
  ['PVC conduit (3/4")', 'CONDUITS', 'ft', '25'],
  ['Switches & sockets', 'SWITCHES_SOCKETS', 'nos', '450'],
  ['Thermopore roof insulation', 'INSULATION', 'sqft', '60'],
  ['Roofing sheet', 'ROOFING', 'sqft', '350'],
  ['Timber (deodar)', 'WOOD', 'cft', '9000'],
  ['Glass (5 mm)', 'GLASS', 'sqft', '250'],
  ['Aluminium section', 'ALUMINUM', 'ft', '600'],
  ['Wooden door (complete)', 'DOORS', 'nos', '45000'],
  ['Aluminium window', 'WINDOWS', 'sqft', '1400'],
  ['Floor tiles (porcelain)', 'TILES', 'sqft', '220'],
  ['Wall paint (emulsion)', 'PAINT', 'litre', '950'],
  ['Excavation (manual)', 'EARTHWORK', 'cft', '25'],
].map(([name, category, unit, currentPrice]) => ({ name, category, unit, currentPrice }));

// The three phases every project has, with default task templates (no prices).
const PHASES = [
  {
    type: 'ARCHITECTURE_PLANNING',
    name: 'Architecture & Planning',
    tasks: ['Architectural drawings', 'Structural drawings', 'Soil testing', 'Site survey', 'Consultation', 'Design approvals'],
  },
  {
    type: 'GREY_STRUCTURE',
    name: 'Grey Structure & Construction',
    tasks: ['Excavation', 'Foundation', 'Columns and beams', 'Brickwork', 'Slabs', 'Roofing', 'Plumbing rough-in', 'Electrical rough-in', 'Plastering'],
  },
  {
    type: 'FINISHING',
    name: 'Finishing',
    tasks: ['Flooring', 'Wall tiles', 'Paint', 'Doors and windows', 'Ceiling', 'Electrical fixtures', 'Bathroom fittings', 'Kitchen', 'Woodwork', 'Lighting', 'Exterior finishing', 'Landscaping'],
  },
];

module.exports = { DEFAULT_RULES, DEFAULT_CATALOG, PHASES };
