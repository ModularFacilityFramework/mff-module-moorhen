// A database date (Date object, "YYYY-MM-DD HH:MM:SS" text, or ms) as ISO
// text, so the frontend sorts it as a real date with core's sorter
// (type 'date'), whatever form the database driver returns. Empty or invalid
// values give null (core sorts empties last).
function isoDate(value) {
  if (value === null || value === undefined || value === '') return null;
  let d;
  if (value instanceof Date) d = value;
  else if (typeof value === 'number') d = new Date(value);
  else d = new Date(String(value).trim().replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

module.exports = { isoDate };
