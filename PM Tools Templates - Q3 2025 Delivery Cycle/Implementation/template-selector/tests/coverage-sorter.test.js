/** @jest-environment jsdom */

test('coverage sorter retains DOM nodes, isolates row metadata, sorts and filters', () => {
  document.body.innerHTML = `
    <div><template id="filterTemplate"><input id="fileSearch"></template></div>
    <table class="coverage-summary">
      <thead><tr>
        <th data-col="file"><span id="original-label">File</span></th>
        <th data-col="pct" data-type="number">Percent</th>
      </tr></thead>
      <tbody>
        <tr id="low"><td data-value="Alpha">Alpha</td><td data-value="15">15</td></tr>
        <tr id="high"><td data-value="Beta">Beta</td><td data-value="90">90</td></tr>
      </tbody>
    </table>`;
  const label = document.getElementById('original-label');
  const rows = [...document.querySelectorAll('tbody tr')];
  require('../coverage/lcov-report/sorter.js');
  window.dispatchEvent(new Event('load'));
  expect(document.getElementById('original-label')).toBe(label);
  for (const row of rows) expect(Object.prototype.hasOwnProperty.call(row, 'data')).toBe(false);
  const numberColumn = document.querySelectorAll('th')[1];
  const currentRows = () => [...document.querySelectorAll('tbody tr')].map(row => row.id);
  numberColumn.click();
  expect(currentRows()).toEqual(['high', 'low']);
  numberColumn.click();
  expect(currentRows()).toEqual(['low', 'high']);
  const search = document.getElementById('fileSearch');
  search.value = 'Beta';
  search.dispatchEvent(new Event('input'));
  expect(document.getElementById('low').style.display).toBe('none');
  expect(document.getElementById('high').style.display).toBe('');
});
