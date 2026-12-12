/**
 * Line-level totals. Wastage is applied exactly once, here, per line:
 *   totalQuantity = quantity x (1 + wastage% / 100)
 *   amount        = totalQuantity x rate          (rounded to paisa)
 */
const { d, money, qty, HUNDRED } = require('./decimal');

function boqLine({ quantity, wastagePct, rate }) {
  const totalQuantity = qty(d(quantity).times(d(1).plus(d(wastagePct).dividedBy(HUNDRED))));
  return { totalQuantity, amount: money(totalQuantity.times(d(rate))) };
}

/** workers x daily wage x days */
const laborTotal = ({ workers, dailyWage, days }) => money(d(workers).times(d(dailyWage)).times(d(days)));

/** RENTAL: quantity x days x daily rate; PURCHASE: quantity x fixed price. */
function equipmentTotal({ mode, quantity, durationDays, dailyRate, fixedPrice }) {
  if (mode === 'PURCHASE') return money(d(quantity).times(d(fixedPrice)));
  return money(d(quantity).times(d(durationDays)).times(d(dailyRate)));
}

module.exports = { boqLine, laborTotal, equipmentTotal };
