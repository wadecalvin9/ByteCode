const path = require('path');

function getExfilDir() {
  if (process.env.EXFIL_DIR) {
    return path.resolve(process.env.EXFIL_DIR);
  }
  if (process.env.DB_PATH) {
    return path.join(path.dirname(path.resolve(process.env.DB_PATH)), 'exfiltrated_files');
  }
  return path.resolve(__dirname, '../../exfiltrated_files');
}

module.exports = { getExfilDir };
