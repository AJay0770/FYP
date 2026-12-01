/**
 * Room and wall geometry. Pure functions of the entered dimensions - no
 * coefficients involved. Lengths in feet, thicknesses in inches, areas in
 * sq ft, volumes in cu ft. Missing dimensions give null, not zero, so the UI
 * can tell "not entered" from "zero".
 */
const { d, dOrNull, maxZero, area } = require('./decimal');

const has = (...values) => values.every((v) => v !== null && v !== undefined && v !== '');

/** Total area of a room's door and window openings. */
function openingsArea(room) {
  const doors = has(room.doorWidthFt, room.doorHeightFt) ? d(room.doorCount || 0).times(d(room.doorWidthFt)).times(d(room.doorHeightFt)) : d(0);
  const windows = has(room.windowWidthFt, room.windowHeightFt) ? d(room.windowCount || 0).times(d(room.windowWidthFt)).times(d(room.windowHeightFt)) : d(0);
  return doors.plus(windows);
}

/**
 * Everything the wizard shows for a room. Overrides (floorAreaSqft,
 * ceilingAreaSqft) win over derived values.
 */
function roomMetrics(room) {
  const L = dOrNull(room.lengthFt);
  const W = dOrNull(room.widthFt);
  const H = dOrNull(room.heightFt);

  const derivedFloor = L && W ? L.times(W) : null;
  const floorArea = dOrNull(room.floorAreaSqft) || derivedFloor;
  const perimeter = L && W ? L.plus(W).times(2) : null;
  const grossWallArea = perimeter && H ? perimeter.times(H) : null;
  const openings = openingsArea(room);
  const netWallArea = grossWallArea ? maxZero(grossWallArea.minus(openings)) : null;
  const ceilingArea = dOrNull(room.ceilingAreaSqft) || floorArea;
  const volume = floorArea && H ? floorArea.times(H) : null;
  // Paint covers the net wall faces plus the ceiling.
  const paintArea = netWallArea ? netWallArea.plus(ceilingArea || 0) : null;
  const wallVolume = netWallArea && has(room.wallThicknessIn) ? netWallArea.times(d(room.wallThicknessIn)).dividedBy(12) : null;

  const out = { floorArea, perimeter, grossWallArea, openingsArea: openings, netWallArea, ceilingArea, volume, paintArea, flooringArea: floorArea, wallVolume };
  for (const k of Object.keys(out)) out[k] = out[k] === null ? null : area(out[k]);
  return out;
}

/** Explicit wall: gross area, opening deduction, net area and volume. */
function wallMetrics(wall) {
  const gross = d(wall.lengthFt).times(d(wall.heightFt));
  const openings = Decimal_min(d(wall.openingsAreaSqft || 0), gross);
  const net = maxZero(gross.minus(openings));
  const volume = net.times(d(wall.thicknessIn)).dividedBy(12);
  return { grossArea: area(gross), openingsArea: area(openings), netArea: area(net), volume: area(volume) };
}

function Decimal_min(a, b) {
  return a.lessThan(b) ? a : b;
}

/** Volume of a structural component: count x L x W x D (null if a dimension is missing). */
function componentVolume(c) {
  if (!has(c.lengthFt, c.widthFt, c.depthFt)) return null;
  return area(d(c.count || 1).times(d(c.lengthFt)).times(d(c.widthFt)).times(d(c.depthFt)));
}

module.exports = { roomMetrics, wallMetrics, openingsArea, componentVolume };
