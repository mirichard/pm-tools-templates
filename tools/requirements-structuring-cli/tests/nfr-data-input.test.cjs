const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { readNFRData, MAX_BYTES } = require('../src/nfr-data-input');
function verifyReadBoundary() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nfr-input-'));
  try {
    const file = path.join(directory, 'fixture.json');
    fs.writeFileSync(file, '{"example":"é"}');
    assert.equal(readNFRData(file), '{"example":"é"}');
    fs.writeFileSync(file, Buffer.alloc(MAX_BYTES,65));
    assert.equal(readNFRData(file).length,MAX_BYTES);
    fs.appendFileSync(file,'a');
    assert.throws(()=>readNFRData(file), /bounded regular|exceeds/);
    assert.throws(()=>readNFRData(directory), /regular|EISDIR|EPERM/);
    if (fs.constants.O_NOFOLLOW && process.platform !== 'win32') {
      const link = path.join(directory,'link.json');
      fs.symlinkSync(file,link);
      assert.throws(()=>readNFRData(link), /ELOOP/);
    }
  } finally { fs.rmSync(directory, {recursive:true,force:true}); }
}
module.exports = { verifyReadBoundary };
if (require.main === module) require('node:test').test('NFR file read boundary', verifyReadBoundary);
