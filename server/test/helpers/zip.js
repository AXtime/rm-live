// SPDX-License-Identifier: AGPL-3.0-only
import { crc32, deflateRawSync } from 'node:zlib';

/**
 * A real zip file, for tests: each file stored deflated (or as is), with a central directory.
 * @param {Record<string, string | Buffer>} files Path inside the zip → contents.
 * @param {{ store?: boolean }} [options]
 * @returns {Buffer}
 */
export function makeZip(files, { store = false } = {}) {
  /** @type {Buffer[]} */
  const locals = [];
  /** @type {Buffer[]} */
  const centrals = [];
  let offset = 0;
  for (const [name, contents] of Object.entries(files)) {
    const data = Buffer.from(contents);
    const packed = store ? data : deflateRawSync(data);
    const nameBytes = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/**
 * A made-up RM 2.3 backup zip, laid out as RM writes one: a folder named like the file, holding
 * the club document (with its cloud key) and a little more. No real data.
 * @param {{ name: string, cloudKey?: string, clubName?: string, keyIn?: 'clubs' | 'settings' }} b
 */
export function rm2Backup({ name, cloudKey, clubName = 'Test Region', keyIn = 'clubs' }) {
  const folder = name.replace(/\.zip$/, '');
  const club = {
    _id: 'c1',
    name: clubName,
    shortName: 'TR',
    ...(keyIn === 'clubs' && cloudKey ? { cloudKey } : {}),
  };
  const settings = { liveEventId: 'e1', ...(keyIn === 'settings' && cloudKey ? { cloudKey } : {}) };
  return makeZip({
    [`${folder}/versions.json`]: JSON.stringify({ version: '2.3.7', dbVersion: '1.0.2' }),
    [`${folder}/clubs.json`]: JSON.stringify([club]),
    // settings.json one document per line, as some RM exports are.
    [`${folder}/settings.json`]: `${JSON.stringify(settings)}\n`,
    [`${folder}/runs.json`]: '{"_id":"r1","time":44.415}\n',
  });
}
