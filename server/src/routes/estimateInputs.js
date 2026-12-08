const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { requireProjectCapability, capabilitiesFor } = require('../utils/estimationPermissions');
const { parseFields, DIM, AREA, COUNT, PCT, PRICE, isNumericOverflow, OVERFLOW_MESSAGE } = require('../utils/validate');
const { audit } = require('../utils/audit');
const E = require('../services/estimation');
const { loadRules, refreshDraft } = require('../services/estimationService');
const { ensureProjectPhases } = require('../services/estimationSetup');

/**
 * Wizard inputs for a project's estimate: land, building, floors, rooms,
 * walls and structure, plus estimate-level settings. Everything here only
 * describes the property; BOQ lines (routes/boq.js) carry the costs.
 * Every field is optional unless needed to compute something, so the wizard
 * works with partial information.
 */
const view = requireProjectCapability('viewEstimate');
const edit = requireProjectCapability('editEstimate');

const stringify = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v === null ? null : E.s(v)]));
const withRoomMetrics = (room) => ({ ...room, metrics: stringify(E.roomMetrics(room)) });
const withWallMetrics = (wall) => ({ ...wall, metrics: stringify(E.wallMetrics(wall)) });
const withVolume = (c) => ({ ...c, volumeCft: E.s(E.componentVolume(c)) });

// The first saved input moves a project's estimation from NOT_STARTED to DRAFT.
async function markDraft(db, projectId) {
  await db.project.updateMany({ where: { id: projectId, estimationStatus: 'NOT_STARTED' }, data: { estimationStatus: 'DRAFT' } });
}

function sendError(res, err, context) {
  if (err.code === 'P2002') return res.status(409).json({ error: 'That already exists for this project' });
  if (err.code === 'P2025') return res.status(404).json({ error: 'Not found' });
  if (isNumericOverflow(err)) return res.status(400).json({ error: OVERFLOW_MESSAGE });
  if (err.name === 'MissingRuleError') return res.status(500).json({ error: 'An estimation rule is missing - ask an admin to check Estimation rules' });
  console.error(`${context} error:`, err);
  return res.status(500).json({ error: 'Internal server error' });
}

// ---------------------------------------------------------------------------
// GET /api/projects/:id/estimate/inputs - everything the wizard needs.
// ---------------------------------------------------------------------------
router.get('/inputs', authenticateToken, view, async (req, res) => {
  try {
    const projectId = req.params.id;
    const phases = await ensureProjectPhases(prisma, projectId);
    const [project, land, building, floors, rooms, walls, structure, tasks] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: {
          id: true, name: true, address: true, startDate: true, expectedCompletionDate: true, status: true, estimationStatus: true,
          wizardStep: true, contingencyPct: true, taxPct: true, benchmarkCostPerSqft: true, clientBudget: true,
          client: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.landDetail.findUnique({ where: { projectId } }),
      prisma.buildingDetail.findUnique({ where: { projectId } }),
      prisma.floor.findMany({ where: { projectId }, orderBy: { level: 'asc' } }),
      prisma.room.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      prisma.wall.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
      prisma.structuralComponent.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
      prisma.phaseTask.findMany({ where: { phase: { projectId } }, orderBy: { sortOrder: 'asc' } }),
    ]);
    res.json({
      project,
      land,
      building,
      floors,
      rooms: rooms.map(withRoomMetrics),
      walls: walls.map(withWallMetrics),
      structure: structure.map(withVolume),
      phases: phases.map((p) => ({ ...p, tasks: tasks.filter((t) => t.phaseId === p.id) })),
      capabilities: capabilitiesFor(req.user),
    });
  } catch (err) {
    sendError(res, err, 'Estimate inputs');
  }
});

