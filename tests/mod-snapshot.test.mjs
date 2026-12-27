import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import checkSnapshot from '../scripts/mod-snapshot.cjs'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rhine-snapshot-'))
  t.after(() => fs.rmSync(root, {recursive:true, force:true}))
  return path.join(root, 'mod')
}

function bundle(code) {
  const hash = createHash('sha256').update(code).digest('hex').slice(0,12)
  const file = 'terminal-'+hash+'.mjs'
  return {
    'client.mjs': Buffer.from("import('./"+file+"')"),
    [file]: Buffer.from(code),
    'mod.json': Buffer.from('{"version":"0.5.19"}'),
    'licenses/test.txt': Buffer.from('license')
  }
}

test('same manifest with stale scripts fails until the unpacked mod is synced', t => {
  const dir = fixture(t), before = bundle('before'), after = bundle('after')
  checkSnapshot(dir, before, true)
  assert.throws(() => checkSnapshot(dir, after), /client\.mjs/)
  checkSnapshot(dir, before)
  checkSnapshot(dir, after, true)
  checkSnapshot(dir, after)
  assert.deepEqual(fs.readdirSync(dir).filter(f => f.startsWith('terminal-')),
    Object.keys(after).filter(f => f.startsWith('terminal-')))
  fs.writeFileSync(path.join(dir, 'licenses/test.txt'), 'changed')
  assert.throws(() => checkSnapshot(dir, after), /licenses\/test\.txt/)
})

test('sync leaves unexpected files and locally changed old bundles untouched', t => {
  const dir = fixture(t), before = bundle('before'), after = bundle('after')
  checkSnapshot(dir, before, true)
  const client = path.join(dir, 'client.mjs')
  for (const file of ['notes.txt', Object.keys(before).find(f => f.startsWith('terminal-'))]) {
    const target = path.join(dir, file)
    fs.writeFileSync(target, 'custom')
    assert.throws(() => checkSnapshot(dir, after, true), /额外文件/)
    assert.equal(fs.readFileSync(target, 'utf8'), 'custom')
    assert.deepEqual(fs.readFileSync(client), before['client.mjs'])
    fs.unlinkSync(target)
  }
  assert.throws(() => checkSnapshot(dir, {'../outside':Buffer.from('x')}, true), /无效/)
})
