const fs = require('node:fs');

// Bundled taxonomy/pattern files are currently under 100 KiB each. Cap the
// actual read, not just a pathname stat or the string after allocation.
const MAX_BYTES = 2_000_000;
function readNFRData(file, verifyOpenedFile) {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (fs.constants.O_NOFOLLOW || 0);
  const descriptor = fs.openSync(file, flags);
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Expected a bounded regular NFR data file.');
    if (verifyOpenedFile) verifyOpenedFile(stat);
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    for (;;) {
      const count = fs.readSync(descriptor, buffer, length, buffer.length - length, null);
      if (!count) break;
      length += count;
      if (length > MAX_BYTES) throw new Error('NFR data file exceeds supported size.');
    }
    return buffer.subarray(0, length).toString('utf8');
  } finally {
    fs.closeSync(descriptor);
  }
}
module.exports = { readNFRData, MAX_BYTES };