// ---------------------------------------------------------------------------
// Settings: wizard progress + estimate-level percentages (applied once).
// ---------------------------------------------------------------------------
router.patch('/settings', authenticateToken, edit, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, {
      wizardStep: { type: 'int', min: 1, max: 9 },
      contingencyPct: { ...PCT, label: 'Contingency %' },
      taxPct: { ...PCT, label: 'Tax %' },
      benchmarkCostPerSqft: { ...PRICE, label: 'Benchmark cost per sq ft' },
    }, { partial: true });
    if (error) return res.status(400).json({ error });
    if (data.contingencyPct === null) data.contingencyPct = '0';
    if (data.taxPct === null) data.taxPct = '0';
    const project = await prisma.$transaction(async (tx) => {
      const before = await tx.project.findUnique({ where: { id: req.params.id }, select: { contingencyPct: true, taxPct: true, benchmarkCostPerSqft: true } });
      const updated = await tx.project.update({
        where: { id: req.params.id },
        data,
        select: { id: true, wizardStep: true, contingencyPct: true, taxPct: true, benchmarkCostPerSqft: true, estimationStatus: true },
      });
      // Contingency/tax change the estimate total: audit them and refresh the draft.
      for (const field of ['contingencyPct', 'taxPct', 'benchmarkCostPerSqft']) {
        if (data[field] !== undefined && String(before[field]) !== String(updated[field])) {
          await audit(tx, { projectId: req.params.id, entityType: 'EstimateSettings', entityId: req.params.id, action: 'UPDATE', field, oldValue: before[field], newValue: updated[field], userId: req.user.userId });
        }
      }
      if (data.contingencyPct !== undefined || data.taxPct !== undefined) await refreshDraft(tx, req.params.id);
      return updated;
    });
    res.json(project);
  } catch (err) {
    sendError(res, err, 'Estimate settings');
  }
});

// ---------------------------------------------------------------------------
// Land & building (one each per project)
// ---------------------------------------------------------------------------
const LAND_FIELDS = {
  plotAreaInput: { ...AREA, label: 'Plot area' },
  plotAreaUnit: { type: 'enum', values: E.AREA_UNITS, default: 'MARLA', label: 'Area unit' },
  plotLengthFt: { ...DIM, label: 'Plot length' },
  plotWidthFt: { ...DIM, label: 'Plot width' },
  frontFt: { ...DIM, label: 'Front' },
  backFt: { ...DIM, label: 'Back' },
  coveredAreaSqft: { ...AREA, label: 'Covered area' },
  openAreaSqft: { ...AREA, label: 'Open area' },
  numberOfFloors: { type: 'int', min: 0, max: 200, label: 'Number of floors' },
  hasBasement: { type: 'bool' },
  roofAreaSqft: { ...AREA, label: 'Roof area' },
  lawnAreaSqft: { ...AREA, label: 'Lawn / garden' },
  parkingAreaSqft: { ...AREA, label: 'Parking' },
  outdoorAreaSqft: { ...AREA, label: 'Outdoor spaces' },
  notes: { type: 'string', maxLength: 2000 },
};

router.put('/land', authenticateToken, edit, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, LAND_FIELDS, { partial: true });
    if (error) return res.status(400).json({ error });
    const projectId = req.params.id;
    const current = await prisma.landDetail.findUnique({ where: { projectId } });
    const input = data.plotAreaInput !== undefined ? data.plotAreaInput : current?.plotAreaInput;
    const unit = data.plotAreaUnit || current?.plotAreaUnit || 'MARLA';
    // Canonical square feet, converted with the configured marla/kanal size.
    const plotAreaSqft = input === null || input === undefined ? null : E.area(E.toSqft(input, unit, await loadRules())).toString();
    const land = await prisma.$transaction(async (tx) => {
      const saved = await tx.landDetail.upsert({
        where: { projectId },
        create: { projectId, ...data, plotAreaUnit: unit, plotAreaSqft },
        update: { ...data, plotAreaUnit: unit, plotAreaSqft },
      });
      await markDraft(tx, projectId);
      return saved;
    });
    res.json(land);
  } catch (err) {
    sendError(res, err, 'Save land');
  }
});

const BUILDING_COUNTS = ['bedrooms', 'bathrooms', 'kitchens', 'diningRooms', 'livingRooms', 'drawingRooms', 'tvLounges', 'storageRooms', 'servantRooms', 'staircases', 'balconies', 'terraces'];

