const formatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const displayDate = record => formatter.format(new Date(record.date));
const amount = new Intl.NumberFormat('en-US');

function chart(records, metric) {
  const isRank = metric === 'rank';
  const heading = isRank ? 'PTO position' : 'Market value';
  const format = value => isRank ? '#' + value : amount.format(value) + ' g';
  const values = records.map(record => record[metric]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const start = Date.parse(records[0].date);
  const end = Date.parse(records.at(-1).date);
  const points = records.map(record => {
    const x = 56 + 248 * (Date.parse(record.date) - start) / Math.max(1, end - start);
    const y = min === max ? 48 : 16 + 64 * (isRank ? record[metric] - min : max - record[metric]) / (max - min);
    return [x.toFixed(1), y.toFixed(1)];
  });
  const pointMarks = points.map(([x, y], index) => '<circle class="chart-point" cx="' + x + '" cy="' + y + '" r="' +
    (index === points.length - 1 ? 5 : 3.5) + '"><title>' +
    displayDate(records[index]) + ' · ' + format(values[index]) + '</title></circle>').join('');
  const labels = min === max ? '<text x="49" y="52" text-anchor="end">' + format(max) + '</text>' :
    '<text x="49" y="20" text-anchor="end">' + format(isRank ? min : max) + '</text><text x="49" y="83" text-anchor="end">' +
    format(isRank ? max : min) + '</text>';
  const dates = '<text x="56" y="102">' + displayDate(records[0]) + '</text><text x="304" y="102" text-anchor="end">' +
    displayDate(records.at(-1)) + '</text>';
  return '<figure class="history-chart ' + (isRank ? 'rank-chart' : 'carb-chart') + '"><figcaption>' + heading +
    '<strong>' + format(values.at(-1)) + '</strong></figcaption><svg viewBox="0 0 320 110" role="img" aria-label="' +
    heading + ' from ' + displayDate(records[0]) + ' to ' + displayDate(records.at(-1)) + '">' +
    '<path class="chart-grid" d="M56 16H304 M56 48H304 M56 80H304"/>' + labels +
    '<polyline class="chart-line" points="' + points.map(point => point.join(',')).join(' ') + '"/>' +
    pointMarks + dates + '</svg></figure>';
}

export function athleteHistory(records, help) {
  const heading = '<section class="athlete-history"><div class="inline-heading"><h3>Ranking & value history</h3>' + help + '</div>';
  if (records.length < 2) {
    return heading + '<p class="history-source">History will appear after at least two PTO rankings are available.</p></section>';
  }
  return heading + '<p class="history-source">Selected official PTO snapshots. Market values use today’s pricing formula.</p><div class="history-charts">' +
    chart(records, 'rank') + chart(records, 'carbs') + '</div>' +
    '<details class="history-data"><summary>View ranking records</summary><table><thead><tr><th>Date</th><th>PTO position</th><th>Market value</th></tr></thead><tbody>' +
    [...records].reverse().map(record => '<tr><td>' + displayDate(record) + '</td><td>#' + record.rank + '</td><td>' +
      amount.format(record.carbs) + ' g</td></tr>').join('') + '</tbody></table></details></section>';
}
