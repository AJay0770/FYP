/**
 * The estimation calculation module - the single source of truth for every
 * estimate figure. Pure functions only (no database access); the services in
 * services/estimationService.js load data, call these, and persist results.
 */
module.exports = {
  ...require('./decimal'),
  ...require('./rules'),
  ...require('./units'),
  ...require('./geometry'),
  ...require('./quantities'),
  ...require('./lines'),
  ...require('./totals'),
  ...require('./budget'),
  ...require('./diff'),
  ...require('./suggest'),
  ...require('./snapshot'),
  categories: require('./categories'),
};