router.put('/building', authenticateToken, edit, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, {
      buildingType: { type: 'string', maxLength: 60 },
      constructionType: { type: 'string', maxLength: 60 },
      scope: { type: 'enum', values: ['GREY_STRUCTURE', 'COMPLETE'] },
      ...Object.fromEntries(BUILDING_COUNTS.map((k) => [k, { ...COUNT, label: k }])),
      customSpaces: { type: 'json' },
    }, { partial: true });
    if (error) return res.status(400).json({ error });
    if (data.customSpaces !== undefined) {
      const list = data.customSpaces || [];
      if (!Array.isArray(list) || list.length > 50) return res.status(400).json({ error: 'customSpaces must be a list of up to 50 spaces' });
      const clean = [];
      for (const s of list) {
        const name = typeof s?.name === 'string' ? s.name.trim() : '';
        const quantity = Number(s?.quantity);
        if (!name || name.length > 60 || !Number.isInteger(quantity) || quantity < 0 || quantity > 1000) {
          return res.status(400).json({ error: 'Each custom space needs a name (up to 60 characters) and a whole-number quantity' });
        }
        clean.push({ name, quantity });
      }
      data.customSpaces = clean;
    }
    const projectId = req.params.id;
    const building = await prisma.$transaction(async (tx) => {
      const saved = await tx.buildingDetail.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
      await markDraft(tx, projectId);
      return saved;
    });
    res.json(building);
  } catch (err) {
    sendError(res, err, 'Save building');
  }
});

// ---------------------------------------------------------------------------
// Generic child collections (floors, rooms, walls, structure). Every lookup
// is filtered by projectId, so an id from another project is a 404.
// ---------------------------------------------------------------------------
function collection(path, model, fields, { decorate = (x) => x, prepare = async (d) => d, label } = {}) {
  router.post(`/${path}`, authenticateToken, edit, async (req, res) => {
    try {
      const { data, error } = parseFields(req.body, fields);
      if (error) return res.status(400).json({ error });
      const prepared = await prepare(data, req);
      if (prepared?.error) return res.status(400).json({ error: prepared.error });
      const row = await prisma.$transaction(async (tx) => {
        const created = await tx[model].create({ data: { ...prepared, projectId: req.params.id } });
        await markDraft(tx, req.params.id);
        return created;
      });
      res.status(201).json(decorate(row));
    } catch (err) {
      sendError(res, err, `Create ${label}`);
    }
  });

  router.patch(`/${path}/:itemId`, authenticateToken, edit, async (req, res) => {
    try {
      const { data, error } = parseFields(req.body, fields, { partial: true });
      if (error) return res.status(400).json({ error });
      const prepared = await prepare(data, req);
      if (prepared?.error) return res.status(400).json({ error: prepared.error });
      const { count } = await prisma[model].updateMany({ where: { id: req.params.itemId, projectId: req.params.id }, data: prepared });
      if (count === 0) return res.status(404).json({ error: `${label} not found` });
      res.json(decorate(await prisma[model].findUnique({ where: { id: req.params.itemId } })));
    } catch (err) {
      sendError(res, err, `Update ${label}`);
    }
  });

  router.delete(`/${path}/:itemId`, authenticateToken, edit, async (req, res) => {
    try {
      const { count } = await prisma[model].deleteMany({ where: { id: req.params.itemId, projectId: req.params.id } });
      if (count === 0) return res.status(404).json({ error: `${label} not found` });
      res.status(204).end();
    } catch (err) {
      sendError(res, err, `Delete ${label}`);
    }
  });
}

// A floor/room reference must belong to the same project.
const belongs = async (model, id, projectId) => !id || Boolean(await prisma[model].findFirst({ where: { id, projectId }, select: { id: true } }));

collection('floors', 'floor', {
  name: { type: 'string', required: true, maxLength: 60, label: 'Floor name' },
  level: { type: 'int', required: true, min: -5, max: 200, label: 'Level' },
  areaSqft: { ...AREA, label: 'Floor area' },
}, { label: 'Floor' });

