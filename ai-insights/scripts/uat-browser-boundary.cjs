'use strict';

const DEFAULT_ORIGIN = 'http://127.0.0.1:3101';

// This UAT driver is for the locally started recovery fixture. Do not allow an
// environment override to navigate a privileged test browser to arbitrary hosts.
function localUatOrigin(value = DEFAULT_ORIGIN) {
  if (typeof value !== 'string' ||
      !/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?\/?$(?![\s\S])/.test(value)) {
    throw new Error('UAT_BASE_URL must be a loopback HTTP(S) origin without path, credentials, query or fragment');
  }
  const parsed = new URL(value);
  if (parsed.port === '0') throw new Error('UAT_BASE_URL must use a valid nonzero port');
  return parsed.origin;
}

function newUatPage(browser, origin, viewport) {
  return browser.newPage({baseURL: localUatOrigin(origin), viewport, serviceWorkers: 'block'});
}

module.exports = {localUatOrigin, newUatPage};
