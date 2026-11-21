const assert = require('node:assert/strict');
const test = require('node:test');
const { CHANNELS, registerIpcHandlers } = require('./ipc');

test('only allows database IPC from the local frontend origin', async () => {
  const handlers = new Map();
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: (channel) => handlers.delete(channel),
  };
  const database = { getBusinessLists: () => ({ suppliers: [] }) };
  const removeHandlers = registerIpcHandlers(ipcMain, database);
  try {
    const handler = handlers.get(CHANNELS.getBusinessLists);
    await assert.rejects(
      Promise.resolve().then(() => handler({ senderFrame: { url: 'https://example.com/' } })),
      /access was denied/i,
    );
    assert.deepEqual(
      await handler({ senderFrame: { url: 'http://localhost:3000/' } }),
      { suppliers: [] },
    );
  } finally {
    removeHandlers();
  }
  assert.equal(handlers.size, 0);
});