const ROOM_FIELDS = {
  name: { type: 'string', required: true, maxLength: 80, label: 'Room name' },
  type: { type: 'string', maxLength: 40 },
  floorId: { type: 'string', maxLength: 64 },
  lengthFt: { ...DIM, label: 'Length' },
  widthFt: { ...DIM, label: 'Width' },
  heightFt: { ...DIM, label: 'Height' },
  floorAreaSqft: { ...AREA, label: 'Floor area' },
  ceilingAreaSqft: { ...AREA, label: 'Ceiling area' },
  wallThicknessIn: { type: 'decimal', min: 0, max: 120, label: 'Wall thickness' },
  doorCount: { ...COUNT, max: 100, label: 'Doors' },
  doorWidthFt: { type: 'decimal', min: 0, max: 100, label: 'Door width' },
  doorHeightFt: { type: 'decimal', min: 0, max: 100, label: 'Door height' },
  windowCount: { ...COUNT, max: 100, label: 'Windows' },
  windowWidthFt: { type: 'decimal', min: 0, max: 100, label: 'Window width' },
  windowHeightFt: { type: 'decimal', min: 0, max: 100, label: 'Window height' },
  floorFinish: { type: 'string', maxLength: 60 },
  wallFinish: { type: 'string', maxLength: 60 },
  ceilingType: { type: 'string', maxLength: 60 },
  flooringMaterial: { type: 'string', maxLength: 60 },
  sortOrder: { type: 'int', min: 0, max: 100000, default: 0 },
};

collection('rooms', 'room', ROOM_FIELDS, {
  label: 'Room',
  decorate: withRoomMetrics,
  prepare: async (data, req) => {
    if (data.floorId && !(await belongs('floor', data.floorId, req.params.id))) return { error: 'floorId must be a floor of this project' };
    return data;
  },
});

// POST /rooms/:itemId/duplicate - copies a room (dimensions, openings, finishes).
router.post('/rooms/:itemId/duplicate', authenticateToken, edit, async (req, res) => {
  try {
    const room = await prisma.room.findFirst({ where: { id: req.params.itemId, projectId: req.params.id } });
    if (!room) return res.status(404).json({ error: 'Room not found' });
    const { id, createdAt, updatedAt, ...copy } = room;
    const created = await prisma.room.create({ data: { ...copy, name: `${room.name} (copy)`.slice(0, 80), sortOrder: room.sortOrder + 1 } });
    res.status(201).json(withRoomMetrics(created));
  } catch (err) {
    sendError(res, err, 'Duplicate room');
  }
});

collection('walls', 'wall', {
  name: { type: 'string', required: true, maxLength: 80, label: 'Wall name' },
  roomId: { type: 'string', maxLength: 64 },
  kind: { type: 'enum', values: ['INTERNAL', 'EXTERNAL'], default: 'INTERNAL' },
  masonryUnit: { type: 'enum', values: ['BRICK', 'BLOCK'], default: 'BRICK' },
  lengthFt: { ...DIM, required: true, label: 'Length' },
  heightFt: { ...DIM, required: true, label: 'Height' },
  thicknessIn: { type: 'decimal', min: 0.1, max: 120, required: true, label: 'Thickness' },
  openingsAreaSqft: { ...AREA, default: '0', label: 'Openings area' },
}, {
  label: 'Wall',
  decorate: withWallMetrics,
  prepare: async (data, req) => {
    if (data.roomId && !(await belongs('room', data.roomId, req.params.id))) return { error: 'roomId must be a room of this project' };
    if (data.openingsAreaSqft === null) data.openingsAreaSqft = '0';
    return data;
  },
});

collection('structure', 'structuralComponent', {
  type: { type: 'enum', required: true, values: ['EXCAVATION', 'FOUNDATION', 'FOOTING', 'COLUMN', 'BEAM', 'SLAB', 'ROOF', 'STAIRCASE', 'OTHER'] },
  name: { type: 'string', required: true, maxLength: 80, label: 'Name' },
  count: { type: 'int', min: 1, max: 10000, default: 1, label: 'Count' },
  lengthFt: { ...DIM, label: 'Length' },
  widthFt: { ...DIM, label: 'Width' },
  depthFt: { ...DIM, label: 'Depth / thickness' },
  reinforcementKg: { type: 'decimal', min: 0, max: 100000000, label: 'Reinforcement' },
  notes: { type: 'string', maxLength: 1000 },
}, { label: 'Structural component', decorate: withVolume });

module.exports = router;
