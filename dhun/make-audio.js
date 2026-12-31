// Apni original dhun banata hai, isliye copyright ki tension nahi
const fs = require('fs');
fs.mkdirSync('public/audio', { recursive: true });
const notes = [262, 294, 330, 392, 440, 523], rate = 8000, secs = 24;
for (let s = 1; s <= 6; s++) {
  const data = Buffer.alloc(rate * secs * 2), step = rate * (0.25 + s * 0.04);
  for (let i = 0; i < rate * secs; i++) {
    const f = notes[(Math.floor(i / step) * s + s) % notes.length];
    const fade = 1 - (i % step) / step;
    data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * f * i / rate) * fade * 9000), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(`public/audio/${s}.wav`, Buffer.concat([h, data]));
}
console.log('6 songs ready');
