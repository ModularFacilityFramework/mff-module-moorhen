// A request body as a Buffer, up to `limit` bytes (err.tooLarge above).
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    // The viewer sends application/octet-stream, which core's JSON parser
    // (1 MB limit on MFF's address) leaves alone; cover the other cases too.
    if (Buffer.isBuffer(req.body)) return resolve(req.body);
    if (typeof req.body === 'string') return resolve(Buffer.from(req.body));
    if (req.body && typeof req.body === 'object' && req.readableEnded) return resolve(Buffer.from(JSON.stringify(req.body)));
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('too_large'), { tooLarge: true }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

module.exports = { readBody };
